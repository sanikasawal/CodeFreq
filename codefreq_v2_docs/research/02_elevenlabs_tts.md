# Research: ElevenLabs Text-to-Speech — Broadcast Audio

## Summary

The official SDK is **`@elevenlabs/elevenlabs-js`** (v2.30.0), with single-voice TTS (`textToSpeech.convert`/`.stream`), multi-speaker dialogue (`textToDialogue.convert`/`.stream`, eleven_v3), and STT (`speechToText.convert`, scribe_v2). For "broadcast starts within seconds" use `eleven_flash_v2_5` (~75ms) with streaming, played in-browser via fetch → blob URL → `new Audio()`. Senior-Junior is best done via `textToDialogue` (single call, natural turn-taking) with a per-turn `convert()` fallback. Six+ premade voices cover all personas. Pre-generating critical demo audio to `/public` is the demo-safety fallback. **Use only `@elevenlabs/elevenlabs-js`** — the community `elevenlabs`/`elevenlabs-js` packages are different.

## Key Findings

### SDK init
```ts
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
const elevenlabs = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });
```
The exported `play()` helper is server-side only (needs mpv+ffmpeg) — for browser, pipe through a Next.js route.

### TTS methods
- `textToSpeech.convert(voiceId, req)` → ReadableStream<Uint8Array> (full audio).
- `textToSpeech.stream(voiceId, req)` → ReadableStream (lower TTFB). Use for "starts within seconds".
- `convertWithTimestamps` / `streamWithTimestamps` → char-level alignment (for word-synced highlight).
```ts
const audioStream = await elevenlabs.textToSpeech.stream(voiceId, {
  text, modelId: "eleven_flash_v2_5", outputFormat: "mp3_44100_128",
  voiceSettings: { stability:0.5, similarityBoost:0.75, style:0.0, useSpeakerBoost:true },
  optimizeStreamingLatency: 3,   // 0–4; 3 = good balance
});
return new Response(audioStream as unknown as BodyInit, { headers: { "Content-Type":"audio/mpeg" } });
```

### Browser playback
- Simple (demo-safe): fetch route → `response.blob()` → `URL.createObjectURL(blob)` → `new Audio(url).play()`; `audio.onended` revokes URL. Waits for full download.
- Streaming (sub-second): PCM (`pcm_44100`) + Web Audio API scheduled BufferSource nodes (Int16→Float32 /32768, AudioBuffer, schedule at nextPlayTime). MP3 can't be decoded chunk-by-chunk without MSE. For the hackathon use simple blob playback with `mp3_44100_128`.

### Models / latency
- `eleven_flash_v2_5` (~75ms, 32 langs, 40k char, 50% cheaper): live broadcast.
- `eleven_multilingual_v2` (higher quality, ~1–2s, 10k char): pre-generated fallback.
- `eleven_v3` (expressive, research preview, 5k char): `textToDialogue` only.
- `eleven_flash_v2` (English-only, ~75ms): cheaper English option.

### Voice settings
`stability` (lower=expressive), `similarityBoost`, `style` (adds latency >0), `useSpeakerBoost`, `speed`. RJ 0.45/0.75/0.1; Skeptic 0.30/0.75/0.20; Nadia 0.70/0.80/0.0; Senior 0.55/0.75/0.05; Junior 0.40/0.70/0.15. Keep `style:0` on any live path.

### Premade voice IDs (verify at boot with `voices.get`)
```ts
export const VOICE_IDS = {
  rjAnchor:"onwK4e9ZLuTAKqWW03F9", patchDesk:"TxGEqnHWrfWFTfGW9XjX",
  securityAlert:"pNInz6obpgDQGcFmaJgB", seniorDev:"ErXwobaYiN019PkySvjV",
  juniorDev:"IKne3meq5aSn9XLyUdCD", nadia:"21m00Tcm4TlvDq8ikWAM", optimist:"XrExE9yKIg1WjnnlVkGX",
};
```
Some IDs may be legacy/retired — call `voices.get(id)` for each at startup; fall back to `voices.search()`.

### Multi-speaker dialogue (Senior-Junior)
`textToDialogue.convert/stream({ inputs:[{voiceId,text},...], modelId:'eleven_v3', seed:42 })` — single coherent clip, natural turn-taking. Max 10 voices, 2000 chars/request. Superior to per-line concat. **Fallback** (v3 is preview): per-turn `convert()` + `Buffer.concat`. Audio tags like `[excited]` work in text.

### STT for human drops (P1)
`speechToText.convert({ file, modelId:'scribe_v2', timestampsGranularity:'none' })` → `{ text, languageCode, words[] }`. Optional `diarize`, `keyterms` (bias to repo terms). Supports MP3/WAV/FLAC/OGG/MP4/WebM. scribe_v2 is not real-time (that's scribe_v2_realtime). Fallback: OpenAI Whisper `whisper-1`, or typed transcript.

### Output format
`mp3_44100_128` for all browser audio. `pcm_44100` only for Web Audio streaming. `mp3_44100_192` for pre-gen disk clips. Opus for WebSocket realtime.

### Caching / pre-generation
In-memory `Map<string,Buffer>` keyed by `hash(text+voiceId+model)`; check before calling ElevenLabs. For demo day, `scripts/pregen.ts` writes all critical demo audio to `/public/audio/*.mp3` + `manifest.json`; client falls back to static URL if dynamic call fails/takes >5s. Commit the MP3s. Keep segments <500 chars.

## Recommended Approach
1. `npm i @elevenlabs/elevenlabs-js`; singleton client in `lib/tts.ts`.
2. Hardcode `VOICE_IDS` + `VOICE_SETTINGS` for 9 personas; verify at boot.
3. `/api/tts` (or per-segment in `/api/broadcast`): `textToSpeech.stream(voiceId, {text, modelId:'eleven_flash_v2_5', outputFormat:'mp3_44100_128', optimizeStreamingLatency:3})` → Response; client blob playback.
4. Sr-Jr: `/api/senior-junior` → `textToDialogue.stream` (or per-turn convert fallback).
5. Human drops: MediaRecorder → `/api/voice-drop` multipart → `speechToText.convert` → transcript.
6. Nadia: same `/api/tts` with Rachel voice, stability 0.70.
7. Pre-gen + static fallback (>5s timeout → `/audio/*.mp3`); commit MP3s.
8. Long broadcasts: split at sentence boundaries, use `previous_text`/`next_text` for prosody.

## Packages
`@elevenlabs/elevenlabs-js@2.30.0`

## Env vars
`ELEVENLABS_API_KEY`

## Open questions
- Verify Daniel/Charlie voice IDs still active at demo day (`voices.get`).
- eleven_v3 / textToDialogue stability — have per-turn fallback.
- Quota for ~25k demo characters on the account tier.
- `optimizeStreamingLatency` integer vs enum form in installed SDK.

## Source URLs
- https://github.com/elevenlabs/elevenlabs-js
- https://raw.githubusercontent.com/elevenlabs/elevenlabs-js/main/reference.md
- https://elevenlabs.io/docs/overview/models
- https://elevenlabs.io/docs/api-reference/text-to-speech/convert
- https://elevenlabs.io/docs/api-reference/text-to-dialogue/convert
- https://elevenlabs.io/docs/api-reference/speech-to-text/convert
- https://elevenlabs.io/docs/overview/capabilities/text-to-dialogue
