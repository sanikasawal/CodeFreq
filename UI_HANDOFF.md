# CodeFreq — UI Session Handoff

> ⚠️ **TWO-SESSION SPLIT.**
> - **THIS session = UI ONLY.** You own all visual/frontend work.
> - **The OTHER (original) session = BACKEND.** It owns the API routes, server libs, voice/brain wiring, GitHub + ValenceAI integration, and credentials.
> - **Do NOT edit backend files or `.env.local`.** Consume the backend only through the API + the client contract below. If you need a new API field, leave a note for the backend session rather than editing routes.
> - Both sessions share the same files on disk, so **stay in your lane** to avoid clobbering each other.

---

## 0. Your one job
Make the UI **look EXACTLY like the two Suno reference screenshots** the user shared (Suno "Explore" → our main screen; Suno "Radio" → our station page). The user is strict about this — it must NOT look like generic AI-generated UI. **Ask the user to re-attach the two Suno screenshots at the start of this session** (images don't transfer between sessions) and match them faithfully.

Work **directly and incrementally** — edit a file, the user refreshes `localhost:3000`, iterate. The user dislikes large opaque background multi-agent workflows for UI; prefer focused edits with live preview.

---

## 1. The product (context)
**CodeFreq** ("Code Freak FM") turns a GitHub repo into a live FM radio network: branch = station (MAIN 101.1, DEV 102.3, CHECKOUT 103.7, HOTFIX 911.0), commit = update, PR = breaking news, risky change = alert. An AI RJ broadcasts what changed/what's risky; users call in by voice; humans drop voice updates; there's a Senior-Junior onboarding duo, an Optimist/Skeptic tone toggle, and a "Nadia's Corner" coach segment. Full spec: `codefreq_v2_docs/`. Plan: `PLAN.md` (esp. §9 UI). Guardrails: `CLAUDE.md`.

---

## 2. Design target (match these EXACTLY)

### Main screen = Suno "Explore"
Clean, simple, balanced. Three regions:
- **Left sidebar (~248px):** "CODEFREQ" / "CODE FREAK FM" wordmark, "● ON AIR" pill, nav (Stations / Go Live / Library / Drops / Search / Notifications), a "Connect GitHub" control at the bottom. Muted gray text, lots of breathing room, active item subtly highlighted.
- **Center column:** a **WHITE serif headline** (Fraunces), ~3 lines ("Tune into your codebase") — *white, gradient only on at most one word*. Below it a **COMPACT dark card (~520px)**: small pink label row (persona · station), a **white** title (the top-story, short — NOT a giant paragraph), a centered transport row with a **BIG pink circular play/pause button** in the middle (prev/next flanking, volume left), a thin pink progress bar; then a clean full-width pill button ("Go Live", like Suno's "Create with v5").
- **Right region (~50–55%, full height):** a **DENSE word cloud** — ~90–120 short phrases packed to fill the whole right half, each slightly rotated (varied), varied sizes (~13–22px), in a **pink → coral → amber gradient** (color varies per item, more pink up top → amber lower, like Suno). **ONE phrase highlighted** with a solid pink rounded bar (the currently-tuned station). The 4 real stations are slightly bolder/brighter anchors with their frequency. Clicking a station tunes/navigates.
- **Bottom:** a full-width player bar (thumb + station/persona + center transport with circular play + progress/time + right-side actions: Call In / Drop).

### Station "On Air" page = Suno "Radio"
**Frosted-glass over a risk-keyed blurred ambient background** (emerald=low / amber=medium / rose=high), clean, **few rounded corners**:
- Top header: "DEV 102.3 — On Air" + paste-diff/analyze + search.
- **LEFT frosted card:** ● ON AIR · 🎧 listeners · share; white serif top-story title (compact); summary with inline colored chips for files/risk/personas; a **"Tune the station" lens vote** (Optimist · Skeptic · Senior-Junior · Nadia) as small even cards with faux counts + a countdown; a **rainbow waveform scrubber**; transport.
- **RIGHT frosted card:** the **station feed** (chat) — message rows for call-in transcript + voice drops + live repo events, with a "Type a message…" box pinned at the bottom.

### Design system (already in `globals.css`)
Tokens: `bg-canvas`(#07070a)/`canvas-raised`, `text-ink`(#f4f1ee)/`ink-dim`/`ink-faint`, `accent-pink`(#ff4d8d)/`coral`(#ff8a5b)/`amber`(#ffb347), `risk-low`(#34d399)/`medium`(#fbbf24)/`high`(#fb5d7a). Fonts: `font-display` (Fraunces serif, headlines only), `font-sans` (Geist). Classes: `.frosted`/`.frosted-strong`, `.text-gradient-accent`, `.bg-gradient-accent`, `.codefreq-highlight` (active code line), `.shiki .line.diff.add/.remove`.
**Rules:** white/ink is the DEFAULT text color; the **pink→amber gradient is ONLY for the word cloud + small accents + the play button** — never on big paragraphs. Sharp-ish corners. No empty black voids — fill/balance.

---

## 3. Current state & what's WRONG (fix these)
The UI is fully built and **runs**, but does NOT match the reference yet. Specific defects to fix:
1. **Right side is too SPARSE** — currently a faint arc + 4 stations + ~8 words, with big empty black gaps. → Make it a **dense word cloud** that fills the right half (see §2).
2. **Center card shows a GIANT pink-gradient paragraph** of the whole broadcast. → Make it a **compact card** with a short **white** title; the long transcript belongs in the bottom player bar, not the hero.
3. **Gradient overused** on large text. → White-first; gradient only on the cloud/accents.
4. **Unbalanced layout / empty voids**; a broken **"1 Issue ×"** badge with cut-off raw text at the sidebar bottom (a GitHub indicator) — restyle or remove it.
5. "Paste a diff" + "Connect GitHub" clutter the hero — move them lower/secondary so the hero is just eyebrow + headline + compact card + Go Live (like Suno).

---

## 4. Run it
```bash
cd /Users/vishalsunilkumar/Documents/Project/CodeFreq/web
npm run dev          # → http://localhost:3000   (you own this server)
```
The visual demo flows even without live audio (it falls back to demo content). Edits hot-reload.

---

## 5. Files YOU own (UI)
```
web/src/app/page.tsx                  # main screen
web/src/app/layout.tsx, globals.css   # shell + design tokens/typography
web/src/app/station/[id]/page.tsx     # station page (server: await params)
web/src/components/**                 # ALL components (RadioDial, Sidebar, BroadcastPlayer,
                                      #   CodePanel, DiffView, ui/*, station/*)
web/src/state/store.ts                # Zustand UI store
web/src/lib/uiPersonas.ts, risk.ts, clientApi.ts, shiki.ts   # client-safe UI libs
```
**Do NOT edit (backend session owns):** `web/src/app/api/**`, `web/src/lib/{agent,analyzer,scriptgen,tts,manifest,prompts,guardrails,personas,store(server),seed,diff,github,valence,assertAuth,segmentCombos,demoMode}.ts`, `web/scripts/**`, `web/fixtures/**`, `web/public/audio/**`, `web/.env.local`. `web/src/lib/types.ts` is the shared contract — **read** it, don't change it (ask the backend session if a type needs to change).

---

## 6. Backend contract you CONSUME (already built, typechecks)
**Client-safe imports:**
- `@/lib/types` — all types (Station, BroadcastSegment, BroadcastItem, CodeReference, RepoAnalysis, SeniorJuniorResult, NadiaResult, RiskLevel, StationMode, PersonaKey).
- `@/lib/demoData` — `DEMO_STATIONS`, `DEMO_ANALYSIS` (riskyFiles[0]=checkout.ts L47), `DEMO_STATION_ID='dev-1023'`, `DEMO_DIFF`, `DEMO_SUGGESTED_PATCH` (client fallback).
- `@/lib/uiPersonas` — `PERSONA_UI` (label/accent/emoji per persona), `personaUIForSpeaker`, `personaAccent`.
- `@/lib/risk` — `riskColor/riskAmbientClass/riskLabel`.
- `@/lib/clientApi` — `getStations()`, `getStation(id)`, `goLiveBroadcast(stationId,mode,segmentType?)`, `seniorJunior(stationId)`, `nadia(stationId)`, `patch(stationId,filePath?)`, `postVoiceDrop(form)` — **all fall back to demoData on error** so the UI always renders.
- `@/state/store` — `useUIStore`; state {stations,currentStationId,broadcastQueue,currentSegmentIndex,playerStatus,callStatus,mode,feed,transcriptMode,demoLevel}; actions {selectStation,setStations,setQueue,goLive,setMode,advanceSegment,stop,duckForCall,resumeAfterCall,addFeedItem,setCallStatus...}; selectors selectCurrentStation/selectActiveSegment; module-level setAudioEl/getAudioEl.
- `@/components/ui` — FrostedCard, Chip(file|risk|persona), GradientText, RiskAmbientBg, PersonaBadge, Transport, IconButton.
- `@/components/{BroadcastPlayer(ref: play/pause/stop/skip/prev),CodePanel,DiffView}`.

**API endpoints (fetch):** `GET /api/stations`, `GET /api/station/[id]`, `POST /api/broadcast {stationId,mode,segmentType?}`, `POST /api/senior-junior {stationId}`, `POST /api/nadia {stationId}`, `POST /api/patch {stationId,filePath?}`, `POST /api/voice-drop` (multipart). Call-in (`/api/call-in/*`) + GitHub (`/api/github/*`) exist; coordinate with the backend session on their status.

**Hard rules:** client components import ONLY client-safe modules above (never the server libs) or the build breaks. Code highlight: pass the human 1-based line (47) to `CodePanel`/`shiki` — it converts to the 0-based decoration internally.

---

## 7. Guardrails (from CLAUDE.md)
Radio voice everywhere; never generic-chatbot copy in UI strings; Optimist/Skeptic = same facts different tone; protect the demo (graceful fallbacks). Keep all existing wiring intact while you restyle.

---

## 8. First message to start this UI session with
> "Read `UI_HANDOFF.md`. You own the UI; the backend is owned by another session — don't touch backend files or `.env.local`. Here are the two Suno reference screenshots [attach them]. Rebuild the main screen and station page to match these EXACTLY — dense word cloud, compact card, white serif headline, frosted station page. Work directly with live preview on localhost:3000."
