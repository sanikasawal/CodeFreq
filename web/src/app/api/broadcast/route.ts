// src/app/api/broadcast/route.ts
// OWNED BY TRACK B (Voice-in-routes). PLAN.md §5 / §7 / §11.
//
// Request:  { stationId, mode: StationMode, segmentType? }
// Response: { script: BroadcastSegment[], highlights: CodeReference[] }
//           — each segment now carries audioUrl (TTS) where a voice resolved.
//
// CRITICAL (PLAN.md §5 / guardrails same-facts-different-lens): this MUST reuse the
// cached RepoAnalysis — it does NOT re-analyze on a mode flip. Only the broadcast
// script prompt re-runs with the mode fragment. The demo flips default->skeptic and
// must be instant.
//
// PIPELINE (this file):
//   1. generate segments via lib/scriptgen (cached analysis, mode fragment only)
//   2. synthesize each segment -> public/audio/generated/<key>__<idx>.mp3 (flash)
//   3. set segment.audioUrl; cache the script via store.audioCache
//   The whole live path is raced against an 8s timeout (PLAN.md §5). On any
//   failure/timeout we serve the pre-generated manifest segments (the static
//   floor); if even that is missing the client's demoData fallback takes over.

import type { BroadcastSegment, CodeReference, StationMode } from '@/lib/types';
import { assertClaudeAuth } from '@/lib/assertAuth';
import { store, audioCacheKey, type CachedBroadcast } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import { resolveStationAnalysis } from '@/lib/stationAnalysis';
import { generateBroadcastScript } from '@/lib/scriptgen';
import { synthesizeAndPersistSegments } from '@/lib/tts';
import { lookupManifest } from '@/lib/manifest';

export const dynamic = 'force-dynamic';
// crypto / fs writes need the node runtime, not edge.
export const runtime = 'nodejs';

/**
 * Per-call live budget (script gen + per-segment TTS). Default 8s sits just above
 * the 6s script-only race so a fast live gen still gets TTS'd; on timeout we serve
 * the pre-generated manifest audio. An operator chasing genuinely-LIVE broadcasts
 * can raise CODEFREQ_BRAIN_TIMEOUT_MS (the script race) — we add TTS headroom on top
 * so the route budget never cuts the live path off before scriptgen would.
 */
const LIVE_BUDGET_MS = (() => {
  const n = Number(process.env.CODEFREQ_BRAIN_TIMEOUT_MS);
  const base = Number.isFinite(n) && n >= 1000 && n <= 60000 ? n : 6000;
  return base + 6000; // headroom for per-segment TTS synthesis + persistence
})();

type BroadcastBody = {
  stationId?: string;
  mode?: StationMode;
  segmentType?: string;
  /** Optional per-request demo posture override ('best' | 'safe' | 'emergency'). */
  demo?: string;
};

type DemoLevel = 'best' | 'safe' | 'emergency';

/**
 * Effective demo posture (PLAN.md §11 / lib/demoMode.ts). Body override wins, else
 * NEXT_PUBLIC_DEMO_LEVEL, else 'safe'. Drives the fallback ladder:
 *   best      -> live first (freshest), manifest only if live fails
 *   safe      -> static floor first (instant), live only when no pre-gen exists
 *   emergency -> static floor ONLY, never go live (panic button)
 */
function resolveLevel(bodyDemo?: string): DemoLevel {
  const v = bodyDemo ?? process.env.NEXT_PUBLIC_DEMO_LEVEL;
  return v === 'best' || v === 'emergency' ? v : 'safe';
}

function timeout(ms: number, label: string): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
  );
}

function highlightsOf(script: BroadcastSegment[]): CodeReference[] {
  return script
    .map((s) => s.highlight)
    .filter((h): h is CodeReference => h != null);
}

/** Serve a pre-generated manifest entry (the static floor) and warm the cache. */
function serveManifest(
  stationId: string,
  mode: StationMode,
  key: string,
): CachedBroadcast | undefined {
  const entry = lookupManifest(stationId, 'golive', mode);
  if (!entry?.segments?.length) return undefined;
  const result: CachedBroadcast = {
    script: entry.segments,
    highlights: entry.highlights ?? highlightsOf(entry.segments),
  };
  store.broadcastCache.set(key, result);
  return result;
}

export async function POST(req: Request) {
  let body: BroadcastBody;
  try {
    body = (await req.json()) as BroadcastBody;
  } catch {
    return Response.json(
      { error: 'invalid JSON body' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const stationId = body.stationId;
  const mode: StationMode = body.mode ?? 'default';
  if (!stationId) {
    return Response.json(
      { error: 'stationId is required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  seedStore();
  const station = store.stations.get(stationId);
  if (!station) {
    return Response.json(
      { error: `unknown station: ${stationId}` },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const key = audioCacheKey(stationId, 'golive', mode);
  const level = resolveLevel(body.demo);
  const allowLive = level !== 'emergency';
  const staticFirst = level !== 'best';

  const ok = (result: CachedBroadcast) =>
    Response.json(result, { headers: { 'Cache-Control': 'no-store' } });

  // 1) Warm cache — instant repeat / mode re-flip (no analysis, no Claude, no TTS).
  const cached = store.broadcastCache.get(key);
  if (cached) return ok(cached);

  // 2) Static floor first (safe/emergency): pre-generated manifest = instant. Works
  //    even without Claude auth — the whole point of the static floor.
  if (staticFirst) {
    const served = serveManifest(stationId, mode, key);
    if (served) return ok(served);
  }

  // 3) LIVE PATH (best always; safe only when no pre-gen exists; never in emergency).
  //    Analysis is resolved HERE — only when we actually go live — so cache/manifest
  //    serves never pay for it (was previously awaited up-front for every request).
  //    A cached analysis is instant; script gen + PARALLEL TTS race the budget.
  if (allowLive) {
    let authed = true;
    try {
      assertClaudeAuth();
    } catch (err) {
      authed = false;
      console.warn(
        '[CodeFreq][broadcast] Claude auth unavailable; skipping live, using static floor.',
        err instanceof Error ? err.message : err,
      );
    }
    if (authed) {
      try {
        const analysis = await resolveStationAnalysis(stationId); // cached => instant
        const generate = async (): Promise<CachedBroadcast> => {
          const script = await generateBroadcastScript(
            analysis,
            station,
            mode,
            body.segmentType,
          );
          // Per-segment MP3s synthesized in parallel (flash model) for low latency.
          const spoken = await synthesizeAndPersistSegments(key, script);
          return { script: spoken, highlights: highlightsOf(spoken) };
        };
        const result = await Promise.race([
          generate(),
          timeout(LIVE_BUDGET_MS, 'broadcast'),
        ]);
        store.broadcastCache.set(key, result); // self-warm: next call is instant
        const firstUrl = result.script.find((s) => s.audioUrl)?.audioUrl;
        if (firstUrl) store.audioCache.set(key, firstUrl);
        return ok(result);
      } catch (err) {
        console.warn(
          `[CodeFreq][broadcast] live path failed for ${stationId}/${mode}; serving manifest fallback.`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  // 4) Manifest fallback for best-mode live failure (safe/emergency already tried it).
  if (!staticFirst) {
    const served = serveManifest(stationId, mode, key);
    if (served) return ok(served);
  }

  // 5) Nothing available -> 502 so clientApi degrades to demoData.
  return Response.json(
    {
      error: 'broadcast unavailable (live failed, no manifest entry)',
      script: [],
      highlights: [],
    },
    { status: 502, headers: { 'Cache-Control': 'no-store' } },
  );
}
