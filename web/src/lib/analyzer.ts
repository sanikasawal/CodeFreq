// src/lib/analyzer.ts
// SHARED SCHEMA CONTRACT + STUB. PLAN.md §10.2.
// Foundation defines the zod schemas (the structured-output contract every brain
// route uses) and stubs the analyze function. Track A/D fill in the analyze body
// (single-shot runAgentJSON + post-validation against the parser's validLines).
//
// Two-layer anti-hallucination (PLAN.md §10.2 / guardrails.ts):
//   (a) no FS tools (allowedTools:[]),
//   (b) post-validate — null any riskyFiles[].startLine NOT in the parser's
//       validLines for that file. Track A/D implements (b) in analyzeRepo.

import { z } from 'zod';
import type { RepoAnalysis, RiskLevel } from './types';
import type { ParsedFile } from './store';
import { renderDiffForPrompt } from './diff';
import { buildAnalyzerPrompt } from './prompts';
import { runAgentJSON } from './agent';
import { DEMO_ANALYSIS } from './demoData';

export const CodeReferenceSchema = z.object({
  filePath: z.string(),
  startLine: z.number().nullable(),
  endLine: z.number().nullable(),
  reason: z.string(),
  riskLevel: z.enum(['low', 'medium', 'high']),
});

export const RepoAnalysisSchema = z.object({
  stationId: z.string().optional(),
  repoSummary: z.string(),
  topStory: z.string(),
  riskLevel: z.enum(['low', 'medium', 'high']),
  recentChanges: z.array(z.string()),
  riskyFiles: z.array(CodeReferenceSchema),
  suggestedPatch: z.string().nullable(),
  reviewPriority: z.array(z.string()),
  managerSummary: z.string(),
  onboardingSummary: z.string(),
  releaseConfidence: z
    .object({ score: z.number(), label: z.string() })
    .optional(),
});

export type RepoAnalysisSchemaType = z.infer<typeof RepoAnalysisSchema>;

/** Input to the analyzer: station metadata + the parsed, line-numbered diff. */
export type AnalyzeInput = {
  stationId: string;
  branch: string;
  /** Parsed diff (from lib/diff.ts) — its validLines ground the post-validation. */
  parsed: ParsedFile[];
  /** Optional extra context (commits, PR body). */
  context?: string;
};

/**
 * Reject after `ms` so a slow live call can't stall the demo (PLAN.md §5 timeout
 * rule). Paired with a fixture fallback in analyzeRepo.
 */
function timeout(ms: number): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`analyzer timed out after ${ms}ms`)), ms),
  );
}

