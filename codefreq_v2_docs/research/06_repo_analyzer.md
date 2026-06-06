# Research: Repo Analyzer — Diff → RepoAnalysis JSON

## Summary

The Repo Analyzer is a pure text-in / strict-JSON-out stage converting a unified diff (pasted first; optional Octokit) into the RepoAnalysis that drives every broadcast. Design: (1) a diff parser (`parse-diff@0.12.0`) extracting changed files + hunks + per-file valid line numbers so the LLM can only cite real `file:line`; (2) a single-shot, tool-LESS Claude Agent SDK call with `outputFormat:{type:'json_schema',schema}` + `allowedTools:[]` + `settingSources:[]` + plain-string systemPrompt + `maxTurns:1`; (3) a concrete demo fixture for the checkout.ts null-deref (line 47) + 4 stations; (4) deterministic patch generation (analyzer returns `suggestedPatch` as a unified diff, with a hardcoded fallback); (5) an in-memory per-station cache keyed `stationId + diffHash`. Build the pasted-diff path as primary; Octokit produces the SAME diff string into the same parser+analyzer. GitHub webhook = isolated P2 stretch. Auth note: subscription/OAuth path works for the user running locally via `claude login`; it is NOT a shippable end-user auth model.

## Key Findings

### Structured output (the analyzer call)
`query({prompt, options})` → async iterator. `options.outputFormat={type:'json_schema', schema}`. Final message `type==='result'`; `subtype==='success'` → read `message.structured_output`; `error_max_structured_output_retries` on failure (SDK auto re-prompts to a limit). Schema from Zod via `z.toJSONSchema()` (zod ^4), re-validate with `Schema.safeParse`. Field key is `schema` (not `json_schema`).
```ts
for await (const m of query({ prompt, options: {
  model:'claude-opus-4-8', systemPrompt: REPO_ANALYZER_SYSTEM_PROMPT,
  allowedTools:[], settingSources:[], maxTurns:1,
  outputFormat:{ type:'json_schema', schema: z.toJSONSchema(RepoAnalysisSchema) },
}})) {
  if (m.type==='result') {
    if (m.subtype==='success' && m.structured_output) return RepoAnalysisSchema.parse(m.structured_output);
    throw new Error('analyzer failed: '+m.subtype);
  }
}
```
Gotcha: make ALL line-number fields `.nullable()`; pass `settingSources:[]` (defaults load ~/.claude and ./.claude); plain-string systemPrompt fully replaces the preset.

### Tool-less, grounded (anti-hallucination of line numbers)
Two layers: (a) the parser computes valid new-file line numbers per file and injects them as an explicit allowlist in the prompt; (b) no FS tools, so the model only sees the diff text. Plus a code-side validation pass: null any `riskyFiles[].startLine` not in the parser's valid-line set for that file.
```ts
for (const rf of analysis.riskyFiles) {
  const valid = parsed.validLinesByFile.get(rf.filePath);
  if (rf.startLine != null && (!valid || !valid.has(rf.startLine))) { rf.startLine=null; rf.endLine=null; }
}
```

### Diff parser
`parse-diff@0.12.0`: `parse(diff)` → File[] `{from,to,additions,deletions,chunks}`; chunk `{content('@@'),oldStart,oldLines,newStart,newLines,changes}`; change `{type:'add'|'del'|'normal', ln, ln1, ln2, content}`. Per file: `filePath = to!=='/dev/null'?to:from`; `validLines` = union of add.ln + normal.ln2 (lines in the NEW file). Render `"<lineNo>: <content>"` so the model sees citable numbers. parse-diff keeps the leading +/-/space in `content` — strip the first char for clean display, keep an add/context flag. /dev/null on `to`=deletion, on `from`=creation. ln1/ln2 only on normal lines.

### Prompt assembly
System = doc-06 "Repo analyzer prompt" verbatim. User = station metadata (branch, frequency, displayName) + commit list + PR title/body + rendered diff with line numbers + "You may ONLY cite the line numbers shown in the LINES blocks below; if a finding has no shown line, set startLine/endLine to null." Keep `onboardingSummary` in schema (doc 06 lists it; doc 05 type omits — add it).

### Optional GitHub path (Octokit) — same diff out
`octokit@5.0.5` / `@octokit/rest@22.0.1`. Raw PR diff: `pulls.get({owner,repo,pull_number, mediaType:{format:'diff'}})` → diff string (cast to string; types say object). Branch compare: `repos.compareCommitsWithBasehead({basehead:'main...dev', mediaType:{format:'diff'}})`. Normalize to ONE unified-diff string → same `parseUnifiedDiff()` + analyzer. listFiles paginates 30/page (per-file `.patch` omitted for huge files) — prefer the raw-diff route. Unauthenticated = 60/hr; pass a PAT. Cut entirely if time-constrained.

