// scripts/pregen.ts
// OWNED BY TRACK B (Voice Layer). PLAN.md §11 / demo doc 04.
//
// Pre-generates the EXACT demo audio so a fresh clone (or a network-flaky demo)
// still runs the full 3-minute show with ZERO live calls — the static safety floor.
//
//   Run:  npm run pregen        (-> tsx --env-file=.env.local scripts/pregen.ts)
//   DO NOT run in CI / without ELEVENLABS_API_KEY — it calls the ElevenLabs API.
//
// Produces, into web/public/audio/:
//   - per-segment / per-turn MP3s under  generated/<key>__<idx>__<speaker>.mp3
//   - one combined MP3 per item          generated/<key>.mp3   (drops/bulletins)
//   - manifest.json  (keyed stationId__type__mode -> { url, transcript, segments,
//                     highlights | turns | reviewChecklist })
//
// SOURCE OF SCRIPTS:
//   Primary  = Track A generators (runAgentText / generateScript) IF they're
//              implemented — we try, and fall back silently if they still throw
//              (the Foundation stub throws 'not implemented').
//   Fallback = the hardcoded DEMO_SCRIPTS below, copied VERBATIM from doc 04, so
//              pregen runs correctly even before the live LLM works.

import { promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  BroadcastSegment,
  CodeReference,
  SeniorJuniorResult,
} from '../src/lib/types';
import type { AudioManifest, ManifestEntry } from '../src/lib/manifest';
import { manifestKey } from '../src/lib/manifest';
import { synthesize, verifyVoices } from '../src/lib/tts';
import { voiceIdFor } from '../src/lib/personas';
import { DEMO_STATION_ID } from '../src/lib/demoData';

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(WEB_ROOT, 'public', 'audio');
const GENERATED_DIR = path.join(AUDIO_DIR, 'generated');
const MANIFEST_PATH = path.join(AUDIO_DIR, 'manifest.json');

// ---------------------------------------------------------------------------
// Env loading (zero-dep). `npm run pregen` already passes --env-file=.env.local,
// and `set -a; . ./.env.local; set +a` pre-populates process.env. But if neither
// happened (bare `npx tsx scripts/pregen.ts`), parse .env.local ourselves so the
// script is self-sufficient. Only fills vars that aren't already set — never
// clobbers an explicitly-exported value.
// ---------------------------------------------------------------------------
function loadEnvLocal(): void {
  if (process.env.ELEVENLABS_API_KEY) return; // already loaded by the shell/tsx
  const envPath = path.join(WEB_ROOT, '.env.local');
  let raw: string;
  try {
    raw = readFileSync(envPath, 'utf8');
  } catch {
    return; // no .env.local — main() will report the missing key
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!key || process.env[key] !== undefined) continue;
    let val = trimmed.slice(eq + 1).trim();
    // Strip surrounding quotes if present.
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}
loadEnvLocal();

// ---------------------------------------------------------------------------
// The canonical demo highlight (PLAN.md §10.3 / doc 04): checkout.ts line 47.
// ---------------------------------------------------------------------------
const HL_CHECKOUT_47: CodeReference = {
  filePath: 'app/api/checkout.ts',
  startLine: 47,
  endLine: 47,
  reason: 'user can be null before reading subscriptionId',
  riskLevel: 'high',
};

// ---------------------------------------------------------------------------
// HARDCODED DEMO SCRIPTS — copied VERBATIM from 04_DEMO_SCRIPT_V2.md.
// These are the safe fallback so pregen produces the exact demo audio even
// before Track A's live generators exist.
// ---------------------------------------------------------------------------

/** 0:30 — Go Live (default), RJ Anchor. */
const GOLIVE_DEFAULT: BroadcastSegment[] = [
  {
    speaker: 'RJ Anchor',
    text: 'You are tuned into Code Freak FM, live from Dev 102.3. Since the last check-in, three commits landed and one pull request opened. Top story: checkout is moving forward, but Patch Desk is watching one risky line in the billing flow.',
    highlight: HL_CHECKOUT_47,
  },
];

/** 0:55 — Skeptic mode. */
const GOLIVE_SKEPTIC: BroadcastSegment[] = [
  {
    speaker: 'Skeptic',
    text: 'Skeptic desk here. I would not merge this yet. This PR assumes a user exists before reading subscriptionId. That is exactly the kind of edge case that becomes a production crash.',
    highlight: HL_CHECKOUT_47,
  },
];

