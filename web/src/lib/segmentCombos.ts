// src/lib/segmentCombos.ts
// Named persona-combination segments (PLAN.md §9.4 / doc 03). These are CONFIG,
// not separate endpoints: /api/broadcast accepts a `segmentType` to pick the
// persona ordering. `onboarding` routes to /api/senior-junior. Nadia is gated
// (risky PR / optimist-vs-skeptic disagreement), never always-on.

import type { PersonaKey } from './types';

export const SEGMENT_COMBOS: Record<string, PersonaKey[]> = {
  morning_recap: ['rj_anchor', 'optimist', 'merge_traffic'],
  pre_merge_review: ['rj_anchor', 'skeptic', 'patch_desk', 'security_weather'],
  onboarding: ['senior', 'junior'], // routes to /api/senior-junior
  founder_update: ['rj_anchor', 'optimist', 'nadia'],
  incident_replay: ['rj_anchor', 'skeptic', 'patch_desk', 'merge_traffic'],
};

export type SegmentComboKey = keyof typeof SEGMENT_COMBOS;
