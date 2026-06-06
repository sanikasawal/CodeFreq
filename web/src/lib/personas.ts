// src/lib/personas.ts
// The 9 personas -> { voiceEnvVar, label, voiceSettings } map (PLAN.md §7.2).
//
// CONTRACT: `label` MUST exactly match the `speaker` string the doc-06 prompts emit
// (e.g. 'RJ Anchor', 'Senior Developer', 'Patch Desk'). The TTS layer (Track B)
// normalizes a segment's `speaker` (lowercase, trimmed) and looks up the voiceId
// via the env var. If labels drift from the prompt output, the lookup misses.

import type { PersonaKey } from './types';

/** ElevenLabs voice_settings shape passed to the TTS SDK (Track B maps it). */
export type VoiceSettings = {
  /** 0..1 — higher = more consistent, lower = more expressive. */
  stability: number;
  /** 0..1 — voice clone similarity. */
  similarityBoost: number;
  /** 0..1 — style exaggeration. style > 0 adds latency: keep 0 on any LIVE path. */
  style: number;
};

export type Persona = {
  key: PersonaKey;
  /** Spoken speaker string emitted by prompts. MUST match prompt output verbatim. */
  label: string;
  /** Env var holding the ElevenLabs voiceId for this persona (PLAN.md §14). */
  voiceEnvVar: string;
  voiceSettings: VoiceSettings;
};

export const PERSONAS: Record<PersonaKey, Persona> = {
  rj_anchor: {
    key: 'rj_anchor',
    label: 'RJ Anchor',
    voiceEnvVar: 'VOICE_RJ_ANCHOR',
    voiceSettings: { stability: 0.45, similarityBoost: 0.75, style: 0.1 },
  },
  patch_desk: {
    key: 'patch_desk',
    label: 'Patch Desk',
    voiceEnvVar: 'VOICE_PATCH_DESK',
    voiceSettings: { stability: 0.55, similarityBoost: 0.75, style: 0.05 },
  },
  security_weather: {
    key: 'security_weather',
    label: 'Security Weather',
    voiceEnvVar: 'VOICE_SECURITY_WEATHER',
    voiceSettings: { stability: 0.4, similarityBoost: 0.75, style: 0.15 },
  },
  merge_traffic: {
    key: 'merge_traffic',
    label: 'Merge Traffic',
    voiceEnvVar: 'VOICE_MERGE_TRAFFIC',
    voiceSettings: { stability: 0.45, similarityBoost: 0.75, style: 0.1 },
  },
  senior: {
    key: 'senior',
    label: 'Senior Developer',
    voiceEnvVar: 'VOICE_SENIOR',
    voiceSettings: { stability: 0.55, similarityBoost: 0.75, style: 0.05 },
  },
  junior: {
    key: 'junior',
    label: 'Junior Developer',
    voiceEnvVar: 'VOICE_JUNIOR',
    voiceSettings: { stability: 0.4, similarityBoost: 0.7, style: 0.15 },
  },
  optimist: {
    key: 'optimist',
    label: 'Optimist',
    voiceEnvVar: 'VOICE_OPTIMIST',
    voiceSettings: { stability: 0.4, similarityBoost: 0.75, style: 0.15 },
  },
  skeptic: {
    key: 'skeptic',
    label: 'Skeptic',
    voiceEnvVar: 'VOICE_SKEPTIC',
    voiceSettings: { stability: 0.3, similarityBoost: 0.75, style: 0.2 },
  },
  nadia: {
    key: 'nadia',
    label: 'Nadia',
    voiceEnvVar: 'VOICE_NADIA',
    voiceSettings: { stability: 0.7, similarityBoost: 0.8, style: 0.0 },
  },
};

/** All personas as a list (stable order). */
export const PERSONA_LIST: Persona[] = Object.values(PERSONAS);

/** Lowercased label -> persona, for normalizing a prompt-emitted `speaker` string. */
const LABEL_TO_PERSONA: Record<string, Persona> = Object.fromEntries(
  PERSONA_LIST.map((p) => [p.label.toLowerCase(), p]),
);

/**
 * Normalize a prompt-emitted speaker string to a Persona.
 * Matches on lowercased label first; falls back to the PersonaKey itself.
 * Returns undefined for unknown speakers (caller decides the fallback voice).
 */
export function personaForSpeaker(speaker: string): Persona | undefined {
  const norm = speaker.trim().toLowerCase();
  return LABEL_TO_PERSONA[norm] ?? PERSONAS[norm as PersonaKey];
}

/**
 * Resolve a persona's ElevenLabs voiceId from the environment.
 * Server-only (reads process.env). Returns undefined if the env var is unset.
 */
export function voiceIdFor(speaker: string): string | undefined {
  const persona = personaForSpeaker(speaker);
  if (!persona) return undefined;
  return process.env[persona.voiceEnvVar];
}
