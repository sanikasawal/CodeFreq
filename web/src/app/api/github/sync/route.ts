// src/app/api/github/sync/route.ts
// OWNED BY TRACK: GitHub real-time. research/08_integrations.md §1.4.
//
// POLLING endpoint (the DEMO-SAFE default — no public URL needed). The client
// hook hits this on an interval; you can also `curl` it once before the demo to
// populate real branch-stations + PR broadcasts, then stop polling ("freeze").
//
// POST { repoUrl }
//   -> upsert branches as Stations
//   -> for each open PR: fetch diff -> parseUnifiedDiff -> analyzeRepo
//      -> cache analysis + create a "BREAKING: PR #N" BroadcastItem on its station
//   -> { stations, prs, broadcasts, openPRCount }
//
// GRACEFUL: if GITHUB_TOKEN is missing OR the repo is unreachable, returns a clear
// { error } with a non-2xx status and NEVER throws. The UI keeps running off the
// seeded fixtures regardless (clientApi + the hook swallow non-ok responses).

import { randomUUID } from 'node:crypto';
import {
  parseRepoUrl,
  fetchAndUpsertBranches,
  fetchOpenPRs,
  fetchPRDiff,
  hasGitHubToken,
} from '@/lib/github';
import { parseUnifiedDiff } from '@/lib/diff';
import { analyzeRepo } from '@/lib/analyzer';
import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import type { BroadcastItem, Station } from '@/lib/types';

export const dynamic = 'force-dynamic';

// Demo-safe bound: how many NEW PRs we deep-analyze (diff -> brain) per sync.
// Each analysis can take several seconds, so analyzing every open PR on a large
// repo would hang the Connect-button request. The full open-PR COUNT is still
// reported; we just cap the expensive per-PR broadcast generation per call.
const MAX_PR_ANALYSES_PER_SYNC = 3;

type SyncBody = { repoUrl?: string };

export type GitHubSyncResponse = {
  stations: { id: string; branchName: string; frequency: string }[];
  prs: { number: number; title: string; headRef: string; stationId: string | null }[];
  broadcasts: { number: number; stationId: string; broadcastId: string }[];
  openPRCount: number;
};

export async function POST(req: Request) {
  // 1) Token gate — degrade clearly, never throw.
  if (!hasGitHubToken()) {
    return Response.json(
      { error: 'GITHUB_TOKEN not configured' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // 2) Body.
  let body: SyncBody;
  try {
    body = (await req.json()) as SyncBody;
  } catch {
    return Response.json(
      { error: 'invalid JSON body' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const repoUrl = body.repoUrl?.trim();
  if (!repoUrl) {
    return Response.json(
      { error: 'repoUrl required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // 3) Parse + fetch. Any GitHub/network failure -> clear error, store untouched.
  let owner: string;
  let repo: string;
  try {
    ({ owner, repo } = parseRepoUrl(repoUrl));
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'unparseable repoUrl' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // Keep the seeded fixtures present so the demo floor survives even after a sync.
  seedStore();

  let stations: Station[];
  let openPRs: Awaited<ReturnType<typeof fetchOpenPRs>>;
  try {
    stations = await fetchAndUpsertBranches(owner, repo);
    openPRs = await fetchOpenPRs(owner, repo);
  } catch (e) {
    console.error('[github/sync] fetch failed:', e);
    return Response.json(
      {
        error: `GitHub fetch failed for ${owner}/${repo}: ${
          e instanceof Error ? e.message : 'unknown error'
        }`,
      },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // 4) For each open PR -> diff -> analyze -> breaking-news broadcast (unchanged
  //    analyzer path). Each PR is isolated: one failure can't sink the rest.
  const broadcasts: GitHubSyncResponse['broadcasts'] = [];
  const prSummaries: GitHubSyncResponse['prs'] = [];
  let analyzed = 0;

  for (const pr of openPRs) {
    const stationId = stations.find((s) => s.branchName === pr.headRef)?.id ?? null;
    prSummaries.push({
      number: pr.number,
      title: pr.title,
      headRef: pr.headRef,
      stationId,
    });
    if (!stationId) continue;

    // Dedup: skip if we already analyzed this exact PR (diffHash convention 'pr-<n>').
    if (store.analyses.get(stationId)?.diffHash === `pr-${pr.number}`) continue;

    // Bound the expensive per-PR work so a busy repo can't hang the sync request.
    // (Metadata + open-PR count above are unaffected; later syncs pick up the rest.)
    if (analyzed >= MAX_PR_ANALYSES_PER_SYNC) continue;
    analyzed += 1;

    try {
      const diff = await fetchPRDiff(owner, repo, pr.number);
      if (!diff || !diff.trim()) continue;

      const parsed = parseUnifiedDiff(diff);
      const analysis = await analyzeRepo({
        stationId,
        branch: pr.headRef,
        parsed,
      });

      const at = new Date().toISOString();
      store.diffs.set(stationId, diff);
      store.analyses.set(stationId, {
        analysis,
        parsed,
        diffHash: `pr-${pr.number}`,
        at,
      });

      // Reflect the PR's risk on the station card.
      const st = store.stations.get(stationId);
      if (st) {
        store.stations.set(stationId, {
          ...st,
          riskLevel: analysis.riskLevel,
          lastBroadcastAt: at,
        });
      }

      const item: BroadcastItem = {
        id: randomUUID(),
        stationId,
        type: 'ai_broadcast',
        title: `BREAKING: PR #${pr.number} — ${pr.title}`,
        transcript: analysis.topStory,
        createdBy: 'ai',
        createdAt: at,
        relatedFiles: analysis.riskyFiles,
      };
      store.broadcasts.set(stationId, [
        item,
        ...(store.broadcasts.get(stationId) ?? []),
      ]);

      broadcasts.push({ number: pr.number, stationId, broadcastId: item.id });
    } catch (e) {
      console.error(`[github/sync] PR #${pr.number} failed:`, e);
    }
  }

  const res: GitHubSyncResponse = {
    stations: stations.map((s) => ({
      id: s.id,
      branchName: s.branchName,
      frequency: s.frequency,
    })),
    prs: prSummaries,
    broadcasts,
    openPRCount: openPRs.length,
  };
  return Response.json(res, { headers: { 'Cache-Control': 'no-store' } });
}
