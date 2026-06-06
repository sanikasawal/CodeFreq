# Research: ElevenLabs Conversational AI ("ElevenAgents") — Interruptible Call-In

## Summary

ElevenLabs rebranded "Conversational AI" as **ElevenAgents** (docs at `elevenlabs.io/docs/eleven-agents/*`; old `/docs/agents-platform/*` and `/docs/conversational-ai/*` 404). It supports a **custom LLM** endpoint via an OpenAI-compatible Chat Completions / Responses contract, so CodeFreq could route the agent brain to a Next.js route wrapping the Claude Agent SDK — OR use the built-in LLM with per-session context injection (the recommended primary for the hackathon; see PLAN.md Section 8). The React package is **`@elevenlabs/react`** (v1.6.4, backed by `@elevenlabs/client` v1.9.0 → `livekit-client` for WebRTC). **Interruption/barge-in is built-in and enabled by default.** Dynamic repo context is injected per-session via `dynamicVariables` (`{{var}}` placeholders) and `overrides`. Server tools (webhooks to our routes) and client tools (browser callbacks) are both available. Private-agent auth uses a server-minted **signed URL**. Fallback is text-only mode (`textOnly:true`, WebSocket, no mic).

## Key Findings

### Packages / versions
- `@elevenlabs/react@1.6.4` (React hooks) → `@elevenlabs/client@1.9.0` → `livekit-client@2.16.1`. Install `npm install @elevenlabs/react`. Peer `react >=16.8`.
- **Do not use deprecated `@11labs/react`.** Monorepo: github.com/elevenlabs/packages (MIT).
- Docs namespace changed to `/docs/eleven-agents/*` and `/docs/api-reference/*`.

### Custom LLM endpoint (route agent brain → Claude Agent SDK)
- Point the agent's `custom_llm.url` at your HTTPS endpoint implementing OpenAI Chat Completions (`POST /v1/chat/completions`, SSE `data: {json}\n\n` … `data: [DONE]\n\n`) or Responses API.
- Request body: `{messages, model, temperature(0.7), max_tokens, stream, user_id, elevenlabs_extra_body, tools}`. ElevenLabs injects its system tools into OpenAI `tools[]`.
- For CodeFreq: `/api/elevenlabs-llm` extracts `elevenlabs_extra_body.{stationId,mode}`, fetches station context, calls Claude Agent SDK, streams SSE back.
```jsonc
"custom_llm": { "url": "https://your-app/api/elevenlabs-llm", "model_id": "claude-opus-4-8", "api_type": "chat_completions", "api_key": { "env_var_label": "CLAUDE_API_KEY" } }
```
- Gotcha: must be publicly reachable (ngrok/Vercel). Configurable only via the Create/Update Agent REST API, not documented in the dashboard URL field. `dynamicVariables` are substituted into the system prompt on ElevenLabs' side; `elevenlabs_extra_body` is the only way to pass per-session data INTO the custom LLM.

### Agent creation (REST)
`POST https://api.elevenlabs.io/v1/convai/agents/create` (header `xi-api-key`). Body covers `conversation_config.agent.prompt` (prompt, llm, tools[], custom_llm), `.tts` (voice_id, model_id, speed, stability), `.turn` (turn_timeout 1–30s, turn_eagerness patient/normal/eager, soft_timeout_config), `.conversation` (max_duration_seconds, text_only). `platform_settings.overrides.conversation_config_override` enables which fields can be overridden per session. Returns `agent_id` → store as `ELEVENLABS_AGENT_ID`.

### Client SDK startup + auth
Three startSession modes: (1) public agent — pass `agentId`; (2) private via **signed URL** — server calls `GET /v1/convai/conversation/get-signed-url?agent_id=X` (xi-api-key), returns `{signed_url}` valid 15 min, client passes `signedUrl`; (3) private via **WebRTC token** — `GET /v1/convai/conversation/token?agent_id=X`, client passes `conversationToken`. Use signed URL for the hackathon. `ConversationProvider` must wrap any component using `useConversation*` hooks. Prefer granular hooks (`useConversationStatus`, `useConversationMode`) over the combined `useConversation` (re-renders on every change). Request mic permission BEFORE startSession or the call silently fails.

### Interruption / barge-in
Built-in, enabled by default via ElevenLabs' turn-taking model — no custom code. Configure via `conversation_config.turn`: `turn_timeout` (default 7), `turn_eagerness`, `soft_timeout_config` (filler audio for LLM latency). `sendUserActivity()` pauses the agent ~2s. `mode` ('speaking'|'listening') and `isSpeaking` drive UI; `onInterruption` fires on user interrupt. For CodeFreq: `turn_eagerness:'eager'`, duck the SEPARATE broadcast `<audio>` on `mode==='listening'`/`onInterruption`. VAD threshold tuning is NOT exposed; for a noisy room use push-to-talk text mode.

