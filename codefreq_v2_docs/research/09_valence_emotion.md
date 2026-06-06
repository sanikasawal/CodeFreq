# ValenceAI Emotion Loop — Wiring Spec (CodeFreq)

> Supersedes the "Valence = no API" verdict in `08_integrations.md`. That research looked at the wrong
> company (valence.co leadership coaching). The user's Valence is **ValenceAI / getvalenceai.com** — a
> **voice emotion detection** API with real `valenceai` npm + pypi SDKs. Key = `VALENCE_API_KEY` in `web/.env.local`.

## SDK (verified from docs.getvalenceai.com)
```js
import { ValenceClient } from 'valenceai';            // npm i valenceai
const client = new ValenceClient();                   // reads VALENCE_API_KEY (or pass as 1st arg)
const r = await client.discrete.emotions('drop.wav'); // short-clip synchronous classification
// r = { main_emotion: "sad", confidence: 0.78, all_predictions: { angry, happy, neutral, sad, ... } }
```
REST alt: `POST https://api... /v1/discrete/emotion`, header `x-api-key: <key>`, body = the audio.
(The SDK example takes a FILE PATH. In a Next route we have a Blob → write to `os.tmpdir()` then pass the
path, OR hit the REST endpoint directly with the buffer + `x-api-key`.)

## The full pattern (from ValenceAI's onboarding email) — adapted to OUR stack
ValenceAI's example: emotion-tag the transcript → LLM picks a **responsive** tone → embed inline TTS tone
tags → TTS speaks it emotionally. Their example used **OpenAI + Cartesia SSML**. **We swap in our stack:**
- LLM = **Claude Agent SDK** (not OpenAI).
- TTS tone tags = **ElevenLabs v3 audio tags** (inline brackets like `[reassuringly] [warmly] [calm]
  [empathetically] [excited] [sighs] [chuckles]`), NOT Cartesia `<emotion>` SSML. **Requires the
  `eleven_v3` model** (the agent's voice is already "V3 Conversational"); flash/turbo ignore the tags.

### Responsive-tone rubric (do NOT mirror the dev's emotion — respond to it)
```
dev sounds → station/Nadia delivery tone
sad / disappointed  → empathetic, then warm/reassuring
angry / frustrated  → apologetic, calm, professional (de-escalate)
scared / anxious    → reassuring, calm
confused / uncertain→ patient, friendly
happy / excited     → friendly/content (acknowledge, don't over-match)
neutral             → friendly, professional
```
Valid ElevenLabs v3 tags to use: neutral, calm, content, friendly, professional, empathetically, warmly,
reassuringly, excited, happy, apologetically, patiently, concerned (+ [sighs],[chuckles] sparingly).

## Where it plugs into CodeFreq (build AFTER the core go-live lands)
1. **`lib/valence.ts`** — `detectEmotion(audio): { main_emotion, confidence, all_predictions }` (SDK via
   temp file, or REST). Graceful: returns null on failure.
2. **`/api/voice-drop`** — after capturing the drop audio + transcript: `detectEmotion()` → build a
   tagged transcript `"[sad] I pushed the auth refactor..."` → attach `emotion` to the `BroadcastItem`
   → generate the **station bulletin via Claude** with the emotion-responsive system prompt (below) →
   synthesize the bulletin with **`eleven_v3`** in the RJ (Blondie) voice so it's spoken in the chosen tone.
3. **`/api/nadia`** — pass the latest drop's emotion (or aggregate "station mood") into the Nadia prompt
   → emotion-aware coaching, delivered with v3 tone tags. (Still falls back to plain Claude-Nadia if no emotion.)
4. **UI** — emotion chip on the drop feed item ("🎙️ Drop from Vishal · sounds: stressed 78%"); optional
   "station mood" indicator on the On-Air page.
5. **(Optional) call-in agent** — pass detected emotion as a `dynamicVariable` so the live RJ responds
   empathetically (no re-synthesis; the v3 agent voice handles delivery).

## Adapted Claude system prompt (station producer, emotion-responsive, ElevenLabs v3 tags)
```
You are CodeFreq's station producer. A developer left a voice drop for a branch station; the transcript
is tagged with ValenceAI-detected emotion in brackets, e.g. "[sad] I pushed the auth refactor".
Write a short Code Freak FM bulletin that RESPONDS to the developer's emotion (do NOT mirror it — use the
responsive-tone rubric: sad→empathetic/reassuring, angry→apologetic/calm, anxious→reassuring,
confused→patient, happy→friendly, neutral→professional). Embed ElevenLabs v3 audio tags inline,
placed immediately before the sentence they apply to, e.g. "[reassuringly] Checkout is close.".
Stay in radio-host voice, never generic-chatbot. Keep it under ~3 sentences. Mention the branch + what to
review if relevant. Valid tags: [neutral][calm][content][friendly][professional][empathetically][warmly]
[reassuringly][excited][happy][apologetically][patiently][concerned] (+ [sighs]/[chuckles] sparingly).
```

## Demo-safety
- All optional: if `VALENCE_API_KEY` is unset or detection/v3 fails, fall back to the plain bulletin
  (no tags, flash voice) — the voice-drop beat never breaks.
- v3 is higher-latency/alpha → use it for the drop bulletin + Nadia (click-triggered, latency OK), not the
  live call-in loop.
