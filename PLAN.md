# CodeFreq ("Code Freak FM") — Master Implementation Plan

> Tune into your codebase. CodeFreq turns a GitHub repo into a live FM radio network: repo = network, branch = station, commit = update, PR = breaking news, risky change = alert.

This is the authoritative, build-ready plan that drives a multi-agent coding workflow. It merges seven research streams (all grounded in current 2026 official docs) with the seven product docs in `codefreq_v2_docs/`. Read this top to bottom once, then build from the **Phased Build Plan** section.

---

## 1. Executive Summary

CodeFreq is a one-day hackathon build: a single **Next.js (App Router) + React + Tailwind** app with an **in-memory/JSON store** (no DB, single demo repo, pasted-diff input). The entire product reduces to **two LLM call patterns** and **two voice patterns**, and every feature is a combination of them:

1. **Claude Agent SDK `query()`** (`@anthropic-ai/claude-agent-sdk`, model `claude-opus-4-8`) for ALL text generation — repo analysis (structured JSON), broadcast scripts, Senior-Junior dialogue, voice-drop summaries, Nadia coaching, patch text. Server-side only. Authenticated via the user's **Claude MAX subscription** using `CLAUDE_CODE_OAUTH_TOKEN` (no per-token API key).
2. **ElevenLabs Text-to-Speech** (`@elevenlabs/elevenlabs-js`) for ALL pre/on-demand broadcast audio — one voice per persona, multi-voice broadcasts assembled from per-segment clips. Plus `textToDialogue` (eleven_v3) for Senior-Junior, and `speechToText` (scribe_v2) for human-drop transcription.
3. **ElevenLabs Conversational AI "ElevenAgents"** (`@elevenlabs/react`) for the ONE interruptible live call-in. Barge-in is native. The agent's brain is wired to our backend.
4. **Browser MediaRecorder** for human voice drops.

**The single biggest architecture decision — how the call-in agent gets its brain — is resolved below (Section 8): use ElevenLabs built-in LLM + dynamic-variable context injection + server webhook tools as the PRIMARY path, with a Custom-LLM endpoint (Claude Agent SDK) as the documented upgrade and a push-to-talk text route as the emergency fallback.** Rationale: the custom-LLM path requires an OpenAI-compatible SSE adapter over the Agent SDK subprocess (added latency + a translation layer that is the riskiest single dependency for a 3-minute demo), whereas the built-in path needs no adapter and reaches barge-in fastest. The deep "brains" (Senior-Junior duet, Optimist/Skeptic, Nadia) are pre-generated broadcast segments, NOT the live agent, so they do not need the custom LLM.

**Demo-protection is the prime directive** ("voice latency kills the magic"): a single `demoMode` switch (`best | safe | emergency`) plus per-feature flags. Build the **static/canned path first** (the whole 3-minute demo minus liveness), then layer live voice on top, so at every cut point a complete demo still runs. Pre-generate all demo-critical audio to `/public/audio` and commit it.

**Critical grounded facts that diverge from stale training data:**
- Package is `@anthropic-ai/claude-agent-sdk` (NOT `@anthropic-ai/claude-code`), entry point `query({prompt, options})`, model id `claude-opus-4-8`.
- MAX-subscription auth via `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`). **`ANTHROPIC_API_KEY` silently overrides it** — it MUST be unset. Add a boot-time assertion.
- ElevenLabs Conversational AI is rebranded **"ElevenAgents"**; current React package is **`@elevenlabs/react`** (`ConversationProvider` + granular hooks); old `@11labs/react` is deprecated. Server TTS SDK is **`@elevenlabs/elevenlabs-js`**.
- Private agent call-in needs a **signed URL minted server-side** (`/v1/convai/conversation/get-signed-url`); the API key never reaches the browser.
- Use **Shiki** (not Monaco) for the code panel: server-side `codeToHtml`, zero client JS, `decorations` API for line highlighting, `transformerNotationDiff` for the patch.

---

## 1.5 Non-Negotiable Invariants / Guardrails (every coding agent MUST obey)

> These come straight from the spec docs and are what keep CodeFreq from feeling like AI slop and protect the live demo. Mirror of `CLAUDE.md`. **Encode them in shared code, not just prose:** a `src/lib/guardrails.ts` (persona rules + tone constants reused by every prompt builder) and the analyzer post-validation in §10.2. Any agent writing a prompt, persona, or analyzer path must import/respect these.

**Product positioning — CodeFreq is NOT:** a generic code chatbot · just TTS for PR summaries · a Slack clone (voice drops live inside the relevant **branch station**, never a chat river) · a generic workplace coach (Nadia is a special segment, never the main host).

**Every agent/voice (bake into `prompts.ts` + persona system prompts):**
- **Never sound like a generic chatbot** — even technical answers feel like calling into Code Freak FM.
- **Not cringe.** Call-in: **don't overuse radio jokes**; stay useful; if unsure, say what's known + what needs checking — **never bluff**.

