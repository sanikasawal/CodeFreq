// src/app/api/nadia/route.ts
// OWNED BY TRACK B (Voice-in-routes). PLAN.md §5 / §7 / §11. Integrations doc §2.
//
// Request:  { stationId }
// Response: NadiaResult & { audioUrl? }  — coachSegment is synthesized in the
//           Nadia voice and returned as audioUrl.
//
// Nadia is a GATED special segment (risky PR / optimist-vs-skeptic disagreement),
// never the main host — the frontend decides when to call this.
//
// VALENCE SEAM (docs/research/08_integrations.md §2): Valence "Nadia" has NO public
// API as of June 2026 (no SDK/webhook/REST). callValenceNadia() returns null unless
// VALENCE_API_KEY is set (it isn't), so we fall through to the Claude-Agent-SDK
// Nadia generator — the documented primary path. This is a one-line swap if/when
// Valence ships a developer API.

import { assertClaudeAuth } from '@/lib/assertAuth';
import { store, audioCacheKey } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import { resolveStationAnalysis } from '@/lib/stationAnalysis';
import { generateNadia } from '@/lib/scriptgen';
import { synthesizeAndPersistLine, synthesizeExpressiveLine } from '@/lib/tts';
import { lookupManifest } from '@/lib/manifest';
import type { NadiaResult, RepoAnalysis } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Default 8s; an operator can raise CODEFREQ_BRAIN_TIMEOUT_MS for genuinely-live
// coaching (we add TTS headroom so the route never cuts the live path off early).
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

// Valence has NO public API as of June 2026 (see docs/research/08_integrations.md §2).
// Returns null unless VALENCE_API_KEY is set, so today it always falls through to
// the Claude-Agent-SDK Nadia generator. This is the documented future swap point.
async function callValenceNadia(
  _analysis: RepoAnalysis,
): Promise<NadiaResult | null> {
  if (!process.env.VALENCE_API_KEY) return null; // today: always null -> fall through
  // TODO: implement when Valence ships a developer API:
  //   POST https://api.valence.co/v1/coach/session  (Bearer VALENCE_API_KEY)
  //   -> { coachSegment, teamAction, managerUpdate }
  return null;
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

  const key = audioCacheKey(stationId, 'nadia', 'default');

  // ValenceAI loop: pick up the most recent human voice-drop emotion on this
  // station so Nadia's coaching responds to how the team actually sounds.
  const latestEmotion =
    (store.broadcasts.get(stationId) ?? []).find(
      (b) => b.type === 'human_drop' && b.emotion,
    )?.emotion ?? null;

  const live = async (): Promise<NadiaResult & { audioUrl?: string }> => {
    // Valence-coach seam (no public coach API) -> Claude Nadia, emotion-aware.
    const result =
      (await callValenceNadia(analysis)) ??
      (await generateNadia(analysis, latestEmotion));
    // When the team sounded a certain way, speak the coaching expressively (v3
    // honors the inline tags); otherwise the fast flash line.
    const audioUrl = latestEmotion
      ? await synthesizeExpressiveLine(key, result.coachSegment, 'Nadia')
      : await synthesizeAndPersistLine(key, result.coachSegment, 'Nadia');
    return { ...result, audioUrl };
  };

  try {
    const result = await Promise.race([live(), timeout(LIVE_BUDGET_MS, 'nadia')]);
    if (result.audioUrl) store.audioCache.set(key, result.audioUrl);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.warn(
      `[CodeFreq][nadia] live path failed for ${stationId}; serving manifest fallback.`,
      err instanceof Error ? err.message : err,
    );
  }

  // Fallback: pre-generated manifest 'nadia' entry. The entry stores the coach
  // line as a single-segment broadcast; reconstruct a NadiaResult from it.
  const entry = lookupManifest(stationId, 'nadia', 'default');
  if (entry?.segments?.length) {
    const coachSegment = entry.segments[0].text;
    return Response.json(
      {
        coachSegment,
        teamAction: '',
        managerUpdate: '',
        audioUrl: entry.url ?? entry.segments[0].audioUrl,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return Response.json(
    { error: 'nadia unavailable (live failed, no manifest entry)' },
    { status: 502, headers: { 'Cache-Control': 'no-store' } },
  );
}
