# Research: Frontend Architecture (Next.js App Router + React + Tailwind)

## Summary

Greenfield Next.js (App Router) + React + Tailwind build. UI = a radio dial of branch stations → station page with Now-Playing, a transcript that scrolls in sync with audio, a Shiki code-highlight/diff panel driven by broadcast segments, Optimist/Skeptic toggles, and action buttons. Recommendations: (1) **Shiki not Monaco** — server-side `codeToHtml`, zero client JS, `decorations` for line highlight, `transformerNotationDiff` for the patch. (2) Single sequential **BroadcastPlayer** walking a segment queue; `onended` advances, scrolls transcript, re-renders the Shiki decoration — segment-level sync is enough, no word timing. (3) **Zustand** global store. (4) `@elevenlabs/react` (`ConversationProvider` + granular hooks `useConversationControls`/`useConversationStatus`) for call-in; on startSession duck/pause the broadcast, resume on disconnect. (5) A **text fallback for every voice feature**.

## Key Findings

### Shiki vs Monaco — pick Shiki
Read-only highlighter, ahead-of-time/server, zero client JS, HAST-based, supports diff + programmatic range highlight. Install `npm i shiki @shikijs/transformers`. Core: `await codeToHtml(code, {lang, theme, transformers, decorations})` → HTML string rendered via `dangerouslySetInnerHTML`. Call in a Server Component or await in a client `useEffect` + store the string. Reuse a `createHighlighter({themes,langs})` singleton to avoid reloading WASM.

### Line/range highlight (audio-sync mechanism)
`decorations` option: 0-indexed `{line,character}` start/end + `properties.class`. **Decorations are 0-indexed; spec "Line 47" → line 46.** Re-run `codeToHtml` with new decorations when the player advances; CSS animates `.codefreq-highlight`. Ranges must not overlap or Shiki throws. (Alt: `transformerMetaHighlight` with `{47}` meta, but `decorations` is cleaner for dynamic line numbers.)
```css
.codefreq-highlight { background: rgba(255,80,80,.18); box-shadow: inset 3px 0 0 #ff5050; transition: background .3s; }
```

### Patch diff via @shikijs/transformers
`transformerNotationDiff()` reads trailing `// [!code ++]` / `// [!code --]` → `.diff.add`/`.diff.remove` (CSS-colored; the comment is stripped from output). Backend's suggestedPatch should emit annotated code, or the frontend builds it. Siblings: NotationHighlight/WordHighlight/Focus/ErrorLevel, MetaHighlight.

### @elevenlabs/react (call-in)
Current: `@elevenlabs/react` (`ConversationProvider` + granular hooks; old `@11labs/react`/`ElevenLabsProvider` replaced). Wrap subtree in `<ConversationProvider agentId>`; `useConversationControls()`→{startSession,endSession}; `useConversationStatus()`→{status: disconnected|connecting|connected}; `isSpeaking`, `isMuted`, volume setter, `useScribe`. Single `useConversation()` still exists (re-renders on any change — OK for hackathon). `startSession({agentId, connectionType:'webrtc'|'websocket', signedUrl, onConnect, onError, clientTools, overrides, textOnly})`. WebRTC = low latency + built-in barge-in. Private agent → mint signed URL server-side (never expose key). Granular hooks avoid full-tree re-renders. Mic permission on startSession.

### Duck/pause broadcast + resume
Call-in component flips store flags in ElevenLabs callbacks; BroadcastPlayer subscribes and reacts. `onConnect`→`duckForCall` (audio.volume=0.15 or pause); `onDisconnect`→`resumeAfterCall` (volume=1, play). Keep broadcast `<audio>` and agent audio fully separate (mixing → echo/feedback). Prefer ducking over hard pause. Resume from current segment.

### Sequential player + transcript sync
BroadcastPlayer owns one `<audio>` ref, walks broadcastQueue (segments `{id,persona,text,audioUrl,codeRef}`). On `ended`, `setIndex(i+1)` → store update → TranscriptPanel `scrollIntoView` active line → CodePanel re-highlights `codeRef`. No word timing. Pre-fetch next segment to avoid gaps. Autoplay blocked until a user gesture — Go Live IS the gesture (call play() inside the handler). Fallback (no audioUrl): advance on timer (~60ms/char).

### Voice-drop recording
MediaRecorder → Blob → multipart FormData → `/api/voice-drop` returns `{transcript,summary,broadcastItem}` appended to feed with inline `<audio>`. Use `URL.createObjectURL(blob)` for instant local playback. getUserMedia needs HTTPS/localhost; `mimeType:'audio/webm'` (check isTypeSupported); stop tracks on stop. Fallback: textarea to type the drop.