**Per-persona (enforce in each persona's system prompt):**
- **Optimist:** never pretend risky code is safe; **don't hide real problems** (frame constructively).
- **Skeptic:** **never invent bugs**; ground every claim in code evidence; **don't be mean**; surface ≥1 concrete concern.
- **Senior:** **not condescending**; explain concepts, not just lines. **Junior:** naive but **not dumb**; realistic beginner Qs; short turns.
- **Nadia/Coach:** **don't dominate**; speak only on a people/process layer; **no generic motivation, no therapy language**; short; not code-only.

**Optimist ↔ Skeptic toggle:** **same facts, different lens** — never change the facts, only tone. (Enforced architecturally in §5: `/api/broadcast` reuses the cached `RepoAnalysis` on mode flip; it must NOT re-analyze.)

**Repo analyzer / grounding (enforced in §10.2):** **never invent files or line numbers** — `null` if unknown, plus the post-validation that nulls any `startLine` not in the parser's `validLines`. Prefer **one clear top story** over many weak observations; always explain *why*. **Never silently truncate** input.

**Engineering & build discipline:**
- **#1 rule: protect the live demo — voice latency kills the magic.** Every live-voice feature MUST have a fallback (§11 ladder). This is why the build is fallback-first (§12).
- **Don't over-build the analyzer** — build the radio feel first (time is the hard constraint; ship the demo-critical path, defer P2, cut scope before cutting the demo).
- **Never cut:** the radio concept, live voice, code highlight, Call-In, Senior-Junior mode.

---

## 2. Locked Stack

| Layer | Choice | Package(s) |
| --- | --- | --- |
| App framework | Next.js (App Router) + React 19 + Tailwind v4 | `next` (15.x or 16.x), `react`, `react-dom`, `tailwindcss` |
| LLM brain (server) | Claude Agent SDK, model `claude-opus-4-8`, MAX-subscription auth | `@anthropic-ai/claude-agent-sdk`, `zod` |
| Broadcast voice (server) | ElevenLabs TTS + dialogue + STT | `@elevenlabs/elevenlabs-js` |
| Live call-in (client) | ElevenLabs ElevenAgents | `@elevenlabs/react` (re-exports `@elevenlabs/client` → `livekit-client`) |
| Code display | Shiki (read-only highlight + diff) | `shiki`, `@shikijs/transformers` |
| State | Zustand (single store) | `zustand` |
| Diff parsing | parse-diff | `parse-diff` |
| Pre-gen script runner | tsx (dev only) | `tsx` |
| GitHub (P2 only) | Octokit | `octokit` |

Install:
```bash
npx create-next-app@latest codefreq --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --yes
cd codefreq
npm i @anthropic-ai/claude-agent-sdk zod @elevenlabs/elevenlabs-js @elevenlabs/react shiki @shikijs/transformers zustand parse-diff
npm i -D tsx
# P2 only:
# npm i octokit
```

> Scaffold note: the repo root already contains `codefreq_v2_docs/`. Run `create-next-app` into a `codefreq/` subfolder (or scaffold in a temp dir and move files in). Keep `codefreq_v2_docs/` alongside the app.

---

## 3. Architecture Diagram (text)

```text
                      ┌──────────────────────────────────────────────────────────────┐
                      │                       BROWSER (Next.js client)                │
                      │                                                                │
   Radio Dial ──────► │  RadioDial → StationPage                                       │
   (4 stations)       │   ├─ NowPlayingPanel (persona badge, transport, mode toggle)   │
                      │   ├─ BroadcastPlayer (single <audio>, walks segment queue)     │
                      │   ├─ TranscriptPanel (auto-scroll active segment)              │
                      │   ├─ CodePanel (Shiki: line highlight + diff)                  │
                      │   ├─ ActionBar: GoLive | CallIn | RecordDrop | Sr-Jr | Nadia   │
                      │   └─ StationFeed (broadcast history + human drops)             │
                      │                                                                │
                      │  Zustand store: stations, queue, playerStatus, callStatus,     │
                      │                 mode, feed, transcriptMode, demoMode           │
                      └───────┬───────────────────────────┬──────────────────┬────────┘
                              │ fetch (JSON/audio)         │ WebRTC/WS         │ getUserMedia
                              ▼                            ▼                   ▼
        ┌─────────────────────────────────────┐   ┌─────────────────┐  (MediaRecorder)
        │   Next.js Route Handlers (server)    │   │  ElevenLabs      │
        │                                      │   │  ElevenAgents    │
        │  POST /api/analyze   ─┐              │   │  (call-in voice  │
        │  POST /api/broadcast  │              │   │   pipeline:      │
        │  POST /api/senior-junior  ─┐         │   │   STT→LLM→TTS,   │
        │  POST /api/nadia      │     │        │   │   native barge-in)│
        │  POST /api/voice-drop │     │        │   └───────┬─────────┘
        │  POST /api/patch      │     │        │           │ brain wiring (Section 8)
        │  POST /api/call-in/text (fallback)   │           │  PRIMARY: built-in LLM +
        │  GET  /api/call-in/signed-url ───────┼───────────┘  dynamic vars + webhook tools:
        │  GET  /api/stations / /api/station/:id│              POST /api/tools/* ◄─ ElevenLabs
        │                                      │              UPGRADE: custom-LLM SSE
        │   lib/agent.ts ──► Claude Agent SDK  │                POST /api/elevenlabs-llm
        │     query({model:'claude-opus-4-8'}) │
        │   lib/tts.ts   ──► ElevenLabs TTS    │   ┌─────────────────┐
        │     textToSpeech / textToDialogue    │   │  In-memory store │
        │   lib/diff.ts  ──► parse-diff        │   │  (globalThis Map)│
        │   lib/store.ts ◄─────────────────────┼──►│  + /public/audio │
        │                                      │   │  manifest + MP3s │
        └──────────────────────────────────────┘   └─────────────────┘

Data flow:  pasted diff → /api/analyze (parse-diff grounds line numbers) →
            RepoAnalysis JSON (cached per station) → /api/broadcast (script + TTS) →
            BroadcastPlayer queue → TranscriptPanel + CodePanel sync → Call-In overlays patch/highlight.
```

---

## 4. Data Model (TypeScript)

`src/lib/types.ts` — single source of truth. Reconciles doc 05 (RepoAnalysis) by adding `onboardingSummary` (from doc 06 analyzer prompt) and `releaseConfidence` (P1).

```ts
export type RiskLevel = 'low' | 'medium' | 'high';
export type StationMode = 'default' | 'optimist' | 'skeptic' | 'senior_junior' | 'coach';
export type PersonaKey =
  | 'rj_anchor' | 'patch_desk' | 'security_weather' | 'merge_traffic'
  | 'senior' | 'junior' | 'optimist' | 'skeptic' | 'nadia';

export type CodeReference = {
  filePath: string;
  startLine?: number | null;
  endLine?: number | null;
  reason: string;
  riskLevel?: RiskLevel;
};

export type Station = {
  id: string;            // e.g. 'dev-1023'
  repoId: string;
  branchName: string;    // 'dev'
  frequency: string;     // '102.3'
  displayName: string;   // 'Dev 102.3'
  riskLevel: RiskLevel;
  currentMode: StationMode;
  lastBroadcastAt?: string;
};

export type BroadcastSegment = {
  speaker: string;        // matches a PersonaKey label, e.g. 'RJ Anchor'
  text: string;
  highlight?: CodeReference | null;
  audioUrl?: string;      // per-segment audio (preferred)
  voiceId?: string;
};

export type BroadcastItem = {
  id: string;
  stationId: string;
  type: 'ai_broadcast' | 'human_drop' | 'call_in' | 'patch';
  title: string;
  transcript: string;
  segments?: BroadcastSegment[];
  audioUrl?: string;      // single combined clip (drops/fallback)
  createdBy: 'ai' | 'human';
  createdAt: string;      // ISO
  relatedFiles?: CodeReference[];
};

export type RepoAnalysis = {
  stationId: string;
  repoSummary: string;
  topStory: string;
  riskLevel: RiskLevel;
  recentChanges: string[];
  riskyFiles: CodeReference[];
  suggestedPatch?: string | null;     // unified diff string
  reviewPriority: string[];
  managerSummary: string;
  onboardingSummary: string;          // added (doc 06 emits it; doc 05 omitted it)
  releaseConfidence?: { score: number; label: string }; // P1
};

export type SeniorJuniorResult = {
  turns: { speaker: 'Senior Developer' | 'Junior Developer'; text: string; audioUrl?: string }[];
  reviewChecklist: string[];
};

export type VoiceDropSummary = {
  cleanTranscript: string;
  stationBulletin: string;
  actionItems: string[];
  mentionedFiles: string[];
  riskFlags: string[];
};

export type NadiaResult = { coachSegment: string; teamAction: string; managerUpdate: string };
```

In-memory store (`src/lib/store.ts`), stashed on `globalThis` so Next HMR/route bundling doesn't wipe it:

```ts
import type { Station, RepoAnalysis, BroadcastItem } from './types';
type ParsedFile = { filePath: string; additions: number; deletions: number;
  validLines: Set<number>; lines: { n: number; kind: 'add' | 'context'; text: string }[] };
type AnalysisEntry = { analysis: RepoAnalysis; parsed: ParsedFile[]; diffHash: string; at: string };

const g = globalThis as any;
export const store = g.__codefreq ?? (g.__codefreq = {
  stations: new Map<string, Station>(),
  analyses: new Map<string, AnalysisEntry>(),
  broadcasts: new Map<string, BroadcastItem[]>(),   // keyed by stationId
  diffs: new Map<string, string>(),                  // keyed by stationId
  audioCache: new Map<string, string>(),             // key=stationId__type__mode -> audioUrl
});
```

> **Hosting caveat:** in-memory store resets on serverless cold start. Run the demo on a long-lived `next dev`/`next start` process (single machine). Do NOT deploy to per-request serverless expecting persistence.

---

## 5. Backend Endpoints (request/response)

All under `src/app/api/.../route.ts`. The brain (`lib/agent.ts`) and TTS (`lib/tts.ts`) are SERVER-ONLY.

| Endpoint | Method | Request | Response |
| --- | --- | --- | --- |
| `/api/stations` | GET | — | `Station[]` |
| `/api/station/[id]` | GET | — | `{ station, analysis, broadcasts: BroadcastItem[] }` |
| `/api/analyze` | POST | `{ stationId, branch, diff }` (or `{repoUrl,branch}` P2 → Octokit → same diff) | `{ station: Station, analysis: RepoAnalysis }` |
| `/api/broadcast` | POST | `{ stationId, mode: StationMode, segmentType?: string }` | `{ script: BroadcastSegment[], highlights: CodeReference[] }` (each segment carries `audioUrl`) |
| `/api/senior-junior` | POST | `{ stationId }` | `SeniorJuniorResult` (turns carry `audioUrl`) |
| `/api/nadia` | POST | `{ stationId }` | `NadiaResult & { audioUrl }` |
| `/api/voice-drop` | POST | multipart: `audio` (Blob), `stationId`, optional `transcript` | `{ transcript, summary: VoiceDropSummary, broadcastItem: BroadcastItem, bulletinAudioUrl }` |
| `/api/patch` | POST | `{ stationId, filePath?, issue? }` | `{ diff: string, explanation: string }` (or reuse `analysis.suggestedPatch`) |
| `/api/call-in/signed-url` | GET | `?stationId=` | `{ signedUrl }` |
| `/api/call-in/text` | POST | `{ stationId, question }` | `{ answer, highlight?: CodeReference, patch?: string }` (text fallback) |
| `/api/tools/get-station-state` | POST | `{ stationId }` | `{ branchName, riskLevel, recentChanges }` (ElevenAgents webhook tool) |
| `/api/tools/get-risky-files` | POST | `{ stationId }` | `{ riskyFiles: CodeReference[] }` |
| `/api/tools/get-suggested-patch` | POST | `{ stationId, filePath? }` | `{ patch, explanation }` |
| `/api/elevenlabs-llm` | POST | OpenAI Chat Completions body (`{messages, tools, elevenlabs_extra_body}`) | SSE stream (UPGRADE path, Section 8) |

**Endpoint rules:**
- `/api/broadcast` MUST reuse the cached `RepoAnalysis` (don't re-analyze on mode flip — the demo flips default→skeptic and must be instant). It only re-runs the cheap broadcast-script prompt with the mode fragment, then TTS per segment.
- `/api/broadcast` returns audio as **per-segment URLs** (under `/public/audio` or `/tmp`-served), not one combined clip — the player needs segment boundaries to sync transcript + highlight.
- Cache generated audio in `store.audioCache` keyed `stationId__type__mode` for O(1) re-toggle.
- Return `Cache-Control: no-store` on dynamic audio routes.
- Every route wraps the live path in `Promise.race([live(), timeout(6000)])` and falls back to the pre-generated manifest entry on timeout/error (Section 11).

---

## 6. Claude Agent SDK Integration (the brain)

### 6.1 Auth setup (MAX subscription)
```bash
npm install -g @anthropic-ai/claude-code   # provides `claude` CLI for token gen
claude setup-token                          # opens browser OAuth; prints sk-ant-oat01-...
```
`.env.local`:
```
CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...
# ANTHROPIC_API_KEY must be UNSET — it silently overrides the OAuth token (auth precedence:
#   cloud creds > ANTHROPIC_AUTH_TOKEN > ANTHROPIC_API_KEY > apiKeyHelper > CLAUDE_CODE_OAUTH_TOKEN)
CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
```
Boot-time guard (`src/lib/assertAuth.ts`, imported in every brain route):
```ts
if (process.env.ANTHROPIC_API_KEY) {
  throw new Error('ANTHROPIC_API_KEY is set and overrides the MAX subscription token. unset it.');
}
if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) {
  throw new Error('CLAUDE_CODE_OAUTH_TOKEN missing — run `claude setup-token`.');
}
```
> Compliance note: Anthropic's ToS says OAuth tokens are intended for Claude Code / claude.ai; using them in a third-party server is technically out of policy. For a **local single-machine hackathon demo** this is the user's accepted choice. If ever publicly deployed, switch to a pay-as-you-go `ANTHROPIC_API_KEY`. From 2026-06-15 subscription SDK usage draws from a separate monthly Agent SDK credit pool ($100/mo Max 5x) — ample for a demo.

### 6.2 Base options factory (`src/lib/agent.ts`)
```ts
import { query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

const BASE = {
  model: 'claude-opus-4-8' as const,
  permissionMode: 'dontAsk' as const,
  allowedTools: [] as string[],          // pure text gen, no file/Bash tools
  disallowedTools: ['Bash','Write','Edit','Read','Glob','Grep'],
  settingSources: [] as never[],         // do NOT load ~/.claude or project CLAUDE.md
  maxTurns: 1,
  env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
};

// Plain text result
export async function runAgentText(systemPrompt: string, userPrompt: string, effort: 'low'|'medium'|'high'='medium') {
  let out = '';
  for await (const m of query({ prompt: userPrompt, options: { ...BASE, systemPrompt, effort } })) {
    if (m.type === 'result' && m.subtype === 'success') out = m.result;
  }
  return out;
}

// Structured JSON via constrained decoding (preferred for /api/analyze)
export async function runAgentJSON<T>(systemPrompt: string, userPrompt: string, schema: z.ZodType<T>): Promise<T> {
  for await (const m of query({
    prompt: userPrompt,
    options: { ...BASE, systemPrompt, outputFormat: { type: 'json_schema', schema: z.toJSONSchema(schema as any) } },
  })) {
    if (m.type === 'result') {
      if (m.subtype === 'success' && (m as any).structured_output) return schema.parse((m as any).structured_output);
      throw new Error('agent JSON failed: ' + m.subtype);
    }
  }
  throw new Error('no result message');
}
```

Notes: `query()` is an async generator — iterate to completion or the subprocess leaks. Use `outputFormat:{type:'json_schema', schema}` for analysis (guaranteed-valid JSON; field key is `schema`, not `json_schema`). Make all line-number fields `.nullable()` so missing fields don't trigger `error_max_structured_output_retries`. For broadcast scripts use `effort:'low'|'medium'` for speed; for analysis keep `'high'` for depth. Concurrent `query()` calls are independent subprocesses (~1 GiB each) — `Promise.all` for the three Optimist/Default/Skeptic variants is fine.

### 6.3 Prompt sources
Use the doc-06 prompts **verbatim** as `systemPrompt` strings (`src/lib/prompts.ts`): Repo analyzer, Station broadcast (with `{{mode}}`/`{{stationName}}` + Optimist/Skeptic fragments), Call-in agent, Senior-Junior, Human voice-drop summarizer, Nadia/Team Coach.

---

## 7. ElevenLabs TTS Integration (broadcast audio)

### 7.1 Client + helper (`src/lib/tts.ts`, server-only)
```ts
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';
export const el = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });

export async function synthesize(voiceId: string, text: string, opts?: { live?: boolean }) {
  const stream = await el.textToSpeech.convert(voiceId, {
    text,
    modelId: opts?.live ? 'eleven_flash_v2_5' : 'eleven_multilingual_v2', // live=latency, pregen=quality
    outputFormat: 'mp3_44100_128',
  });
  const chunks: Uint8Array[] = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}
```
`convert()` returns chunks even though "non-streaming" — iterate to assemble a Buffer. For lowest time-to-first-audio on the live path, `textToSpeech.stream(voiceId, {...})` exists; verify its signature against the installed `.d.ts` before relying on it (research could not confirm the cookbook page). For the hackathon, generate-then-play is sufficient since broadcasts are click-triggered.

### 7.2 Voices → personas table
One config object (`src/lib/personas.ts`): each persona = `{ voiceEnvVar, label, voiceSettings }`. The broadcast/Sr-Jr JSON emits a `speaker` string; the TTS layer normalizes (lowercase) and looks up the voiceId. **Keep `speaker` strings exactly matching persona labels or the lookup misses.**

| Persona | Env var | Suggested premade voice (verify at boot) | voice_settings (stability / similarity / style) |
| --- | --- | --- | --- |
| RJ Anchor | `VOICE_RJ_ANCHOR` | Daniel `onwK4e9ZLuTAKqWW03F9` | 0.45 / 0.75 / 0.10 |
| Patch Desk | `VOICE_PATCH_DESK` | Josh `TxGEqnHWrfWFTfGW9XjX` | 0.55 / 0.75 / 0.05 |
| Security Weather | `VOICE_SECURITY_WEATHER` | Adam `pNInz6obpgDQGcFmaJgB` | 0.40 / 0.75 / 0.15 |
| Merge Traffic | `VOICE_MERGE_TRAFFIC` | (pick distinct) | 0.45 / 0.75 / 0.10 |
| Senior Developer | `VOICE_SENIOR` | Antoni `ErXwobaYiN019PkySvjV` | 0.55 / 0.75 / 0.05 |
| Junior Developer | `VOICE_JUNIOR` | Charlie `IKne3meq5aSn9XLyUdCD` | 0.40 / 0.70 / 0.15 |
| Optimist | `VOICE_OPTIMIST` | Matilda `XrExE9yKIg1WjnnlVkGX` | 0.40 / 0.75 / 0.15 |
| Skeptic | `VOICE_SKEPTIC` | Adam (or distinct) | 0.30 / 0.75 / 0.20 |
| Nadia | `VOICE_NADIA` | Rachel `21m00Tcm4TlvDq8ikWAM` | 0.70 / 0.80 / 0.0 |

> Verify each ID at app startup with `el.voices.get(id)`; some premade voices get retired. If the plan exposes too few distinct voices, collapse Optimist/Skeptic onto the RJ voice and differentiate by tone in the prompt. `style > 0` adds latency — keep `style:0` on any live path.

### 7.3 Models
- `eleven_flash_v2_5` (~75ms): live broadcast / live agent path.
- `eleven_multilingual_v2` (higher quality, ~1–2s): pre-generated clips where latency is irrelevant.
- `eleven_v3` (expressive, research preview): **only** for `textToDialogue` (Senior-Junior single-call). Have a per-turn `convert()` + `Buffer.concat` fallback ready since v3 is preview.

### 7.4 Senior-Junior multi-voice
Primary: `el.textToDialogue.stream({ inputs: turns.map(t => ({voiceId: t.speaker==='Senior Developer'?SENIOR:JUNIOR, text: t.text})), modelId: 'eleven_v3', seed: 42 })` — one coherent clip with natural turn-taking. Fallback: per-turn `convert()` with the right voice, return per-turn `audioUrl`s, play sequentially (also lets the transcript sync per turn). For the hackathon the per-turn approach is the safer default because it integrates with the same BroadcastPlayer queue.

### 7.5 STT for human drops (P1)
`el.speechToText.convert({ file, modelId: 'scribe_v2', timestampsGranularity: 'none' })` → `{ text }`. Fallback: typed transcript (docs explicitly allow it), or OpenAI Whisper `whisper-1` if quota is out.

---

## 8. ElevenLabs Conversational Agent — Call-In (the resolved brain decision)

### 8.1 The decision
**PRIMARY: ElevenLabs built-in LLM + dynamic-variable context + server webhook tools.**
**UPGRADE (if time/latency budget allows): Custom-LLM endpoint backed by the Claude Agent SDK.**
**EMERGENCY FALLBACK: push-to-talk text → `/api/call-in/text` (reuses `runAgentText` with the call-in prompt).**

Reasoning, grounded in what the docs support:
- Both architectures are documented and supported by ElevenAgents. The custom-LLM path requires our `/api/elevenlabs-llm` route to implement the **OpenAI Chat Completions SSE contract** and translate Claude Agent SDK streaming output into OpenAI tool_call/SSE format. That adapter is real work and the **single riskiest dependency** for a sub-3-minute live demo (subprocess startup latency + format translation + must be publicly reachable via ngrok/Vercel).
- The built-in path needs **zero adapter**: we inject the entire station context (RepoAnalysis serialized) via `dynamicVariables` + per-session `overrides.agent.prompt`, register 3 webhook tools that read our in-memory store, and barge-in works natively. This reaches a working interruptible call-in fastest, which is the demo-critical requirement.
- The "deep agent" features the custom LLM would unlock (Senior-Junior duet, persona switching, Nadia) are **pre-generated broadcast segments**, not live-agent behaviors — so the built-in path loses nothing the demo needs.
- The custom-LLM upgrade is a clean, isolated swap later: flip the agent's LLM config to `custom_llm.url` pointing at `/api/elevenlabs-llm`, keep everything else. Build it only after the full demo runs end-to-end.

### 8.2 One agent, reused per station (do NOT create an agent per station/mode)
Create ONE ElevenAgents agent (dashboard or `POST /v1/convai/agents/create`). Inject per-session state at `startSession`:
- `dynamicVariables`: `station_id`, `branch_name`, `risk_level`, `recent_changes`, `risky_files`, `current_mode` → populate `{{var}}` placeholders in the agent's system prompt.
- `overrides.agent.prompt`: the full call-in system prompt (doc 06) + serialized station context. **Overrides must be ENABLED per-field in the agent's `platform_settings` or they're silently ignored.**
- `overrides.tts.voiceId`: the RJ voice (`VOICE_RJ_ANCHOR`).

### 8.3 Signed URL (server) + React client
```ts
// app/api/call-in/signed-url/route.ts (server — API key never reaches browser)
export async function GET(req: Request) {
  const r = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${process.env.ELEVENLABS_AGENT_ID}`,
    { headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! } });
  const { signed_url } = await r.json();
  return Response.json({ signedUrl: signed_url });   // valid ~15 min; mint fresh per session
}
```
```tsx
// client (granular hooks for perf; wrap subtree in <ConversationProvider>)
import { ConversationProvider, useConversationControls, useConversationStatus, useConversationMode } from '@elevenlabs/react';
function CallIn({ stationId, stationContext }: Props) {
  const { startSession, endSession, sendUserMessage } = useConversationControls();
  const { status } = useConversationStatus();
  const { mode } = useConversationMode();           // 'speaking' | 'listening'
  const onCall = async () => {
    await navigator.mediaDevices.getUserMedia({ audio: true });  // mic permission FIRST
    const { signedUrl } = await fetch(`/api/call-in/signed-url?stationId=${stationId}`).then(r=>r.json());
    await startSession({
      signedUrl,
      connectionType: 'webrtc',                     // lowest latency + native barge-in
      dynamicVariables: { station_id: stationId, /* ...serialized context */ },
      overrides: { agent: { prompt: { prompt: CALL_IN_SYSTEM + stationContext }, firstMessage: 'Great question, caller.' }, tts: { voiceId: RJ_VOICE } },
      clientTools: {                                // drive the UI live
        highlightFile: ({ filePath, startLine, endLine, reason }) => { setHighlight({filePath,startLine,endLine,reason}); return 'ok'; },
        showPatch: ({ patch, filePath }) => { setPatchOverlay({patch,filePath}); return 'ok'; },
        playStationSfx: ({ sound }) => { sfx.play(sound); },
      },
      onConnect: () => duckBroadcast(),             // store action: lower <audio>.volume to 0.15
      onDisconnect: () => resumeBroadcast(),
      onError: () => flipToTextFallback(),
    });
  };
  // ...buttons; on mode==='listening' also duck the broadcast
}
```

### 8.4 Interruption / ducking
Barge-in is native (WebRTC). We only manage the SEPARATE broadcast `<audio>` element: on `onConnect`/`mode==='listening'`, duck (volume 0.15) or pause; on `onDisconnect`, resume from the current segment. Keep the broadcast audio and the agent audio fully separate (mixing causes echo into the mic). `sendUserActivity()` pauses the agent ~2s if needed.

### 8.5 Tools
- **Client tools** (browser callbacks, names case-sensitive, must match agent config): `highlightFile`, `showPatch`, `playStationSfx` — these satisfy the 1:55 demo beat (call-in shows a patch). They work in BOTH built-in and custom-LLM modes.
- **Server/webhook tools** (`type:'webhook'` → `/api/tools/*`): `getStationState`, `getRiskyFiles`, `getSuggestedPatch`. Used in the built-in-LLM PRIMARY path so the agent can fetch fresh repo context. ElevenLabs calls these from its servers — must be publicly reachable (ngrok/Vercel for the demo; or rely on `dynamicVariables` so no live tool fetch is needed offline).

### 8.6 Custom-LLM upgrade contract (`/api/elevenlabs-llm`, build last)
Implement `POST /v1/chat/completions`-shaped: receive `{ messages, model, stream, tools, elevenlabs_extra_body:{stationId,mode} }`, fetch station context, build the Claude system prompt, call `query()` streaming, map Claude `text` deltas → OpenAI SSE `data: {choices:[{delta:{content}}]}\n\n`, map Claude `tool_use` → OpenAI `tool_calls`, terminate with `data: [DONE]\n\n`. Configure the agent's `custom_llm.url` to this deployed URL.

---

## 9. Frontend Component Tree + File Layout

```text
src/
  app/
    layout.tsx
    page.tsx                         # RadioDial (grid of StationCard from seed)
    station/[id]/page.tsx            # StationPage (wraps ConversationProvider)
    api/
      stations/route.ts
      station/[id]/route.ts
      analyze/route.ts
      broadcast/route.ts
      senior-junior/route.ts
      nadia/route.ts
      voice-drop/route.ts
      patch/route.ts
      call-in/
        signed-url/route.ts
        text/route.ts
      tools/
        get-station-state/route.ts
        get-risky-files/route.ts
        get-suggested-patch/route.ts
      elevenlabs-llm/route.ts        # custom-LLM upgrade (build last)
  components/
    RadioDial.tsx  StationCard.tsx  StationFrequencyDisplay.tsx
    NowPlayingPanel.tsx  BroadcastPlayer.tsx  TranscriptPanel.tsx
    CodePanel.tsx  DiffView.tsx  PersonaBadge.tsx
    ModeToggle.tsx  ActionBar.tsx
    GoLiveButton.tsx  CallInButton.tsx  PushToTalkText.tsx
    RecordDropButton.tsx  SeniorJuniorButton.tsx  NadiaButton.tsx
    StationFeed.tsx  FeedItem.tsx  TranscriptModeToggle.tsx
  lib/
    types.ts  store.ts  agent.ts  tts.ts  diff.ts  analyzer.ts
    prompts.ts  personas.ts  shiki.ts  demoMode.ts  demoData.ts
    manifest.ts  assertAuth.ts  segmentCombos.ts
  state/
    store.ts                         # (or keep in lib/store.ts) Zustand UI store
scripts/
  pregen.ts                          # generate /public/audio + manifest.json (run with tsx)
public/
  audio/                             # committed pre-generated MP3s + manifest.json
fixtures/
  stations.json  checkout.diff  expectedAnalysis.json  suggestedPatch.txt
```

### 9.1 Code panel (Shiki)
- Highlight: `codeToHtml(code, { lang:'ts', theme:'github-dark', decorations:[{start:{line:46,character:0}, end:{line:46,character:lineLen}, properties:{class:'codefreq-highlight'}}] })`. **Decorations are 0-indexed; the spec says "Line 47" → use line 46.** Re-run on each active segment's `codeRef`. CSS animates `.codefreq-highlight`.
- Patch: `transformerNotationDiff()` with `// [!code ++]` / `// [!code --]` annotations → `.diff.add` / `.diff.remove` CSS.
- `codeToHtml` is async — call in a Server Component or await in a client `useEffect` and store the HTML string; render via `dangerouslySetInnerHTML`. Reuse a `createHighlighter` singleton (`lib/shiki.ts`) to avoid reloading WASM grammar.

### 9.2 Sequential player + sync
`BroadcastPlayer` owns one `<audio>` ref and walks `broadcastQueue` (segments). On `ended`, increment index → store update → `TranscriptPanel` scrolls active line into view → `CodePanel` re-highlights from the new segment's `codeRef`. No word-level timing needed — segment granularity sells the effect. Pre-fetch next segment's audio to avoid gaps. Autoplay policy: first `play()` MUST be inside a user click (Go Live / Call In) — every demo audio beat is click-initiated. Fallback mode (no `audioUrl`): advance on a timer (~60ms/char).

### 9.3 Zustand store (UI)
Slices: `stations` + `currentStationId`; `broadcastQueue` + `currentSegmentIndex` + `playerStatus` (`idle|loading|playing|ducked|paused|stopped`); `callStatus` (`idle|connecting|live`); `mode`; `feed` (BroadcastItems incl. drops); `transcriptMode` (bool); `demoMode`. Actions: `selectStation`, `goLive(mode)`, `setMode`, `advanceSegment`, `stop`, `duckForCall`, `resumeAfterCall`, `addDrop`. Keep the `<audio>` element as a ref (not render state) to avoid re-render churn.

### 9.4 Mode toggle + segment combos
Optimist/Skeptic toggle re-calls `goLive(mode)` with the SAME station/diff (facts identical, tone changes); cache audio per `(stationId, mode)` so re-toggling is instant. Sr-Jr and Nadia are distinct buttons hitting `/api/senior-junior` and `/api/nadia`. Named segment combos from doc 03 are config, not separate endpoints (`src/lib/segmentCombos.ts`):
```ts
export const SEGMENT_COMBOS: Record<string, PersonaKey[]> = {
  morning_recap:    ['rj_anchor','optimist','merge_traffic'],
  pre_merge_review: ['rj_anchor','skeptic','patch_desk','security_weather'],
  onboarding:       ['senior','junior'],               // routes to /api/senior-junior
  founder_update:   ['rj_anchor','optimist','nadia'],
  incident_replay:  ['rj_anchor','skeptic','patch_desk','merge_traffic'],
};
```
`/api/broadcast` accepts `segmentType` to pick the persona ordering. Nadia is gated (risky PR / optimist-vs-skeptic disagreement), never always-on.

---

## 10. Repo Analyzer + Diff Parser + Demo Fixture

### 10.1 Diff parser (`src/lib/diff.ts`) — grounds line numbers
`parse-diff@0.12.0`: `parse(diff)` → `File[]` with `chunks[].changes[]` (`type:'add'|'del'|'normal'`, `ln`/`ln1`/`ln2`, `content`). Per file build `validLines` = union of add `ln` and normal `ln2` (every line that exists in the NEW file). Render the prompt as `"<lineNo>: <content>"` so the model literally sees citable line numbers. Strip the leading `+/-/space` marker from `content` for clean display but keep an `add` vs `context` flag.

### 10.2 Analyzer (`src/lib/analyzer.ts`) — tool-less, grounded, structured
Single-shot `runAgentJSON(REPO_ANALYZER_PROMPT, prompt, RepoAnalysisSchema)`. The prompt = station metadata + commits + PR + the line-numbered rendered diff + explicit instruction: "You may ONLY cite the line numbers shown in the LINES blocks; if a finding has no shown line, set startLine/endLine to null." Two-layer anti-hallucination: (a) no FS tools (`allowedTools:[]`), (b) post-validate — null any `riskyFiles[].startLine` not in the parser's `validLines` for that file.

```ts
const CodeReferenceSchema = z.object({
  filePath: z.string(), startLine: z.number().nullable(), endLine: z.number().nullable(),
  reason: z.string(), riskLevel: z.enum(['low','medium','high']),
});
export const RepoAnalysisSchema = z.object({
  stationId: z.string().optional(),
  repoSummary: z.string(), topStory: z.string(), riskLevel: z.enum(['low','medium','high']),
  recentChanges: z.array(z.string()), riskyFiles: z.array(CodeReferenceSchema),
  suggestedPatch: z.string().nullable(), reviewPriority: z.array(z.string()),
  managerSummary: z.string(), onboardingSummary: z.string(),
  releaseConfidence: z.object({ score: z.number(), label: z.string() }).optional(),
});
```

### 10.3 Demo fixture — checkout.ts null-deref bug
Seed 4 stations: Main 101.1 (low), Dev 102.3 (medium), Checkout 103.7 (high), Hotfix 911.0. The canonical bug lives in the dev/checkout diff: `app/api/checkout.ts` reads `user.subscriptionId` without a null guard; the demo highlights **Line 47**.

`fixtures/checkout.diff` — tune the `@@` offsets so the added `stripe.subscriptions.retrieve` call is **new-file line 47** (so the parser marks 47 citable):
```diff
diff --git a/app/api/checkout.ts b/app/api/checkout.ts
index 1a2b3c4..5d6e7f8 100644
--- a/app/api/checkout.ts
+++ b/app/api/checkout.ts
@@ -40,6 +40,9 @@ export async function POST(req: Request) {
   const body = await req.json();
   const userId = body.userId as string;

+  const user = await db.user.findUnique({ where: { id: userId } });
+
+  const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
   return Response.json({ ok: true, subscription });
 }
```
`fixtures/suggestedPatch.txt` (matches doc 04, rendered as a Shiki diff):
```diff
  const user = await db.user.findUnique({ where: { id: userId } });

- const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
+ if (!user?.subscriptionId) {
+   return Response.json({ error: "Subscription not found" }, { status: 404 });
+ }
+ const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
```
`fixtures/expectedAnalysis.json` — HARDCODED `RepoAnalysis` (riskLevel `high`, `riskyFiles:[{filePath:'app/api/checkout.ts', startLine:47, endLine:47, reason:'user can be null before reading subscriptionId', riskLevel:'high'}]`, the patch above). Return this if the live SDK call fails mid-demo.

### 10.4 GitHub path (P2 only, isolated)
`octokit` → either `pulls.get({owner,repo,pull_number, mediaType:{format:'diff'}})` (raw unified diff string; cast to string) or `repos.compareCommitsWithBasehead({basehead:'main...dev', mediaType:{format:'diff'}})`. Normalize to ONE unified-diff string → same `parseUnifiedDiff()` + analyzer. Webhook (`/api/github/webhook`, verify `X-Hub-Signature-256`) is the first thing to cut.

---

## 11. Fallback Ladder / Demo-Mode Design

`src/lib/demoMode.ts`:
```ts
export type DemoLevel = 'best' | 'safe' | 'emergency';
// best:      live LLM analysis + live agent call-in + live voice drop
// safe:      canned diff + live agent call-in + local voice drop   (DEFAULT for demo)
// emergency: pre-generated /public audio + typed call-in + static patch
export const demoConfig = {
  level: (process.env.NEXT_PUBLIC_DEMO_LEVEL as DemoLevel) ?? 'safe',
  liveBroadcast: false,   // false => serve /public/audio manifest
  liveCallIn: true,       // false => push-to-talk TEXT via sendUserMessage()/api/call-in/text
  liveVoiceDrop: true,    // false => record locally + canned transcript
  liveAnalysis: false,    // false => use fixtures/expectedAnalysis.json (riskiest live dep; default off)
};
// URL override: ?demo=emergency forces all-static (panic button)
```
Per-feature fallbacks (each reuses the SAME UI):
- **Call-in** → push-to-talk text input → `/api/call-in/text` (or `@elevenlabs/react` `textOnly:true` + `sendUserMessage`). Nearly free: same session, prop/UI flip.
- **Broadcast** → pre-generated MP3 from `/public/audio` keyed `stationId__golive__mode`, resolved via `Promise.race([live(), timeout(6000)])`.
- **Voice drop** → `MediaRecorder` → `URL.createObjectURL(blob)` for instant local playback (no server round-trip), canned/typed transcript.
- **Senior-Junior** → pre-generated multi-voice MP3 + on-screen turns + checklist.
- **GitHub** → pasted/hardcoded diff in `demoData.ts`.

Pre-generation (`scripts/pregen.ts`, run with `npx tsx`): generate the EXACT lines from doc 04 (Go Live default, Skeptic, 5-turn Sr-Jr, Nadia, human-drop bulletin) per persona voice → `/public/audio/*.mp3` + `manifest.json` (keyed `stationId__type__mode`, each with `url`, `transcript`, `highlights`/`turns`/`reviewChecklist`). **Commit the MP3s** so a fresh clone with no API key still demos. At end of the static phase the ENTIRE 3-min demo runs with zero live calls — that's the safety floor.

---

## 12. Phased Build Plan (parallelizable across agents)

Four tracks: **A = Backend Brain** (analyzer/broadcast/agent/prompts), **B = Voice Layer** (TTS/dialogue/STT/pregen), **C = Frontend Shell** (UI/store/player/Shiki), **D = Repo Analyzer & Fixtures** (diff parser/fixtures/store). Within a phase, tracks run concurrently; phase boundaries are sync points. The ordering is deliberately **fallback-first**: the static/canned demo exists before any live call.

### Phase 0 — Foundation (sync, ~1h, then fan out)
Goal: scaffold + shared contracts so all tracks can start.
Tasks (do together, then split): scaffold Next.js app; install deps; write `src/lib/types.ts` (data model), `src/lib/store.ts` (globalThis in-memory), `src/lib/personas.ts` (persona→voice map), `src/lib/prompts.ts` (doc-06 prompts verbatim), `src/lib/demoMode.ts`, `fixtures/stations.json` (4 stations) + `fixtures/checkout.diff` + `fixtures/expectedAnalysis.json` + `fixtures/suggestedPatch.txt`; lock the demo story per doc 04; create `.env.local` from the template (Section 14); run `claude setup-token` and `assertAuth.ts`.
Delivers: shared types, seed data, env, the bug fixture. **Parallelizable: false** (everyone needs these).

### Phase 1 — Static demo floor (parallel)
Goal: the full 3-minute demo runs from canned data + canned/real-but-static audio, zero live calls.
- **C (Frontend):** RadioDial + StationCard + StationPage; Zustand UI store; NowPlayingPanel + transport; CodePanel (Shiki highlight + DiffView via `transformerNotationDiff`); TranscriptPanel; BroadcastPlayer walking a queue from manifest; ModeToggle/ActionBar wired to `/public/audio` (fake-but-static); TranscriptModeToggle.
- **D (Repo Analyzer):** `lib/diff.ts` (parse-diff → validLines + rendered lines); `lib/analyzer.ts` skeleton returning `fixtures/expectedAnalysis.json` (no live call yet); seed store from fixtures; tune `checkout.diff` so the added line is exactly line 47.
- **B (Voice):** `lib/tts.ts` + `lib/personas.ts` voice verification at boot; `scripts/pregen.ts` producing `/public/audio/*.mp3` + `manifest.json` for Go Live default, Skeptic, Sr-Jr, Nadia, human-drop bulletin (uses Track A prompts via direct `runAgentText` calls or hardcoded demo scripts).
- **A (Brain):** `lib/agent.ts` (`runAgentText`/`runAgentJSON`); `RepoAnalysisSchema`; wire the doc-06 prompts; provide a `generateScript(stationId, mode)` used by pregen.
Delivers: P0 features 1 (Branch Stations), 2 (Go Live, static), 3 (diff analysis, canned), 4 (code highlight), 6 (Optimist/Skeptic, static), 9 (patch display). **Parallelizable: true.**
Sync gate: dial → Go Live plays → highlight → Skeptic swaps audio+transcript+highlight → Sr-Jr plays two voices → patch renders, all from manifest.

### Phase 2 — Live brain + live voice on the same UI (parallel)
Goal: replace canned with live, keeping the manifest as 6s-timeout fallback.
- **A (Brain):** live `/api/analyze` (structured JSON + post-validate citations), `/api/broadcast` (reuse cached analysis + mode fragment), `/api/senior-junior`, `/api/nadia`, `/api/patch`. Each wraps live in `Promise.race([live(), timeout(6000)])` → manifest fallback.
- **B (Voice):** live per-segment TTS in `/api/broadcast` (eleven_flash_v2_5); `textToDialogue` for Sr-Jr (with per-turn fallback); audio served from `/public/audio` or returned as object URLs.
- **C (Frontend):** swap `goLive`/Sr-Jr/Nadia buttons from manifest to live endpoints; cache per `(stationId, mode)` in store; loading states; pre-fetch next segment.
- **D:** `/api/stations`, `/api/station/[id]`; analysis cache keyed `stationId + sha1(diff)`.
Delivers: live versions of P0 2, 3, 6, 7 (Sr-Jr); P1 review priority + release confidence surfaced. **Parallelizable: true.**

### Phase 3 — Live call-in + human voice drops (parallel)
Goal: the two interactive beats.
- **B/A (Voice+Brain):** create the ElevenAgents agent (dashboard or create API) with overrides enabled + client tools + webhook tools; `/api/call-in/signed-url`; webhook tool routes `/api/tools/*`; `/api/call-in/text` fallback (reuses `runAgentText`). PRIMARY brain = built-in LLM + dynamic vars (Section 8).
- **C (Frontend):** `<ConversationProvider>` wrap; `CallInButton` (granular hooks, WebRTC, mic permission first, dynamicVariables + overrides, clientTools `highlightFile`/`showPatch`/`playStationSfx`); duck/resume broadcast on connect/disconnect; `PushToTalkText` fallback. `RecordDropButton` (MediaRecorder → local objectURL + multipart POST `/api/voice-drop`); `StationFeed`/`FeedItem` append.
- **A (Brain):** `/api/voice-drop` (STT via scribe_v2 or typed transcript → voice-drop summarizer prompt → BroadcastItem → bulletin TTS in RJ voice).
Delivers: P0 5 (call-in), 8 (human drop); P1 human-drop transcription. **Parallelizable: true.**

### Phase 4 — Polish, P1/P2, demo hardening (parallel)
Goal: make it shine and bulletproof.
- **C:** station jingle/SFX (pre-gen MP3 in `/public`), broadcast history feed (free from store), animations, `?demo=emergency` panic param, backup tab.
- **A/B:** Nadia gating logic; release-confidence gauge; (P2, only if time) custom-LLM `/api/elevenlabs-llm` SSE adapter as a clean swap; (P2) Octokit GitHub fetch behind a flag.
- **All:** rehearse 5x using the QA checklist (Section 15); airplane-mode test of `/public/audio`; verify `?demo=emergency` runs the full 3 min.
Delivers: P1 jingle/SFX/history/Nadia/release-confidence; P2 stretch (custom LLM, GitHub). **Parallelizable: true.**

> Cut order if time-constrained (doc 07): GitHub webhook → real branch fetch → phone call-in → multi-user channel → custom-LLM adapter → persistent DB. Never cut: radio concept, live voice, code highlight, call-in, Senior-Junior.

---

## 13. Demo Script → Clicks / Calls / Audio Mapping (doc 04)

| Time | Action (click) | API call | Audio / UI |
| --- | --- | --- | --- |
| 0:00 | (presenter speaks) | — | — |
| 0:15 | Show RadioDial → click DEV 102.3 | `GET /api/stations` (seeded) → StationPage | dial of 4 stations |
| 0:30 | Click **Go Live** | `POST /api/broadcast {stationId:dev, mode:'default'}` (or manifest in emergency) | RJ-voice TTS plays; TranscriptPanel streams; CodePanel highlights `app/api/checkout.ts` line 47 ("user can be null") |
| 0:55 | Click **Skeptic** | `POST /api/broadcast {stationId:dev, mode:'skeptic'}` (reuse cached analysis) | Skeptic-voice TTS, sharper script; same highlight |
| 1:20 | Click **Senior-Junior** | `POST /api/senior-junior {stationId:dev}` | alternating Senior/Junior voices; reviewChecklist shown |
| 1:55 | Judge clicks **Call In**, asks "What should I review first?" | `GET /api/call-in/signed-url` → `startSession(webrtc)` w/ RJ voice + station context | agent answers live; calls clientTool `showPatch` → PatchPanel renders the doc-04 null-guard diff |
| 2:35 | **Record** human drop | `MediaRecorder` → `POST /api/voice-drop` | feed shows "Developer Drop from Vishal" + playable original + summary; RJ-voice bulletin plays |
| 2:55 | (presenter closes) | — | final line: "CodeFreq is the first radio station for software teams." |

Backup ladder: live analysis+live agent+real drop (best) → preloaded diff+live agent+local drop (safe, default) → pre-gen audio+typed call-in+patch display (emergency). The clientTool `showPatch` MUST actually render or the 1:55 beat falls flat — wire and test it explicitly.

---

## 14. `.env.local` Template

```bash
# ---- Claude Agent SDK (MAX subscription) ----
CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...      # from `claude setup-token`
# ANTHROPIC_API_KEY=                          # MUST be unset/empty — silently overrides OAuth
CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
# CLAUDE_CODE_ENABLE_TELEMETRY=1              # optional: log total_cost_usd per call

# ---- ElevenLabs ----
ELEVENLABS_API_KEY=...                        # server-only (TTS + minting signed URLs)
ELEVENLABS_AGENT_ID=...                       # the ElevenAgents call-in agent id (safe to expose)
NEXT_PUBLIC_ELEVENLABS_AGENT_ID=${ELEVENLABS_AGENT_ID}  # only if using public agent fallback

# ---- Persona voices (verify each with el.voices.get at boot) ----
VOICE_RJ_ANCHOR=onwK4e9ZLuTAKqWW03F9
VOICE_PATCH_DESK=TxGEqnHWrfWFTfGW9XjX
VOICE_SECURITY_WEATHER=pNInz6obpgDQGcFmaJgB
VOICE_MERGE_TRAFFIC=...
VOICE_SENIOR=ErXwobaYiN019PkySvjV
VOICE_JUNIOR=IKne3meq5aSn9XLyUdCD
VOICE_OPTIMIST=XrExE9yKIg1WjnnlVkGX
VOICE_SKEPTIC=pNInz6obpgDQGcFmaJgB
VOICE_NADIA=21m00Tcm4TlvDq8ikWAM

# ---- Demo mode ----
NEXT_PUBLIC_DEMO_LEVEL=safe                   # best | safe | emergency

# ---- GitHub (P2 only) ----
# GITHUB_TOKEN=...
# GITHUB_WEBHOOK_SECRET=...
```

---

## 15. Rehearsal / QA Checklist

```text
[ ] unset ANTHROPIC_API_KEY confirmed; assertAuth boot guard passes (subscription token in use)
[ ] CLAUDE_CODE_OAUTH_TOKEN + ELEVENLABS_API_KEY + ELEVENLABS_AGENT_ID loaded (print masked at boot)
[ ] All 9 persona voice IDs resolve via el.voices.get() (no retired premade voice)
[ ] /public/audio MP3s + manifest.json committed and play offline (airplane-mode test)
[ ] ?demo=emergency forces all-static and the full 3-min demo still runs
[ ] checkout.diff offsets verified so the highlighted line is exactly 47 (matches UI "Line 47")
[ ] Mic permission granted in the EXACT demo browser profile beforehand
[ ] Audio output volume tested on the actual demo machine/room
[ ] Go Live: RJ voice plays; transcript scrolls; line 47 highlights
[ ] Skeptic toggle swaps audio + transcript + highlight (facts identical, tone sharper)
[ ] Senior-Junior plays as TWO distinct voices with on-screen turns + checklist
[ ] Call-in: live WebRTC answers one question AND text fallback answers the same
[ ] clientTool showPatch renders the checkout.ts null-guard diff during call-in
[ ] Human voice drop records, plays back locally, posts bulletin to station feed
[ ] ElevenAgents overrides ENABLED in dashboard (else prompt/voice overrides silently ignored)
[ ] Signed URL freshly minted per session (not stale >15 min)
[ ] Backup browser tab on emergency mode kept open
[ ] Browser refreshed; in-memory store re-seeded; final pitch memorized
[ ] Final pitch: "CodeFreq is the first radio station for software teams."
```

---

## 16. Open Decisions for the Human (confirm before coding)

1. **Claude auth in runtime:** confirm running on a local long-lived `next dev`/`next start` process with `CLAUDE_CODE_OAUTH_TOKEN` (MAX subscription), `ANTHROPIC_API_KEY` unset. Accept the ToS note (OAuth in a server app is technically out of policy; fine for a local demo). If deploying publicly, switch to a pay-as-you-go API key.
2. **Call-in brain:** confirm the PRIMARY = ElevenLabs built-in LLM + dynamic-variable context + webhook tools (fastest to barge-in, no adapter), with the custom-LLM `/api/elevenlabs-llm` Claude adapter as a P2 upgrade. (Alternative: go custom-LLM-first if you want Claude reasoning in the live loop and can absorb the latency + adapter risk.)
3. **Demo input:** confirm pasted/hardcoded diff (checkout.ts bug) as the demo source; treat real GitHub fetch/webhook as cut-first P2.
4. **ElevenLabs voices:** pick and verify 9 distinct premade voice IDs in the dashboard (or accept collapsing Optimist/Skeptic onto the RJ voice if the plan exposes too few). Provide the IDs for the env template.
5. **Voice-drop transcription:** ElevenLabs scribe_v2 STT vs typed transcript for the demo — decide based on rehearsal latency (typed is an accepted fallback).
6. **Sr-Jr audio:** `textToDialogue` (eleven_v3, research preview) single-call vs per-turn `convert()` (safer, integrates with the player queue). Recommend per-turn for the demo.
7. **Call-in transport:** WebRTC (lower latency, native barge-in, default) vs WebSocket signed URL — confirm the plan/agent supports WebRTC token minting; `get-signed-url` is WebSocket, WebRTC needs the conversation-token endpoint.
8. **ElevenLabs plan/quota:** confirm the account tier covers ~30 min of agent conversation + ~25k TTS characters for the demo (free tier ≈ 10–15 min agent time).
```
