// src/lib/tts.ts
// OWNED BY TRACK B (Voice Layer). PLAN.md §7. SERVER-ONLY (reads ELEVENLABS_API_KEY).
//
// VERIFIED against the installed @elevenlabs/elevenlabs-js@2.51.0 .d.ts (NOT guessed):
//   - new ElevenLabsClient({ apiKey })                                     (wrapper/ElevenLabsClient.d.ts)
//   - el.textToSpeech.convert(voiceId, BodyTextToSpeechFull)
//        -> HttpResponsePromise<ReadableStream<Uint8Array>>                (textToSpeech/Client.d.ts)
//   - el.textToDialogue.convert({ inputs: DialogueInput[], modelId, ... })
//        -> HttpResponsePromise<ReadableStream<Uint8Array>>  (NO voiceId positional arg)
//   - el.speechToText.convert({ file, modelId, ... }) -> { text, ... }     (wrapper/speechToText.d.ts)
//        NOTE: request field is `modelId` (REQUIRED), not `model`.
//   - el.voices.get(voiceId, request?) -> HttpResponsePromise<Voice>       (voices/Client.d.ts)
//   - VoiceSettings fields: stability / similarityBoost / style / useSpeakerBoost / speed
//        NOTE: camelCase (SDK serializes to snake_case). PLAN.md §7.2 used snake_case prose.
//   - convert() resolves to a web ReadableStream<Uint8Array>; Node 18+/22 streams are
//        async-iterable, so `for await (const chunk of stream)` assembles the Buffer.
//
// Corrections vs PLAN.md guesses are noted in the agent's `followups`.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';
import type { BroadcastSegment, SeniorJuniorResult } from './types';
import {
  personaForSpeaker,
  voiceIdFor,
  PERSONA_LIST,
  PERSONAS,
} from './personas';

// IMPORTANT (verified): the v2.51.0 ElevenLabsClient constructor THROWS if no
// API key is present. tts.ts is imported by brain routes AND by the static floor;
// constructing the client eagerly at module load would crash a keyless fresh
// clone running the committed-audio demo — the exact demo-protection failure we
// must avoid. So we construct LAZILY on first real use. Read-only callers that
// never synthesize (e.g. importing this module for its types) pay nothing.
let _el: ElevenLabsClient | undefined;

/** Server-only ElevenLabs client (lazy). Reads ELEVENLABS_API_KEY from env. */
export function getClient(): ElevenLabsClient {
  if (!_el) {
    _el = new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY });
  }
  return _el;
}

/**
 * Back-compat accessor: `el.textToSpeech.convert(...)` etc. still work, but the
 * underlying client is constructed lazily on first property access so a keyless
 * import never throws.
 */
export const el: ElevenLabsClient = new Proxy({} as ElevenLabsClient, {
  get(_target, prop, receiver) {
    return Reflect.get(getClient(), prop, receiver);
  },
});

// ---------------------------------------------------------------------------
// Generated-audio persistence (PLAN.md §5/§11). Routes synthesize at request
// time and persist the MP3 under public/audio/generated so the BroadcastPlayer
// can stream it back by URL. Mirrors the pregen file layout exactly.
// ---------------------------------------------------------------------------

/** Absolute path to web/public/audio/generated (created on first write). */
const GENERATED_DIR = path.join(
  process.cwd(),
  'public',
  'audio',
  'generated',
);

let _generatedDirReady = false;
async function ensureGeneratedDir(): Promise<void> {
  if (_generatedDirReady) return;
  await fs.mkdir(GENERATED_DIR, { recursive: true });
  _generatedDirReady = true;
}

/**
 * Persist MP3 bytes to public/audio/generated/<fileName> and return the public
 * URL ('/audio/generated/<fileName>') the client can fetch. Server-only.
 */
export async function persistMp3(
  fileName: string,
  bytes: Buffer,
): Promise<string> {
  await ensureGeneratedDir();
  await fs.writeFile(path.join(GENERATED_DIR, fileName), bytes);
  return `/audio/generated/${fileName}`;
}

