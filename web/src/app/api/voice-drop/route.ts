// src/app/api/voice-drop/route.ts
// OWNED BY TRACK B (Voice-in-routes). PLAN.md §5 / §7.5 / §11.
//
// Request:  multipart: audio (Blob, optional), stationId, optional transcript
// Response: { transcript, summary: VoiceDropSummary, broadcastItem: BroadcastItem,
//             bulletinAudioUrl }
//
// PIPELINE:
//   1. STT: if no typed transcript, transcribe the audio Blob via scribe_v2
//      (lib/tts.speechToText). A typed transcript short-circuits the API call
//      (accepted demo fallback, PLAN.md §7.5).
//   2. summarize the transcript (lib/scriptgen.generateVoiceDropSummary) ->
//      VoiceDropSummary -> build a BroadcastItem, append to the station feed.
//   3. bulletin TTS: synthesize summary.stationBulletin in the RJ (Blondie) voice
//      -> public/audio/generated/<key>.mp3 -> return bulletinAudioUrl. The recorded
//      human audio plays back locally on the client (objectURL); no server upload.

import type { BroadcastItem } from '@/lib/types';
import { assertClaudeAuth } from '@/lib/assertAuth';
import { store, audioCacheKey } from '@/lib/store';
import { generateVoiceDropSummary } from '@/lib/scriptgen';
import {
  speechToText,
  synthesizeAndPersistLine,
  synthesizeExpressiveLine,
} from '@/lib/tts';
import { detectEmotion } from '@/lib/valence';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function appendBroadcast(stationId: string, item: BroadcastItem): void {
  const list = store.broadcasts.get(stationId) ?? [];
  list.unshift(item);
  store.broadcasts.set(stationId, list);
}

export async function POST(req: Request) {
  try {
    assertClaudeAuth();
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'auth failed' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json(
      { error: 'expected multipart/form-data' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const stationId = form.get('stationId');
  if (typeof stationId !== 'string' || !stationId) {
    return Response.json(
      { error: 'stationId is required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // (1) STT (required) + ValenceAI emotion (best-effort) — run together.
  //     A typed transcript short-circuits STT; emotion still runs on the audio.
  const typed = form.get('transcript');
  const typedTranscript = typeof typed === 'string' ? typed.trim() : '';
  const audioField = form.get('audio');
  const audioBlob =
    audioField instanceof Blob && audioField.size > 0 ? audioField : null;

  if (!typedTranscript && !audioBlob) {
    return Response.json(
      { error: 'transcript (typed) or audio is required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const [transcriptSettled, emotionSettled] = await Promise.allSettled([
    typedTranscript
      ? Promise.resolve(typedTranscript)
      : speechToText(audioBlob as Blob), // requires scribe_v2 internally (lib/tts)
    audioBlob ? detectEmotion(audioBlob) : Promise.resolve(null),
  ]);

  if (transcriptSettled.status === 'rejected') {
    console.warn(
      `[CodeFreq][voice-drop] STT failed for ${stationId}.`,
      transcriptSettled.reason,
    );
    return Response.json(
      { error: 'speech-to-text failed; send a typed transcript instead' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const transcript = transcriptSettled.value;
  // Emotion is best-effort: a rejection/null just means no emotional coloring.
  const emotion =
    emotionSettled.status === 'fulfilled' ? emotionSettled.value : null;

  // (2) Summarize the transcript into a station bulletin.
  let summary;
  try {
    summary = await generateVoiceDropSummary(
      transcript,
      emotion ? { main: emotion.main, confidence: emotion.confidence } : null,
    );
  } catch (err) {
    console.warn(
      `[CodeFreq][voice-drop] summarizer failed for ${stationId}.`,
      err instanceof Error ? err.message : err,
    );
    return Response.json(
      { error: 'voice-drop summarization failed' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const broadcastItem: BroadcastItem = {
    id: `drop-${Date.now()}`,
    stationId,
    type: 'human_drop',
    title: 'Developer Drop',
    transcript: summary.cleanTranscript || transcript,
    createdBy: 'human',
    createdAt: new Date().toISOString(),
    relatedFiles: summary.mentionedFiles.map((filePath) => ({
      filePath,
      reason: 'Mentioned in voice drop',
    })),
    emotion: emotion
      ? { main: emotion.main, confidence: emotion.confidence, all: emotion.all }
      : undefined,
  };
  appendBroadcast(stationId, broadcastItem);

  // (3) Bulletin TTS — synthesize the station bulletin in the RJ (Blondie) voice.
  //     Never crash the drop if TTS fails: the feed item + transcript still return.
  let bulletinAudioUrl: string | undefined;
  try {
    const key = audioCacheKey(stationId, 'human_drop', broadcastItem.id);
    // Emotion present -> speak the bulletin expressively (v3 honors the inline
    // tags Claude embedded); otherwise the fast flash line.
    bulletinAudioUrl = emotion
      ? await synthesizeExpressiveLine(key, summary.stationBulletin, 'RJ Anchor')
      : await synthesizeAndPersistLine(key, summary.stationBulletin, 'RJ Anchor');
    if (bulletinAudioUrl) {
      broadcastItem.audioUrl = bulletinAudioUrl;
      store.audioCache.set(
        audioCacheKey(stationId, 'human_drop', 'default'),
        bulletinAudioUrl,
      );
    }
  } catch (err) {
    console.warn(
      `[CodeFreq][voice-drop] bulletin TTS failed for ${stationId}; returning text only.`,
      err instanceof Error ? err.message : err,
    );
  }

  return Response.json(
    {
      transcript: broadcastItem.transcript,
      emotion: broadcastItem.emotion,
      summary,
      broadcastItem,
      bulletinAudioUrl,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
