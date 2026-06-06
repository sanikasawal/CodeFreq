// src/lib/scriptgen.ts
// OWNED BY TRACK A (Backend Brain). PLAN.md §6 / §9.4 / doc 06.
//
// The non-analysis brain generators. Each uses a doc-06 prompt (via the builders
// in lib/prompts.ts, which already fold in lib/guardrails.ts) + runAgentJSON for
// the structured ones, raced against a 6s timeout with a manifest/fixture fallback
// where the demo requires it (PLAN.md §5 / §11).
//
// IMPORTANT contract notes:
//   - Broadcast highlights are GROUNDED against the cached RepoAnalysis.riskyFiles,
//     never invented by the script prompt (same-facts/different-lens: the toggle
//     changes tone only; lib/prompts.buildBroadcastPrompt only swaps the fragment).
//   - `speaker` strings come straight from the prompt and MUST match personas.ts
//     labels so Track B's voiceIdFor() lookup hits.

import { z } from 'zod';
import type {
  BroadcastSegment,
  CodeReference,
  NadiaResult,
  RepoAnalysis,
  SeniorJuniorResult,
  Station,
  StationMode,
  VoiceDropSummary,
} from './types';
import { runAgentJSON } from './agent';
import {
  buildBroadcastPrompt,
  buildSeniorJuniorPrompt,
  buildNadiaPrompt,
  buildVoiceDropPrompt,
  REPO_ANALYZER_PROMPT,
} from './prompts';
import { withGuardrails, ANALYZER_GROUNDING_RULE } from './guardrails';
import { DEMO_SUGGESTED_PATCH } from './demoData';

