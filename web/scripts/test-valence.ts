// scripts/test-valence.ts — manual end-to-end check of the ValenceAI voice-drop
// loop, WITHOUT a dev server (avoids .next contention with the UI session).
// Run: `set -a; . ./.env.local; set +a; npx tsx scripts/test-valence.ts`
import {
  synthesize,
  speechToText,
  synthesizeExpressiveLine,
} from '../src/lib/tts';
import { detectEmotion } from '../src/lib/valence';
import { generateVoiceDropSummary } from '../src/lib/scriptgen';

async function main() {
  const voiceId = process.env.VOICE_RJ_ANCHOR;
  if (!voiceId) throw new Error('VOICE_RJ_ANCHOR unset');

  console.log('1) synthesize a frustrated test clip...');
  const mp3 = await synthesize(
    voiceId,
    'Honestly I am pretty frustrated, the checkout keeps crashing and I have no idea why anymore.',
    { live: true },
  );
  console.log('   mp3 bytes:', mp3.length);
  const blob = new Blob([new Uint8Array(mp3)], { type: 'audio/mpeg' });

  console.log('2) ElevenLabs STT...');
  const transcript = await speechToText(blob as Parameters<typeof speechToText>[0]);
  console.log('   transcript:', transcript);

  console.log('3) ValenceAI emotion...');
  const emotion = await detectEmotion(blob);
  console.log('   emotion:', JSON.stringify(emotion));

  console.log('4) emotion-responsive bulletin (Claude)...');
  const summary = await generateVoiceDropSummary(
    transcript,
    emotion ? { main: emotion.main, confidence: emotion.confidence } : null,
  );
  console.log('   stationBulletin:', summary.stationBulletin);

  console.log('5) expressive v3 TTS of the bulletin...');
  const url = await synthesizeExpressiveLine(
    'valtest',
    summary.stationBulletin,
    'RJ Anchor',
  );
  console.log('   audioUrl:', url);
  console.log('DONE.');
}

main().catch((e) => {
  console.error('TEST ERROR:', e?.message ?? e);
  process.exit(1);
});
