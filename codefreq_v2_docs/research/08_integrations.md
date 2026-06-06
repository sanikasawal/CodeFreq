# 08 — Integrations Wiring Plan (GitHub, Valence Nadia, ElevenLabs Voices)

Synthesized from three research passes (verified June 2026). This note covers how to
wire three external integrations into the existing CodeFreq pipeline **without changing
the analyzer**. Everything funnels into the same unchanged path:

```
unified diff string  ->  parseUnifiedDiff()  ->  analyzeRepo({stationId, branch, parsed})
                                              ->  store.analyses / store.diffs / store.broadcasts
```

All three integrations are additive data-source / config layers on top of that path.
Time is the hard constraint: every integration below has a demo-safe fallback, and the
demo already runs entirely off seeded fixtures with zero external config.

> Code paths referenced (verified against the repo, do NOT edit `/web` here — a separate
> UI build workflow owns it):
> - `web/src/lib/analyzer.ts` — `analyzeRepo(input: {stationId, branch, parsed, context?})`
> - `web/src/lib/diff.ts` — `parseUnifiedDiff(diff)`, `renderDiffForPrompt(files)`
> - `web/src/lib/store.ts` — in-memory `store` (`stations`, `analyses`, `broadcasts`, `diffs`, `audioCache`)
> - `web/src/lib/types.ts` — `Station`, `BroadcastItem`, `RepoAnalysis`, `NadiaResult`, `CodeReference`
> - `web/src/app/api/analyze/route.ts` — POST `{stationId, branch, diff}` (auth-gated)
> - `web/src/lib/personas.ts` — persona -> `voiceEnvVar` map; `voiceIdFor(speaker)`
> - `web/src/lib/tts.ts` — `synthesizeSegments`, `verifyVoices`, RJ-anchor fallback voice
> - `web/src/app/api/nadia/route.ts` — POST `{stationId}` -> `generateNadia(analysis)`
> - `web/.env.example` — committed env template

---

## VERDICTS (quick reference)

| Integration | Verdict |
|---|---|
| **GitHub real-time** | FULLY FEASIBLE. Demo-safe default = polling (`/api/github/sync`, no public URL). True real-time = webhook (`/api/github/webhook` + smee.io/ngrok). Both emit the same diff string into the unchanged analyzer. `octokit` is **not yet installed** — `npm i octokit @octokit/webhooks` required. |
| **Valence Nadia** | NO PUBLIC API EXISTS (confirmed June 2026 — no SDK, webhook, OAuth, or REST endpoint; Teams/web SSO-only enterprise SaaS). Ship the existing Claude-Agent-SDK Nadia segment as primary, styled to Valence's coaching voice, with a `VALENCE_API_KEY` seam stub for a future swap. **Accept the fallback.** |
| **ElevenLabs voices** | FULLY FEASIBLE. Setting Blondie as the broadcast RJ voice = **one env line** (`VOICE_RJ_ANCHOR=<Blondie voice_id>`). No code change — `tts.ts` already reads it. Get the id from the dashboard (My Voices -> ⋯ -> Copy Voice ID) or `el.voices.search({search:'Blondie'})`. |

---

# 1. GitHub Real-Time Integration

**Mental model:** branches = stations, open PRs = breaking-news broadcasts. Two runtime
paths, identical output:

- **POLLING (demo-safe default)** — `POST /api/github/sync`, no public URL needed. Client
  hits it on an interval (or you `curl` it once before the demo). Recommended for the
  hackathon.
- **WEBHOOK (true real-time)** — `POST /api/github/webhook`, needs a public endpoint via
  smee.io (local dev) or Vercel (deploy). Use only if you want live PR-open -> on-air.

Both call the **unchanged** `parseUnifiedDiff` -> `analyzeRepo` -> store path.

### 1.1 Map to stations / PR-broadcasts

| GitHub object | Octokit call (v22, confirmed) | CodeFreq object |
|---|---|---|
| Branch | `octokit.rest.repos.listBranches({owner, repo})` | `Station` (id = slugified branch + freq; one per branch) |
| Open PR (metadata) | `octokit.rest.pulls.list({owner, repo, state:'open'})` | breaking-news candidate |
| PR diff | `octokit.rest.pulls.get({owner, repo, pull_number, mediaType:{format:'diff'}})` | diff string -> analyzer; result -> `BroadcastItem{type:'ai_broadcast', title:'BREAKING: PR #N — …'}` |
| Branch compare | `octokit.rest.repos.compareCommitsWithBasehead({owner, repo, basehead:'main...dev', mediaType:{format:'diff'}})` | diff string -> analyzer (push events) |

