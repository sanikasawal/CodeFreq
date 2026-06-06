// src/lib/manifest.ts
// SHARED MANIFEST CONTRACT + LOADER. PLAN.md §11. OWNED BY TRACK B.
// The pre-generated audio manifest is the static-floor / fallback safety net: a
// fresh clone with no API key still demos. Track B (scripts/pregen.ts) WRITES
// public/audio/manifest.json in this shape; Track C reads it; brain routes fall
// back to it on live-call timeout/error (Promise.race([live(), timeout(6000)])).

import type {
  BroadcastSegment,
  CodeReference,
  SeniorJuniorResult,
} from './types';
// Static import of the committed manifest. resolveJsonModule is on, the file is
// committed (pregen overwrites it), and `@/*` maps to src/* only — so we reach it
// relatively like demoData.ts does. Works in Next bundling AND tsx.
import manifestJson from '../../public/audio/manifest.json';

/** One manifest entry, keyed by `${stationId}__${type}__${mode}` (PLAN.md §11). */
export type ManifestEntry = {
  /** Public URL of the pre-generated MP3, e.g. '/audio/dev-1023__golive__default.mp3'. */
  url?: string;
  /** Full spoken transcript for this entry. */
  transcript?: string;
  /** Per-segment data (for broadcast: speaker/text/highlight/audioUrl). */
  segments?: BroadcastSegment[];
  /** Code highlights surfaced during playback. */
  highlights?: CodeReference[];
  /** Senior-Junior turns (for the onboarding entry). */
  turns?: SeniorJuniorResult['turns'];
  /** Review checklist (for the onboarding entry). */
  reviewChecklist?: string[];
};

/** The committed manifest: key -> entry. */
export type AudioManifest = Record<string, ManifestEntry>;

/**
 * Stable manifest key. Mirrors store.audioCacheKey but for the static manifest.
 * Examples: 'dev-1023__golive__default', 'dev-1023__golive__skeptic',
 * 'dev-1023__senior_junior__default', 'dev-1023__nadia__default',
 * 'dev-1023__human_drop__default'.
 */
export function manifestKey(
  stationId: string,
  type: string,
  mode: string,
): string {
  return `${stationId}__${type}__${mode}`;
}

// The bundled manifest as the authoritative in-process copy. A runtime setter
// lets a freshly-pregenerated manifest be swapped in without a rebuild (e.g. a
// dev process re-reading the file), but the static import is the safe floor.
let MANIFEST: AudioManifest = (manifestJson as AudioManifest) ?? {};

/** Replace the in-process manifest (e.g. after re-reading the file at runtime). */
export function setManifest(next: AudioManifest): void {
  MANIFEST = next ?? {};
}

/** The full in-process manifest (key -> entry). */
export function getManifest(): AudioManifest {
  return MANIFEST;
}

/**
 * Load and look up a manifest entry by key (PLAN.md §11) — the static-floor
 * fallback. Returns undefined when the key is absent (e.g. before pregen runs,
 * when the manifest is still the `{}` placeholder), so callers can degrade
 * gracefully rather than crash.
 */
export function getManifestEntry(key: string): ManifestEntry | undefined {
  return MANIFEST[key];
}

/** Convenience: look up by (stationId, type, mode) without building the key. */
export function lookupManifest(
  stationId: string,
  type: string,
  mode: string,
): ManifestEntry | undefined {
  return getManifestEntry(manifestKey(stationId, type, mode));
}
