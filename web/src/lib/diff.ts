// src/lib/diff.ts
// OWNED BY TRACK D (Repo Analyzer & Fixtures). PLAN.md §10.1.
// Grounds line numbers for the analyzer so it can only cite lines that exist in
// the NEW file. Implemented with parse-diff@0.12.0 (ships its own index.d.ts).
//
// parse-diff change objects (verified against node_modules/parse-diff/index.d.ts):
//   - AddChange:    { type:'add',    add:true, ln,        content }  (ln  = new-file line)
//   - NormalChange: { type:'normal', normal:true, ln1, ln2, content } (ln2 = new-file line)
//   - DeleteChange: { type:'del',    del:true, ln,        content }  (only in OLD file)
// `content` keeps its leading +/-/space marker; we strip it for clean display but
// retain an `add` vs `context` flag.

import parse from 'parse-diff';
import type { ParsedFile } from './store';

/** Strip the single leading unified-diff marker (`+`, `-`, or space) from a line. */
function stripMarker(content: string): string {
  if (content.length === 0) return content;
  const first = content[0];
  if (first === '+' || first === '-' || first === ' ') {
    return content.slice(1);
  }
  return content;
}

/**
 * Parse a unified-diff string into ParsedFile[] with grounded validLines + the
 * line-numbered `lines` the analyzer renders (PLAN.md §10.1).
 *
 * For each file:
 *   - validLines = union of add `ln` and normal `ln2` (every line in the NEW file).
 *   - lines[]    = { n, kind:'add'|'context', text } for every NEW-file line, in
 *                  new-file order (deleted lines are dropped — they don't exist in
 *                  the new file and aren't citable).
 */
export function parseUnifiedDiff(diff: string): ParsedFile[] {
  const files = parse(diff);

  return files.map((file) => {
    const validLines = new Set<number>();
    const lines: ParsedFile['lines'] = [];

    for (const chunk of file.chunks) {
      for (const change of chunk.changes) {
        if (change.type === 'add') {
          validLines.add(change.ln);
          lines.push({
            n: change.ln,
            kind: 'add',
            text: stripMarker(change.content),
          });
        } else if (change.type === 'normal') {
          validLines.add(change.ln2);
          lines.push({
            n: change.ln2,
            kind: 'context',
            text: stripMarker(change.content),
          });
        }
        // 'del' changes only exist in the OLD file — not citable, skip.
      }
    }

    // Sort by new-file line number so the rendered block reads top-to-bottom even
    // across multiple chunks.
    lines.sort((a, b) => a.n - b.n);

    const filePath = file.to && file.to !== '/dev/null' ? file.to : file.from ?? '';

    return {
      filePath,
      additions: file.additions,
      deletions: file.deletions,
      validLines,
      lines,
    };
  });
}

/**
 * Render parsed files into the line-numbered prompt block the analyzer reads
 * (PLAN.md §10.1). Added lines are flagged with a trailing `[ADDED]` marker so the
 * model can tell what changed; every line is prefixed with its NEW-file line number
 * so the model can only cite numbers it literally sees.
 */
export function renderDiffForPrompt(files: ParsedFile[]): string {
  return files
    .map((file) => {
      const header = `FILE: ${file.filePath} (+${file.additions} / -${file.deletions})`;
      const body = file.lines
        .map(
          (l) =>
            `${l.n}: ${l.text}${l.kind === 'add' ? '  [ADDED]' : ''}`,
        )
        .join('\n');
      return `${header}\nLINES:\n${body}`;
    })
    .join('\n\n');
}
