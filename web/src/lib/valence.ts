// src/lib/valence.ts
// OWNED BY BACKEND. ValenceAI (getvalenceai.com) discrete VOICE EMOTION DETECTION.
// SERVER-ONLY (reads VALENCE_API_KEY, uses node fs/os/crypto).
//
// VERIFIED against the installed `valenceai` source (node_modules/valenceai/src):
//   - new ValenceClient({ apiKey })          (valenceClient.js:476 — options object, NOT positional)
//   - client.discrete.emotions(filePath, audioArray=null, model='4emotions')
//       -> POST {baseUrl}/v1/discrete/emotion?model=...  (x-api-key header, multipart file)
//       -> { main_emotion, confidence, all_predictions }   (valenceClient.js:28)
//       filePath must be a real file on disk (fs.createReadStream), <= 6MB.
//   - throws AudioTooShortError / AudioTooLongError / FileSizeLimitExceededError.
//
// The browser records a Blob; the discrete API needs a file path, so we write the
// Blob to a temp file, classify, then clean up. Emotion is BEST-EFFORT: any failure
// (no key, unsupported format, too short/long, network) returns null so the voice
// drop never breaks (demo-protection).

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export type EmotionResult = {
  /** Lowercased dominant emotion, e.g. 'sad' | 'angry' | 'happy' | 'neutral'. */
  main: string;
  /** Confidence of the dominant emotion, 0..1. */
  confidence: number;
  /** Per-emotion confidences (e.g. { angry, happy, neutral, sad }). */
  all: Record<string, number>;
};

/** True when a Valence API key is configured (else detection is skipped). */
export function valenceConfigured(): boolean {
  return !!process.env.VALENCE_API_KEY;
}

/** Map a Blob mime type to a sensible temp-file extension for ValenceAI. */
function extForType(type?: string): string {
  const t = (type ?? '').toLowerCase();
  if (t.includes('webm')) return 'webm';
  if (t.includes('ogg')) return 'ogg';
  if (t.includes('wav') || t.includes('x-wav')) return 'wav';
  if (t.includes('mpeg') || t.includes('mp3')) return 'mp3';
  if (t.includes('mp4') || t.includes('m4a') || t.includes('aac')) return 'm4a';
  if (t.includes('flac')) return 'flac';
  return 'wav';
}

/**
 * Detect the dominant emotion in a short voice clip via ValenceAI's discrete API.
 * Returns null on any problem (no key / bad format / too short-or-long / network)
 * — callers treat emotion as optional and degrade gracefully.
 */
export async function detectEmotion(
  audio: Blob | Buffer,
  opts?: { model?: '4emotions' | '7emotions' },
): Promise<EmotionResult | null> {
  if (!process.env.VALENCE_API_KEY) return null;

  let tmpPath: string | undefined;
  try {
    const buf =
      audio instanceof Buffer
        ? audio
        : Buffer.from(await (audio as Blob).arrayBuffer());
    if (!buf.length) return null;
    if (buf.length > 6 * 1024 * 1024) {
      console.warn('[CodeFreq][valence] clip > 6MB; skipping emotion detection.');
      return null;
    }

    const ext = audio instanceof Buffer ? 'wav' : extForType((audio as Blob).type);
    tmpPath = path.join(os.tmpdir(), `codefreq-drop-${randomUUID()}.${ext}`);
    await fs.writeFile(tmpPath, buf);

    // valenceai is ESM JS with no types; import dynamically and treat as unknown.
    const { ValenceClient } = (await import('valenceai')) as {
      ValenceClient: new (o: { apiKey?: string }) => {
        discrete: {
          emotions: (
            filePath: string | null,
            audioArray?: unknown,
            model?: string,
          ) => Promise<{
            main_emotion?: string;
            confidence?: number;
            all_predictions?: Record<string, number>;
          }>;
        };
      };
    };

    const client = new ValenceClient({ apiKey: process.env.VALENCE_API_KEY });
    const data = await client.discrete.emotions(
      tmpPath,
      null,
      opts?.model ?? '4emotions',
    );

    const main = data?.main_emotion;
    if (!main) return null;
    return {
      main: String(main).toLowerCase(),
      confidence: Number(data.confidence ?? 0),
      all: data.all_predictions ?? {},
    };
  } catch (err) {
    console.warn(
      '[CodeFreq][valence] emotion detection failed (continuing without emotion):',
      err instanceof Error ? err.message : err,
    );
    return null;
  } finally {
    if (tmpPath) {
      try {
        await fs.unlink(tmpPath);
      } catch {
        /* temp cleanup best-effort */
      }
    }
  }
}
