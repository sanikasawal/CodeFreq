# Research: Demo-Protection, Fallback Ladder, Scaffolding & Tooling

## Summary

The docs are explicit that the live demo must be protected ("voice latency kills the magic"), so build **fallback-first**: every live-voice feature gets a working downgrade, and the most fragile beats (Go Live, Skeptic re-tone, Senior-Junior) are PRE-GENERATED to `/public` and served as static files so they never depend on live latency. Center the design on a single global `demoMode` switch with three levels (Best → Safe → Emergency) plus per-feature toggles. Scaffold: `npx create-next-app@latest codefreq` (Next.js 16.2.x; App Router + TS + Tailwind + Turbopack are the recommended defaults), then add `@anthropic-ai/claude-agent-sdk` (brain, server-only), `@elevenlabs/elevenlabs-js` (server TTS), `@elevenlabs/react` (client call-in). Critical auth gotcha: auth order silently prefers `ANTHROPIC_API_KEY` over the subscription token — `unset ANTHROPIC_API_KEY` and use `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`). Build the static/canned "Emergency" path FIRST (the whole demo minus liveness), then layer live voice on top.

## Key Findings

### Single demoMode switch (core primitive)
One global config (env + URL override), three levels matching the docs' ladder + per-feature flags.
```ts
export type DemoLevel = 'best'|'safe'|'emergency';
export const demoConfig = {
  level: (process.env.NEXT_PUBLIC_DEMO_LEVEL as DemoLevel) ?? 'safe',
  liveBroadcast: false,  // false => serve /public/audio manifest
  liveCallIn: true,      // false => push-to-talk TEXT via sendUserMessage()
  liveVoiceDrop: true,   // false => record locally + canned transcript
  liveAnalysis: false,   // false => fixtures canned analysis (riskiest live dep; default off)
};
// ?demo=emergency forces all-static (panic button)
```
Default to `safe` (preloaded demo diff + live agent + local drop). Keep `liveAnalysis=false` by default — it's the riskiest single dependency and adds nothing the judges can verify.

### Per-feature fallback designs
- Call-in → push-to-talk TEXT via the SAME ElevenLabs session (`sendUserMessage`) — `@elevenlabs/react` supports voice + text on one session, so it's a prop/UI flip, not a separate path; if the agent is down, `/api/analyze`-style answer as transcript.
- Broadcast → pre-generated MP3 from `/public/audio` keyed station+segment+mode, resolved via `Promise.race([live(), timeout(6000)])`.
- Voice drop → MediaRecorder → `URL.createObjectURL(blob)` (instant, offline) + canned/typed transcript; no server round-trip in the demo.
- Senior-Junior → pre-generated multi-voice MP3 + Play + on-screen turns + checklist.
- GitHub → pasted/hardcoded diff in `demoData.ts` (checkout.ts null-user bug).
```ts
async function getBroadcast(stationId, mode) {
  if (demoConfig.liveBroadcast) { try { return await Promise.race([liveBroadcast(stationId,mode), timeout(6000)]); } catch {} }
  return manifest[`${stationId}__golive__${mode}`];
}
```

### Pre-generation / caching + key scheme
`scripts/pregen.ts` (run `npx tsx`) generates every demo-critical audio file into `/public/audio` + writes `manifest.json`. Served as static assets → zero TTS latency. Key by station+segment+mode for O(1) lookup from both the live route's catch block and the static UI. Pre-generate the EXACT doc-04 lines (Go Live, Skeptic, 5-turn Sr-Jr, human-drop bulletin), one ElevenLabs voiceId per persona so Sr-Jr is audibly two people. Commit the MP3s so a fresh clone / no-key env still demos.
```jsonc
{ "dev-1023__golive__default": { "url":"/audio/dev-1023__golive__default.mp3", "transcript":"...", "highlights":[{"filePath":"app/api/checkout.ts","startLine":47,"endLine":47}] },
  "dev-1023__golive__skeptic": { "url":"/audio/dev-1023__golive__skeptic.mp3", "transcript":"...", "highlights":[...] },
  "dev-1023__seniorjunior":   { "url":"/audio/dev-1023__seniorjunior.mp3", "turns":[...], "reviewChecklist":[...] } }
```