// ---------------------------------------------------------------------------
// Local timeout helper (PLAN.md §5). Reused per-generator so a slow live call
// can't stall the demo; callers wrap with a fixture/manifest fallback.
// ---------------------------------------------------------------------------
function timeout(ms: number, label: string): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
  );
}
// Per-generator live budget. Default 6s keeps the auto-flip demo beats instant
// (they fall to pre-generated manifest audio on timeout). An operator who wants
// genuinely-LIVE brain output over HTTP can set CODEFREQ_BRAIN_TIMEOUT_MS (e.g.
// 20000) before starting the server — opus@high structured gen lands in ~10-15s
// now that the maxTurns bug is fixed. Out of range / unset -> the safe default.
const TIMEOUT_MS = (() => {
  const n = Number(process.env.CODEFREQ_BRAIN_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 1000 && n <= 60000 ? n : 6000;
})();

// ---------------------------------------------------------------------------
// Output schemas (mirror the doc-06 prompt JSON shapes). Line fields .nullable()
// so missing values never trip error_max_structured_output_retries.
// ---------------------------------------------------------------------------
const HighlightSchema = z
  .object({
    filePath: z.string(),
    startLine: z.number().nullable(),
    endLine: z.number().nullable(),
  })
  .nullable();

const BroadcastScriptSchema = z.object({
  segments: z.array(
    z.object({
      speaker: z.string(),
      text: z.string(),
      highlight: HighlightSchema.optional(),
    }),
  ),
});

const SeniorJuniorSchema = z.object({
  turns: z.array(
    z.object({
      speaker: z.enum(['Senior Developer', 'Junior Developer']),
      text: z.string(),
    }),
  ),
  reviewChecklist: z.array(z.string()),
});

const NadiaSchema = z.object({
  coachSegment: z.string(),
  teamAction: z.string(),
  managerUpdate: z.string(),
});

const VoiceDropSchema = z.object({
  cleanTranscript: z.string(),
  stationBulletin: z.string(),
  actionItems: z.array(z.string()),
  mentionedFiles: z.array(z.string()),
  riskFlags: z.array(z.string()),
});

const PatchSchema = z.object({
  diff: z.string(),
  explanation: z.string(),
});

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Serialize the cached analysis as the user-prompt context for a script gen. */
function analysisContext(analysis: RepoAnalysis): string {
  return [
    `Repo summary: ${analysis.repoSummary}`,
    `Top story: ${analysis.topStory}`,
    `Risk level: ${analysis.riskLevel}`,
    `Recent changes:\n${analysis.recentChanges.map((c) => `- ${c}`).join('\n')}`,
    `Risky files:\n${analysis.riskyFiles
      .map(
        (f) =>
          `- ${f.filePath}${
            f.startLine != null ? ` (line ${f.startLine})` : ''
          }: ${f.reason} [${f.riskLevel ?? analysis.riskLevel}]`,
      )
      .join('\n')}`,
    `Review priority:\n${analysis.reviewPriority.map((r) => `- ${r}`).join('\n')}`,
    analysis.suggestedPatch
      ? `Suggested patch:\n${analysis.suggestedPatch}`
      : '',
    `Manager summary: ${analysis.managerSummary}`,
    `Onboarding summary: ${analysis.onboardingSummary}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Ground a script-emitted highlight against the cached analysis's riskyFiles.
 * The analysis was already line-validated (groundCitations), so we trust IT, not
 * the script prompt. A highlight whose filePath matches a risky file inherits the
 * grounded startLine/endLine + reason; an unknown file keeps the path but nulls
 * the (possibly invented) lines.
 */
function groundHighlight(
  highlight: { filePath: string; startLine: number | null; endLine: number | null } | null | undefined,
  analysis: RepoAnalysis,
): CodeReference | null {
  if (!highlight) return null;
  const match = analysis.riskyFiles.find(
    (f) => f.filePath === highlight.filePath,
  );
  if (match) {
    return {
      filePath: match.filePath,
      startLine: match.startLine ?? null,
      endLine: match.endLine ?? null,
      reason: match.reason,
      riskLevel: match.riskLevel ?? analysis.riskLevel,
    };
  }
  return {
    filePath: highlight.filePath,
    startLine: null,
    endLine: null,
    reason: 'Referenced in broadcast',
    riskLevel: analysis.riskLevel,
  };
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/**
 * Generate a 60–90s broadcast script (PLAN.md §5 /api/broadcast). Reuses the
 * cached RepoAnalysis (the route MUST NOT re-analyze on a mode flip); only the
 * tone fragment changes per mode. Highlights are grounded against the analysis.
 * `segmentType` (a SEGMENT_COMBOS key) is passed as context to steer persona
 * ordering — the personas list is config, not a separate prompt.
 *
 * No internal fallback here: the route owns the manifest fallback (it has the
 * manifest key + the audio cache). This throws on live failure so the route's
 * Promise.race / try-catch can serve the pre-generated segments instead.
 */
export async function generateBroadcastScript(
  analysis: RepoAnalysis,
  station: Station,
  mode: StationMode,
  segmentType?: string,
): Promise<BroadcastSegment[]> {
  const systemPrompt = buildBroadcastPrompt({
    mode,
    stationName: station.displayName,
    branchName: station.branchName,
    frequency: station.frequency,
  });

  const userPrompt = [
    analysisContext(analysis),
    segmentType
      ? `\nSegment type: ${segmentType}. Order the named personas for this segment naturally.`
      : '',
    '\nWrite the broadcast now as JSON. Only use file paths and line numbers that appear in the risky files above; if you have no line number, omit the highlight.',
  ]
    .filter(Boolean)
    .join('\n');

  const result = await Promise.race([
    runAgentJSON(systemPrompt, userPrompt, BroadcastScriptSchema),
    timeout(TIMEOUT_MS, 'broadcast'),
  ]);

  return result.segments.map((seg) => ({
    speaker: seg.speaker,
    text: seg.text,
    highlight: groundHighlight(seg.highlight, analysis),
  }));
}

/**
 * Generate the Senior-Junior onboarding dialogue (PLAN.md §5 /api/senior-junior).
 * Turns carry no audioUrl yet — Track B's TTS layer fills them per turn.
 */
export async function generateSeniorJunior(
  analysis: RepoAnalysis,
): Promise<SeniorJuniorResult> {
  const userPrompt = [
    analysisContext(analysis),
    '\nProduce the onboarding conversation now as JSON.',
  ].join('\n');

  const result = await Promise.race([
    runAgentJSON(buildSeniorJuniorPrompt(), userPrompt, SeniorJuniorSchema),
    timeout(TIMEOUT_MS, 'senior-junior'),
  ]);

  return {
    turns: result.turns.map((t) => ({ speaker: t.speaker, text: t.text })),
    reviewChecklist: result.reviewChecklist,
  };
}

/**
 * Generate the Nadia / Team Coach segment (PLAN.md §5 /api/nadia). Gated upstream
 * (risky PR / optimist-vs-skeptic disagreement) — never always-on.
 */
export async function generateNadia(
  analysis: RepoAnalysis,
  emotion?: { main: string; confidence: number } | null,
): Promise<NadiaResult> {
  const userPrompt = [
    analysisContext(analysis),
    emotion
      ? `\nA teammate's latest voice drop sounded ${emotion.main} (confidence ${Math.round(
          emotion.confidence * 100,
        )}%). Factor the team's emotional state into your coaching and delivery.`
      : '',
    '\nGive the short coaching segment now as JSON.',
  ]
    .filter(Boolean)
    .join('\n');

  const result = await Promise.race([
    runAgentJSON(buildNadiaPrompt(emotion), userPrompt, NadiaSchema),
    timeout(TIMEOUT_MS, 'nadia'),
  ]);

  return result;
}