> **Known limitation:** when `mediaType.format='diff'`, the response body IS a raw diff
> string but the TS types don't reflect it. The cast `response.data as unknown as string`
> is **required** (upstream type gap, not a bug).

### 1.2 Files to create

- `web/src/lib/github.ts` — lazy `Octokit` client + `parseRepoUrl`,
  `fetchAndUpsertBranches`, `fetchOpenPRs`, `fetchPRDiff`, `fetchBranchDiff`.
- `web/src/app/api/github/sync/route.ts` — POLLING endpoint (POST `{repoUrl}`).
- `web/src/app/api/github/webhook/route.ts` — WEBHOOK endpoint (`runtime='nodejs'`,
  `dynamic='force-dynamic'`, raw-body HMAC verify).
- `web/src/hooks/useGitHubSync.ts` — client polling hook + live PR-count badge state.

### 1.3 Code sketch — `web/src/lib/github.ts`

```ts
import { Octokit } from 'octokit';
import { store } from './store';
import type { Station } from './types';

let _octokit: Octokit | null = null;
function getOctokit(): Octokit {
  if (!_octokit) {
    if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN not set');
    _octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
  }
  return _octokit;
}

/** Extract owner + repo from https://github.com/owner/repo (.git optional). */
export function parseRepoUrl(repoUrl: string): { owner: string; repo: string } {
  const m = repoUrl.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?(?:\/.*)?$/);
  if (!m) throw new Error(`Cannot parse GitHub URL: ${repoUrl}`);
  return { owner: m[1], repo: m[2] };
}

const BRANCH_FREQUENCIES = ['101.1', '102.3', '103.7', '104.5', '105.9', '107.1'];

/** Upsert branches as Stations. Does NOT overwrite a station that already exists. */
export async function fetchAndUpsertBranches(owner: string, repo: string): Promise<Station[]> {
  const octokit = getOctokit();
  const branches = await octokit.paginate(octokit.rest.repos.listBranches, {
    owner, repo, per_page: 100,
  });
  const out: Station[] = [];
  branches.forEach((b, i) => {
    const freq = BRANCH_FREQUENCIES[i % BRANCH_FREQUENCIES.length];
    const id = `${b.name.replace(/[^a-z0-9]/gi, '-').toLowerCase()}-${freq.replace('.', '')}`;
    if (!store.stations.has(id)) {
      // NOTE: Station REQUIRES all of these fields (see types.ts). currentMode:'default'.
      const station: Station = {
        id,
        repoId: `${owner}/${repo}`,
        branchName: b.name,
        frequency: freq,
        displayName: `${b.name} ${freq}`,
        riskLevel: 'low',
        currentMode: 'default',
      };
      store.stations.set(id, station);
      out.push(station);
    } else {
      out.push(store.stations.get(id)!);
    }
  });
  return out;
}

export async function fetchOpenPRs(owner: string, repo: string) {
  const { data } = await getOctokit().rest.pulls.list({ owner, repo, state: 'open', per_page: 30 });
  return data.map((pr) => ({
    number: pr.number, title: pr.title, headRef: pr.head.ref, baseRef: pr.base.ref,
    htmlUrl: pr.html_url, createdAt: pr.created_at, user: pr.user?.login ?? 'unknown',
  }));
}

/** PR unified diff. Cast required (see §1.1 limitation). */
export async function fetchPRDiff(owner: string, repo: string, pull_number: number): Promise<string> {
  const res = await getOctokit().rest.pulls.get({ owner, repo, pull_number, mediaType: { format: 'diff' } });
  return res.data as unknown as string;
}

/** Diff between two refs: 'main...feature' or 'sha1...sha2'. Cast required. */
export async function fetchBranchDiff(owner: string, repo: string, base: string, head: string): Promise<string> {
  const res = await getOctokit().rest.repos.compareCommitsWithBasehead({
    owner, repo, basehead: `${base}...${head}`, mediaType: { format: 'diff' },
  });
  return res.data as unknown as string;
}
```

### 1.4 Code sketch — `web/src/app/api/github/sync/route.ts` (POLLING, demo-safe)