### Claude Agent SDK install/usage/model
`@anthropic-ai/claude-agent-sdk` bundles a native Claude Code binary (no separate install for runtime). Use async-iterator `query()`; server-side only (routes + pregen script). For plain JSON gen pass `allowedTools:[]` so it doesn't try Read/Bash. Model `claude-opus-4-8`, station-specific systemPrompt.
```ts
for await (const m of query({ prompt:`${REPO_ANALYZER_PROMPT}\n\nDIFF:\n${diff}`,
  options:{ model:'claude-opus-4-8', allowedTools:[], systemPrompt: REPO_ANALYZER_PROMPT } })) {
  if ('result' in m) out = (m as any).result;
}
```
Policy note: official docs say third-party apps are normally not permitted to use claude.ai/subscription login — but the user LOCKED subscription auth via `setup-token`, the documented path, covered by the new monthly Agent SDK credit (live 2026-06-15). Fine for a hackathon.

### Auth — the silent override gotcha
Precedence: cloud creds → ANTHROPIC_AUTH_TOKEN → ANTHROPIC_API_KEY → apiKeyHelper → CLAUDE_CODE_OAUTH_TOKEN → interactive login. Because API key ranks ABOVE the OAuth token, a stray `ANTHROPIC_API_KEY` silently bills API credits.
```bash
claude setup-token          # prints sk-ant-oat01-...
unset ANTHROPIC_API_KEY     # MUST
export CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...
```
Boot guard: `if (process.env.ANTHROPIC_API_KEY) throw new Error('unset it — it overrides the MAX token')`. Token is subscription-scoped, ~1yr; never ship client-side (brain calls live only in server routes + pregen).

### ElevenLabs TTS (broadcasts) — server-side
`@elevenlabs/elevenlabs-js` server-side (pregen + `/api/broadcast`). `eleven_flash_v2_5` (~75ms) for live/agent; `eleven_multilingual_v2` (quality) for pre-generated. `eleven_turbo_v2_5` deprecated.
```ts
const audio = await el.textToSpeech.convert(VOICE_RJ_ANCHOR, { text, modelId:'eleven_multilingual_v2', outputFormat:'mp3_44100_128' });
fs.writeFileSync(`public/audio/${key}.mp3`, Buffer.from(await audio.arrayBuffer()));
```
SDK auto-retries (default 2). Distinct voiceId per persona.

