// src/app/api/station/[id]/route.ts
// OWNED BY TRACK D. PLAN.md §5: GET /api/station/[id]
//   -> { station, analysis, broadcasts: BroadcastItem[] }
// Seeds the store from fixtures if empty (static floor). Next.js 16: dynamic route
// params are async — `await ctx.params` (verified against bundled route-handlers doc).

import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import { resolveStationAnalysis } from '@/lib/stationAnalysis';
import type { BroadcastItem, RepoAnalysis, Station } from '@/lib/types';

export const dynamic = 'force-dynamic';

type StationResponse = {
  station: Station;
  analysis: RepoAnalysis | null;
  broadcasts: BroadcastItem[];
};

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  seedStore();

  const { id } = await ctx.params;
  const station = store.stations.get(id);

  if (!station) {
    return Response.json(
      { error: `Station '${id}' not found` },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // Opt-in on-demand analysis: `?analyze=1` resolves the REAL report for a
  // GitHub-backed station (fetch the branch diff -> analyze, cached afterward).
  // The DEFAULT stays fast (cached analysis or null) so the station page's server
  // render isn't blocked ~25s — that page paints instantly with the demo, then its
  // <StationOnAir> client island calls /api/analyze with a "pulling…" state.
  // Callers that need real data up front (e.g. the Today/summary digest) pass
  // ?analyze=1 (or call POST /api/analyze {stationId}).
  const wantAnalyze = new URL(req.url).searchParams.get('analyze') === '1';
  const analysis = wantAnalyze
    ? await resolveStationAnalysis(id)
    : (store.analyses.get(id)?.analysis ?? null);
  const broadcasts = store.broadcasts.get(id) ?? [];

  const body: StationResponse = { station, analysis, broadcasts };
  return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
}
