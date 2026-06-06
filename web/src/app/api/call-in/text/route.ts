// src/app/api/call-in/text/route.ts
// OWNED BY TRACK CALL-IN. PLAN.md §8 — the push-to-talk TEXT fallback + latency-safe
// answer path.
//
// Request:  { stationId, question }
// Response: { answer: string, highlight?: CodeReference, patch?: string }
//
// This powers the StationFeed "Type a message…" box (replacing the canned RJ echo)
// AND is the safety net when the realtime call-in connection fails. It runs the
// Claude Agent SDK with the verbatim CALL_IN_AGENT_PROMPT (via buildCallInPrompt),
// grounded ONLY in the station's CACHED analysis (no new analysis, no tools) so it
// stays fast and never hallucinates files.
//
// Demo-safe: any failure (auth / model / parse) degrades to a grounded canned
// answer built from the cached analysis, so the feed always gets a real RJ reply.

import { assertClaudeAuth } from '@/lib/assertAuth';
import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import { DEMO_ANALYSIS } from '@/lib/demoData';
import { runAgentText } from '@/lib/agent';
import { buildCallInPrompt } from '@/lib/prompts';
import type { CodeReference, RepoAnalysis } from '@/lib/types';

export const dynamic = 'force-dynamic';

type TextBody = { stationId?: string; question?: string };

type TextAnswer = {
  answer: string;
  highlight?: CodeReference;
  patch?: string;
};

/** Compact, grounded analysis context for the call-in host (no diff blob). */
function analysisContext(analysis: RepoAnalysis): string {
  const risky = analysis.riskyFiles
    .map((f) => {
      const lines =
        f.startLine != null
          ? ` (L${f.startLine}${f.endLine != null ? `-${f.endLine}` : ''})`
          : '';
      return `- ${f.filePath}${lines} [${f.riskLevel ?? analysis.riskLevel}]: ${f.reason}`;
    })
    .join('\n');
  return [
    `Branch station: ${analysis.stationId}`,
    `Repo summary: ${analysis.repoSummary}`,
    `Top story: ${analysis.topStory}`,
    `Overall risk: ${analysis.riskLevel}`,
    `Recent changes:\n${(analysis.recentChanges ?? []).map((c) => `- ${c}`).join('\n')}`,
    `Risky files:\n${risky || '- none flagged'}`,
    `Review priority: ${(analysis.reviewPriority ?? []).join('; ')}`,
    analysis.suggestedPatch
      ? `A suggested patch is available for this station.`
      : `No suggested patch is cached.`,
  ].join('\n\n');
}

/** Build the grounded canned fallback so the feed always gets a real-looking reply. */
function fallbackAnswer(
  analysis: RepoAnalysis,
  question: string,
): TextAnswer {
  const ref = analysis.riskyFiles[0];
  const wantsFix = /\b(fix|patch|guard|resolve|repair)\b/i.test(question);
  const wantsReview = /\b(review|check|look|priorit)/i.test(question);

  let answer: string;
  if (wantsFix && analysis.suggestedPatch) {
    answer = ref
      ? `Great question, caller. The fix lands in ${ref.filePath}${ref.startLine ? ` around L${ref.startLine}` : ''}: ${ref.reason} — Patch Desk has a guard queued. Pulling the diff up now.`
      : `Patch Desk has a fix queued — pulling the diff up now.`;
  } else if (wantsReview) {
    const top = (analysis.reviewPriority ?? [])[0];
    answer = top
      ? `Ranked by risk, start here: ${top}.${ref ? ` That's the ${ref.filePath} change.` : ''}`
      : ref
        ? `Top of the review queue is ${ref.filePath}: ${ref.reason}.`
        : `Nothing high-risk flagged — the branch is in good shape.`;
  } else {
    answer = ref
      ? `Good question, caller. ${analysis.topStory} The one to watch is ${ref.filePath}: ${ref.reason}.`
      : `Good question, caller. ${analysis.topStory}`;
  }

  return {
    answer,
    highlight: ref,
    patch:
      wantsFix && analysis.suggestedPatch ? analysis.suggestedPatch : undefined,
  };
}

export async function POST(req: Request) {
  let body: TextBody;
  try {
    body = (await req.json()) as TextBody;
  } catch {
    return Response.json(
      { error: 'invalid JSON body' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const stationId = body.stationId;
  const question = (body.question ?? '').trim();
  if (!stationId || !question) {
    return Response.json(
      { error: 'stationId and question are required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  seedStore();
  const analysis: RepoAnalysis = store.analyses.get(stationId)?.analysis ?? {
    ...DEMO_ANALYSIS,
    stationId,
  };

  // Auth missing -> skip the model, serve the grounded fallback (demo-safe).
  try {
    assertClaudeAuth();
  } catch {
    return Response.json(fallbackAnswer(analysis, question), {
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  try {
    const system = buildCallInPrompt();
    const userPrompt = [
      analysisContext(analysis),
      `Caller question: "${question}"`,
      '',
      'Answer the caller in a short, spoken, on-air RJ style (1-3 sentences).',
      'Use exact file names / line numbers from the context when helpful; do not invent any.',
      'Reply as STRICT JSON only, no prose outside it:',
      '{',
      '  "answer": "<spoken reply>",',
      '  "highlightFile": "<exact filePath from the context to spotlight, or null>",',
      '  "showPatch": <true only if the caller asked for a fix AND a patch is available, else false>',
      '}',
    ].join('\n');

    const raw = await runAgentText(system, userPrompt, 'low');

    // Tolerant parse: the call-in prompt asks for JSON but the host is chatty.
    let parsed: {
      answer?: string;
      highlightFile?: string | null;
      showPatch?: boolean;
    } | null = null;
    try {
      const fence = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
      const slice = fence
        ? fence[1]
        : raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
      parsed = JSON.parse(slice);
    } catch {
      parsed = null;
    }

    const answer = parsed?.answer?.trim() || raw.trim();
    if (!answer) throw new Error('empty answer');

    const highlight =
      parsed?.highlightFile
        ? analysis.riskyFiles.find((f) => f.filePath === parsed!.highlightFile) ??
          (analysis.riskyFiles[0] ?? undefined)
        : undefined;

    const patch =
      parsed?.showPatch && analysis.suggestedPatch
        ? analysis.suggestedPatch
        : undefined;

    const out: TextAnswer = { answer, highlight, patch };
    return Response.json(out, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.warn(
      `[CodeFreq][call-in] text generation failed for ${stationId}; serving grounded fallback.`,
      err instanceof Error ? err.message : err,
    );
    return Response.json(fallbackAnswer(analysis, question), {
      headers: { 'Cache-Control': 'no-store' },
    });
  }
}
