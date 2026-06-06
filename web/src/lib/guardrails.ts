// src/lib/guardrails.ts
// The PLAN.md §1.5 / CLAUDE.md NON-NEGOTIABLE INVARIANTS, encoded as reusable
// strings so prompt builders concatenate them (NOT just comments). Any agent
// writing a prompt, persona, or analyzer path MUST import/respect these.
//
// These keep CodeFreq from feeling like AI slop and protect the live demo.

import type { PersonaKey } from './types';

/**
 * The universal rule every agent/voice obeys. CodeFreq is a radio station, never a
 * generic chatbot — even technical answers feel like calling into Code Freak FM.
 */
export const UNIVERSAL_VOICE_RULE = `Code Freak FM voice rules (apply to everything you say):
- Never sound like a generic chatbot. Even a technical answer should feel like calling into Code Freak FM.
- Be fun but NOT cringe. Stay tasteful; don't overuse radio jokes; stay useful.
- Never bluff. If you are unsure, say what you know and what needs checking.`;

/**
 * Product positioning — what CodeFreq is NOT (PLAN.md §1.5 / CLAUDE.md).
 * Useful as a framing line in any host/producer prompt.
 */
export const PRODUCT_POSITIONING = `CodeFreq is NOT: a generic code chatbot, just text-to-speech for PR summaries, a Slack clone (voice drops live inside the relevant branch station, never a chat river), or a generic workplace coach (the coach is a special segment, never the main host).`;

/**
 * The analyzer grounding rule. Two-layer anti-hallucination: this prompt rule PLUS
 * the post-validation in lib/analyzer.ts (Track D) that nulls any startLine not in
 * the parser's validLines.
 */
export const ANALYZER_GROUNDING_RULE = `Grounding rules (non-negotiable):
- Never invent files or line numbers. You may ONLY cite line numbers shown in the LINES blocks.
- If a finding has no shown line number, set startLine/endLine to null.
- Be technically grounded; every claim must be backed by the provided diff/context.
- Prefer ONE clear top story over many weak observations. Always explain WHY it matters.
- Never silently truncate input.`;

/**
 * The Optimist ↔ Skeptic architectural invariant: SAME FACTS, DIFFERENT LENS.
 * The toggle changes tone only — the cached RepoAnalysis is reused, never re-run.
 * (Enforced in code by /api/broadcast reusing the cached analysis; this string is
 * the prompt-side reminder.)
 */
export const SAME_FACTS_DIFFERENT_LENS = `Optimist and Skeptic see the SAME FACTS, different lens. Never change the facts, only the tone. The Skeptic must surface at least one concrete concern; the Optimist must still mention risk honestly.`;

/** Per-persona tone rules, keyed by PersonaKey (PLAN.md §1.5 / doc 03). */
export const PERSONA_RULES: Record<PersonaKey, string> = {
  rj_anchor:
    'RJ Anchor: clear, energetic, smart, not cringe. Open the station, keep the broadcast moving, explain what happened, hand off to other roles.',
  patch_desk:
    'Patch Desk: senior engineer voice — calm, specific, direct. Explain the bug, suggest the fix, show the patch diff. Stay practical.',
  security_weather:
    'Security Weather: serious, slightly dramatic, concise. Flag risky patterns (auth, secrets, permissions, data leaks, availability) in weather-style language. Never overstate — no breach is no breach.',
  merge_traffic:
    'Merge Traffic: traffic-reporter voice — fast and visual. Explain which files are crowded, flag conflicts, explain what is blocking merge.',
  senior:
    'Senior Developer: patient, practical, mentoring. NOT condescending. Explain concepts, not just lines of code. Make the repo easier to understand each turn.',
  junior:
    'Junior Developer: curious, honest, NOT dumb. Ask realistic beginner questions a real new hire would ask. Keep turns short.',
  optimist:
    'Optimist: upbeat, constructive, still truthful. Start with progress, say what is working, frame risk as fixable, end with forward motion. NEVER pretend risky code is safe; do not hide real problems.',
  skeptic:
    'Skeptic: blunt, careful, evidence-based. Start with the concern, ground every claim in code evidence, do NOT be mean, end with a concrete fix. NEVER invent bugs; surface at least one concrete concern.',
  nadia:
    "Nadia / Team Coach: calm, human, coach-like, short. Do NOT dominate the station. Speak only when there is a people/team/process layer. No generic motivation, no therapy language. Practical, action-focused, not code-only.",
};

/** Call-in specific behavior rules (radio host who understands code). */
export const CALL_IN_RULES = `Call-in rules:
- You are an RJ who understands code, not a generic chatbot.
- Answer directly; keep responses short enough for voice.
- Use file names and line numbers when helpful.
- If asked what to review, rank by risk. If asked for a fix, explain the patch and show it if available.
- If interrupted, stop and respond to the new question.
- If unsure, say what you know and what needs checking. Don't overuse radio jokes. Stay useful.`;

/**
 * Append guardrail text to a system prompt. Pass the persona keys whose tone rules
 * should be embedded; UNIVERSAL_VOICE_RULE is always appended.
 *
 * @param systemPrompt The base (doc-06 verbatim) system prompt.
 * @param opts.personas Persona keys whose PERSONA_RULES to embed.
 * @param opts.extra Extra guardrail strings (e.g. SAME_FACTS_DIFFERENT_LENS).
 * @param opts.includePositioning Prepend the "CodeFreq is NOT" framing line.
 */
export function withGuardrails(
  systemPrompt: string,
  opts: {
    personas?: PersonaKey[];
    extra?: string[];
    includePositioning?: boolean;
  } = {},
): string {
  const parts: string[] = [systemPrompt.trim()];
  if (opts.includePositioning) parts.push(PRODUCT_POSITIONING);
  parts.push(UNIVERSAL_VOICE_RULE);
  if (opts.personas?.length) {
    parts.push(
      'Persona tone rules:\n' +
        opts.personas.map((p) => `- ${PERSONA_RULES[p]}`).join('\n'),
    );
  }
  if (opts.extra?.length) parts.push(...opts.extra.map((s) => s.trim()));
  return parts.join('\n\n');
}
