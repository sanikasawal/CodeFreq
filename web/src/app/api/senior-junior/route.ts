// src/app/api/senior-junior/route.ts
// OWNED BY TRACK B (Voice-in-routes). PLAN.md §5 / §7.4 / §11.
//
// Request:  { stationId }
// Response: SeniorJuniorResult  — turns now carry per-turn audioUrl (TTS).
//
// PIPELINE: generate the 5-turn dialogue (lib/scriptgen) -> synthesize each turn
// per-persona-voice -> public/audio/generated/<key>__<idx>.mp3 (flash) -> set
// turn.audioUrl. The whole live path is raced against an 8s timeout; on failure
// we serve the pre-generated manifest 'senior_junior' entry (the static floor).

import { assertClaudeAuth } from '@/lib/assertAuth';
import { store, audioCacheKey } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import { resolveStationAnalysis } from '@/lib/stationAnalysis';
import { generateSeniorJunior } from '@/lib/scriptgen';
import { synthesizeAndPersistTurns } from '@/lib/tts';
import { lookupManifest } from '@/lib/manifest';
import type { SeniorJuniorResult } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Default 8s; an operator can raise CODEFREQ_BRAIN_TIMEOUT_MS for genuinely-live
// dialogue (we add TTS headroom so the route never cuts the live path off early).
const LIVE_BUDGET_MS = (() => {
  const n = Number(process.env.CODEFREQ_BRAIN_TIMEOUT_MS);
  const base = Number.isFinite(n) && n >= 1000 && n <= 60000 ? n : 6000;
  return base + 6000;
})();

function timeout(ms: number, label: string): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
  );
}

export async function POST(req: Request) {
  try {
    assertClaudeAuth();
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'auth failed' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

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
  const analysis = await resolveStationAnalysis(stationId);

  const key = audioCacheKey(stationId, 'senior_junior', 'default');

  const live = async (): Promise<SeniorJuniorResult> => {
    const result = await generateSeniorJunior(analysis);
    const turns = await synthesizeAndPersistTurns(key, result.turns);
    return { ...result, turns };
  };

  try {
    const result = await Promise.race([live(), timeout(LIVE_BUDGET_MS, 'senior-junior')]);
    const firstUrl = result.turns.find((t) => t.audioUrl)?.audioUrl;
    if (firstUrl) store.audioCache.set(key, firstUrl);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.warn(
      `[CodeFreq][senior-junior] live path failed for ${stationId}; serving manifest fallback.`,
      err instanceof Error ? err.message : err,
    );
  }

  const entry = lookupManifest(stationId, 'senior_junior', 'default');
  if (entry?.turns?.length) {
    return Response.json(
      {
        turns: entry.turns,
        reviewChecklist: entry.reviewChecklist ?? [],
      } satisfies SeniorJuniorResult,
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return Response.json(
    { error: 'senior-junior unavailable (live failed, no manifest entry)' },
    { status: 502, headers: { 'Cache-Control': 'no-store' } },
  );
}