### Dynamic context per session
`dynamicVariables` (Record<string,string|number|boolean>) populate `{{var}}` in prompt/first message/tool params; `system__*` variables are auto and not client-overridable. `overrides` fully replace system prompt / first message / voice / language / TTS per session — **must be enabled per-field in `platform_settings`** or session init fails. For CodeFreq inject `station_id, branch_name, risk_level, recent_changes, risky_files, current_mode`; use `overrides.agent.prompt` for the full station prompt and `overrides.tts.voiceId` for the RJ voice.

### Server tools (webhooks)
`tools[]` entry `type:'webhook'` with `name`, `description`, `api_schema` (url, method, request/response body schemas). ElevenLabs calls your route when the LLM decides; `execution_mode` immediate/post_tool_speech/async; `disable_interruptions` per tool. For CodeFreq: `/api/tools/get-station-state`, `/api/tools/get-risky-files`, `/api/tools/get-suggested-patch`. Must be publicly reachable. If using custom LLM, your Claude backend handles tool calls directly — server tools become optional.

### Client tools (UI side effects)
Registered in `clientTools` of `useConversation`/`startSession`. Names/params case-sensitive, must match agent config. Blocking (`expects_response:true`) pauses the agent until your fn returns. For CodeFreq: `highlightFile`, `showPatch`/`displayPatch`, `playStationSfx`. Work in BOTH built-in and custom-LLM modes (ElevenLabs intercepts client tool calls and delivers to the SDK).

### Push-to-talk text fallback
`textOnly:true` in startSession → WebSocket, no mic, agent still TTS-responds. `sendUserMessage(text)` triggers a response; `sendContextualUpdate(text)` injects context silently (no response). `onAgentChatResponsePart({text})` streams transcript chunks.

### Pricing
Per-minute conversation, separate from TTS character credits: ~$0.08 (standard) / $0.10 (turbo) / $0.12 (premium) per min. With custom LLM you pay only ElevenLabs infra (voice+STT), not LLM. Free tier ~10–15 min. Set `max_duration_seconds` (e.g. 600) as a guard.

### Senior-Junior via call-in
ElevenAgents = single voice per session and does NOT support mid-session voice switching. So Senior-Junior duets are **pre-generated broadcast segments** (two TTS calls stitched), NOT the live agent. Reserve the live agent for user questions/interruptions.

### Key callbacks
`onConnect({conversationId})`, `onDisconnect({reason})`, `onMessage` (user_transcript/agent_response/interruption), `onModeChange({mode})`, `onInterruption`, `onVadScore`, `onAudioAlignment` (char-level TTS timing — eleven_flash_v2 supports it; can sync code highlight to spoken words), `onAgentChatResponsePart`, `isSpeaking`.

## Recommended Approach (call-in)
1. Create ONE agent (REST or dashboard) with RJ voice, `turn_eagerness:'eager'`, overrides enabled for prompt+first_message, client tools registered, `max_duration_seconds:600`. (PRIMARY brain = built-in LLM + dynamic vars; custom LLM is the upgrade.)
2. `/api/call-in/signed-url` mints the signed URL server-side (key stays server).
3. React `CallInButton`: `ConversationProvider` + granular hooks; `startSession({signedUrl, connectionType:'webrtc', dynamicVariables, overrides:{agent.prompt, tts.voiceId}, clientTools})`; mic permission first.
4. Duck broadcast on connect/listening; resume on disconnect.
5. Text-only fallback: `textOnly:true` + `sendUserMessage`, or `/api/call-in/text`.
6. On station switch mid-call: `sendContextualUpdate(newContext)`.

## Packages
`@elevenlabs/react@1.6.4`, `@elevenlabs/client@1.9.0`, `livekit-client@2.16.1` (transitive), optional `elevenlabs` REST SDK.

## Env vars
`ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID`, `NEXT_PUBLIC_ELEVENLABS_AGENT_ID`, (custom-LLM) `CLAUDE_API_KEY` or MAX token.

## Open questions
- Does Claude Agent SDK streaming match OpenAI SSE exactly, or need a translation adapter? (Yes — needs an adapter; that's the custom-LLM risk.)
- Two Claude sub-agents in one SSE stream for Sr-Jr live? (Use pre-gen instead.)
- No VAD threshold tuning for noisy rooms — push-to-talk text is the mitigation.
- Do agent secrets need manual dashboard setup before the create API call?
- Is eleven_v3_conversational available for agents, or only standalone TTS? (Use eleven_flash_v2 for the agent.)

## Source URLs
- https://elevenlabs.io/docs/eleven-agents/overview
- https://elevenlabs.io/docs/eleven-agents/libraries/react
- https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm
- https://elevenlabs.io/docs/eleven-agents/customization/tools/server-tools
- https://elevenlabs.io/docs/eleven-agents/customization/tools/client-tools
- https://elevenlabs.io/docs/eleven-agents/customization/personalization/overrides
- https://elevenlabs.io/docs/api-reference/agents/create
- https://elevenlabs.io/docs/api-reference/conversations/get-signed-url
- https://github.com/elevenlabs/packages
- https://elevenlabs.io/pricing
