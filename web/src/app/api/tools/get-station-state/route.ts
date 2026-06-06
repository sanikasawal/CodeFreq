// src/app/api/tools/get-station-state/route.ts
// Live-agent SERVER TOOL (PLAN.md §8.5). The ElevenLabs call-in agent can call
// this mid-conversation (registered as a webhook tool) to fetch fresh station
// context. Also callable directly by our own client. Read-only, no Claude needed.
//
// POST { stationId } -> { stationId, branchName, displayName, frequency,
//                         riskLevel, topStory, recentChanges, reviewPriority }

import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import { DEMO_ANALYSIS } from '@/lib/demoData';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  let stationId: string | undefined;
  try {
    ({ stationId } = (await req.json()) as { stationId?: string });
  } catch {
    return Response.json(
      { error: 'invalid JSON body' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (!stationId) {
    return Response.json(
      { error: 'stationId is required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  seedStore();
  const station = store.stations.get(stationId);
  const analysis =
    store.analyses.get(stationId)?.analysis ?? { ...DEMO_ANALYSIS, stationId };

  return Response.json(
    {
      stationId,
      branchName: station?.branchName ?? null,
      displayName: station?.displayName ?? null,
      frequency: station?.frequency ?? null,
      riskLevel: analysis.riskLevel,
      topStory: analysis.topStory,
      recentChanges: analysis.recentChanges,
      reviewPriority: analysis.reviewPriority,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
