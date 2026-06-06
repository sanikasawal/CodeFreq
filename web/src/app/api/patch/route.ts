// src/app/api/patch/route.ts
// OWNED BY TRACK A (Backend Brain) — THIN BRAIN STUB (no audio). PLAN.md §5.
//
// Request:  { stationId, filePath?, issue? }
// Response: { diff: string, explanation: string }
//
// Prefers the cached analysis.suggestedPatch (the grounded, demo-safe null-guard
// diff) — generatePatch only calls the model when there's no cached patch, and
// degrades to the demo patch on failure. This is what the 1:55 call-in beat's
// `showPatch` clientTool renders, so it must always return SOMETHING.

import { assertClaudeAuth } from '@/lib/assertAuth';
import { seedStore } from '@/lib/seed';
import { resolveStationAnalysis } from '@/lib/stationAnalysis';
import { generatePatch } from '@/lib/scriptgen';

export const dynamic = 'force-dynamic';

type PatchBody = {
  stationId?: string;
  filePath?: string;
  issue?: string;
};

export async function POST(req: Request) {
  try {
    assertClaudeAuth();
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'auth failed' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let body: PatchBody;
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    return Response.json(
      { error: 'invalid JSON body' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (!body.stationId) {
    return Response.json(
      { error: 'stationId is required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  seedStore();
  const analysis = await resolveStationAnalysis(body.stationId);

  // generatePatch already degrades to the demo patch on any live failure.
  const result = await generatePatch(analysis, body.filePath);

  return Response.json(result, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
