# Research: Full Spec-to-Architecture Mapping (Features, Data Model, Endpoints, Personas, Demo)

## Summary

CodeFreq = GitHub repo as FM radio network (repo=network, branch=station, commit=update, PR=breaking news, risk=alert). All 7 product docs are internally consistent and map cleanly to the locked stack. Buildable in a day as ONE Next.js (App Router) app with an in-memory/JSON store seeded from a pasted diff — no DB, no real GitHub fetch for the demo. Everything reduces to: (1) Claude Agent SDK `query()` for ALL text generation; (2) ElevenLabs TTS `convert()` for ALL pre/on-demand broadcast audio (one voiceId per persona); (3) ElevenAgents (`@elevenlabs/react` `useConversation` + server signed-URL route + client tools) for the ONE interruptible call-in; (4) browser MediaRecorder for human drops.

Grounded facts: `@anthropic-ai/claude-agent-sdk` `query({prompt,options})`; MAX auth via `CLAUDE_CODE_OAUTH_TOKEN` (no API key); model `claude-opus-4-8`. `@elevenlabs/react` (`useConversation`/`ConversationProvider`) for call-in; `@elevenlabs/elevenlabs-js` (`ElevenLabsClient`) for TTS + `conversationalAi.conversations.getSignedUrl`. Per-session prompt/voice injected via `useConversation({ overrides })`. ONE reused agent, not one per station.

## Key Findings