/**
 * Summarize a human voice-drop transcript into a station bulletin (PLAN.md §5
 * /api/voice-drop). The transcript is injected into the prompt (doc 06).
 */
export async function generateVoiceDropSummary(
  transcript: string,
  emotion?: { main: string; confidence: number } | null,
): Promise<VoiceDropSummary> {
  const result = await Promise.race([
    runAgentJSON(
      buildVoiceDropPrompt(transcript, emotion),
      emotion
        ? 'Summarize the transcript above now as JSON. Make the stationBulletin respond to the detected emotion, with inline ElevenLabs v3 audio tags.'
        : 'Summarize the transcript above now as JSON.',
      VoiceDropSchema,
    ),
    timeout(TIMEOUT_MS, 'voice-drop'),
  ]);

  return result;
}

/**
 * Generate (or reuse) a suggested patch for a risky file (PLAN.md §5 /api/patch).
 * Prefers the cached analysis.suggestedPatch (the grounded, demo-safe diff); only
 * calls the model when no cached patch exists. Degrades to the demo null-guard
 * patch on any live failure.
 *
 * Doc 06 has no dedicated patch prompt, so we build one from the analyzer's
 * grounding rule (never invent files/lines) + the patch-desk voice.
 */
export async function generatePatch(
  analysis: RepoAnalysis,
  filePath?: string,
): Promise<{ diff: string; explanation: string }> {
  // Fast path: the analyzer already produced a grounded patch.
  if (analysis.suggestedPatch) {
    const target =
      analysis.riskyFiles.find((f) => f.filePath === filePath) ??
      analysis.riskyFiles[0];
    return {
      diff: analysis.suggestedPatch,
      explanation:
        target?.reason ??
        analysis.topStory ??
        'Suggested fix for the flagged risk.',
    };
  }

  const systemPrompt = withGuardrails(
    `${REPO_ANALYZER_PROMPT}\n\nYou are the Patch Desk. Produce a minimal unified-diff patch that fixes the single most important risk, plus a one-sentence plain-English explanation. Do not invent files or lines that were not provided.`,
    { personas: ['patch_desk'], extra: [ANALYZER_GROUNDING_RULE] },
  );

  const userPrompt = [
    analysisContext(analysis),
    filePath ? `\nFocus on: ${filePath}` : '',
    '\nReturn JSON: { "diff": "<unified diff>", "explanation": "<one sentence>" }.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const result = await Promise.race([
      runAgentJSON(systemPrompt, userPrompt, PatchSchema),
      timeout(TIMEOUT_MS, 'patch'),
    ]);
    return result;
  } catch (err) {
    console.warn(
      '[CodeFreq][patch] live patch failed; falling back to demo patch.',
      err instanceof Error ? err.message : err,
    );
    return {
      diff: DEMO_SUGGESTED_PATCH,
      explanation:
        analysis.riskyFiles[0]?.reason ??
        'Guard the null user before the Stripe lookup.',
    };
  }
}