```ts
import { parseRepoUrl, fetchAndUpsertBranches, fetchOpenPRs, fetchPRDiff } from '@/lib/github';
import { parseUnifiedDiff } from '@/lib/diff';
import { analyzeRepo } from '@/lib/analyzer';
import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import type { BroadcastItem } from '@/lib/types';
import { randomUUID } from 'node:crypto';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!process.env.GITHUB_TOKEN) {
    return Response.json({ error: 'GITHUB_TOKEN not configured' }, { status: 503 });
  }
  const { repoUrl } = (await request.json()) as { repoUrl: string };
  if (!repoUrl) return Response.json({ error: 'repoUrl required' }, { status: 400 });

  seedStore();
  const { owner, repo } = parseRepoUrl(repoUrl);
  const stations = await fetchAndUpsertBranches(owner, repo);
  const openPRs = await fetchOpenPRs(owner, repo);
  const prsBroadcast: { number: number; stationId: string }[] = [];

  for (const pr of openPRs) {
    const stationId = stations.find((s) => s.branchName === pr.headRef)?.id;
    if (!stationId) continue;
    // Skip if we already analyzed this exact PR (diffHash convention 'pr-<n>').
    if (store.analyses.get(stationId)?.diffHash === `pr-${pr.number}`) continue;
    try {
      const diff = await fetchPRDiff(owner, repo, pr.number);
      if (!diff) continue;
      const parsed = parseUnifiedDiff(diff);
      const analysis = await analyzeRepo({ stationId, branch: pr.headRef, parsed });
      store.diffs.set(stationId, diff);
      store.analyses.set(stationId, {
        analysis, parsed, diffHash: `pr-${pr.number}`, at: new Date().toISOString(),
      });
      const item: BroadcastItem = {
        id: randomUUID(), stationId, type: 'ai_broadcast',
        title: `BREAKING: PR #${pr.number} — ${pr.title}`,
        transcript: analysis.topStory, createdBy: 'ai',
        createdAt: new Date().toISOString(), relatedFiles: analysis.riskyFiles,
      };
      store.broadcasts.set(stationId, [item, ...(store.broadcasts.get(stationId) ?? [])]);
      prsBroadcast.push({ number: pr.number, stationId });
    } catch (e) { console.error(`[sync] PR #${pr.number} failed:`, e); }
  }

  return Response.json({
    stations: stations.map((s) => ({ id: s.id, branchName: s.branchName })),
    openPRCount: openPRs.length,
    prsBroadcast,
  });
}
```

### 1.5 Code sketch — `web/src/app/api/github/webhook/route.ts` (true real-time)

```ts
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { fetchPRDiff, fetchBranchDiff } from '@/lib/github';
import { parseUnifiedDiff } from '@/lib/diff';
import { analyzeRepo } from '@/lib/analyzer';
import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import type { BroadcastItem } from '@/lib/types';

export const runtime = 'nodejs';          // raw body / crypto need node runtime
export const dynamic = 'force-dynamic';

function verify(rawBody: string, sigHeader: string): boolean {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
  if (expected.length !== sigHeader.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(sigHeader));
}

function findStationForBranch(branchName: string): string | null {
  for (const [id, s] of store.stations) if (s.branchName === branchName) return id;
  return null;
}

