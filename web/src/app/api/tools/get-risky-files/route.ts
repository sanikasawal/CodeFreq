// src/app/api/tools/get-risky-files/route.ts
// Live-agent SERVER TOOL (PLAN.md §8.5). Returns the grounded risky files for a
// station so the call-in agent can answer "what's the riskiest file / what should
// I review first" with real file:line citations. Read-only, no Claude needed.
//
// POST { stationId } -> { stationId, riskLevel, riskyFiles: CodeReference[] }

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
  const analysis =
    store.analyses.get(stationId)?.analysis ?? { ...DEMO_ANALYSIS, stationId };

  return Response.json(
    {
      stationId,
      riskLevel: analysis.riskLevel,
      riskyFiles: analysis.riskyFiles,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
