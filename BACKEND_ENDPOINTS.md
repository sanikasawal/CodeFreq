# CodeFreq — Backend Endpoints (UI wiring reference)

> **Status:** all endpoints implemented, typecheck-clean, and **verified live** (Claude on the Max
> subscription token, ElevenLabs TTS/STT, ValenceAI emotion, GitHub). Backend is owned by the backend
> session; this doc is for the **UI session** to wire the frontend.
>
> **You usually don't call `fetch` directly** — `web/src/lib/clientApi.ts` already wraps every brain
> endpoint and **falls back to demo data on any error**, so the UI always renders. Use those helpers;
> this doc documents the raw routes behind them.

## Run it
```bash
cd web && npm run dev          # http://localhost:3000  (one dev server at a time)
```
`.env.local` is set: `CLAUDE_CODE_OAUTH_TOKEN` (Max sub), `ELEVENLABS_API_KEY` + `ELEVENLABS_AGENT_ID`
+ 9 `VOICE_*`, `VALENCE_API_KEY`, `GITHUB_TOKEN`, `CODEFREQ_BRAIN_TIMEOUT_MS=25000`. `ANTHROPIC_API_KEY`
is intentionally UNSET.

## 🔌 GitHub-first flow (recommended — real repo → real dial → real reports)
The primary UX: connect a repo, the dial **is** its real branches, and **every** station shows a real
report generated from real GitHub data (not the demo). Verified live on `sanikasawal/moliment_dem`.

1. **Connect** — `POST /api/github/sync { repoUrl }` → upserts the repo's branches as stations and
   returns `{ stations, prs, broadcasts, openPRCount }`. Open PRs are auto-analyzed into
   "BREAKING: PR #N" broadcasts. Station ids are **repo-namespaced** (`gh-<owner>-<repo>-<branch>`) so
   they never collide with the seeded demo stations. Needs `GITHUB_TOKEN` with read access to the repo.
2. **Render the dial** — `GET /api/stations?repo=<owner>/<repo>` → only that repo's stations (excludes
   the demo seed). Poll `/api/github/sync` on an interval for realtime (new branches / PRs).
3. **On tune** — `POST /api/analyze { stationId }` → fetches that branch's REAL diff from GitHub
   (latest commit, or vs the default branch) and analyzes it → real `RepoAnalysis`. Cached, so repeat
   calls + Go Live are instant.
4. **Go Live / Senior-Junior / Nadia / Patch / Call-in** — all reuse that cached real analysis, so the
   spoken content is generated from the real code.

Example (moliment_dem): `main`→`lib/stripe.ts` (high), `dev`→`lib/logger.ts`, `hotfix/payment-null`→
`INCIDENT_NOTES.md`, `checkout`→`app/api/checkout.ts`. The seeded demo stations remain for the
offline/no-token path — filter them out with `?repo=` once connected.

## Conventions
- All routes return `Cache-Control: no-store`. Errors are `{ error: string }` with `4xx/5xx`.
- **Live brain calls** (analyze/broadcast/senior-junior/nadia/patch/call-in-text) use Claude and take
  ~5–20s; each races a timeout and degrades (fixture/manifest) so the demo never hangs.
- **Audio**: TTS routes write MP3s to `web/public/audio/generated/` and return public URLs
  (`/audio/generated/…mp3`). If a segment has no `audioUrl`, the player advances on a text timer.
- Types are in `web/src/lib/types.ts` (the shared contract — import from `@/lib/types`).

---

## Data model (key types from `@/lib/types`)
```ts
type RiskLevel = 'low' | 'medium' | 'high';
type StationMode = 'default' | 'optimist' | 'skeptic' | 'senior_junior' | 'coach';

type Station = { id; repoId; branchName; frequency; displayName; riskLevel; currentMode; lastBroadcastAt? };
type CodeReference = { filePath; startLine?: number|null; endLine?: number|null; reason; riskLevel? };
type BroadcastSegment = { speaker; text; highlight?: CodeReference|null; audioUrl?; voiceId? };
type BroadcastItem = {
  id; stationId; type:'ai_broadcast'|'human_drop'|'call_in'|'patch'; title; transcript;
  segments?; audioUrl?; createdBy:'ai'|'human'; createdAt; relatedFiles?;
  emotion?: { main: string; confidence: number; all?: Record<string,number> };   // ValenceAI on voice drops
};
type RepoAnalysis = {
  stationId; repoSummary; topStory; riskLevel; recentChanges: string[];
  riskyFiles: CodeReference[]; suggestedPatch?: string|null; reviewPriority: string[];
  managerSummary; onboardingSummary; releaseConfidence?: { score; label };
};
type SeniorJuniorResult = { turns: { speaker:'Senior Developer'|'Junior Developer'; text; audioUrl? }[]; reviewChecklist: string[] };
type NadiaResult = { coachSegment; teamAction; managerUpdate };
type VoiceDropSummary = { cleanTranscript; stationBulletin; actionItems: string[]; mentionedFiles: string[]; riskFlags: string[] };
```

