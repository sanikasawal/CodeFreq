// src/lib/uiPersonas.ts
// CLIENT-SAFE persona display map. NO env / node APIs — safe in client components.
//
// In the minimal TWO-COLOR theme every persona shares the single red accent
// (#E03F4F); personas are differentiated by LABEL + emoji, not by hue.
//
// CONTRACT: `label` values MUST match personas.ts labels EXACTLY (they double as
// the `speaker` string emitted by the doc-06 prompts and looked up by the TTS layer):
//   'RJ Anchor', 'Patch Desk', 'Security Weather', 'Merge Traffic',
//   'Senior Developer', 'Junior Developer', 'Optimist', 'Skeptic', 'Nadia'.

import type { PersonaKey } from "./types";

export type PersonaUI = {
  label: string;
  accent: string;
  emoji?: string;
  blurb: string;
};

/** The one accent every persona uses (2-color rule). */
const RED = "#e03f4f";

export const PERSONA_UI: Record<PersonaKey, PersonaUI> = {
  rj_anchor: {
    label: "RJ Anchor",
    accent: RED,
    emoji: "🎙️",
    blurb: "Lead host. Reads the top story for the station.",
  },
  patch_desk: {
    label: "Patch Desk",
    accent: RED,
    emoji: "🔧",
    blurb: "Files the fix. Walks through the suggested patch.",
  },
  security_weather: {
    label: "Security Weather",
    accent: RED,
    emoji: "🌩️",
    blurb: "Forecasts risk fronts across the changed files.",
  },
  merge_traffic: {
    label: "Merge Traffic",
    accent: RED,
    emoji: "🚦",
    blurb: "Calls the PR pile-ups and racing branches.",
  },
  senior: {
    label: "Senior Developer",
    accent: RED,
    emoji: "🧠",
    blurb: "Mentors through the review — explains the why.",
  },
  junior: {
    label: "Junior Developer",
    accent: RED,
    emoji: "🌱",
    blurb: "Asks the realistic beginner questions.",
  },
  optimist: {
    label: "Optimist",
    accent: RED,
    emoji: "☀️",
    blurb: "Same facts, hopeful lens — without hiding problems.",
  },
  skeptic: {
    label: "Skeptic",
    accent: RED,
    emoji: "🧐",
    blurb: "Same facts, sharper lens — grounded in the code.",
  },
  nadia: {
    label: "Nadia",
    accent: RED,
    emoji: "✨",
    blurb: "Team coach. Speaks only on the people/process layer.",
  },
};

/** Stable ordered list (matches personas.ts PERSONA_LIST order). */
export const PERSONA_UI_LIST: { key: PersonaKey; ui: PersonaUI }[] = (
  Object.keys(PERSONA_UI) as PersonaKey[]
).map((key) => ({ key, ui: PERSONA_UI[key] }));

/** Lowercased label -> PersonaKey, for resolving a segment's `speaker` string. */
const LABEL_TO_KEY: Record<string, PersonaKey> = Object.fromEntries(
  (Object.keys(PERSONA_UI) as PersonaKey[]).map((k) => [
    PERSONA_UI[k].label.toLowerCase(),
    k,
  ]),
);

/**
 * Resolve a prompt-emitted `speaker` string (e.g. 'RJ Anchor') to its PersonaUI.
 * Matches on the exact label first, then falls back to the PersonaKey itself.
 */
export function personaUIForSpeaker(speaker: string): PersonaUI | undefined {
  const norm = speaker.trim().toLowerCase();
  const key = LABEL_TO_KEY[norm] ?? (norm as PersonaKey);
  return PERSONA_UI[key];
}

/** Accent color for a speaker string — always the single red. */
export function personaAccent(speaker: string, fallback = RED): string {
  return personaUIForSpeaker(speaker)?.accent ?? fallback;
}
