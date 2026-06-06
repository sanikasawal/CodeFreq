// src/lib/clientApi.ts
// Typed fetch helpers for the API routes (PLAN.md §5). Every call is wrapped so a
// network/route error falls back to @/lib/demoData — the UI ALWAYS renders, which
// is the demo-protection prime directive (PLAN.md §1.5 / §11).
//
// These import ONLY client-safe modules (@/lib/types, @/lib/demoData). No server-only
// modules (agent/tts/store/etc.) are touched here, so this is safe in client code.

import type {
  Station,
  RepoAnalysis,
  BroadcastItem,
  BroadcastSegment,
  CodeReference,
  StationMode,
  SeniorJuniorResult,
  NadiaResult,
} from "./types";
import {
  DEMO_STATIONS,
  DEMO_ANALYSIS,
  DEMO_STATION_ID,
  DEMO_DIFF,
  DEMO_SUGGESTED_PATCH,
} from "./demoData";
import {
  isDemoMode,
  DEMO_GH_STATIONS,
  demoStationById,
  demoAnalysisFor,
  demoBroadcastFor,
  demoSeniorJuniorFor,
  demoNadiaFor,
} from "./demoScript";

export type StationDetail = {
  station: Station;
  analysis: RepoAnalysis;
  broadcasts: BroadcastItem[];
};

export type BroadcastResult = {
  script: BroadcastSegment[];
  highlights: CodeReference[];
};

export type PatchResult = {
  diff: string;
  explanation: string;
};

/** Internal: POST JSON, parse JSON, throw on non-2xx. */
async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return (await res.json()) as T;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Demo-data fallback builders
// ---------------------------------------------------------------------------

function demoStation(stationId?: string): Station {
  return (
    DEMO_STATIONS.find((s) => s.id === stationId) ??
    DEMO_STATIONS.find((s) => s.id === DEMO_STATION_ID) ??
    DEMO_STATIONS[0]
  );
}

/** A minimal but real-looking broadcast script from the demo analysis. */
function demoBroadcastScript(mode: StationMode): BroadcastResult {
  const a = DEMO_ANALYSIS;
  const ref = a.riskyFiles[0] ?? null;
  const skeptic = mode === "skeptic";
  const script: BroadcastSegment[] = [
    {
      speaker: "RJ Anchor",
      text: a.topStory,
      highlight: ref,
    },
    {
      speaker: skeptic ? "Skeptic" : "Optimist",
      text: skeptic
        ? `Here's my concern: ${ref?.reason ?? a.repoSummary}. I want that path guarded before it ships.`
        : `Good news — the change is scoped and clear. One thing to confirm: ${ref?.reason ?? a.repoSummary}.`,
      highlight: ref,
    },
    {
      speaker: "Patch Desk",
      text: "Patch Desk has a fix queued — a null guard before we read subscriptionId.",
      highlight: ref,
    },
  ];
  return { script, highlights: a.riskyFiles };
}

function demoSeniorJunior(): SeniorJuniorResult {
  const ref = DEMO_ANALYSIS.riskyFiles[0];
  return {
    turns: [
      {
        speaker: "Senior Developer",
        text: "Take a look at checkout.ts — what happens if the user lookup returns null?",
      },
      {
        speaker: "Junior Developer",
        text: "Oh — we'd call stripe.subscriptions.retrieve on undefined. That throws.",
      },
      {
        speaker: "Senior Developer",
        text: "Right. So the fix is a guard before that line. Always treat a DB read as possibly-empty.",
      },
    ],
    reviewChecklist: [
      `Guard ${ref?.filePath ?? "app/api/checkout.ts"} against a null user`,
      "Return a 404 when the subscription is missing",
      "Add a test for the missing-user path",
    ],
  };
}

function demoNadia(): NadiaResult {
  return {
    coachSegment:
      "Two reviewers are circling the same file. A quick sync beats a merge race.",
    teamAction: "Pair on the checkout.ts guard, then land it together.",
    managerUpdate:
      "Checkout has one high-risk null-deref; a fix is scoped and a pairing is suggested.",
  };
}

// ---------------------------------------------------------------------------
// Public API (each falls back to demo data on error)
// ---------------------------------------------------------------------------

export async function getStations(): Promise<Station[]> {
  if (isDemoMode()) return DEMO_GH_STATIONS;
  try {
    return await getJson<Station[]>("/api/stations");
  } catch {
    return DEMO_STATIONS;
  }
}

export async function getStation(id: string): Promise<StationDetail> {
  if (isDemoMode()) {
    return {
      station: demoStationById(id) ?? DEMO_GH_STATIONS[0],
      analysis: demoAnalysisFor(id),
      broadcasts: [],
    };
  }
  try {
    return await getJson<StationDetail>(`/api/station/${id}`);
  } catch {
    return {
      station: demoStation(id),
      analysis: DEMO_ANALYSIS,
      broadcasts: [],
    };
  }
}

export type AnalyzeResult = { station: Station; analysis: RepoAnalysis };

/**
 * Pull the REAL report for a tuned station (BACKEND_ENDPOINTS §3). For a
 * GitHub-backed station this fetches + analyzes the branch's real diff (live
 * Claude, ~up to 25s on first call; cached after). Reused by broadcast / Sr-Jr /
 * Nadia / patch. Falls back to the demo analysis on any error.
 */