### In-memory per-station cache
Module-level Map (globalThis-stashed to survive HMR), key = stationId, value `{analysis, parsed, diffHash:sha1(diff), at}`. Same diff = instant; new diff = invalidate. Store parsed diff alongside for the highlight panel + citation validation. Serverless loses it between invocations — run a long-lived dev server.

### Demo seed fixture (checkout.ts + 4 stations)
Stations: main 101.1 (low), dev 102.3 (medium), checkout 103.7 (high), hotfix 911.0. Bug: `app/api/checkout.ts` reads `user.subscriptionId` without a null guard; highlight LINE 47. Tune the `@@ -40,6 +40,9 @@` offsets so the added `stripe.subscriptions.retrieve(user.subscriptionId)` is exactly new-file line 47 (so the parser marks 47 citable). suggestedPatch = the doc-04 null-guard. Keep a HARDCODED expected RepoAnalysis (riskLevel `high`, riskyFiles `[{checkout.ts,47,47,'user can be null...','high'}]`, the patch) as the emergency fallback if the live call fails.
```diff
@@ -40,6 +40,9 @@ export async function POST(req: Request) {
   const body = await req.json();
   const userId = body.userId as string;
+  const user = await db.user.findUnique({ where: { id: userId } });
+
+  const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
   return Response.json({ ok: true, subscription });
 }
```
```diff
- const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
+ if (!user?.subscriptionId) {
+   return Response.json({ error: "Subscription not found" }, { status: 404 });
+ }
+ const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
```

### Patch generation
Primary: analyzer returns `suggestedPatch` (unified diff) in the same JSON call. On-demand `createPatch(filePath, issue)`: a second tool-less call with schema `{patch, explanation}`. Fallback: hardcoded null-guard patch for the demo bug. Keep `suggestedPatch` a literal unified-diff string (UI renders ```diff). Don't ask the model to apply patches (no Write tool). Validate patch references a real changed file before display.

### MAX subscription auth (gotcha)
`ANTHROPIC_API_KEY` (takes precedence) OR stored OAuth creds from `claude login`/`claude setup-token` (MAX credit). TS SDK bundles the Claude Code binary. From 2026-06-15, plan usage draws from a separate monthly Agent SDK credit. Local dev: do NOT set `ANTHROPIC_API_KEY`. Docs: third-party apps may not offer claude.ai login to end users — fine for the user demoing locally, not deployable.

## Recommended Approach
1. Zod `RepoAnalysisSchema` (incl. `onboardingSummary`, nullable line fields); export Zod + `z.toJSONSchema()` form; add `onboardingSummary` to the TS type.
2. `lib/diff.ts`: `parseUnifiedDiff(diff)` → per-file `{filePath, additions, deletions, validLines:Set, lines:[{n,kind,text}]}`.
3. `lib/analyzer.ts`: tool-less single-shot `query()`; read `structured_output`; `Schema.parse`; citation filter.
4. Prompt assembler: station metadata + commits + PR + line-numbered diff + "cite only these line numbers".
5. `fixtures/`: stations.json, checkout.diff (offset-tuned to line 47), expectedAnalysis.json, suggestedPatch.txt.
6. `/api/analyze`: `{diff}` (or `{repoUrl,branch}`→Octokit→same diff) → parse → cache check (globalThis Map, key stationId+sha1(diff)) → analyzer on miss → store → return `{station,analysis}`. On SDK error → expectedAnalysis.json.
7. Auth: `claude login`, `ANTHROPIC_API_KEY` unset.
8. P2 only: GitHub webhook (`/api/github/webhook`, verify X-Hub-Signature-256) — isolated, cut-first.

## Packages
`@anthropic-ai/claude-agent-sdk@0.3.167` (bundles `@anthropic-ai/claude-code`), `zod@^4`, `@anthropic-ai/sdk@>=0.93` (peer), `@modelcontextprotocol/sdk@^1.29` (peer), `parse-diff@0.12.0`, `octokit@5.0.5` (P2).

## Env vars
(MAX) NO `ANTHROPIC_API_KEY`; `claude login`. `ANTHROPIC_API_KEY` only for deliberate API billing. `GITHUB_TOKEN`/`GITHUB_WEBHOOK_SECRET` (P2).

## Open questions
- `onboardingSummary` in prompt (06) but not type (05) — ADD to type.
- Subscription-auth compliance for any public deploy (needs API key).
- Keep parse-diff +/-/space marker when rendering to the model (plan: strip, keep add/context flag).
- Hand-tune checkout.diff offsets so the highlighted line lands on 47.

## Source URLs
- https://code.claude.com/docs/en/agent-sdk/structured-outputs
- https://code.claude.com/docs/en/agent-sdk/typescript
- https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
- https://github.com/octokit/octokit.js
- https://raw.githubusercontent.com/sergeyt/parse-diff/master/README.md