---

## Endpoints

| # | Method | Path | clientApi helper | Purpose |
|---|---|---|---|---|
| 1 | GET | `/api/stations` | `getStations()` | list branch stations |
| 2 | GET | `/api/station/[id]` | `getStation(id)` | one station + analysis + broadcasts |
| 3 | POST | `/api/analyze` | (analyze flow) | diff → live `RepoAnalysis` (grounded) |
| 4 | POST | `/api/broadcast` | `goLiveBroadcast(id,mode,segmentType?)` | broadcast script + per-segment audio |
| 5 | POST | `/api/senior-junior` | `seniorJunior(id)` | two-voice onboarding + checklist |
| 6 | POST | `/api/nadia` | `nadia(id)` | coach segment (emotion-aware) |
| 7 | POST | `/api/patch` | `patch(id,filePath?)` | suggested fix diff |
| 8 | POST | `/api/voice-drop` | `postVoiceDrop(form)` | human drop → STT + emotion + bulletin |
| 9 | GET | `/api/call-in/signed-url` | (call-in) | ElevenLabs signed `wss://` for live call-in |
| 10 | POST | `/api/call-in/text` | (push-to-talk) | text Q → live RJ answer (fallback path) |
| 11 | POST | `/api/github/sync` | (GitHub poll) | repo → branch-stations + PR broadcasts |
| 12 | POST | `/api/github/webhook` | (n/a) | GitHub push/PR webhook (HMAC-verified) |
| 13 | POST | `/api/tools/get-station-state` | (agent tool) | live-agent context fetch |
| 14 | POST | `/api/tools/get-risky-files` | (agent tool) | grounded risky files |
| 15 | POST | `/api/tools/get-suggested-patch` | (agent tool) | suggested patch |

---

### 1. `GET /api/stations` → `Station[]`
```json
[{"id":"main-1011","branchName":"main","frequency":"101.1","displayName":"Main 101.1","riskLevel":"low","currentMode":"default"}, …]
```

### 2. `GET /api/station/[id]` → `{ station, analysis, broadcasts }`
`station: Station`, `analysis: RepoAnalysis`, `broadcasts: BroadcastItem[]` (newest first; includes human drops with `emotion`). Seeds from fixtures if cold.

### 3. `POST /api/analyze` → `{ station, analysis: RepoAnalysis }`  ← "pull the report"
Three call shapes:
- `{ stationId, diff }` — analyze a **pasted** unified diff (demo / manual).
- `{ repoUrl, branch }` — fetch that branch's **real diff from GitHub** and analyze it (creates the station if needed).
- `{ stationId }` — on-demand report for an existing station; for a **GitHub-backed station** this fetches
  + analyzes its branch diff, else returns the demo analysis. ← **this is what the UI calls when a station is tuned.**

Grounded (line numbers validated against the diff); caches the analysis (reused by broadcast/Sr-Jr/Nadia/
patch/station detail); updates `riskLevel` on the station. Live Claude (up to ~25s on the first call for a
branch; cached after). For a real repo it NEVER falls back to the checkout demo — if the LLM call fails it
returns a grounded report built from the actual changed files.

### 4. `POST /api/broadcast`  ← the "Go Live" beat
Req: `{ stationId, mode: 'default'|'optimist'|'skeptic', segmentType? }`. Res:
```json
{ "script": [ { "speaker":"RJ Anchor", "text":"…", "highlight": {"filePath":"app/api/checkout.ts","startLine":47,"endLine":47,"reason":"…"}, "audioUrl":"/audio/generated/…mp3" } ],
  "highlights": [ CodeReference … ] }
```
- Reuses the cached analysis on a mode flip (facts identical, tone changes — same-facts/different-lens).
- Each segment carries `audioUrl` (live flash TTS, persona voice) when available; bind transcript +
  `CodePanel` highlight to the active segment. `segmentType` ∈ `morning_recap | pre_merge_review |
  onboarding | founder_update | incident_replay` reorders personas.

### 5. `POST /api/senior-junior` → `SeniorJuniorResult`
Req: `{ stationId }`. Turns carry per-turn `audioUrl` (Senior/Junior voices). Plus `reviewChecklist`.

