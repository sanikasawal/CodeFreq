// src/lib/stationAnalysis.ts
// OWNED BY BACKEND. The single "get the real report for a station" resolver.
//
// For GitHub-backed stations (repoId = 'owner/repo') with no cached analysis, it
// fetches the branch's REAL diff from GitHub and analyzes it on demand — so EVERY
// branch on a connected repo produces a grounded report, not just open-PR branches.
// Falls back to the demo analysis for the seeded demo stations or when GitHub is
// unavailable, so a broadcast/coach/patch always has grounded content.
//
// SERVER-ONLY (octokit + analyzer + node crypto via the analyzer).

import type { RepoAnalysis } from './types';
import { store } from './store';
import { DEMO_ANALYSIS } from './demoData';
import { parseUnifiedDiff } from './diff';
import { analyzeRepo } from './analyzer';
import {
  hasGitHubToken,
  isGitHubRepoId,
  parseRepoId,
  getDefaultBranch,
  fetchStationDiff,
} from './github';

/**
 * Resolve a station's RepoAnalysis:
 *   cached → return it
 *   GitHub station + token → fetch branch diff → analyze → cache → return
 *   otherwise → demo analysis (seeded stations / no token / GitHub error)
 *
 * The GitHub fetch+analyze can take ~10–20s on the FIRST call for a branch; it's
 * cached afterwards. Callers (broadcast/sr-jr/nadia/patch) should await this
 * OUTSIDE their live-budget race so a real first-time report isn't cut off.
 */
export async function resolveStationAnalysis(
  stationId: string,
): Promise<RepoAnalysis> {
  const cached = store.analyses.get(stationId)?.analysis;
  if (cached) return cached;

  const station = store.stations.get(stationId);
  if (station && isGitHubRepoId(station.repoId) && hasGitHubToken()) {
    try {
      const { owner, repo } = parseRepoId(station.repoId);
      const defaultBranch = await getDefaultBranch(owner, repo);
      const diff = await fetchStationDiff(
        owner,
        repo,
        station.branchName,
        defaultBranch,
      );
      if (diff && diff.trim()) {
        const parsed = parseUnifiedDiff(diff);
        const analysis = await analyzeRepo({
          stationId,
          branch: station.branchName,
          parsed,
        });
        store.diffs.set(stationId, diff);
        store.analyses.set(stationId, {
          analysis,
          parsed,
          diffHash: `gh-${station.branchName}`,
          at: new Date().toISOString(),
        });
        store.stations.set(stationId, {
          ...station,
          riskLevel: analysis.riskLevel,
        });
        return analysis;
      }
    } catch (e) {
      console.warn(
        `[stationAnalysis] GitHub analyze failed for ${stationId}; using demo.`,
        e instanceof Error ? e.message : e,
      );
    }
  }

  return { ...DEMO_ANALYSIS, stationId };
}
