// src/app/api/analyze/route.ts
// OWNED BY BACKEND. POST /api/analyze — "pull the report" for a station/branch.
//
// THREE ways to call it:
//   1. { stationId, diff }        — analyze a PASTED unified diff (demo / manual).
//   2. { repoUrl, branch }        — fetch that branch's REAL diff from GitHub
//                                   (vs the default branch) and analyze it.
//   3. { stationId }              — on-demand report for an existing station; for a
//                                   GitHub-backed station this fetches+analyzes its
//                                   branch diff, else returns the demo analysis.
// Response: { station: Station, analysis: RepoAnalysis }.
//
// The result is cached so /api/broadcast (mode flips), /api/station/[id], the
// Sr-Jr / Nadia / patch routes, and the call-in agent all reuse the same grounded
// analysis. This is the endpoint the GitHub-first UI calls when a station is tuned.

import type { Station } from '@/lib/types';
import { assertClaudeAuth } from '@/lib/assertAuth';
import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import { parseUnifiedDiff } from '@/lib/diff';
import { analyzeRepo } from '@/lib/analyzer';
import { resolveStationAnalysis } from '@/lib/stationAnalysis';
import {
  parseRepoUrl,
  upsertBranchStation,
  getDefaultBranch,
  fetchStationDiff,
  hasGitHubToken,
} from '@/lib/github';
import { createHash } from 'node:crypto';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type AnalyzeBody = {
  stationId?: string;
  branch?: string;
  diff?: string;
  repoUrl?: string;
};

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  try {
    assertClaudeAuth();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'auth failed' }, 503);
  }

  let body: AnalyzeBody;
  try {
    body = (await req.json()) as AnalyzeBody;
  } catch {
    return json({ error: 'invalid JSON body' }, 400);
  }
  const { stationId, branch, diff, repoUrl } = body;

  seedStore();

  // ---- Path 1: explicit pasted diff ---------------------------------------
  if (diff) {
    if (!stationId) return json({ error: 'stationId is required with diff' }, 400);
    const station = store.stations.get(stationId);
    if (!station) return json({ error: `unknown station: ${stationId}` }, 404);

    const parsed = parseUnifiedDiff(diff);
    const analysis = await analyzeRepo({
      stationId,
      branch: branch ?? station.branchName,
      parsed,
    });
    store.diffs.set(stationId, diff);
    store.analyses.set(stationId, {
      analysis,
      parsed,
      diffHash: createHash('sha1').update(diff).digest('hex'),
      at: new Date().toISOString(),
    });
    const updated: Station = { ...station, riskLevel: analysis.riskLevel };
    store.stations.set(stationId, updated);
    return json({ station: updated, analysis });
  }

  // ---- Path 2: repoUrl + branch -> fetch real diff from GitHub ------------
  if (repoUrl && branch) {
    if (!hasGitHubToken()) return json({ error: 'GITHUB_TOKEN not configured' }, 503);
    let owner: string;
    let repo: string;
    try {
      ({ owner, repo } = parseRepoUrl(repoUrl));
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : 'unparseable repoUrl' }, 400);
    }
    try {
      const station = upsertBranchStation(owner, repo, branch);
      const defaultBranch = await getDefaultBranch(owner, repo);
      const ghDiff = await fetchStationDiff(owner, repo, branch, defaultBranch);
      const parsed = parseUnifiedDiff(ghDiff);
      const analysis = await analyzeRepo({ stationId: station.id, branch, parsed });

      store.diffs.set(station.id, ghDiff);
      store.analyses.set(station.id, {
        analysis,
        parsed,
        diffHash: `gh-${branch}`,
        at: new Date().toISOString(),
      });
      const updated: Station = { ...station, riskLevel: analysis.riskLevel };
      store.stations.set(station.id, updated);
      return json({ station: updated, analysis });
    } catch (e) {
      console.error('[analyze] GitHub path failed:', e);
      return json(
        { error: `GitHub analyze failed for ${owner}/${repo}@${branch}: ${e instanceof Error ? e.message : 'unknown'}` },
        502,
      );
    }
  }

  // ---- Path 3: stationId only -> on-demand (GitHub branch or demo) --------
  if (stationId) {
    const existing = store.stations.get(stationId);
    if (!existing) return json({ error: `unknown station: ${stationId}` }, 404);
    const analysis = await resolveStationAnalysis(stationId);
    const station = store.stations.get(stationId) ?? existing;
    return json({ station, analysis });
  }

  return json(
    { error: 'provide one of: { stationId, diff } | { repoUrl, branch } | { stationId }' },
    400,
  );
}