### 6. `POST /api/nadia` → `NadiaResult & { audioUrl? }`
Req: `{ stationId }`. Gated segment (call it for risky PRs / optimist-vs-skeptic disagreement).
**Emotion-aware:** if a human voice drop on this station carried a ValenceAI emotion, Nadia's coaching
responds to it and is spoken with ElevenLabs **v3** expressive tags (else the normal voice).

### 7. `POST /api/patch` → `{ diff, explanation }`
Req: `{ stationId, filePath? }`. Prefers the grounded cached patch (instant); degrades to the demo
null-guard diff. Render with `DiffView`.

### 8. `POST /api/voice-drop`  ← human drop + the ValenceAI loop
**multipart/form-data**: `stationId` (required), `audio` (Blob, optional), `transcript` (optional typed).
Res:
```json
{ "transcript":"…",
  "emotion": { "main":"sad", "confidence":0.41, "all":{"angry":…,"happy":…,"neutral":…,"sad":…} },
  "summary": VoiceDropSummary,
  "broadcastItem": BroadcastItem,   // type:'human_drop', has .emotion + .audioUrl (the bulletin)
  "bulletinAudioUrl":"/audio/generated/…mp3" }
```
Pipeline: STT (ElevenLabs scribe) **and** ValenceAI emotion run in parallel on the audio → Claude writes
an **emotion-responsive** `stationBulletin` with inline v3 tags → **ElevenLabs v3** speaks it (falls back
to flash with tags stripped if v3 errors). A typed `transcript` skips STT; emotion is best-effort (null
if no audio / Valence unavailable). **UI:** show `emotion.main`+`confidence` as a chip on the drop feed item.

### 9. `GET /api/call-in/signed-url?stationId=…` → `{ signedUrl }`
Server-mints an ElevenLabs `wss://…conversation_signature=…` URL (API key stays server-side). Pass it to
`@elevenlabs/react` `startSession({ signedUrl, … })` for the live interruptible call-in.

### 10. `POST /api/call-in/text` → `{ answer, highlight?, patch? }`
Req: `{ stationId, question }`. Live RJ answer grounded in the station analysis — powers the feed's
"Type a message" push-to-talk box and is the latency-safe fallback for the live call-in.

### 11. `POST /api/github/sync`  (polling; demo-safe, no public URL)
Req: `{ repoUrl }`. Res: `{ stations:[{id,branchName,frequency}], prs:[{number,title,headRef,stationId}], broadcasts:[{number,stationId,broadcastId}], openPRCount }`.
Upserts **all branches** (≤100) as stations; for up to 3 new open PRs per call it fetches the diff →
analyzes → posts a "BREAKING: PR #N" broadcast on that branch's station. Needs `GITHUB_TOKEN`; returns a
clear `{error}` (503/502) and leaves the seeded demo intact if absent/unreachable. **UI:** poll on an
interval; show `openPRCount` as a "● N PRs open" pill.

### 12. `POST /api/github/webhook`  (true realtime, optional)
GitHub `pull_request`/`push` webhook, HMAC-verified via `GITHUB_WEBHOOK_SECRET`. Needs a public tunnel
(ngrok/smee) — secondary to polling. No UI wiring required.

### 13–15. `POST /api/tools/*`  (live call-in agent server tools)
`get-station-state` `{stationId}` → `{branchName,displayName,frequency,riskLevel,topStory,recentChanges,reviewPriority}` ·
`get-risky-files` `{stationId}` → `{riskLevel,riskyFiles}` ·
`get-suggested-patch` `{stationId,filePath?}` → `{diff,explanation}`.
Read-only context for the ElevenLabs agent to fetch mid-call (register as webhook tools — needs a public
URL). Also handy for the UI directly. The live call-in already gets context via dynamic variables, so
these are optional enhancement.

---

## Notes for the UI
- **In-memory store** resets on server restart; seeded fixtures (4 stations + the `checkout.ts` L47 bug +
  the patch) are always present, so the demo works cold and offline.
- **Demo-critical highlight:** `app/api/checkout.ts` **line 47** (`user.subscriptionId` null-deref). Pass
  the human 1-based line to `CodePanel`/`shiki` (it converts to the 0-based decoration).
- **Emotion chip:** read `broadcastItem.emotion` (or the `emotion` field on the `/api/voice-drop`
  response) to render the ValenceAI mood on a drop.
- Everything degrades gracefully — a 502 from a brain route is expected under load and `clientApi`
  already falls back to rich demo content.