export async function POST(request: Request) {
  const rawBody = await request.text();                                  // raw body FIRST
  const sig = request.headers.get('x-hub-signature-256') ?? '';
  const event = request.headers.get('x-github-event') ?? '';
  const delivery = request.headers.get('x-github-delivery') ?? '';
  if (!verify(rawBody, sig)) return Response.json({ error: 'invalid signature' }, { status: 401 });

  let payload: any;
  try { payload = JSON.parse(rawBody); } catch { return Response.json({ error: 'bad JSON' }, { status: 400 }); }

  seedStore();
  try {
    if (event === 'pull_request' && (payload.action === 'opened' || payload.action === 'synchronize')) {
      const pr = payload.pull_request, repo = payload.repository;
      const stationId = findStationForBranch(pr.head.ref);
      if (stationId) {
        const diff = await fetchPRDiff(repo.owner.login, repo.name, pr.number);
        if (diff) {
          const parsed = parseUnifiedDiff(diff);
          const analysis = await analyzeRepo({ stationId, branch: pr.head.ref, parsed });
          store.diffs.set(stationId, diff);
          store.analyses.set(stationId, { analysis, parsed, diffHash: delivery, at: new Date().toISOString() });
          const item: BroadcastItem = {
            id: randomUUID(), stationId, type: 'ai_broadcast',
            title: `BREAKING: PR #${pr.number} — ${pr.title}`,
            transcript: analysis.topStory, createdBy: 'ai',
            createdAt: new Date().toISOString(), relatedFiles: analysis.riskyFiles,
          };
          store.broadcasts.set(stationId, [item, ...(store.broadcasts.get(stationId) ?? [])]);
        }
      }
    }
    if (event === 'push') {
      const branchName = (payload.ref as string).replace(/^refs\/heads\//, '');
      const { before, after, repository: repo } = payload;
      const stationId = findStationForBranch(branchName);
      const ZERO = '0000000000000000000000000000000000000000';
      if (stationId && before && after && before !== ZERO) {
        const diff = await fetchBranchDiff(repo.owner.login, repo.name, before, after);
        if (diff) {
          const parsed = parseUnifiedDiff(diff);
          const analysis = await analyzeRepo({ stationId, branch: branchName, parsed });
          store.diffs.set(stationId, diff);
          store.analyses.set(stationId, { analysis, parsed, diffHash: after.slice(0, 8), at: new Date().toISOString() });
        }
      }
    }
  } catch (e) {
    console.error('[webhook] processing error:', e);  // never throw — GitHub needs a fast 200
  }
  return Response.json({ ok: true });
}
```

> **10-second timeout caveat:** the webhook does `fetchPRDiff` + `analyzeRepo` (which calls
> the Claude Agent SDK, the bottleneck) **before** returning 200. GitHub retries if the
> response exceeds ~10s. For the hackathon on `next dev` this is acceptable. For production,
> respond 200 immediately and move analysis to a background queue / `setImmediate`.

### 1.6 Client polling hook — `web/src/hooks/useGitHubSync.ts`

```ts
'use client';
import { useEffect, useRef, useState } from 'react';

export function useGitHubSync(repoUrl: string | null, intervalMs = 30_000) {
  const [openPRCount, setOpenPRCount] = useState<number | null>(null);
  const [lastPR, setLastPR] = useState<{ number: number } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const poll = async () => {
    if (!repoUrl) return;
    try {
      const res = await fetch('/api/github/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl }),
      });
      if (!res.ok) return;
      const d = (await res.json()) as { openPRCount: number; prsBroadcast: { number: number }[] };
      setOpenPRCount(d.openPRCount);
      if (d.prsBroadcast?.length) setLastPR(d.prsBroadcast[0]);
    } catch { /* swallow — demo must not crash on poll failure */ }
  };

  useEffect(() => {
    if (!repoUrl) return;
    poll();
    timer.current = setInterval(poll, intervalMs);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [repoUrl, intervalMs]);

  return { openPRCount, lastPR };  // UI: '● {openPRCount} PRs open' pill, flash 'PR #{lastPR.number} opened'
}
```

> **Demo-safe guard:** only mount the hook when `process.env.NEXT_PUBLIC_GITHUB_ENABLED === 'true'`,
> reading the repo from `NEXT_PUBLIC_GITHUB_REPO_URL`. Unset = GitHub fully dormant, demo runs
> from seeded fixtures.

### 1.7 Local-dev webhook exposure (smee.io)

1. smee.io -> "Start a new channel" -> get e.g. `https://smee.io/AbCdEf`.
2. Terminal: `npx smee-client --url https://smee.io/AbCdEf --target http://localhost:3000/api/github/webhook`
3. GitHub repo Settings -> Webhooks -> Add webhook:
   - Payload URL: `https://smee.io/AbCdEf`
   - Content type: `application/json`
   - Secret: value of `GITHUB_WEBHOOK_SECRET`
   - Events: Pull requests + Pushes (not "everything")
4. smee preserves `X-Hub-Signature-256`, so HMAC verification still works.

Alternative: `ngrok http 3000` gives a stable HTTPS URL you set directly as the webhook URL
(skip smee). Either way, the process must be running at demo time.

### 1.8 Optional P2: `repoUrl` into `/api/analyze`

The existing route accepts `{stationId, branch, diff}`. To add a `{repoUrl}` path: if
`repoUrl` is present, call `fetchBranchDiff(owner, repo, defaultBranch, branch)` to obtain
the diff, then proceed identically. No other change to the analyzer pipeline.

### 1.9 GitHub fallbacks (demo protection)

- **Seeded fixtures (already built)** — the entire demo runs from `seed.ts` fixtures with
  no token/webhook/network. This is the baseline.
- **Polling > webhook** — if smee/ngrok drops, `/api/github/sync` produces the identical
  result. Switch by toggling whether the smee client runs; no code change.
- **Pre-call before demo** — `curl POST /api/github/sync {repoUrl}` once to populate real
  branch stations + PR broadcasts, then freeze (stop polling). Store holds it for the demo.
- **Manual trigger** — a single `curl` to `/api/github/sync` simulates a "live PR arrived"
  beat without the webhook path at all.

---

# 2. Valence "Nadia" AI Coach

## 2.1 HONEST VERDICT: no public API exists

As of June 2026, Valence Nadia (valence.co) has **no public developer API, SDK, webhook,
or programmatic access of any kind**. Confirmed via:

- valence.co — no developer/API nav, only "Book a Demo".
- support.valence.co — end-user guides only (Teams, mobile, calendar, document upload).
- Microsoft 365 App Certification record (updated Jan 8 2026) — Entra SSO only; explicitly
  states **"This application does not have Additional APIs."**
- Exhaustive search found zero references to an API key, webhook, SDK package, or partner
  developer program for valence.co (distinct from the unrelated valencesecurity.com / valence.app).

It is a closed enterprise SaaS distributed via Microsoft Teams (SSO app) + browser web app,
sold sales-led to F500. There is no embed widget, no iframe API, no Zapier/Make connector,
no partial option. The only way to "use Valence Nadia" would be an enterprise data-sharing
contract — months of procurement, not a hackathon afternoon. **Wiring real Valence
credentials is not possible for this build.**

## 2.2 Chosen approach (fallback is the primary path)

Ship the **existing Claude-Agent-SDK Nadia segment** as the product, styled to Valence's
documented coaching voice (blameless, practical, short, people/process layer, no therapy
language). The implementation already exists and is correct:

- `web/src/lib/scriptgen.ts` -> `generateNadia(analysis): Promise<NadiaResult>`
- `web/src/lib/prompts.ts` -> Nadia coach prompt
- `web/src/lib/guardrails.ts` -> `PERSONA_RULES.nadia` (already aligned with Valence's style)
- `web/src/app/api/nadia/route.ts` -> POST `{stationId}` -> `generateNadia` (output
  `{coachSegment, teamAction, managerUpdate}`), with a documented Track B TTS plug-in point
- TTS voice = `VOICE_NADIA` (Rachel `21m00Tcm4TlvDq8ikWAM`), pre-generated in `scripts/pregen.ts`

Add a clean **swap seam** at the top of the `/api/nadia` POST handler so the intent is
explicit to judges and a future integrator — it does nothing at runtime today (the key is
blank), and falls through to `generateNadia`.

### 2.3 Code sketch — seam in `web/src/app/api/nadia/route.ts`

```ts
import type { NadiaResult } from '@/lib/types';

const VALENCE_API_KEY = process.env.VALENCE_API_KEY;

// Valence has NO public API as of June 2026. This is the swap point for when they do.
// Hypothetical (unverified) contract:
//   POST https://api.valence.co/v1/coach/session
//   Authorization: Bearer <VALENCE_API_KEY>
//   Body: { context: string, format: 'json' }
//   Response: { coachSegment, teamAction, managerUpdate }
async function callValenceNadia(_context: string): Promise<NadiaResult | null> {
  if (!VALENCE_API_KEY) return null;   // today: always null -> falls through
  return null;                          // TODO: implement when Valence ships a developer API
}

// In the POST handler, replace the bare generateNadia call with:
const valenceResult = await callValenceNadia(/* analysisContext */ '');
const result = valenceResult ?? (await generateNadia(analysis));
```

No other change to the route — TTS plug-in and manifest fallback remain as-is.

### 2.4 Where creds go

`web/.env.local`:

```
# Valence has NO public API as of June 2026. Placeholder only; leave blank.
# If they launch a developer program, get the key from their developer portal
# (or contact hi@valence.co). Leave blank to use the Claude-Agent-SDK Nadia fallback.
VALENCE_API_KEY=
```

### 2.5 Demo framing + decisions

- If a judge asks about the Valence integration, the honest line is: *"Valence Nadia has no
  public API; we modeled the coaching voice on their published methodology and wired a seam
  so the moment they open a developer program, this is a one-line swap."*
- Optionally label the Nadia UI card "Powered by Valence-inspired coaching methodology"
  (honest; acknowledges inspiration without claiming a live integration).
- Keep Nadia **gated** (risky PR / optimist-vs-skeptic disagreement), never always-on — this
  matches Valence's positioning as a high-stakes coaching moment and makes a cleaner demo beat.
- Outreach to `hi@valence.co` for a hackathon key is almost certainly "enterprise sales only";
  not worth the time without a warm contact.

### 2.6 Valence fallback

The fallback IS the primary path and is fully implemented + demo-safe: `generateNadia` ->
Claude Agent SDK (Nadia coach prompt + guardrail) -> `{coachSegment, teamAction,
managerUpdate}` -> ElevenLabs TTS (Rachel) -> pre-generated audio in `/public/audio` so the
demo runs in airplane mode. The `callValenceNadia()` stub provides the future swap point
without touching any other file.

---

# 3. ElevenLabs Voices — set Blondie as the RJ broadcast voice

## 3.1 Key fact

Setting Blondie as the broadcast RJ voice is **one env line**. No code change. `tts.ts`
already reads `process.env[PERSONAS.rj_anchor.voiceEnvVar]` (= `VOICE_RJ_ANCHOR`) for every
"RJ Anchor" segment **and** uses it as the fallback voice for all segments. Confirmed in
`web/src/lib/personas.ts` (`rj_anchor.voiceEnvVar = 'VOICE_RJ_ANCHOR'`) and `web/src/lib/tts.ts`
(`fallbackVoice = process.env[PERSONAS.rj_anchor.voiceEnvVar]`; `voiceId = voiceIdFor(seg.speaker) ?? fallbackVoice`).

The broadcast TTS voice and the call-in **agent** voice are **independent**: broadcast uses the
`VOICE_*` env vars; the call-in agent voice is configured in the ElevenLabs agent dashboard
and optionally overridden per session.

## 3.2 Exact steps to set Blondie as RJ

1. **Get Blondie's `voice_id`** (one-time, ~30s):
   - Dashboard path: elevenlabs.io -> Voices -> My Voices -> find **Blondie** -> three-dot
     (⋯) menu -> **Copy Voice ID**. If Blondie isn't in My Voices (added straight to the
     agent), go to Voices -> Explore, search "Blondie", click **+** to save it, then copy.
   - API path: `GET https://api.elevenlabs.io/v2/voices?search=Blondie` with header
     `xi-api-key: <ELEVENLABS_API_KEY>` -> `voices[].voice_id` where name == "Blondie".
     SDK equivalent: `el.voices.search({ search: 'Blondie' })`.
2. **Set it** in `web/.env.local`:
   ```
   VOICE_RJ_ANCHOR=<paste Blondie voice_id here>   # was onwK4e9ZLuTAKqWW03F9 (Daniel)
   ```
   No code change. Every "RJ Anchor" broadcast segment (and the fallback for any unmatched
   speaker) now plays in Blondie's voice. Boot-time `verifyVoices()` logs the resolved name
   to confirm the id is live.

## 3.3 Optional — make the call-in AGENT also use Blondie (per-session override)

Only needed if you want the live call-in agent to match the broadcast voice (or to swap
voice per station/mode dynamically). The dashboard-configured agent voice already applies
otherwise.

1. ElevenLabs agent dashboard -> your agent -> **Security** tab -> Overrides -> enable the
   **Voice ID** toggle (sets `platform_settings.overrides.conversationConfigOverride.tts.voiceId = true`).
2. In `startSession()` (call-in route, not yet built), pass:
   ```ts
   overrides: { tts: { voiceId: process.env.VOICE_RJ_ANCHOR } }  // camelCase, confirmed in installed SDK .d.ts
   ```

> **Transport caveat (decide before building the call-in route):** `signedUrl` (WebSocket,
> `GET /v1/convai/conversation/get-signed-url`, 15-min expiry) and `conversationToken`
> (WebRTC, `GET /v1/convai/conversation/token?agent_id=…`, lowest latency + native barge-in)
> are **mutually exclusive** in the SDK union types. PLAN.md §8.3 shows `signedUrl` but also
> wants WebRTC barge-in — pick one and use the matching endpoint/field. They cannot be mixed.

## 3.4 Persona -> voice_id table

Verified IDs. "Default" voices auto-route until they expire **Dec 31 2026** — safe for any
demo before that date; `verifyVoices()` catches early retirements at boot.

| Persona | Env var | Suggested voice | voice_id | Status |
|---|---|---|---|---|
| RJ Anchor | `VOICE_RJ_ANCHOR` | **Blondie** (your call-in RJ) | `<copy from dashboard>` | Community / permanent while creator keeps it |
| Patch Desk | `VOICE_PATCH_DESK` | Josh | `TxGEqnHWrfWFTfGW9XjX` | Default, expires Dec 2026 |
| Security Weather | `VOICE_SECURITY_WEATHER` | Adam | `pNInz6obpgDQGcFmaJgB` | Default, expires Dec 2026 |
| Merge Traffic | `VOICE_MERGE_TRAFFIC` | **Brian** | `nPczCjzI2devNBz1zQrb` | **Non-expiring (best choice — fills the current `REPLACE_ME`)** |
| Senior Developer | `VOICE_SENIOR` | Antoni | `ErXwobaYiN019PkySvjV` | Default, expires Dec 2026 |
| Junior Developer | `VOICE_JUNIOR` | Charlie | `IKne3meq5aSn9XLyUdCD` | Default, expires Dec 2026 |
| Optimist | `VOICE_OPTIMIST` | Matilda | `XrExE9yKIg1WjnnlVkGX` | Default, expires Dec 2026 |
| Skeptic | `VOICE_SKEPTIC` | Adam | `pNInz6obpgDQGcFmaJgB` | Default, expires Dec 2026 (same id as Security Weather) |
| Nadia | `VOICE_NADIA` | Rachel | `21m00Tcm4TlvDq8ikWAM` | Default, expires Dec 2026 |

Notes:
- The **only** env change to "set Blondie as RJ" is `VOICE_RJ_ANCHOR`.
- `VOICE_SKEPTIC` currently shares Adam with `VOICE_SECURITY_WEATHER` — they will sound
  identical (only `voiceSettings` differs). If you want Skeptic distinct, give it Brian
  (`nPczCjzI2devNBz1zQrb`) or Matilda (`XrExE9yKIg1WjnnlVkGX`).
- **eleven_v3 gotcha:** v3 does NOT support `speaker_boost`; `stability` matters most; never
  set `style > 0` on any live path (adds latency). The `personas.ts` style values are already
  safe for the per-turn `eleven_multilingual_v2` fallback, and `textToDialogue` (v3) ignores style.

## 3.5 ElevenLabs voice fallback

If Blondie's id can't be retrieved before the demo, the existing
`VOICE_RJ_ANCHOR=onwK4e9ZLuTAKqWW03F9` (Daniel) still resolves today — broadcast just plays
in Daniel's voice. The call-in agent shows Blondie regardless of `VOICE_RJ_ANCHOR` (agent
voice is dashboard-configured and independent). The only thing `VOICE_RJ_ANCHOR=<Blondie>`
changes is that broadcast segments also play in Blondie's voice.