/** Filesystem-safe speaker slug for generated audio file names. */
export function slugSpeaker(speaker: string): string {
  return speaker
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/** Quality model (pre-gen, latency irrelevant). */
const MODEL_QUALITY = 'eleven_multilingual_v2';
/** Low-latency model (live broadcast / live agent path). */
const MODEL_LIVE = 'eleven_flash_v2_5';
/** Expressive dialogue model (research preview) — only for textToDialogue. */
const MODEL_DIALOGUE = 'eleven_v3';
/** Expressive single-voice model — honors inline [audio tags] (ValenceAI loop). */
const MODEL_EXPRESSIVE = 'eleven_v3';
/** STT model (PLAN.md §7.5). */
const MODEL_STT = 'scribe_v2';

/** mp3_44100_128 — broadcast-quality MP3 (PLAN.md §7.1). */
const OUTPUT_FORMAT = 'mp3_44100_128' as const;

/** TTS synthesis options. */
export type SynthesizeOpts = {
  /** true => low-latency live model (eleven_flash_v2_5); false => quality (eleven_multilingual_v2). */
  live?: boolean;
  /** true => expressive model (eleven_v3) that honors inline [audio tags]. Overrides `live`. */
  expressive?: boolean;
};

// ---------------------------------------------------------------------------
// Stream -> Buffer
// ---------------------------------------------------------------------------

/**
 * Drain a web ReadableStream<Uint8Array> (what convert()/textToDialogue return)
 * into a single MP3 Buffer. Node 18+ ReadableStreams are async-iterable; we also
 * fall back to a manual reader loop for safety.
 */
async function streamToBuffer(
  stream: ReadableStream<Uint8Array>,
): Promise<Buffer> {
  const chunks: Uint8Array[] = [];

  const asyncIterable = stream as unknown as AsyncIterable<Uint8Array>;
  if (typeof asyncIterable[Symbol.asyncIterator] === 'function') {
    for await (const chunk of asyncIterable) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  // Fallback: manual reader loop (older runtimes).
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

// ---------------------------------------------------------------------------
// Core single-voice synthesis (PLAN.md §7.1)
// ---------------------------------------------------------------------------

/** Resolve a persona's ElevenLabs VoiceSettings by the voiceId's owning persona. */
function voiceSettingsForVoiceId(voiceId: string) {
  const persona = PERSONA_LIST.find((p) => process.env[p.voiceEnvVar] === voiceId);
  if (!persona) return undefined;
  const vs = persona.voiceSettings;
  return {
    stability: vs.stability,
    similarityBoost: vs.similarityBoost,
    style: vs.style,
  };
}

/**
 * Synthesize speech for a single voice + text, returning the MP3 bytes (PLAN.md §7.1).
 * live=true uses the low-latency flash model; otherwise the higher-quality model.
 */
export async function synthesize(
  voiceId: string,
  text: string,
  opts?: SynthesizeOpts,
): Promise<Buffer> {
  const expressive = opts?.expressive ?? false;
  const live = opts?.live ?? false;
  const modelId = expressive
    ? MODEL_EXPRESSIVE
    : live
      ? MODEL_LIVE
      : MODEL_QUALITY;
  // Call getClient() directly: ElevenLabs exposes some namespaces (e.g.
  // speechToText) as prototype GETTERS, which the lazy `el` Proxy does not
  // forward correctly — so always go through the real client here.
  const stream = await getClient().textToSpeech.convert(voiceId, {
    text,
    modelId,
    outputFormat: OUTPUT_FORMAT,
    // v3 (expressive) does not support stability/similarity/style — omit them.
    voiceSettings: expressive ? undefined : voiceSettingsForVoiceId(voiceId),
  });
  return streamToBuffer(stream);
}

/** Strip inline ElevenLabs audio tags like `[reassuringly]` for non-v3 fallback. */
export function stripAudioTags(text: string): string {
  return text
    .replace(/\[[^\]\n]{1,40}\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Synthesize a single spoken line that CONTAINS inline ElevenLabs v3 audio tags
 * (the ValenceAI emotion loop), persist it, and return the public audioUrl.
 *
 * Tries the expressive v3 model so the tags shape delivery; if v3 is unavailable
 * or errors, retries the fast flash model with the tags STRIPPED (so the listener
 * never hears "[reassuringly]" read aloud). Returns undefined only if the voice is
 * unavailable or every model errors (caller degrades to text).
 */
export async function synthesizeExpressiveLine(
  key: string,
  taggedText: string,
  speaker = 'RJ Anchor',
): Promise<string | undefined> {
  const voiceId =
    voiceIdFor(speaker) ?? process.env[PERSONAS.rj_anchor.voiceEnvVar];
  if (!voiceId) {
    console.warn(
      `[tts] no voiceId for "${speaker}" and no RJ fallback; expressive line kept without audio.`,
    );
    return undefined;
  }
  const fileName = `${key}__0__${slugSpeaker(speaker)}.mp3`;
  try {
    const bytes = await synthesize(voiceId, taggedText, { expressive: true });
    return persistMp3(fileName, bytes);
  } catch (err) {
    console.warn(
      `[tts] expressive (v3) synthesis failed for "${speaker}"; retrying flash with tags stripped.`,
      err instanceof Error ? err.message : err,
    );
    try {
      const bytes = await synthesize(voiceId, stripAudioTags(taggedText), {
        live: true,
      });
      return persistMp3(fileName, bytes);
    } catch (err2) {
      console.warn(
        `[tts] flash fallback also failed for "${speaker}"; line kept without audio.`,
        err2 instanceof Error ? err2.message : err2,
      );
      return undefined;
    }
  }
}

// ---------------------------------------------------------------------------
// Bounded-concurrency map. Per-segment TTS calls are independent (distinct voices,
// distinct output files by index), so we run them in parallel instead of awaiting
// one-by-one — wall time drops from sum(segments) to ~max(segment). Bounded so we
// don't exceed the ElevenLabs concurrency limit. Order is preserved (results[i]).
// ---------------------------------------------------------------------------
async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length || 1) },
    async () => {
      for (;;) {
        const i = cursor++;
        if (i >= items.length) return;
        results[i] = await fn(items[i], i);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

/** Max parallel ElevenLabs synth calls per broadcast (stays under the plan's concurrency cap). */
const TTS_CONCURRENCY = 6;

// ---------------------------------------------------------------------------
// Per-segment synthesis (PLAN.md §5/§7 — broadcast returns per-segment audioUrl)
// ---------------------------------------------------------------------------

/** How a synthesized segment is delivered back to the caller. */
export type SynthesizedSegment = BroadcastSegment & {
  /** The raw MP3 bytes (caller decides how to persist/serve them). */
  audio: Buffer;
};

/**
 * Synthesize each broadcast segment with its persona's voice (PLAN.md §7.2).
 * Looks up segment.speaker -> persona -> voiceId via lib/personas.ts. Segments
 * whose speaker resolves to no env-configured voice fall back to the RJ voice;
 * if even that is unset the segment is skipped (logged) rather than crashing the
 * whole broadcast — demo-protection.
 *
 * Returns the segments enriched with `audio` (the MP3 bytes) and `voiceId`. The
 * caller (a brain route or pregen) writes the bytes somewhere and sets audioUrl.
 */
export async function synthesizeSegments(
  segments: BroadcastSegment[],
  opts?: SynthesizeOpts,
): Promise<SynthesizedSegment[]> {
  const fallbackVoice = process.env[PERSONAS.rj_anchor.voiceEnvVar];

  const out: SynthesizedSegment[] = [];
  for (const seg of segments) {
    const voiceId = voiceIdFor(seg.speaker) ?? fallbackVoice;
    if (!voiceId) {
      // No voice configured at all — skip rather than crash the broadcast.
      console.warn(
        `[tts] no voiceId for speaker "${seg.speaker}" and no RJ fallback; skipping segment.`,
      );
      continue;
    }
    const audio = await synthesize(voiceId, seg.text, opts);
    out.push({ ...seg, voiceId, audio });
  }
  return out;
}

/**
 * Synthesize each segment AND persist its MP3, returning the segments enriched
 * with `audioUrl` + `voiceId` (PLAN.md §5 — /api/broadcast returns per-segment
 * audioUrl). File layout matches pregen: `<key>__<idx>__<speaker>.mp3`.
 *
 * Uses the LIVE (flash) model by default — these run at request time, so latency
 * matters. A segment with no resolvable voice is kept with its text but no
 * audioUrl (the player shows the transcript) rather than crashing the broadcast.
 */
export async function synthesizeAndPersistSegments(
  key: string,
  segments: BroadcastSegment[],
  opts?: SynthesizeOpts,
): Promise<BroadcastSegment[]> {
  const live = opts?.live ?? true;
  const fallbackVoice = process.env[PERSONAS.rj_anchor.voiceEnvVar];

  // Synthesize segments in parallel (bounded). One segment failing keeps its text
  // (no audioUrl) rather than crashing the whole broadcast — demo-protection.
  return mapPool(segments, TTS_CONCURRENCY, async (seg, i) => {
    const voiceId = voiceIdFor(seg.speaker) ?? fallbackVoice;
    if (!voiceId) {
      console.warn(
        `[tts] no voiceId for speaker "${seg.speaker}" and no RJ fallback; segment kept without audio.`,
      );
      return { ...seg };
    }
    try {
      const bytes = await synthesize(voiceId, seg.text, { live });
      const fileName = `${key}__${i}__${slugSpeaker(seg.speaker)}.mp3`;
      const audioUrl = await persistMp3(fileName, bytes);
      return { ...seg, voiceId, audioUrl };
    } catch (err) {
      console.warn(
        `[tts] synth failed for segment ${i} ("${seg.speaker}"); kept without audio.`,
        err instanceof Error ? err.message : err,
      );
      return { ...seg };
    }
  });
}

/**
 * Synthesize Senior-Junior turns AND persist per-turn MP3s, returning turns
 * enriched with `audioUrl` (PLAN.md §7.4 per-turn default). LIVE model by default.
 */
export async function synthesizeAndPersistTurns(
  key: string,
  turns: SeniorJuniorResult['turns'],
  opts?: SynthesizeOpts,
): Promise<SeniorJuniorResult['turns']> {
  const live = opts?.live ?? true;
  const seniorVoice = process.env[PERSONAS.senior.voiceEnvVar];
  const juniorVoice = process.env[PERSONAS.junior.voiceEnvVar];
  const fallbackVoice = process.env[PERSONAS.rj_anchor.voiceEnvVar];

  // Parallel (bounded) per-turn synthesis; a failed turn keeps its text.
  return mapPool(turns, TTS_CONCURRENCY, async (t, i) => {
    const persona = personaForSpeaker(t.speaker);
    const voiceId =
      (persona?.key === 'junior' ? juniorVoice : seniorVoice) ??
      voiceIdFor(t.speaker) ??
      fallbackVoice;
    if (!voiceId) {
      console.warn(
        `[tts] no voiceId for "${t.speaker}"; turn kept without audio.`,
      );
      return { ...t };
    }
    try {
      const bytes = await synthesize(voiceId, t.text, { live });
      const fileName = `${key}__${i}__${slugSpeaker(t.speaker)}.mp3`;
      const audioUrl = await persistMp3(fileName, bytes);
      return { ...t, audioUrl };
    } catch (err) {
      console.warn(
        `[tts] synth failed for turn ${i} ("${t.speaker}"); kept without audio.`,
        err instanceof Error ? err.message : err,
      );
      return { ...t };
    }
  });
}

/**
 * Synthesize a single bulletin/coach line in the RJ (Blondie) voice (or the
 * given persona's voice) and persist it. Returns the public audioUrl, or
 * undefined when no voice is configured (caller degrades to text). LIVE model.
 */
export async function synthesizeAndPersistLine(
  key: string,
  text: string,
  speaker = 'RJ Anchor',
  opts?: SynthesizeOpts,
): Promise<string | undefined> {
  const live = opts?.live ?? true;
  const voiceId =
    voiceIdFor(speaker) ?? process.env[PERSONAS.rj_anchor.voiceEnvVar];
  if (!voiceId) {
    console.warn(
      `[tts] no voiceId for "${speaker}" and no RJ fallback; line kept without audio.`,
    );
    return undefined;
  }
  const bytes = await synthesize(voiceId, text, { live });
  const fileName = `${key}__0__${slugSpeaker(speaker)}.mp3`;
  return persistMp3(fileName, bytes);
}

// ---------------------------------------------------------------------------
// Senior-Junior dialogue (PLAN.md §7.4)
// ---------------------------------------------------------------------------

/** A single Senior-Junior turn enriched with its synthesized audio. */
export type SynthesizedTurn = SeniorJuniorResult['turns'][number] & {
  audio: Buffer;
  voiceId: string;
};

/**
 * Synthesize a Senior-Junior conversation.
 *
 * PRIMARY: textToDialogue.convert (eleven_v3) — one coherent multi-voice clip with
 * natural turn-taking. Returns ONE combined Buffer (no per-turn boundaries).
 *
 * FALLBACK (default for the demo, PLAN.md §7.4): per-turn convert() so each turn
 * has its own audioUrl and the BroadcastPlayer queue can sync the transcript per
 * turn. v3 is a research preview, so per-turn is the safer integration.
 *
 * Use textToDialogue() for the single-clip path; use synthesizeTurns() for the
 * per-turn path. The pregen script and routes default to per-turn.
 */
export async function textToDialogue(
  turns: SeniorJuniorResult['turns'],
  opts?: { seed?: number },
): Promise<Buffer> {
  const seniorVoice = process.env[PERSONAS.senior.voiceEnvVar];
  const juniorVoice = process.env[PERSONAS.junior.voiceEnvVar];
  const fallbackVoice = process.env[PERSONAS.rj_anchor.voiceEnvVar];

  const inputs = turns.map((t) => {
    const persona = personaForSpeaker(t.speaker);
    const voiceId =
      (persona?.key === 'junior' ? juniorVoice : seniorVoice) ??
      voiceIdFor(t.speaker) ??
      fallbackVoice;
    if (!voiceId) {
      throw new Error(
        `[tts] textToDialogue: no voiceId for "${t.speaker}" (set VOICE_SENIOR/VOICE_JUNIOR).`,
      );
    }
    return { text: t.text, voiceId };
  });

  const stream = await getClient().textToDialogue.convert({
    inputs,
    modelId: MODEL_DIALOGUE,
    outputFormat: OUTPUT_FORMAT,
    seed: opts?.seed ?? 42,
  });
  return streamToBuffer(stream);
}

/**
 * Per-turn Senior-Junior synthesis (the safer demo default, PLAN.md §7.4).
 * Each turn keeps its own voice + audio so the player can sync per turn.
 */
export async function synthesizeTurns(
  turns: SeniorJuniorResult['turns'],
  opts?: SynthesizeOpts,
): Promise<SynthesizedTurn[]> {
  const seniorVoice = process.env[PERSONAS.senior.voiceEnvVar];
  const juniorVoice = process.env[PERSONAS.junior.voiceEnvVar];
  const fallbackVoice = process.env[PERSONAS.rj_anchor.voiceEnvVar];

  const out: SynthesizedTurn[] = [];
  for (const t of turns) {
    const persona = personaForSpeaker(t.speaker);
    const voiceId =
      (persona?.key === 'junior' ? juniorVoice : seniorVoice) ??
      voiceIdFor(t.speaker) ??
      fallbackVoice;
    if (!voiceId) {
      throw new Error(
        `[tts] synthesizeTurns: no voiceId for "${t.speaker}" (set VOICE_SENIOR/VOICE_JUNIOR).`,
      );
    }
    const audio = await synthesize(voiceId, t.text, opts);
    out.push({ ...t, voiceId, audio });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Speech-to-text for human voice drops (PLAN.md §7.5)
// ---------------------------------------------------------------------------

/** Anything the SDK accepts as an uploadable file (Blob/File/Buffer/stream). */
export type SpeechToTextFile = Parameters<typeof el.speechToText.convert>[0]['file'];

/**
 * Transcribe a human voice drop via scribe_v2 (PLAN.md §7.5).
 *
 * Fallback (docs explicitly allow it): if a `typedTranscript` is provided OR the
 * STT call fails, return the typed transcript instead of crashing — demo-protection.
 * Returns the plain transcript text.
 */
export async function speechToText(
  file: SpeechToTextFile,
  opts?: { typedTranscript?: string },
): Promise<string> {
  // If the human typed a transcript (emergency mode), prefer it — no API call.
  if (opts?.typedTranscript && opts.typedTranscript.trim().length > 0) {
    return opts.typedTranscript;
  }
  try {
    // getClient() (not the `el` Proxy): speechToText is a prototype getter.
    const res = await getClient().speechToText.convert({
      file,
      modelId: MODEL_STT,
    });
    // The non-webhook, single-channel response carries `.text`.
    const text = (res as { text?: string }).text;
    if (!text) throw new Error('STT returned no text');
    return text;
  } catch (err) {
    if (opts?.typedTranscript) return opts.typedTranscript;
    console.error('[tts] speechToText failed:', err);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Boot-time voice verification (PLAN.md §7.2 — "verify each ID at startup")
// ---------------------------------------------------------------------------

/** Result of verifying one persona's configured voice id. */
export type VoiceCheck = {
  persona: string;
  voiceEnvVar: string;
  voiceId?: string;
  ok: boolean;
  detail: string;
};

/**
 * Verify every persona voice id with el.voices.get at boot (PLAN.md §7.2).
 * LOGS results; NEVER throws/crashes — a retired premade voice should not take
 * down the static floor. Returns the per-persona checks for any caller that wants
 * to surface them. Skips network calls entirely when ELEVENLABS_API_KEY is unset.
 */
export async function verifyVoices(): Promise<VoiceCheck[]> {
  const hasKey = !!process.env.ELEVENLABS_API_KEY;
  const checks = await Promise.all(
    PERSONA_LIST.map(async (p): Promise<VoiceCheck> => {
      const voiceId = process.env[p.voiceEnvVar];
      if (!voiceId) {
        return {
          persona: p.label,
          voiceEnvVar: p.voiceEnvVar,
          voiceId,
          ok: false,
          detail: `env ${p.voiceEnvVar} is unset`,
        };
      }
      if (!hasKey) {
        return {
          persona: p.label,
          voiceEnvVar: p.voiceEnvVar,
          voiceId,
          ok: false,
          detail: 'ELEVENLABS_API_KEY unset — cannot verify',
        };
      }
      try {
        const voice = await getClient().voices.get(voiceId);
        return {
          persona: p.label,
          voiceEnvVar: p.voiceEnvVar,
          voiceId,
          ok: true,
          detail: (voice as { name?: string }).name ?? 'ok',
        };
      } catch (err) {
        return {
          persona: p.label,
          voiceEnvVar: p.voiceEnvVar,
          voiceId,
          ok: false,
          detail: err instanceof Error ? err.message : String(err),
        };
      }
    }),
  );

  for (const c of checks) {
    const tag = c.ok ? 'OK ' : 'BAD';
    console[c.ok ? 'log' : 'warn'](
      `[tts.verifyVoices] ${tag} ${c.persona} (${c.voiceEnvVar}=${c.voiceId ?? '∅'}): ${c.detail}`,
    );
  }
  return checks;
}
