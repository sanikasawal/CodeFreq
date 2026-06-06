# Research: Claude Agent SDK (TypeScript) — Server-Side Brain

## Summary

The Claude Agent SDK (formerly Claude Code SDK) is **`@anthropic-ai/claude-agent-sdk`** (v0.3.167, 2026-06-06). It wraps the Claude CLI binary via stdio and exposes one entry point: `query()` (async generator). Auth: the official quickstart documents `ANTHROPIC_API_KEY` for server use. The **`CLAUDE_CODE_OAUTH_TOKEN` (MAX subscription) path works for local personal scripts** but is technically out of Consumer ToS for multi-user servers and is subject to per-user rate limits. For CodeFreq's local hackathon demo, `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) is the chosen path — but **`ANTHROPIC_API_KEY` silently overrides it and must be unset.** From 2026-06-15 subscription SDK usage draws from a separate monthly Agent SDK credit pool ($100/mo Max 5x). The SDK supports structured JSON (`outputFormat.json_schema`), custom system prompts, model `claude-opus-4-8`, `permissionMode:'dontAsk'` for headless use, and concurrent parallel `query()` calls.

## Key Findings

### Package / version
`npm install @anthropic-ai/claude-agent-sdk` (v0.3.167). Bundles a native Claude Code binary as optional dep — no separate CLI install needed for runtime (but the CLI is needed for `claude setup-token`). Node 18+. The old `@anthropic-ai/claude-code` is legacy — import only from `@anthropic-ai/claude-agent-sdk`. The experimental V2 session API was removed in v0.3.142 — use `query()`.

### `query()`
Single entry point, returns an async generator of SDKMessage. Prompt = string (one-shot) or AsyncIterable (multi-turn). Iterate to completion or the subprocess leaks.
```ts
for await (const message of query({
  prompt: "...",
  options: { model:"claude-opus-4-8", systemPrompt:"...", permissionMode:"dontAsk",
             allowedTools:[], settingSources:[], maxTurns:1 }
})) {
  if (message.type==="result" && message.subtype==="success") console.log(message.result);
}
```

### Auth: ANTHROPIC_API_KEY (recommended for servers)
Set env var; standard API billing ($5/in MTok, $25/out MTok for opus-4-8). Resolution order (high→low): cloud creds > ANTHROPIC_AUTH_TOKEN > ANTHROPIC_API_KEY > apiKeyHelper > OAuth subscription. **If ANTHROPIC_API_KEY is set anywhere it overrides OAuth — unset it for subscription auth.**

### Auth: CLAUDE_CODE_OAUTH_TOKEN (MAX subscription, personal use)
1. `npm install -g @anthropic-ai/claude-code`; 2. `claude setup-token` (browser OAuth → `sk-ant-oat01-...`, ~1yr); 3. set `CLAUDE_CODE_OAUTH_TOKEN`. SDK picks it up when no API key set. ToS: OAuth tokens "intended exclusively for Claude Code and claude.ai" — using in a third-party server violates Consumer ToS; fine for a localhost personal demo. Rate limits: 5-hour rolling + 7-day caps; concurrent calls share the pool.

### Model + system prompt
`options.model='claude-opus-4-8'` (dateless pinned alias; 1M ctx, 128k out). Plain-string `systemPrompt` (SDK defaults to minimal prompt since v0.1.0 — correct for CodeFreq; the `{type:'preset',preset:'claude_code'}` form pulls the coding-agent prompt you do NOT want). Opus 4.8 defaults `effort:'high'` (adaptive thinking) — set `effort:'low'|'medium'` for faster broadcasts, keep `'high'` for diff analysis.

### Structured JSON output
`outputFormat:{type:'json_schema', schema}` → guaranteed-valid JSON via constrained decoding; result in `message.structured_output` on success; `error_max_structured_output_retries` on failure. Generate schema from Zod via `z.toJSONSchema()` (SDK needs zod ^4), re-validate with `Schema.parse()`. **Make all line-number fields `.nullable()`** (prompt mandates null when unavailable; required-but-missing causes retries). Field key inside `outputFormat` is `schema`, not `json_schema`.

