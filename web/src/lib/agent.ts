// src/lib/agent.ts
// OWNED BY TRACK A (Backend Brain). PLAN.md §6.2 — the Claude Agent SDK brain.
//
// All text generation in CodeFreq goes through here: repo analysis (structured
// JSON), broadcast scripts, Senior-Junior dialogue, voice-drop summaries, Nadia
// coaching, patch text. Server-side only. Authenticated via the user's Claude MAX
// subscription (CLAUDE_CODE_OAUTH_TOKEN; ANTHROPIC_API_KEY must be unset — see
// assertAuth.ts).
//
// Verified against @anthropic-ai/claude-agent-sdk@0.3.167 node_modules .d.ts:
//   - query({ prompt, options }) returns a Query (async iterable); iterate to
//     completion or the subprocess leaks.
//   - Options fields used (all confirmed present): model, permissionMode
//     ('dontAsk' is a valid PermissionMode), allowedTools, disallowedTools,
//     settingSources (SettingSource = 'user'|'project'|'local'; [] = load none),
//     maxTurns, systemPrompt, effort (EffortLevel = 'low'|'medium'|'high'|'xhigh'
//     |'max'), outputFormat (OutputFormat = { type:'json_schema'; schema:
//     Record<string,unknown> }), env.
//   - Result message: SDKResultSuccess { type:'result', subtype:'success',
//     result:string, structured_output?:unknown }. SDKResultError subtypes include
//     'error_max_structured_output_retries'.
//
// NOTE vs PLAN.md §6.2: PLAN typed settingSources as `[] as never[]` — the actual
// type is SettingSource[]; an empty array satisfies it, so we type it cleanly as
// `SettingSource[]`. Otherwise the BASE factory matches the real API exactly.

import { query, type Options } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

export type AgentEffort = 'low' | 'medium' | 'high';

/**
 * Base query options shared by every brain call. Pure text generation — no
 * file/Bash tools (the analyzer anti-hallucination floor; PLAN.md §10.2),
 * no settings sources loaded (don't read ~/.claude or project CLAUDE.md),
 * single turn (we never want tool-use loops).
 */
const BASE = {
  model: 'claude-opus-4-8',
  permissionMode: 'dontAsk',
  allowedTools: [] as string[],
  disallowedTools: ['Bash', 'Write', 'Edit', 'Read', 'Glob', 'Grep'],
  settingSources: [] as NonNullable<Options['settingSources']>,
  // NOTE (go-live fix): maxTurns:1 is FATAL for outputFormat:'json_schema'. The SDK
  // spends turn 1 emitting the structured-output tool call and needs a follow-up
  // turn to finalize — so with maxTurns:1 every structured generator (analyze /
  // broadcast / senior-junior / nadia / voice-drop) returns subtype
  // 'error_max_turns' and NEVER succeeds (verified live: maxTurns:1 -> error_max_turns
  // in ~9s; maxTurns:4 -> success in ~10s with structured_output populated). We still
  // disallow all tools, so a higher cap can't trigger file/Bash use — it only lets the
  // structured-output round-trip complete. 6 leaves headroom without enabling loops.
  maxTurns: 6,
  env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
} satisfies Options;

/**
 * Run the agent and return plain text (PLAN.md §6.2). Used for broadcast scripts
 * (where we still parse JSON ourselves) and any free-text generation.
 * @throws if the agent returns a non-success result subtype, or no result.
 */
export async function runAgentText(
  systemPrompt: string,
  userPrompt: string,
  effort: AgentEffort = 'medium',
): Promise<string> {
  for await (const m of query({
    prompt: userPrompt,
    options: { ...BASE, systemPrompt, effort },
  })) {
    if (m.type === 'result') {
      if (m.subtype === 'success') return m.result;
      throw new Error(`agent text failed: ${m.subtype}`);
    }
  }
  throw new Error('agent text: no result message');
}

/**
 * Tolerantly parse JSON from the model's text result. `outputFormat:'json_schema'`
 * is advisory in SDK 0.3.167 (the JSON arrives in `m.result`, not hard-decoded),
 * so the model occasionally wraps it in a ```json fence or a short prose preamble.
 * Try the raw string first, then strip code fences, then fall back to the widest
 * `{...}`/`[...]` slice. Throws if nothing parses.
 */
function parseJSONLoose(text: string): unknown {
  const tryParse = (s: string): unknown | undefined => {
    try {
      return JSON.parse(s);
    } catch {
      return undefined;
    }
  };
  const trimmed = text.trim();
  let out = tryParse(trimmed);
  if (out !== undefined) return out;

  // Strip a ```json ... ``` (or bare ``` ... ```) fence if present.
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) {
    out = tryParse(fence[1].trim());
    if (out !== undefined) return out;
  }

  // Widest object/array slice as a last resort.
  const firstObj = trimmed.indexOf('{');
  const firstArr = trimmed.indexOf('[');
  const start =
    firstObj === -1
      ? firstArr
      : firstArr === -1
        ? firstObj
        : Math.min(firstObj, firstArr);
  if (start !== -1) {
    const open = trimmed[start];
    const close = open === '{' ? '}' : ']';
    const end = trimmed.lastIndexOf(close);
    if (end > start) {
      out = tryParse(trimmed.slice(start, end + 1));
      if (out !== undefined) return out;
    }
  }
  throw new Error('agent JSON: result was not valid JSON');
}

/**
 * Run the agent with constrained JSON decoding and parse via the zod schema
 * (PLAN.md §6.2; preferred for /api/analyze and every structured generator).
 *
 * Uses outputFormat:{ type:'json_schema', schema: z.toJSONSchema(schema) } so the
 * model returns guaranteed-valid JSON. Keep line-number fields .nullable() in the
 * schema so missing values don't trigger error_max_structured_output_retries.
 * @throws if the agent returns a non-success subtype, no structured output, or the
 *   output fails schema validation.
 */
export async function runAgentJSON<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const jsonSchema = z.toJSONSchema(schema as z.ZodType) as Record<
    string,
    unknown
  >;
  for await (const m of query({
    prompt: userPrompt,
    options: {
      ...BASE,
      systemPrompt,
      effort: 'high',
      outputFormat: { type: 'json_schema', schema: jsonSchema },
    },
  })) {
    if (m.type === 'result') {
      if (m.subtype !== 'success') {
        throw new Error(`agent JSON failed: ${m.subtype}`);
      }
      // SDK 0.3.167 returns the schema-constrained JSON in `m.result` (text) and
      // leaves `structured_output` undefined for outputFormat:'json_schema'.
      // Prefer structured_output when present (future SDK), else parse m.result.
      let raw: unknown = m.structured_output;
      if (raw == null && typeof m.result === 'string' && m.result.length > 0) {
        raw = parseJSONLoose(m.result);
      }
      if (raw == null) {
        throw new Error('agent JSON: no structured output');
      }
      return schema.parse(raw);
    }
  }
  throw new Error('agent JSON: no result message');
}
