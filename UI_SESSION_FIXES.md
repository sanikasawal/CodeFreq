# UI Session — Wiring Fixes (from the Backend session)

The backend session audited the whole frontend↔backend wiring. **Verdict: wiring is
solid** — every endpoint path, method, request body, and response field the UI reads
matches the backend, and the ElevenLabs call-in type-checks against the installed SDK.

Below are the only action items. They're **UI-owned files**, so they're yours to apply.
I already did the one backend-side change they depend on (see #2).

---

## 1. 🔴 Build-blocking type error — `web/src/components/ui/magic-dock.tsx`

`npx tsc --noEmit` fails here (2× `TS2322`, lines **58** and **118**) — the
`motion/react` `<motion.div ref={ref} {...props}>` spread vs `HTMLMotionProps<"div">`.

- **Impact:** `npm run dev` *tolerates* it (per-route compile) → **the demo is unaffected**.
  But **`next build` (production/deploy) will fail** the whole app on this.
- **Priority:** Low if you're demoing on `npm run dev`. High only if you deploy.

**Fix options (fastest → cleanest):**

- **(A) Instant unblock for shipping** — in `web/next.config.ts`:
  ```ts
  const nextConfig = {
    typescript: { ignoreBuildErrors: true }, // hackathon: unblock `next build`
  };
  ```
  ⚠️ Hides *all* TS errors project-wide — fine for a demo deploy, not for the long run.

- **(B) Scoped suppression** — add directly above each flagged `return (` (lines ~58, ~117):
  ```tsx
  // @ts-expect-error — motion/react prop spread typing (React 19)
  return (
    <motion.div ref={ref} {...props} ...>
  ```

- **(C) Real fix** — this is the React 19 `ref`-as-prop change clashing with `forwardRef`
  + `HTMLMotionProps`. Cast the spread on the two `motion.div`s:
  ```tsx
  <motion.div ref={ref} {...(props as React.ComponentProps<typeof motion.div>)} ...>
  ```
  (Verify against your installed `motion` version — its prop types are version-specific.)

---

## 2. 🟡 Today page shows DEMO data for un-opened GitHub branches

`web/src/app/today/page.tsx:37` builds the digest from `getStation(id).analysis`, which
returns `null` for branches that haven't been analyzed yet → it falls back to
`DEMO_ANALYSIS.topStory` (mock) at line 57. So the "Daily Summary" can read demo content.

**Backend change I already made (so you have a real-data path):**
`GET /api/station/[id]?analyze=1` now resolves the **real** GitHub report on demand
(fetch branch diff → analyze, cached after first hit). Default `GET /api/station/[id]`
stays fast (cached-or-null) so the station page's server render isn't blocked.

**Your fix — pick one:**

- **Simplest** — swap `getStation` for `analyze` (already in `clientApi`, hits
  `POST /api/analyze {stationId}` → real report):
  ```ts
  // today/page.tsx, in the useEffect (~line 37)
  import { analyze } from "@/lib/clientApi";
  ...
  ids.map(async (id) => [id, (await analyze(id)).analysis] as const),
  ```

- **Or** add an `analyze` flag to `clientApi.getStation` and call the new param:
  ```ts
  // clientApi.ts
  export async function getStation(id: string, opts?: { analyze?: boolean }) {
    const q = opts?.analyze ? "?analyze=1" : "";
    const res = await fetch(`/api/station/${id}${q}`, { cache: "no-store" });
    ...
  }
  // today/page.tsx
  ids.map(async (id) => [id, (await getStation(id, { analyze: true })).analysis] as const),
  ```

⚠️ **Perf note:** either path triggers real analysis for up to 6 branches **in parallel**
on first load (~heavy, each ~10–25s; cached afterward). The Orb already shows
`PREPARING…`. If you want it snappier, analyze only the top 2–3 stations, or keep the
demo fallback for the long tail. The **station page itself is already correct** —
`StationOnAir` calls `analyze(station.id)` on mount with a "pulling…" state, so no change
needed there.

---

## 3. 🟡 `useGitHubSync` is never mounted → no realtime auto-refresh

`web/src/hooks/useGitHubSync.ts` exists but isn't imported anywhere. So connecting a repo
is **one-shot** (via `GitHubConnectModal`); new PRs/branches won't appear until you
reconnect.

**To enable realtime polling** (optional — connect-once already works):
- Mount the hook in a persistent client component (e.g. `Dock` or `page.tsx`):
  ```ts
  useGitHubSync(repoUrl); // repoUrl from localStorage cf.repoId / connect state
  ```
- Set env in `web/.env.local`:
  ```
  NEXT_PUBLIC_GITHUB_ENABLED=true
  NEXT_PUBLIC_GITHUB_REPO_URL=https://github.com/<owner>/<repo>
  ```
  (The hook is gated on `NEXT_PUBLIC_GITHUB_ENABLED` — defaults to `false` = dormant.)

---

## 4. 🟢 `NEXT_PUBLIC_VOICE_RJ_ANCHOR` is unset (harmless no-op)

`StationOnAir.tsx:491` passes `voiceId={process.env.NEXT_PUBLIC_VOICE_RJ_ANCHOR || undefined}`
to the call-in. That env var isn't set (only the server-side `VOICE_RJ_ANCHOR` is), so the
override is always `undefined`.

- **Impact:** none — the ElevenLabs agent already uses the Blondie voice from its dashboard.
- **Optional:** if you want the explicit per-session override, add to `web/.env.local`:
  ```
  NEXT_PUBLIC_VOICE_RJ_ANCHOR=<the Blondie voice id>
  ```

---

## ✅ Verified correct — no action needed

- `clientApi.ts` — all helpers hit the right route with the right body and read the right
  response fields (incl. voice-drop `emotion`, `summary.stationBulletin`, `bulletinAudioUrl`).
- **GitHub-first flow:** `GitHubConnectModal` → `POST /api/github/sync` → `?repo=owner/repo`
  dial filter → `repoId` matches the backend → analyze on tune. Repo-namespaced station ids.
- **Voice drop:** multipart `stationId` + `transcript` + `audio` matches the route; emotion
  chip renders from `row.emotion`.
- **Call-in:** signed-URL fetch + WebSocket transport + `dynamicVariables` + override prompt +
  `clientTools` (highlightFile/showPatch/playStationSfx) — all type-valid against `@elevenlabs/react`.
- **BroadcastPlayer:** audioUrl playback + 55ms/char text-timer fallback + `prime()` unlock.
- Demo fallbacks everywhere — the UI never hard-blocks on a backend error.

`/api/summary` referenced in `today/page.tsx:6` is **only a comment/seam**, not a broken call.