// Analysis is the FOUNDATION report — give the live call real room (the old
// hard-coded 6s made every non-trivial diff fall back to the fixture). Honors
// CODEFREQ_BRAIN_TIMEOUT_MS (set to 25000); generous default so real repos analyze
// live instead of showing the demo.
const ANALYZER_TIMEOUT_MS = (() => {
  const n = Number(process.env.CODEFREQ_BRAIN_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 1000 && n <= 60000 ? n : 20000;
})();

/**
 * Run the grounded repo analysis (PLAN.md §10.2). Single-shot runAgentJSON with
 * the doc-06 analyzer prompt + grounding guardrail + RepoAnalysisSchema, raced
 * against a 6s timeout, then post-validate citations against the parser's
 * validLines (groundCitations). Degrades to fixtures/expectedAnalysis.json
 * (DEMO_ANALYSIS) on ANY error — demo-protection is the prime directive.
 *
 * Two-layer anti-hallucination: (a) no FS tools (BASE allowedTools:[]),
 * (b) groundCitations nulls any startLine/endLine NOT in validLines for that file.
 */
export async function analyzeRepo(input: AnalyzeInput): Promise<RepoAnalysis> {
  const { stationId, branch, parsed, context } = input;
  try {
    const renderedDiff = renderDiffForPrompt(parsed);
    const userPrompt = [
      `Station: ${stationId}`,
      `Branch: ${branch}`,
      context ? `\nContext:\n${context}` : '',
      '\nLINES (you may ONLY cite the line numbers shown below; if a finding has no shown line, set startLine/endLine to null):',
      renderedDiff,
    ]
      .filter(Boolean)
      .join('\n');

    const raw = await Promise.race([
      runAgentJSON(buildAnalyzerPrompt(), userPrompt, RepoAnalysisSchema),
      timeout(ANALYZER_TIMEOUT_MS),
    ]);

    // The schema allows an optional stationId; force it to the real station and
    // fill the type's required field even if the model omitted it.
    const analysis: RepoAnalysis = {
      ...raw,
      stationId,
      suggestedPatch: raw.suggestedPatch ?? null,
    };
    // Layer (b): null any citation not grounded in the parsed diff.
    return groundCitations(analysis, parsed);
  } catch (err) {
    console.warn(
      `[CodeFreq][analyzer] live analysis failed for ${stationId}; using fallback.`,
      err instanceof Error ? err.message : err,
    );
    // For the seeded DEMO checkout diff, reuse the rich fixture (the scripted
    // null-deref story). For a REAL (e.g. GitHub) diff, NEVER show the checkout
    // mock — synthesize a grounded report from the ACTUAL changed files instead.
    const isDemoDiff = parsed.some((p) =>
      p.filePath.includes('app/api/checkout.ts'),
    );
    return isDemoDiff
      ? groundCitations({ ...DEMO_ANALYSIS, stationId }, parsed)
      : fallbackAnalysisFromDiff(stationId, branch, parsed);
  }
}

/**
 * Deterministic, GROUNDED fallback report built purely from the parsed diff —
 * used when the live LLM analysis fails for a real (non-demo) repo, so a connected
 * GitHub station shows its ACTUAL changed files rather than the checkout mock.
 */
function fallbackAnalysisFromDiff(
  stationId: string,
  branch: string,
  parsed: ParsedFile[],
): RepoAnalysis {
  const files = [...parsed].sort(
    (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
  );
  const top = files.slice(0, 6);
  const sensitive =
    /(auth|login|session|token|secret|password|payment|billing|checkout|stripe|charge|security|crypto|admin|permission|migrat|\.env)/i;
  const risky = top.filter((f) => sensitive.test(f.filePath));
  const riskLevel: RiskLevel = risky.length
    ? 'high'
    : files.length > 8
      ? 'medium'
      : 'low';
  const lead = files[0];
  const changeLine = (f: ParsedFile) =>
    `${f.filePath} (+${f.additions}/-${f.deletions})`;

  return {
    stationId,
    repoSummary: files.length
      ? `Branch ${branch}: ${files.length} file${files.length > 1 ? 's' : ''} changed${
          risky.length
            ? `, touching sensitive areas (${risky
                .slice(0, 2)
                .map((r) => r.filePath)
                .join(', ')})`
            : ''
        }.`
      : `Branch ${branch}: no file changes detected in the latest diff.`,
    topStory: lead
      ? `${lead.filePath} saw the most movement on ${branch} (+${lead.additions}/-${lead.deletions}).`
      : `${branch} is quiet right now — nothing risky in the latest change.`,
    riskLevel,
    recentChanges: top.map(changeLine),
    riskyFiles: (risky.length ? risky : top.slice(0, 3)).map((f) => ({
      filePath: f.filePath,
      startLine: null,
      endLine: null,
      reason: sensitive.test(f.filePath)
        ? 'Touches a sensitive area — review carefully'
        : 'Changed on this branch',
      riskLevel: sensitive.test(f.filePath) ? ('high' as const) : ('medium' as const),
    })),
    suggestedPatch: null,
    reviewPriority: top.map((f) => f.filePath),
    managerSummary: `${branch} changed ${files.length} file${
      files.length > 1 ? 's' : ''
    }${risky.length ? `; ${risky.length} in sensitive areas` : ''}.`,
    onboardingSummary: `Start with ${
      lead?.filePath ?? 'the changed files'
    } to understand what ${branch} does.`,
  };
}

/**
 * Post-validation helper (PLAN.md §10.2): null any riskyFiles[].startLine/endLine
 * NOT present in the matching file's validLines. Pure + safe to share.
 */
export function groundCitations(
  analysis: RepoAnalysis,
  parsed: ParsedFile[],
): RepoAnalysis {
  const validByFile = new Map<string, Set<number>>(
    parsed.map((p) => [p.filePath, p.validLines]),
  );
  return {
    ...analysis,
    riskyFiles: analysis.riskyFiles.map((ref) => {
      const valid = validByFile.get(ref.filePath);
      const okStart =
        ref.startLine != null && valid ? valid.has(ref.startLine) : false;
      const okEnd = ref.endLine != null && valid ? valid.has(ref.endLine) : false;
      return {
        ...ref,
        startLine: okStart ? ref.startLine : null,
        endLine: okEnd ? ref.endLine : null,
      };
    }),
  };
}