/** 1:20 — Senior-Junior mode (the 5-turn onboarding conversation). */
const SENIOR_JUNIOR: SeniorJuniorResult = {
  turns: [
    {
      speaker: 'Senior Developer',
      text: 'This branch updates checkout, which connects our user record to Stripe subscription data.',
    },
    {
      speaker: 'Junior Developer',
      text: 'Wait, why is that risky?',
    },
    {
      speaker: 'Senior Developer',
      text: 'Because payment code has to handle missing users, expired sessions, and failed Stripe lookups. Right now this branch handles the happy path, but not the missing-user case.',
    },
    {
      speaker: 'Junior Developer',
      text: 'So what should I review first?',
    },
    {
      speaker: 'Senior Developer',
      text: 'Start with app/api/checkout.ts, especially the line that reads user.subscriptionId.',
    },
  ],
  reviewChecklist: [
    'Guard the null user before the Stripe lookup in app/api/checkout.ts (line 47)',
    'Add a test for the missing-user case in the checkout flow',
    'Confirm error handling when stripe.subscriptions.retrieve rejects',
  ],
};

/** Nadia / Team Coach — gated segment (people/process layer for this risky PR). */
const NADIA: BroadcastSegment[] = [
  {
    speaker: 'Nadia',
    text: "Nadia's Corner. Ask one senior backend engineer to review this with the author. Keep the message blameless: the flow is nearly ready, but payment-adjacent code needs one extra safety check. In standup, frame it as one guard and one test before merge.",
  },
];

/** 2:35 — Human broadcast drop bulletin (station voice = RJ Anchor). */
const HUMAN_DROP_BULLETIN: BroadcastSegment[] = [
  {
    speaker: 'RJ Anchor',
    text: 'New developer drop from Vishal: checkout is ready for review, with focus requested on missing-user behavior before Stripe lookup.',
  },
];

// ---------------------------------------------------------------------------
// Optional Track A sourcing — try the live generators; fall back on any throw.
// ---------------------------------------------------------------------------

/**
 * Try to source the broadcast script from Track A. The Foundation stub throws
 * 'not implemented'; if Track A has filled it in (and a key is present) we use
 * the live output. Any failure => undefined => hardcoded fallback.
 *
 * We intentionally probe a few plausible Track A entry points without hard
 * importing functions that may not exist yet, to stay decoupled.
 */
async function tryTrackAScript(): Promise<undefined> {
  // Track A's generateScript(stationId, mode) is not part of the Foundation
  // contract surface we can rely on, so we don't import it directly here.
  // pregen is the static floor — hardcoded demo scripts are the source of truth
  // for the committed audio. If/when Track A wants live-generated pregen audio,
  // wire generateScript here and return its segments.
  return undefined;
}

// ---------------------------------------------------------------------------
// Synthesis + writing
// ---------------------------------------------------------------------------

let wroteAnyAudio = false;