### Permission mode (headless)
`permissionMode:'dontAsk'` + `allowedTools:[]` + `settingSources:[]` (don't load `~/.claude`/CLAUDE.md). Optionally `env:{...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1'}`, `cwd:'/tmp'`. Never `bypassPermissions` in a server.

### Streaming vs full result
`query()` streams SDKMessage as they arrive. For broadcast text, filter `message.type==='assistant'` content blocks of type `text` and SSE them to the client; final clean text on `message.type==='result'`. For JSON, await the final result (`structured_output` only on the final message). Next.js App Router route handlers stream ReadableStream natively. Each request spawns a new subprocess (fine at hackathon scale).

### Concurrency
Each `query()` = independent subprocess (~1 GiB RAM). `Promise.all` for the three Optimist/Default/Skeptic variants is fine. Under OAuth all parallel calls share the rate-limit pool.

### Senior-Junior dialogue
Single `query()` with a `{turns:[{speaker,text}]}` schema — the model generates multi-voice dialogue well in one call. Do NOT spawn two subagent subprocesses. For LIVE call-in Sr-Jr (user asks real questions), use ElevenAgents, not the Agent SDK (subprocess startup ~2–5s is too slow for a voice turn loop).

### Agent SDK vs ElevenAgents for call-in
Agent SDK `query()` is batch/streaming text with ~2–5s startup — not for real-time voice. ElevenAgents handles STT+voice+turn-taking+barge-in. Custom-LLM integration (ElevenAgents → `/api/call-in` → `query()`) adds ~1–3s/turn (acceptable for demo) but needs an OpenAI-SSE adapter. Alternative for lower latency: the lighter `@anthropic-ai/sdk` `messages.create()` streaming without subprocess overhead.

### Cost / quota
API key: ~$0.022/broadcast (2k in + 500 out); full demo ≈ $0.20–0.50. OAuth: draws from the monthly Agent SDK credit pool (ample for a demo). `SDKResultMessage` includes `total_cost_usd`/`modelUsage` — log them; `options.maxBudgetUsd` for safety.

### Migration
`@anthropic-ai/claude-code` → `@anthropic-ai/claude-agent-sdk` is a drop-in import rename. Any tutorial referencing the old name is stale.

## Recommended Approach
1. `npm i @anthropic-ai/claude-agent-sdk zod`.
2. Local demo: `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`; do NOT set `ANTHROPIC_API_KEY`. (Public deploy → API key.)
3. `lib/agent.ts` options factory: model opus-4-8, `permissionMode:'dontAsk'`, `allowedTools:[]`, `settingSources:[]`, `maxTurns:1`, `effort:'medium'`, disable auto memory.
4. `/api/analyze` (json_schema → RepoAnalysis), `/api/broadcast` (SSE stream, persona systemPrompt), parallel Optimist/Default/Skeptic via `Promise.all`, `/api/senior-junior` (turns schema), `/api/nadia`, voice-drop summary (plain text), `/api/patch` (plain text diff).
5. Call-in: ElevenAgents primary; if custom LLM, a thin `/api/elevenlabs-llm` adapter maps `query()` streaming → OpenAI SSE.
6. Telemetry: log `total_cost_usd` per result during the hackathon.

## Packages
`@anthropic-ai/claude-agent-sdk@^0.3.167`, `zod@^4` (for `z.toJSONSchema`).

## Env vars
`CLAUDE_CODE_OAUTH_TOKEN` (subscription), `ANTHROPIC_API_KEY` (alt; must be unset for OAuth), `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, `CLAUDE_CODE_ENABLE_TELEMETRY=1` (optional).

## Open questions
- Localhost-only vs public deploy (determines whether OAuth ToS risk matters).
- Existing console API key vs only MAX subscription.
- Call-in: custom-LLM adapter vs ElevenLabs built-in integration.
- Broadcast generation on-demand (button) vs auto-on-analyze (on-demand is safer for rate limits).

## Source URLs
- https://code.claude.com/docs/en/agent-sdk/overview
- https://code.claude.com/docs/en/agent-sdk/typescript
- https://code.claude.com/docs/en/agent-sdk/structured-outputs
- https://code.claude.com/docs/en/agent-sdk/permissions
- https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
- https://github.com/anthropics/claude-agent-sdk-typescript
- https://platform.claude.com/docs/en/about-claude/models/overview
