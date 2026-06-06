// scripts/demogen.ts
// Pre-generate the VOICE for the scripted demo (src/lib/demoScript.ts) so the
// "Start with demo credentials" experience plays real persona audio instantly —
// no live Claude/ElevenLabs at demo time.
//
// Writes one MP3 per spoken line into public/audio/demo/, named EXACTLY by the
// audioUrl already baked into demoScript (so the client + these files always match).
// If a clip is missing at runtime, BroadcastPlayer falls back to text-timed playback,
// so the demo still works even if this never runs — this just makes it sing.
//
// Run:  npm run demogen   (tsx --env-file=.env.local, so ELEVENLABS_API_KEY + VOICE_* load)

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { synthesize } from '../src/lib/tts';
import { voiceIdFor, PERSONAS } from '../src/lib/personas';
import {
  DEMO_GH_STATIONS,
  DEMO_GH_BROADCASTS,
  DEMO_GH_SENIOR_JUNIOR,
  DEMO_GH_NADIA,
  DEMO_GH_CALLIN,
} from '../src/lib/demoScript';
import type { StationMode } from '../src/lib/types';

const OUT = path.join(process.cwd(), 'public', 'audio', 'demo');

type Job = { speaker: string; text: string; audioUrl: string };

function fileFor(audioUrl: string): string {
  return audioUrl.split('/').pop() ?? audioUrl;
}

/** Collect every spoken line across the whole demo script. */
function collectJobs(): Job[] {
  const jobs: Job[] = [];
  for (const station of DEMO_GH_STATIONS) {
    const id = station.id;

    // Broadcasts (all tones).
    const byMode = DEMO_GH_BROADCASTS[id] ?? {};
    for (const mode of Object.keys(byMode) as StationMode[]) {
      for (const seg of byMode[mode] ?? []) {
        if (seg.audioUrl) jobs.push({ speaker: seg.speaker, text: seg.text, audioUrl: seg.audioUrl });
      }
    }

    // Senior · Junior turns.
    for (const t of DEMO_GH_SENIOR_JUNIOR[id]?.turns ?? []) {
      if (t.audioUrl) jobs.push({ speaker: t.speaker, text: t.text, audioUrl: t.audioUrl });
    }

    // Nadia (coach segment only — the one with audio).
    const n = DEMO_GH_NADIA[id];
    if (n?.audioUrl) jobs.push({ speaker: 'Nadia', text: n.coachSegment, audioUrl: n.audioUrl });

    // Call-in answers (RJ voice).
    for (const c of DEMO_GH_CALLIN[id] ?? []) {
      jobs.push({ speaker: 'RJ Anchor', text: c.a, audioUrl: c.audioUrl });
    }
  }
  return jobs;
}

/** Bounded-concurrency runner so we don't exceed the ElevenLabs concurrency cap. */
async function runPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length || 1) }, async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      await fn(items[i]);
    }
  });
  await Promise.all(workers);
}

async function main() {
  if (!process.env.ELEVENLABS_API_KEY) {
    console.error('[demogen] ELEVENLABS_API_KEY is unset — run via `npm run demogen` (loads .env.local).');
    process.exit(1);
  }
  await fs.mkdir(OUT, { recursive: true });

  const fallbackVoice = process.env[PERSONAS.rj_anchor.voiceEnvVar];
  const jobs = collectJobs();
  console.log(`[demogen] synthesizing ${jobs.length} demo clips into public/audio/demo/ …`);

  let done = 0;
  let skipped = 0;
  await runPool(jobs, 4, async (job) => {
    const voiceId = voiceIdFor(job.speaker) ?? fallbackVoice;
    if (!voiceId) {
      skipped += 1;
      console.warn(`[demogen] no voice for "${job.speaker}" — skipping ${fileFor(job.audioUrl)}`);
      return;
    }
    try {
      const bytes = await synthesize(voiceId, job.text); // quality model (latency irrelevant)
      await fs.writeFile(path.join(OUT, fileFor(job.audioUrl)), bytes);
      done += 1;
      console.log(`[demogen] ✓ ${fileFor(job.audioUrl)}  (${job.speaker})`);
    } catch (err) {
      skipped += 1;
      console.warn(
        `[demogen] ✗ ${fileFor(job.audioUrl)} — ${err instanceof Error ? err.message : err}`,
      );
    }
  });

  console.log(`[demogen] done: ${done} written, ${skipped} skipped, into ${OUT}`);
}

void main();
