// src/app/api/tools/get-suggested-patch/route.ts
// Live-agent SERVER TOOL (PLAN.md §8.5). Returns the suggested patch for a station
// so the call-in agent can "show the fix" during a call. Prefers the grounded
// cached analysis.suggestedPatch (instant); only invokes the model if none exists,
// and degrades to the demo patch on failure (generatePatch handles this).
//
// POST { stationId, filePath? } -> { stationId, diff, explanation }

import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import { DEMO_ANALYSIS } from '@/lib/demoData';
import { generatePatch } from '@/lib/scriptgen';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  let body: { stationId?: string; filePath?: string };
  try {
    body = (await req.json()) as { stationId?: string; filePath?: string };
  } catch {
    return Response.json(
      { error: 'invalid JSON body' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const { stationId, filePath } = body;
  if (!stationId) {
    return Response.json(
      { error: 'stationId is required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  seedStore();
  const analysis =
    store.analyses.get(stationId)?.analysis ?? { ...DEMO_ANALYSIS, stationId };

  // generatePatch prefers the cached grounded patch and degrades to the demo
  // null-guard diff on any live failure, so this always returns a usable fix.
  const { diff, explanation } = await generatePatch(analysis, filePath);

  return Response.json(
    { stationId, diff, explanation },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