---

# 4. Exact env additions (var = where to get it)

Add to `web/.env.local` (gitignored; never commit values). `web/.env.example` placeholders
mirror these.

**GitHub (P2 — only for live integration; demo runs without it):**

```
GITHUB_TOKEN=<fine-grained PAT>
# github.com -> Settings -> Developer Settings -> Personal access tokens ->
# Fine-grained tokens -> Generate. Permissions: Contents: Read-only (branches +
# compareCommits) + Pull requests: Read-only (list/get PRs). Public repos technically
# need none, but grant both read scopes for consistent private-repo behavior. Server-only.

GITHUB_WEBHOOK_SECRET=<random string, e.g. `openssl rand -hex 32`>
# YOU generate it. Set it BOTH here AND in GitHub Settings -> Webhooks -> Add webhook ->
# Secret. Used to verify X-Hub-Signature-256. Webhook path only; polling ignores it.

NEXT_PUBLIC_GITHUB_ENABLED=true
# Optional flag that activates the client polling hook. Unset/false = GitHub dormant,
# demo runs from seeded fixtures (the demo-safe default).

NEXT_PUBLIC_GITHUB_REPO_URL=https://github.com/<owner>/<repo>
# Optional default repo the UI polls (so no input field needed). Unset = polling no-ops.
```

