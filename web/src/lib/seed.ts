// src/lib/seed.ts
// OWNED BY TRACK D. PLAN.md §4 / §10.3 / §12 Phase 1.
// Seeds the in-memory store so the STATIC FLOOR has real content with NO live call:
//   - store.stations  <- the 4 seed stations (fixtures/stations.json via demoData)
//   - store.diffs      <- the checkout.ts bug diff for the dev + checkout stations
//   - store.analyses   <- the hardcoded RepoAnalysis (fixtures/expectedAnalysis.json),
//                         pre-grounded against the parsed diff so citations are valid.
//
// Idempotent: safe to call from every data route; only seeds the first time the
// store is empty.

import { store, type AnalysisEntry } from './store';
import { parseUnifiedDiff } from './diff';
import { groundCitations } from './analyzer';
import { DEMO_STATIONS, DEMO_ANALYSIS, DEMO_DIFF } from './demoData';
import type { RepoAnalysis } from './types';

/** Simple synchronous content hash so cache keys are stable without crypto async. */
function hashDiff(diff: string): string {
  let h = 0;
  for (let i = 0; i < diff.length; i++) {
    h = (Math.imul(31, h) + diff.charCodeAt(i)) | 0;
  }
  return `diff_${(h >>> 0).toString(16)}`;
}

/** Stations that share the checkout.ts demo diff + analysis (dev iterates the billing path). */
const DIFF_STATION_IDS = ['dev-1023', 'checkout-1037'];

/**
 * Populate the store from committed fixtures. Idempotent — re-running is a no-op
 * once stations exist. The analysis is grounded against the parsed diff so any
 * line number not present in validLines is nulled (matches the live path).
 */
export function seedStore(): void {
  if (store.stations.size > 0) return;

  // 1) Stations.
  for (const station of DEMO_STATIONS) {
    store.stations.set(station.id, station);
  }

  // 2) Diffs + analyses for the stations that carry the demo bug.
  const parsed = parseUnifiedDiff(DEMO_DIFF);
  const diffHash = hashDiff(DEMO_DIFF);
  const at = new Date().toISOString();

  for (const stationId of DIFF_STATION_IDS) {
    if (!store.stations.has(stationId)) continue;

    store.diffs.set(stationId, DEMO_DIFF);

    const analysis: RepoAnalysis = groundCitations(
      { ...DEMO_ANALYSIS, stationId },
      parsed,
    );

    const entry: AnalysisEntry = { analysis, parsed, diffHash, at };
    store.analyses.set(stationId, entry);
  }
}

/** Force-clear and re-seed (test/dev helper; not used on the demo path). */
export function reseedStore(): void {
  store.stations.clear();
  store.analyses.clear();
  store.diffs.clear();
  store.broadcasts.clear();
  store.audioCache.clear();
  seedStore();
}