### ElevenLabs TTS (server)
`@elevenlabs/elevenlabs-js` `new ElevenLabsClient({apiKey})`; `textToSpeech.convert(voiceId,{text,modelId,outputFormat})` or `.stream`. One voiceId per persona. `/api/broadcast` generates per-segment audio. Key SERVER-ONLY.

### Next.js route handlers returning audio
`app/api/.../route.ts` POST/GET returns Web `Response` wrapping bytes/Buffer or ReadableStream, `Content-Type: audio/mpeg`. Prefer returning JSON `{script:[segments w/ text+codeRef], audioUrl}` (player needs transcript+codeRefs as data, not just bytes). `Cache-Control: no-store`.

### Zustand store
Slices: stations + currentStationId; broadcastQueue + currentSegmentIndex + playerStatus (idle|loading|playing|ducked|paused|stopped); callStatus (idle|connecting|live); mode; feed. Actions: selectStation, goLive(mode), setMode, advanceSegment, stop, duckForCall, resumeAfterCall, addDrop. Keep `<audio>` as a ref out of render state. Seed 4 stations in-memory.

### Mode toggle + segment buttons
Optimist/Skeptic toggle re-calls goLive(mode) with same station/diff (facts identical, tone changes). Sr-Jr/Nadia are distinct buttons requesting different broadcast types. Cache audio per (stationId,mode) so re-toggle is instant. Skeptic surfaces ≥1 concern; Optimist mentions risk constructively.

### Fallback UI states
Global `transcriptMode` switch. Call-in→push-to-talk textarea (or textOnly). Broadcast→pre-gen /public or timer-driven transcript+highlight. Drop→type instead of record. Sr-Jr→transcript + Play. Default fallbacks behind one toggle so a presenter can flip the whole app to transcript mode in one click.

## Recommended Approach
Scaffold `create-next-app --ts --tailwind --app`; add `zustand shiki @shikijs/transformers @elevenlabs/react @elevenlabs/elevenlabs-js`. Build static shell first → store → station layout (NowPlaying / CodePanel / Transcript / ActionBar) → CodePanel (decorations + diff) → BroadcastPlayer → wire GoLive → ModeToggle → Sr-Jr/Nadia → Call-In (ConversationProvider + signed URL + duck/resume) → RecordDrop → route handlers (TTS per persona) → transcriptMode fallbacks + pre-gen audio.

Component tree under `app/`: `layout.tsx`, `page.tsx` (RadioDial), `station/[id]/page.tsx`. `components/`: RadioDial, StationCard, StationFrequencyDisplay, NowPlayingPanel, BroadcastPlayer, TranscriptPanel, CodePanel, DiffView, ModeToggle, ActionBar, GoLiveButton, CallInButton (+PushToTalkText), RecordDropButton, SeniorJuniorButton, NadiaButton, StationFeed, FeedItem, PersonaBadge, TranscriptModeToggle. `lib/`: store.ts, shiki.ts, personas.ts, types.ts, seed.ts.

## Packages
`next` (15/16, App Router), `react`/`react-dom` (19), `tailwindcss` (4), `zustand` (^5), `shiki` (^3), `@shikijs/transformers` (^3), `@elevenlabs/react`, `@elevenlabs/elevenlabs-js`.

## Env vars
`ELEVENLABS_API_KEY` (server-only), `NEXT_PUBLIC_ELEVENLABS_AGENT_ID` (only if public agent; else server-minted signed URL), Claude Agent SDK auth (server-only, used by /api/broadcast and /api/voice-drop).

## Open questions
- Is the call-in agent PRIVATE? (Yes → server signed URL, not bare NEXT_PUBLIC agentId.)
- `/api/broadcast`: per-segment audioUrls (preferred for sync) vs one concatenated clip.
- Word-level timing (karaoke) is a stretch — segment-level is enough for the demo.
- Exact voiceId per persona — pick in ElevenLabs library, map in lib/personas.ts.
- Granular hooks (recommended for re-render perf) vs single useConversation (simpler).

## Source URLs
- https://github.com/elevenlabs/packages/blob/main/packages/react/README.md
- https://www.npmjs.com/package/@elevenlabs/react
- https://github.com/elevenlabs/elevenlabs-js
- https://elevenlabs.io/docs/api-reference/text-to-speech/convert
- https://shiki.style/packages/transformers
- https://shiki.style/guide/decorations
- https://nextjs.org/docs/app/api-reference/file-conventions/route