**Valence (placeholder only — no live API exists):**

```
VALENCE_API_KEY=
# Leave BLANK. Valence has no public API as of June 2026. If they launch one, get the
# key from their developer portal / hi@valence.co. Blank = Claude-Agent-SDK Nadia fallback.
```

**ElevenLabs (the load-bearing change is VOICE_RJ_ANCHOR):**

```
VOICE_RJ_ANCHOR=<Blondie voice_id>
# Dashboard: Voices -> My Voices -> Blondie -> ⋯ -> Copy Voice ID.
# Or API: GET /v2/voices?search=Blondie (xi-api-key header) -> voices[0].voice_id.
# Currently onwK4e9ZLuTAKqWW03F9 (Daniel) — replace with Blondie to set the RJ voice.

VOICE_MERGE_TRAFFIC=nPczCjzI2devNBz1zQrb
# Currently REPLACE_ME in .env.example. Brian — confirmed non-expiring, distinct male tone.

ELEVENLABS_AGENT_ID=<agent id, e.g. agent_8301kteryrv8eekvddtp9pa1e8f8>
# Currently REPLACE_ME in .env.example. The ElevenLabs Conversational Agent id for call-in.
# (Server-only; safe to expose.)

NEXT_PUBLIC_ELEVENLABS_AGENT_ID=<same agent id>
# Currently REPLACE_ME. Set only if using the public (non-signed-URL) agent fallback path.
```