### ElevenLabs Conversational Agent (live call-in) — React + signed URL
`@elevenlabs/react`. One dashboard agent with the call-in prompt + station context; note `agent_id`. Private agent → server mints a short-lived signed WS URL (15 min); client connects with it. Same hook supports voice (WebRTC) + text (fallback).
```ts
// server: GET /v1/convai/conversation/get_signed_url?agent_id=...  (xi-api-key) → { signed_url }
const conversation = useConversation({ onConnect, onMessage, onError });
await conversation.startSession({ signedUrl, connectionType:'webrtc' });
// fallback: conversation.sendUserMessage(text)
```
Barge-in is native (WebRTC) — no VAD/interrupt logic to build. `agent_id` safe to expose; key stays server. Duck the broadcast `<audio>` in `onConnect`, resume on `endSession`. Mint fresh per session (don't cache >15 min).

### Project scaffold + layout
Next.js 16.2.x (App Router + TS + Tailwind + Turbopack defaults). Shiki (not Monaco) for the code panel. In-memory/JSON state (no DB). Agent SDK + elevenlabs-js are SERVER-ONLY (never import in client components — leaks keys, breaks bundle); only `@elevenlabs/react` is a client import. Turbopack default; `--webpack` is the escape hatch.
```
src/app/{page.tsx, station/[id]/page.tsx, api/{analyze,broadcast,voice-drop,elevenlabs/signed-url}/route.ts}
src/components/{RadioDial,StationCard,NowPlaying,CodeViewer(Shiki),TranscriptPanel,ModeToggle,CallInButton,VoiceDropRecorder,SeniorJuniorPlayer}
src/lib/{demoMode,demoData,manifest,agent,elevenlabs,prompts,assertAuth}.ts
src/state/store.ts ; scripts/pregen.ts ; public/audio/ (committed MP3s + manifest.json)
```

### Reordered build sequence (de-risk demo-critical path)
Build the STATIC/canned version of all 8 demo beats first, then add liveness — so at every cut you already have a full demo.
- H1 lock story + hardcode demoData.ts (diff, analysis, patch, all transcripts)
- H2 static shell (dial, station page, Shiki highlight, transcript)
- H3 audio player + Optimist/Skeptic/Sr-Jr toggles wired to /public/audio (FAKE first)
- H4 pregen.ts (Agent SDK → scripts, ElevenLabs → MP3s → /public + manifest) — REAL audio, still static. **End of H4: entire 3-min demo runs with ZERO live calls (safety floor).**
- H5 live call-in (signed-url + useConversation WebRTC + text fallback)
- H6 live /api/analyze + /api/broadcast with 6s-timeout fallback to manifest
- H7 human voice drop (MediaRecorder local + summarizer) + Nadia coach (P1)
- H8 polish (jingle, loading states, ?demo=emergency, backup tab)
- H9 rehearse 5x, test mic/volume/env, refresh browser
Do NOT build live analysis before the static shell — judges can't tell pre-gen from live audio; they CAN tell when nothing plays.

### Rehearsal / QA checklist (concrete)
unset ANTHROPIC_API_KEY + boot assertion · all 3 tokens loaded (masked print) · /public/audio plays offline (airplane test) · ?demo=emergency runs full demo · mic permission granted in the demo profile · audio volume tested in-room · Skeptic toggle swaps audio+transcript+highlight · Sr-Jr = two distinct voices + turns + checklist · call-in live AND text fallback both answer · patch diff renders for checkout.ts · drop records/plays/posts bulletin · signed URL fresh (<15 min) · backup tab on emergency · final pitch memorized. Test in the SAME browser profile (mic + autoplay are per-origin/profile); autoplay needs a user gesture (Go Live is a click).

## Recommended Approach
Build the static/canned Emergency path first (the whole demo minus liveness), then layer live voice. One `demoMode` switch (best|safe|emergency) + per-feature flags. Pre-generate all demo-critical audio to `/public/audio` + manifest, commit it. Server-only brain + TTS; client-only call-in hook. Boot-time auth guard. Rehearse 5x against the checklist.

## Packages
`next@16.2.x`, `react@19`/`react-dom@19`, `tailwindcss@4`, `@anthropic-ai/claude-agent-sdk` (model claude-opus-4-8), `@elevenlabs/elevenlabs-js` (eleven_flash_v2_5 / eleven_multilingual_v2), `@elevenlabs/react`, `shiki`, `tsx` (dev), `zustand` (optional).

## Env vars
`CLAUDE_CODE_OAUTH_TOKEN` (sk-ant-oat01-...), `ANTHROPIC_API_KEY` (must be UNSET), `ELEVENLABS_API_KEY` (server-only), `ELEVENLABS_AGENT_ID` (safe to expose), `NEXT_PUBLIC_DEMO_LEVEL` (best|safe|emergency; default safe).

## Open questions
- Exact ElevenLabs voice IDs per persona (pick in dashboard at build time).
- Inject station context via agent dynamic variables/overrides at startSession vs a fixed system prompt with canned analysis baked in (simpler).
- Live STT for drops (ElevenLabs/Whisper) vs typed/pasted transcript (docs allow either).
- Anthropic policy note: subscription/claude.ai login normally not allowed for third-party apps; user accepted subscription auth for the hackathon — confirm acceptable for the submission.

## Source URLs
- https://code.claude.com/docs/en/agent-sdk/overview
- https://github.com/anthropics/claude-agent-sdk-typescript
- https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
- https://github.com/elevenlabs/elevenlabs-js
- https://github.com/elevenlabs/packages/blob/main/packages/react/README.md
- https://elevenlabs.io/docs/agents-platform/api-reference/conversations/get-signed-url
- https://elevenlabs.io/docs/overview/models
- https://nextjs.org/docs/app/api-reference/cli/create-next-app
