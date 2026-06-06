"use client";

// src/components/GitHubConnectModal.tsx
// The FIRST step: connect a GitHub repo. Consumes the existing backend contract
// (POST /api/github/sync { repoUrl } → { stations[], openPRCount, ... }) and turns
// the repo's branches into dial stations. The live connection + token are the
// backend session's lane; this is the UI that drives it.
//
// DEMO-SAFE: if the route 503s (no GITHUB_TOKEN yet) or errors, we surface a calm
// message and an "Explore the demo" path so the app never blocks (guardrail #1).
//
// CLIENT-SAFE: @/lib/types only.

import { useCallback, useState } from "react";
import type { Station } from "@/lib/types";
import {
  setDemoMode,
  DEMO_GH_STATIONS,
  DEMO_GH_REPO_URL,
  DEMO_GH_OPEN_PRS,
} from "@/lib/demoScript";

export type GitHubConnectModalProps = {
  /** Called with the repo's branch-stations (+ open-PR count) on a successful sync. */
  onConnected: (stations: Station[], repoUrl: string, openPRCount?: number) => void;
  /** Called to dismiss into the seeded demo experience. */
  onExploreDemo: () => void;
};

type SyncRow = { id: string; branchName: string; frequency: string };
type SyncResponse = { stations: SyncRow[]; openPRCount?: number };

/** owner/repo from a URL or bare slug (display only — server re-parses). */
function repoIdFromUrl(url: string): string {
  const m =
    url.match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?(?:\/.*)?$/i) ??
    url.match(/^([^/\s]+)\/([^/\s]+?)(?:\.git)?$/);
  return m ? `${m[1]}/${m[2]}` : url.trim();
}

export function GitHubConnectModal({
  onConnected,
  onExploreDemo,
}: GitHubConnectModalProps) {
  // Pre-filled with the demo repo so either path is one click: "Start with demo
  // credentials" (scripted) or "Connect & pull branches" (real GitHub sync of it).
  const [repoUrl, setRepoUrl] = useState(DEMO_GH_REPO_URL);
  const [status, setStatus] = useState<"idle" | "connecting" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  const connect = useCallback(async () => {
    const url = repoUrl.trim();
    if (!url) return;
    setStatus("connecting");
    setError(null);
    setDemoMode(false); // a real connect exits the scripted demo
    try {
      const res = await fetch("/api/github/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: url }),
        cache: "no-store",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(
          data?.error?.includes("GITHUB_TOKEN")
            ? "GitHub isn't connected on the server yet. You can explore the demo while the backend wires it up."
            : data?.error ?? `Couldn't reach the repo (${res.status}).`,
        );
        setStatus("error");
        return;
      }
      const data = (await res.json()) as SyncResponse;
      const repoId = repoIdFromUrl(url);
      const stations: Station[] = (data.stations ?? []).map((r) => ({
        id: r.id,
        repoId,
        branchName: r.branchName,
        frequency: r.frequency,
        displayName: `${r.branchName} ${r.frequency}`,
        riskLevel: "low",
        currentMode: "default",
      }));
      if (!stations.length) {
        setError("No branches came back from that repo. Try another, or explore the demo.");
        setStatus("error");
        return;
      }
      onConnected(stations, url, data.openPRCount);
    } catch {
      setError("Network error reaching the sync endpoint. Explore the demo for now.");
      setStatus("error");
    }
  }, [repoUrl, onConnected]);

  // The bulletproof demo path: pre-fill the demo repo + flip on scripted DEMO MODE,
  // then hand the demo stations straight to the app (no GitHub / Claude / TTS calls).
  const startDemo = useCallback(() => {
    setRepoUrl(DEMO_GH_REPO_URL);
    setError(null);
    setDemoMode(true);
    onConnected(DEMO_GH_STATIONS, DEMO_GH_REPO_URL, DEMO_GH_OPEN_PRS);
  }, [onConnected]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connect GitHub"
      className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-4"
    >
      <div className="w-full max-w-md rounded-[22px] border border-hairline bg-canvas p-7">
        <h2 className="font-display text-2xl font-bold tracking-tight text-ink">
          Connect GitHub
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-dim">
          Point CodeFreq at a repo. Its branches become your stations, its open PRs
          become breaking news. Tune in.
        </p>

        <button
          type="button"
          onClick={startDemo}
          className="mt-5 w-full rounded-full bg-[#e03f4f] px-5 py-3 text-sm font-semibold text-[#fffaf0] transition-transform hover:scale-[1.01] active:scale-95"
        >
          🎙️ Start with demo credentials
        </button>
        <p className="mt-2 text-center text-[11px] text-ink-faint">
          Loads the <span className="font-mono">moliment_dem</span> demo repo —
          instant, fully scripted, no setup.
        </p>

        <div className="my-5 flex items-center gap-3 text-[10px] uppercase tracking-[0.2em] text-ink-faint">
          <span className="h-px flex-1 bg-hairline" />
          or connect your own
          <span className="h-px flex-1 bg-hairline" />
        </div>

        <div className="flex flex-col gap-2">
          <label className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-faint">
            Repository
          </label>
          <input
            type="url"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void connect();
            }}
            placeholder="github.com/owner/repo"
            autoFocus
            spellCheck={false}
            className="w-full rounded-full border border-hairline bg-transparent px-4 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:border-[#e03f4f]/60 focus:outline-none"
          />
        </div>

        {error ? (
          <p className="mt-3 text-xs leading-relaxed text-ink-dim">{error}</p>
        ) : null}

        <button
          type="button"
          onClick={() => void connect()}
          disabled={status === "connecting" || !repoUrl.trim()}
          className="mt-3 w-full rounded-full border border-[#e03f4f]/40 px-5 py-3 text-sm font-semibold text-[#e03f4f] transition-colors hover:bg-[#e03f4f]/[0.06] disabled:opacity-40"
        >
          {status === "connecting" ? "Connecting…" : "Connect & pull branches"}
        </button>

        <button
          type="button"
          onClick={onExploreDemo}
          className="mt-3 w-full text-center text-xs font-medium text-ink-faint underline-offset-2 transition-colors hover:text-ink-dim hover:underline"
        >
          Explore the demo instead
        </button>
      </div>
    </div>
  );
}