export async function analyze(stationId: string): Promise<AnalyzeResult> {
  if (isDemoMode()) {
    return {
      station: demoStationById(stationId) ?? DEMO_GH_STATIONS[0],
      analysis: demoAnalysisFor(stationId),
    };
  }
  try {
    return await postJson<AnalyzeResult>("/api/analyze", { stationId });
  } catch {
    return {
      station: demoStation(stationId),
      analysis: { ...DEMO_ANALYSIS, stationId },
    };
  }
}

/** A human voice drop enriched with its station's display name + frequency. */
export type DropRow = BroadcastItem & { stationName: string; frequency: string };

/**
 * Every human voice drop across ALL stations, newest first. There's no global
 * drops endpoint, so we fan out getStation() per station and filter human_drop
 * (BACKEND_ENDPOINTS — drops persist as human_drop BroadcastItems with emotion +
 * audioUrl). Resilient: returns [] on any error.
 */
export async function getAllDrops(): Promise<DropRow[]> {
  try {
    const stations = await getStations();
    const perStation = await Promise.all(
      stations.map(async (st) => {
        const detail = await getStation(st.id);
        return detail.broadcasts
          .filter((b) => b.type === "human_drop")
          .map((b) => ({
            ...b,
            stationName: st.displayName,
            frequency: st.frequency,
          }));
      }),
    );
    return perStation.flat().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  } catch {
    return [];
  }
}

export async function goLiveBroadcast(
  stationId: string,
  mode: StationMode,
  segmentType?: string,
): Promise<BroadcastResult> {
  if (isDemoMode()) {
    return {
      script: demoBroadcastFor(stationId, mode),
      highlights: demoAnalysisFor(stationId).riskyFiles,
    };
  }
  try {
    return await postJson<BroadcastResult>("/api/broadcast", {
      stationId,
      mode,
      segmentType,
    });
  } catch {
    return demoBroadcastScript(mode);
  }
}

export async function seniorJunior(
  stationId: string,
): Promise<SeniorJuniorResult> {
  if (isDemoMode()) return demoSeniorJuniorFor(stationId);
  try {
    return await postJson<SeniorJuniorResult>("/api/senior-junior", {
      stationId,
    });
  } catch {
    return demoSeniorJunior();
  }
}

/** Nadia coach (BACKEND_ENDPOINTS §6) — may carry a spoken `audioUrl`. */
export async function nadia(
  stationId: string,
): Promise<NadiaResult & { audioUrl?: string }> {
  if (isDemoMode()) return demoNadiaFor(stationId);
  try {
    return await postJson<NadiaResult & { audioUrl?: string }>("/api/nadia", {
      stationId,
    });
  } catch {
    return demoNadia();
  }
}

export async function patch(
  stationId: string,
  filePath?: string,
): Promise<PatchResult> {
  try {
    return await postJson<PatchResult>("/api/patch", { stationId, filePath });
  } catch {
    return {
      diff: DEMO_ANALYSIS.suggestedPatch ?? DEMO_SUGGESTED_PATCH,
      explanation:
        "Guard against a null user before reading subscriptionId; return a 404 when the subscription is missing.",
    };
  }
}

/**
 * POST a multipart voice drop. On error returns a canned drop result so the feed
 * still updates (PLAN.md §11 local-playback fallback). The shape is intentionally
 * loose — the voice-drop route is still being wired (TODO call-in/voice phase).
 */
/** ValenceAI emotion attached to a human voice drop (BACKEND_ENDPOINTS §8). */
export type VoiceDropEmotion = {
  main: string;
  confidence: number;
  all?: Record<string, number>;
};

export type VoiceDropResult = {
  transcript: string;
  bulletin: string;
  ok: boolean;
  /** ValenceAI mood (null if no audio / Valence unavailable). */
  emotion?: VoiceDropEmotion | null;
  /** Server-synthesized RJ bulletin clip. */
  bulletinAudioUrl?: string;
};

export async function postVoiceDrop(form: FormData): Promise<VoiceDropResult> {
  try {
    const res = await fetch("/api/voice-drop", {
      method: "POST",
      body: form,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`/api/voice-drop -> ${res.status}`);
    const data = (await res.json()) as {
      transcript?: string;
      emotion?: VoiceDropEmotion | null;
      summary?: { stationBulletin?: string };
      bulletinAudioUrl?: string;
      broadcastItem?: { emotion?: VoiceDropEmotion | null };
    };
    return {
      transcript: data.transcript ?? "",
      bulletin: data.summary?.stationBulletin ?? "",
      ok: true,
      emotion: data.emotion ?? data.broadcastItem?.emotion ?? null,
      bulletinAudioUrl: data.bulletinAudioUrl,
    };
  } catch {
    return {
      transcript: "Heads up — I'm pushing the checkout guard now.",
      bulletin:
        "Developer drop: a null-guard fix for checkout.ts is on the way to the Dev station.",
      ok: false,
      emotion: null,
    };
  }
}

/** Re-export the canonical demo diff for any client paste/analyze affordance. */
export { DEMO_DIFF, DEMO_STATION_ID };