> Discrepancy flagged: the ElevenLabs research said `ELEVENLABS_AGENT_ID` is already set
> (`agent_8301kteryrv8eekvddtp9pa1e8f8`), but `web/.env.example` shows `REPLACE_ME`. Confirm
> the actual value in `web/.env.local` (not inspected here) before the demo.

---

# 5. Build-task list (priority order)

**GitHub (P2):**
1. `npm i octokit @octokit/webhooks` in `web/` (NOT yet installed — confirmed absent from package.json).
2. Create `web/src/lib/github.ts` (client + `parseRepoUrl`, `fetchAndUpsertBranches`, `fetchOpenPRs`, `fetchPRDiff`, `fetchBranchDiff`).
3. Create `web/src/app/api/github/sync/route.ts` (POLLING — demo-safe default).
4. Create `web/src/app/api/github/webhook/route.ts` (`runtime='nodejs'`, HMAC verify) — only if doing live webhook demo.
5. Create `web/src/hooks/useGitHubSync.ts` (client polling + PR-count badge), guarded by `NEXT_PUBLIC_GITHUB_ENABLED`.
6. UI: add `openPRCount` pill + "PR #N opened" flash to station card / now-playing (UI workflow owns `/web`).
7. (Optional) extend `/api/analyze` to accept `{repoUrl}` -> `fetchBranchDiff` before analysis.
8. Local dev: set up smee.io channel + `smee-client` (or ngrok) and add the GitHub webhook (only for webhook path).