function slugSpeaker(speaker: string): string {
  return speaker.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

/** Write one MP3 to public/audio/generated and return its public URL. */
async function writeMp3(fileName: string, bytes: Buffer): Promise<string> {
  await fs.writeFile(path.join(GENERATED_DIR, fileName), bytes);
  wroteAnyAudio = true;
  return `/audio/generated/${fileName}`;
}

/**
 * Synthesize a list of broadcast segments per-persona-voice and write one MP3
 * per segment. Returns the segments with audioUrl set + the combined transcript.
 * Pre-gen uses the QUALITY model (live:false) — latency is irrelevant here.
 */
async function buildBroadcastEntry(
  key: string,
  segments: BroadcastSegment[],
): Promise<ManifestEntry> {
  const outSegments: BroadcastSegment[] = [];
  const highlights: CodeReference[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const voiceId = voiceIdFor(seg.speaker) ?? voiceIdFor('RJ Anchor');
    if (!voiceId) {
      throw new Error(
        `[pregen] no voiceId for speaker "${seg.speaker}" — set its VOICE_* env var (and RJ fallback).`,
      );
    }
    const bytes = await synthesize(voiceId, seg.text, { live: false });
    const fileName = `${key}__${i}__${slugSpeaker(seg.speaker)}.mp3`;
    const url = await writeMp3(fileName, bytes);
    outSegments.push({ ...seg, voiceId, audioUrl: url });
    if (seg.highlight) highlights.push(seg.highlight);
    console.log(`  segment ${i} (${seg.speaker}) -> ${url}`);
  }

  return {
    url: outSegments[0]?.audioUrl, // first-segment URL as the entry's primary clip
    transcript: segments.map((s) => `${s.speaker}: ${s.text}`).join('\n\n'),
    segments: outSegments,
    highlights,
  };
}

/**
 * Synthesize a Senior-Junior conversation PER TURN (the safe demo default,
 * PLAN.md §7.4) so the player can sync the transcript per turn.
 */
async function buildSeniorJuniorEntry(
  key: string,
  sj: SeniorJuniorResult,
): Promise<ManifestEntry> {
  const turns: SeniorJuniorResult['turns'] = [];
  for (let i = 0; i < sj.turns.length; i++) {
    const t = sj.turns[i];
    const voiceId = voiceIdFor(t.speaker) ?? voiceIdFor('RJ Anchor');
    if (!voiceId) {
      throw new Error(
        `[pregen] no voiceId for "${t.speaker}" — set VOICE_SENIOR / VOICE_JUNIOR.`,
      );
    }
    const bytes = await synthesize(voiceId, t.text, { live: false });
    const fileName = `${key}__${i}__${slugSpeaker(t.speaker)}.mp3`;
    const url = await writeMp3(fileName, bytes);
    turns.push({ ...t, audioUrl: url });
    console.log(`  turn ${i} (${t.speaker}) -> ${url}`);
  }
  return {
    url: turns[0]?.audioUrl,
    transcript: sj.turns.map((t) => `${t.speaker}: ${t.text}`).join('\n\n'),
    turns,
    reviewChecklist: sj.reviewChecklist,
    highlights: [HL_CHECKOUT_47],
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log('CodeFreq pregen — generating the demo audio safety floor.\n');

  if (!process.env.ELEVENLABS_API_KEY) {
    console.error(
      'ELEVENLABS_API_KEY is not set. Run with:  npm run pregen  (loads .env.local).\n' +
        'Add ELEVENLABS_API_KEY + the VOICE_* ids to web/.env.local first.',
    );
    process.exit(1);
  }

  await fs.mkdir(GENERATED_DIR, { recursive: true });

  // Verify the persona voice ids up front (logs; never throws).
  console.log('Verifying persona voices...');
  const checks = await verifyVoices();
  const bad = checks.filter((c) => !c.ok);
  if (bad.length) {
    console.warn(
      `\n${bad.length} persona voice(s) failed verification (see above). ` +
        'Continuing — segments without a voice fall back to RJ Anchor.\n',
    );
  }

  const stationId = DEMO_STATION_ID;
  const manifest: AudioManifest = {};

  // Allow Track A to override the default Go Live script if/when it's wired.
  await tryTrackAScript();

  // 1) Go Live — default (RJ Anchor). doc 04 @ 0:30
  const goliveDefaultKey = manifestKey(stationId, 'golive', 'default');
  console.log(`\n[1/5] ${goliveDefaultKey} (Go Live, default)`);
  manifest[goliveDefaultKey] = await buildBroadcastEntry(
    goliveDefaultKey,
    GOLIVE_DEFAULT,
  );

  // 2) Go Live — skeptic. doc 04 @ 0:55
  const goliveSkepticKey = manifestKey(stationId, 'golive', 'skeptic');
  console.log(`\n[2/5] ${goliveSkepticKey} (Go Live, skeptic)`);
  manifest[goliveSkepticKey] = await buildBroadcastEntry(
    goliveSkepticKey,
    GOLIVE_SKEPTIC,
  );

  // 3) Senior-Junior (5 turns, per-turn audio). doc 04 @ 1:20
  const sjKey = manifestKey(stationId, 'senior_junior', 'default');
  console.log(`\n[3/5] ${sjKey} (Senior-Junior, 5 turns)`);
  manifest[sjKey] = await buildSeniorJuniorEntry(sjKey, SENIOR_JUNIOR);

  // 4) Nadia / Team Coach. (gated segment)
  const nadiaKey = manifestKey(stationId, 'nadia', 'default');
  console.log(`\n[4/5] ${nadiaKey} (Nadia's Corner)`);
  manifest[nadiaKey] = await buildBroadcastEntry(nadiaKey, NADIA);

  // 5) Human-drop bulletin (RJ Anchor station voice). doc 04 @ 2:35
  const dropKey = manifestKey(stationId, 'human_drop', 'default');
  console.log(`\n[5/5] ${dropKey} (human-drop bulletin)`);
  manifest[dropKey] = await buildBroadcastEntry(dropKey, HUMAN_DROP_BULLETIN);

  // Write the manifest.
  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`\nWrote manifest -> ${path.relative(WEB_ROOT, MANIFEST_PATH)}`);
  console.log(
    `Generated ${Object.keys(manifest).length} entries; audio ${
      wroteAnyAudio ? 'written' : 'NOT written'
    } to ${path.relative(WEB_ROOT, GENERATED_DIR)}/.`,
  );
  console.log('\nDone. Commit public/audio/ so a fresh clone demos offline.');
}

main().catch((err) => {
  console.error('\n[pregen] FAILED:', err);
  process.exit(1);
});
