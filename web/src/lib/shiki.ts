// src/lib/shiki.ts
// Shiki highlighter — code line-highlight + diff rendering (PLAN.md §9.1).
// Uses a createHighlighter singleton (theme 'github-dark') so the WASM grammar
// loads once. Safe to call from server components or a client useEffect; both
// produce an HTML string rendered via dangerouslySetInnerHTML. CSS classes
// .codefreq-highlight / .diff.add / .diff.remove live in globals.css.

import { createHighlighter, type Highlighter } from "shiki";
import { transformerNotationDiff } from "@shikijs/transformers";
import type { CodeReference } from "./types";

const THEME = "github-dark";
// Languages we expect across the demo (checkout.ts is TS) + diff fences.
const LANGS = ["typescript", "tsx", "javascript", "json", "diff"] as const;

let highlighterPromise: Promise<Highlighter> | null = null;

/** Lazily create + memoize the single highlighter instance. */
function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: [THEME],
      langs: LANGS as unknown as string[],
    });
  }
  return highlighterPromise;
}

/** Map our loose lang hints to a grammar Shiki has loaded. */
function normalizeLang(lang?: string): string {
  if (!lang) return "typescript";
  const l = lang.toLowerCase();
  if (l === "ts") return "typescript";
  if (l === "js") return "javascript";
  if ((LANGS as readonly string[]).includes(l)) return l;
  return "typescript";
}

/**
 * Render code to highlighted HTML, optionally glowing a CodeReference's line range.
 *
 * IMPORTANT: shiki decorations are 0-INDEXED. The spec's "Line 47" (1-based) maps
 * to decoration line 46 — we subtract 1 here. The decoration spans the full line;
 * end.character is clamped to the line length (shiki throws if it overshoots).
 */
export async function highlightCode(
  code: string,
  opts?: { lang?: string; highlight?: CodeReference | null },
): Promise<string> {
  const highlighter = await getHighlighter();
  const lang = normalizeLang(opts?.lang);

  const decorations = buildLineDecorations(code, opts?.highlight ?? null);

  return highlighter.codeToHtml(code, {
    lang,
    theme: THEME,
    decorations,
  });
}

/** Build the 0-indexed decoration array for a CodeReference (or none). */
function buildLineDecorations(
  code: string,
  ref: CodeReference | null,
): { start: { line: number; character: number }; end: { line: number; character: number }; properties: { class: string } }[] {
  if (!ref || ref.startLine == null) return [];

  const lines = code.split("\n");
  const lastIndex = lines.length - 1;

  // 1-based spec line -> 0-based decoration line.
  const startLine = clamp(ref.startLine - 1, 0, lastIndex);
  const endLine = clamp((ref.endLine ?? ref.startLine) - 1, startLine, lastIndex);

  const decorations = [];
  for (let line = startLine; line <= endLine; line++) {
    const lineLen = lines[line]?.length ?? 0;
    decorations.push({
      start: { line, character: 0 },
      end: { line, character: lineLen },
      properties: { class: "codefreq-highlight" },
    });
  }
  return decorations;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

/**
 * Render a unified-diff / patch string to highlighted HTML with add/remove styling
 * (-> .diff.add / .diff.remove). Accepts either:
 *   - a raw unified diff (lines prefixed with +/-/space, possibly with @@ hunks), or
 *   - already-annotated source using `// [!code ++]` / `// [!code --]`.
 * We translate raw +/- prefixes into the notation transformerNotationDiff expects,
 * stripping diff headers so only the code body is shown.
 */
export async function highlightDiff(
  patch: string,
  opts?: { lang?: string },
): Promise<string> {
  const highlighter = await getHighlighter();
  const lang = normalizeLang(opts?.lang);
  const annotated = toNotationDiff(patch);

  return highlighter.codeToHtml(annotated, {
    lang,
    theme: THEME,
    transformers: [transformerNotationDiff()],
  });
}

/**
 * Convert a raw unified diff to transformerNotationDiff-friendly source.
 * - Skips file headers (diff --git, index, ---, +++) and @@ hunk markers.
 * - `+line` -> `line // [!code ++]`, `-line` -> `line // [!code --]`.
 * - Leading single space (context) is stripped.
 * If the input already contains `[!code` annotations we pass it through untouched.
 */
function toNotationDiff(patch: string): string {
  if (patch.includes("[!code")) return patch;

  const out: string[] = [];
  for (const raw of patch.split("\n")) {
    if (
      raw.startsWith("diff --git") ||
      raw.startsWith("index ") ||
      raw.startsWith("--- ") ||
      raw.startsWith("+++ ") ||
      raw.startsWith("@@")
    ) {
      continue;
    }
    if (raw.startsWith("+")) {
      out.push(`${raw.slice(1)} // [!code ++]`);
    } else if (raw.startsWith("-")) {
      out.push(`${raw.slice(1)} // [!code --]`);
    } else if (raw.startsWith(" ")) {
      out.push(raw.slice(1));
    } else {
      out.push(raw);
    }
  }
  // Trim a single trailing blank line so the diff doesn't render an empty row.
  while (out.length > 1 && out[out.length - 1].trim() === "") out.pop();
  return out.join("\n");
}
