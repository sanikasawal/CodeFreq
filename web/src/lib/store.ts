// src/lib/store.ts
// In-memory server store (PLAN.md §4). Stashed on `globalThis` so Next.js HMR /
// route bundling doesn't wipe it between requests on a long-lived dev/start process.
//
// Hosting caveat: this resets on serverless cold start. Run the demo on a single
// long-lived `next dev`/`next start` process. Do NOT deploy to per-request
// serverless expecting persistence.

import type {
  Station,
  RepoAnalysis,
  BroadcastItem,
  BroadcastSegment,
  CodeReference,
} from './types';

/** A fully-resolved broadcast result (script + highlights), cached for instant replays. */
export type CachedBroadcast = {
  script: BroadcastSegment[];
  highlights: CodeReference[];
};

/** One file from a parsed unified diff, with the line numbers the analyzer may cite. */
export type ParsedFile = {
  filePath: string;
  additions: number;
  deletions: number;
  /** Every line number that exists in the NEW file (added + context). Grounds citations. */
  validLines: Set<number>;
  lines: { n: number; kind: 'add' | 'context'; text: string }[];
};

/** A cached analysis result keyed per station, with the parsed diff that grounded it. */
export type AnalysisEntry = {
  analysis: RepoAnalysis;
  parsed: ParsedFile[];
  diffHash: string;
  at: string;
};

type CodeFreqStore = {
  stations: Map<string, Station>;
  analyses: Map<string, AnalysisEntry>; // keyed by stationId
  broadcasts: Map<string, BroadcastItem[]>; // keyed by stationId
  diffs: Map<string, string>; // keyed by stationId
  audioCache: Map<string, string>; // key=`${stationId}__${type}__${mode}` -> audioUrl
  // Full broadcast results (script + highlights) keyed `${stationId}__${type}__${mode}`.
  // Self-warming: a live gen caches here so the SAME station/mode (and mode re-flips)
  // are instant on repeat without re-running Claude + TTS. In-memory only (see caveat).
  broadcastCache: Map<string, CachedBroadcast>;
};

const g = globalThis as unknown as { __codefreq?: CodeFreqStore };

export const store: CodeFreqStore =
  g.__codefreq ??
  (g.__codefreq = {
    stations: new Map<string, Station>(),
    analyses: new Map<string, AnalysisEntry>(),
    broadcasts: new Map<string, BroadcastItem[]>(),
    diffs: new Map<string, string>(),
    audioCache: new Map<string, string>(),
    broadcastCache: new Map<string, CachedBroadcast>(),
  });

// HMR / long-running resilience: when the `??` above returns a store created by an
// EARLIER version of this module (before a field existed), that field is missing on
// the persisted object. Backfill newly-added maps so routes never hit `undefined.get`.
store.broadcastCache ??= new Map<string, CachedBroadcast>();

/** Stable cache key for generated audio (PLAN.md §5: `stationId__type__mode`). */
export function audioCacheKey(
  stationId: string,
  type: string,
  mode: string,
): string {
  return `${stationId}__${type}__${mode}`;
}