**Valence:**
9. Add the `callValenceNadia()` seam + `valenceResult ?? generateNadia()` line in `web/src/app/api/nadia/route.ts`.
10. Add `VALENCE_API_KEY=` placeholder (blank) to `web/.env.local` and `.env.example`.
11. (Optional) "Valence-inspired coaching methodology" label on the Nadia UI card; ensure Nadia button is gated to risky/disagreement states.

**ElevenLabs:**
12. Retrieve Blondie's `voice_id` (dashboard or `/v2/voices?search=Blondie`).
13. Set `VOICE_RJ_ANCHOR=<Blondie id>` in `web/.env.local` (one line — this is the whole "Blondie as RJ" change).
14. Set `VOICE_MERGE_TRAFFIC=nPczCjzI2devNBz1zQrb` (Brian) — replaces `REPLACE_ME`.
15. Set `ELEVENLABS_AGENT_ID` + `NEXT_PUBLIC_ELEVENLABS_AGENT_ID` to the real agent id (replace `REPLACE_ME`).
16. (Optional) enable the agent Security-tab "Voice ID" override + pass `overrides.tts.voiceId` in `startSession()` if you want the call-in agent to also use Blondie.
17. Restart the dev server and confirm `verifyVoices()` resolves all ids at boot.

---

# 6. Decisions the user must make

1. **Which GitHub repo to demo** — set `NEXT_PUBLIC_GITHUB_REPO_URL` to that repo. Needs a
   PAT with read scopes. (Demo works with no repo at all via fixtures.)
2. **Webhook vs polling** — recommend **polling** (`/api/github/sync`) for the hackathon: no
   public URL, demo-safe. Use **webhook** only if you want true PR-open -> on-air and will
   keep smee/ngrok running. Polling interval default 30s; drop to 10s or pre-trigger a sync
   for a tighter demo beat.
3. **Accept the Valence fallback** — there is no real Valence API; confirm you'll ship the
   Claude-Agent-SDK Nadia segment (styled to Valence's voice) + the `VALENCE_API_KEY` seam.
   Decide whether to show a "Valence-inspired" label.
4. **Blondie voice_id source** — confirm whether Blondie on your account is a community/
   Voice-Library voice (creator can remove it) or your own clone (permanent). Affects long-
   term stability of `VOICE_RJ_ANCHOR`.
5. **Call-in transport** — WebSocket (`signedUrl`) vs WebRTC (`conversationToken`). Different
   endpoints + `startSession` fields; cannot be mixed. WebRTC = lowest latency + barge-in.
6. **Call-in agent voice** — match broadcast (both Blondie) via the Security-tab override, or
   leave the agent's dashboard voice as-is.
7. **Skeptic vs Security Weather voice clash** — both currently `pNInz6obpgDQGcFmaJgB` (Adam).
   Decide whether to give Skeptic a distinct voice (Brian/Matilda).
8. **Confirm `ELEVENLABS_AGENT_ID`** — research claims it's set; `.env.example` shows
   `REPLACE_ME`. Verify the real value in `.env.local`.