### Claude Agent SDK exact API + MAX auth
`query()` returns AsyncGenerator<SDKMessage>; read `m.type==='result'` → `m.result`. For pure text gen set `settingSources:[]`, `disallowedTools:['Bash','Write','Edit','Read','Glob','Grep']`, `maxTurns:1`. MAX auth via `CLAUDE_CODE_OAUTH_TOKEN` (subscription credit, not per-token); do NOT set `ANTHROPIC_API_KEY`. Model may wrap JSON in ```json fences — strip before parse (or use `outputFormat.json_schema`).

### ElevenLabs TTS exact API
`new ElevenLabsClient({apiKey}).textToSpeech.convert(voiceId, {text, modelId:'eleven_multilingual_v2', outputFormat:'mp3_44100_128'})` → async-iterable Uint8Array → collect to Buffer. Multi-persona broadcast = N convert() calls played sequentially. Server-side only via `/api/broadcast`.

### ElevenAgents call-in
`@elevenlabs/react` `ConversationProvider` + `useConversation()`. `startSession({signedUrl})` (WS) or `{conversationToken}` (WebRTC) or `{agentId}` (public). State: `status`, `isSpeaking`, `isListening`, `mode`; `setMuted()`, `sendUserActivity()`. Server mints signed URL via `conversationalAi.conversations.getSignedUrl({agentId})` (15-min expiry). Barge-in native. Reuse ONE agent; inject context+voice+firstMessage via `overrides` (must be enabled in dashboard). clientTools (`highlightFile`, `showPatch`) drive the UI live. Fallback: push-to-talk text → `/api/call-in/text`.

### P0 feature inventory (endpoint × component × prompt × voice)
1. Branch Stations — RadioDial/StationPage; store; no LLM/voice.
2. Go Live — `/api/broadcast`; NowPlaying+CodeViewer; broadcast prompt + `{{mode}}`; TTS per segment.
3. PR/diff analysis — `/api/analyze`; CodeViewer; repo analyzer prompt; no voice.
4. Synced code highlight — CodeReference in broadcast `highlight`/RepoAnalysis.riskyFiles → CodeViewer; data plumbing only.
5. Call-in — `/api/call-in/signed-url` (+ text fallback); CallInButton; ElevenAgents + call-in prompt.
6. Optimist/Skeptic — `/api/broadcast` mode param; ModeToggle; broadcast prompt + fragments; TTS in mode voice. **Reuse cached analysis** — don't re-analyze on flip.
7. Senior-Junior — `/api/senior-junior`; SeniorJuniorPanel; Sr-Jr prompt → turns[]+reviewChecklist; alternating voices.
8. Human drop — `/api/voice-drop`; VoiceDropRecorder (MediaRecorder); summarizer prompt; bulletin TTS in RJ voice; STT/typed transcript.
9. Patch — field `suggestedPatch` on RepoAnalysis (NOT a separate endpoint); PatchPanel; spoken by Patch Desk; surfaced live via clientTool `showPatch`.

### P1/P2 feasibility
P1: jingle/SFX (pre-gen MP3 in /public), drop transcription (ElevenLabs STT or typed), broadcast history (free from store), Nadia (`/api/nadia` → coach prompt), review priority (already in RepoAnalysis), release confidence (small schema+prompt add). P2 (cut-first): GitHub webhook, phone call-in, GitHub comment posting, Slack feed, multi-repo, per-user voice identities. Cut GitHub realtime + phone first.

### Data model
Use doc-05 types; add `onboardingSummary` + `releaseConfidence` to RepoAnalysis. Store = module-level globalThis-stashed Maps keyed by id; seed 4 stations + demo diff at import. Resets on restart/cold start — run on a long-lived process, not serverless.

### Endpoint contracts
`/api/analyze {branch,diff} → {station,analysis}` (cache by stationId+diffHash). `/api/broadcast {stationId,mode,segmentType?} → {script,highlights}` (reuse analysis; TTS per segment). `/api/voice-drop` multipart → `{transcript,summary,broadcastItem,bulletinAudioUrl}`. `/api/senior-junior {stationId} → {turns,reviewChecklist}`. `/api/nadia {stationId} → {coachSegment,teamAction,managerUpdate,audioUrl}`. `/api/patch {stationId,filePath?,issue?} → {diff,explanation}`. `/api/call-in/signed-url?stationId= → {signedUrl}`. `/api/call-in/text {stationId,question} → {answer,highlight?,patch?}`. `/api/stations → Station[]`; `/api/station/:id → {station,analysis,broadcasts}`.

### 9 personas → voice + prompt (lib/personas.ts)
RJ Anchor→VOICE_RJ_ANCHOR (host + live call-in); Patch Desk→VOICE_PATCH_DESK (suggestedPatch); Security Weather→VOICE_SECURITY_WEATHER; Merge Traffic→VOICE_MERGE_TRAFFIC; Senior→VOICE_SENIOR + Junior→VOICE_JUNIOR (Sr-Jr prompt); Optimist→VOICE_OPTIMIST + Skeptic→VOICE_SKEPTIC (broadcast `{{mode}}` + fragments); Nadia→VOICE_NADIA (coach prompt). Live call-in reuses RJ voice. TTS maps `segment.speaker` string → voiceId — keep speaker strings exactly matching persona keys (normalize/lowercase). Use doc-06 prompt text verbatim as systemPrompt.

### Mode toggles + segment combos
Modes = single `/api/broadcast` param selecting the prompt fragment (same facts, different lens, different lead voice). The 5 named combos (doc 03) = ordered persona lists (`SEGMENT_COMBOS` config), not separate endpoints: Morning Recap [RJ,Optimist,Merge Traffic]; Pre-Merge Review [RJ,Skeptic,Patch Desk,Security Weather]; Onboarding [Senior,Junior(,Nadia)] → /api/senior-junior; Founder Update [RJ,Optimist,Nadia]; Incident Replay [RJ,Skeptic,Patch Desk,Merge Traffic]. Nadia gated (risky PR / optimist-vs-skeptic disagreement), never always-on.

### Demo script → clicks/calls/audio
0:00 opening; 0:15 dial → DEV 102.3; 0:30 Go Live → `/api/broadcast{dev,default}` → RJ TTS + highlight checkout.ts L47; 0:55 Skeptic → `/api/broadcast{dev,skeptic}` (cached) → sharper; 1:20 Sr-Jr → `/api/senior-junior{dev}`; 1:55 judge Call In → signed-url → startSession → answers + clientTool showPatch → PatchPanel; 2:35 record drop → `/api/voice-drop` → feed + bulletin; 2:55 close. Pre-seed dev analysis + pre-gen default/skeptic audio. clientTool showPatch MUST render. Backup ladder: best → safe (default) → emergency.

### Voice-layer interrupt/duck + fallbacks
Two audio paths: (A) broadcast = your `<audio>` (controllable, duck/pause); (B) call-in = ElevenAgents WebRTC (native barge-in). On call start, duck broadcast (volume 0.15) / pause; resume on endSession. Don't make broadcast TTS interruptible via ElevenAgents (conflates paths). Autoplay: first play must be a user click (every demo beat is). Fallbacks: call-in→text; broadcast→pre-gen /public; drop→record local + typed transcript; Sr-Jr→transcript + play; GitHub→pasted diff.

## Recommended Approach
Build ONE Next.js app, demo-driven off doc 04, in dependency order: static shell + store → brain (lib/agent.ts + analyze/broadcast) → voice out (lib/tts.ts) → call-in (signed-url + useConversation overrides + clientTools) → drops (MediaRecorder + voice-drop) → Sr-Jr → P1 + polish. Persona→voice in one config. Protect the demo: every live feature has a fallback.

## Packages
`@anthropic-ai/claude-agent-sdk`, `@elevenlabs/elevenlabs-js`, `@elevenlabs/react`, `zod`, `next`+`react`+`react-dom`, `tailwindcss`, `shiki` (or `@monaco-editor/react`).

## Env vars
`CLAUDE_CODE_OAUTH_TOKEN`, `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID`, 9 voice IDs (VOICE_*).

## Open questions
- ElevenLabs streaming method name (`textToSpeech.stream`) — verify against installed `.d.ts`.
- Confirm CLI installed + OAuth honored in run env; confirm MAX credit drawn when only OAuth set.
- Agent SDK vs lighter `@anthropic-ai/sdk` Messages for pure JSON if OAuth path is fragile.
- ElevenAgents overrides must be ENABLED in dashboard or silently ignored.
- Drop transcription: ElevenLabs STT vs typed.
- WebRTC (token) vs WebSocket (signedUrl) for call-in.
- Enough distinct voices on the plan (need ~9; else collapse Optimist/Skeptic onto RJ).

## Source URLs
- https://code.claude.com/docs/en/agent-sdk/typescript
- https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk
- https://elevenlabs.io/docs/eleven-agents/libraries/react
- https://elevenlabs.io/docs/eleven-agents/customization/authentication
- https://elevenlabs.io/docs/api-reference/text-to-speech/convert
