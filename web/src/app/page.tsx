"use client";

// src/app/page.tsx — HOME. A live FM band: branded header (wordmark + LIVE + clock +
// station count), a centered EXTENDED-ARC dial (stations = repo branches) with a
// pulsing signal ripple, a "Now On Air" card for the tuned station, a PRESET RAIL
// selector (the easy way to pick a station), and a broadcast ticker — over the global
// Dock. First run (or ?connect=1 from the Dock) shows the GitHub Connect modal.
// Everything falls back to demo data so it never blocks.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Station } from "@/lib/types";
import { getStations, DEMO_STATION_ID } from "@/lib/clientApi";
import { DEMO_STATIONS } from "@/lib/demoData";
import { isDemoMode } from "@/lib/demoScript";
import { riskLabel } from "@/lib/risk";
import { useUIStore, selectCurrentStation } from "@/state/store";
import { Dock } from "@/components/Dock";
import { OutlineDial } from "@/components/OutlineDial";
import { NowPlaying } from "@/components/NowPlaying";
import { StationPresets } from "@/components/StationPresets";
import { Ripple } from "@/components/ui/ripple";
import { GitHubConnectModal } from "@/components/GitHubConnectModal";

const LS_CONNECTED = "cf.connected";
const LS_REPO_ID = "cf.repoId";
const SS_DISMISSED = "cf.dismissedConnect";

async function fetchRepoStations(repoId: string): Promise<Station[]> {
  try {
    const res = await fetch(`/api/stations?repo=${encodeURIComponent(repoId)}`, {
      cache: "no-store",
    });
    if (!res.ok) throw new Error(String(res.status));
    const list = (await res.json()) as Station[];
    return list.length ? list : DEMO_STATIONS;
  } catch {
    return DEMO_STATIONS;
  }
}

export default function Home() {
  const router = useRouter();
  const stations = useUIStore((s) => s.stations);
  const setStations = useUIStore((s) => s.setStations);
  const selectStation = useUIStore((s) => s.selectStation);
  const currentStationId = useUIStore((s) => s.currentStationId);
  const tuned = useUIStore(selectCurrentStation);

  const [showConnect, setShowConnect] = useState(false);
  const [openPRs, setOpenPRs] = useState<number | null>(null);
  const [clock, setClock] = useState<string>("");

  // Client-only clock (avoids SSR hydration mismatch — empty until mounted).
  useEffect(() => {
    const fmt = () =>
      new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    setClock(fmt());
    const t = setInterval(() => setClock(fmt()), 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      let connected = false;
      let repoId: string | null = null;
      let dismissed = false;
      let connectParam = false;
      try {
        connected = localStorage.getItem(LS_CONNECTED) === "1";
        repoId = localStorage.getItem(LS_REPO_ID);
        dismissed = sessionStorage.getItem(SS_DISMISSED) === "1";
        connectParam =
          new URLSearchParams(window.location.search).get("connect") === "1";
      } catch {
        /* ignore */
      }

      // Demo mode: getStations() returns the scripted demo stations (no API).
      const list = isDemoMode()
        ? await getStations()
        : connected && repoId
          ? await fetchRepoStations(repoId)
          : await getStations();
      if (!alive) return;
      if (list.length) setStations(list);
      const initial =
        list.find((s) => s.id === DEMO_STATION_ID)?.id ?? list[0]?.id ?? null;
      if (initial) selectStation(initial);

      if (connectParam || (!connected && !dismissed)) setShowConnect(true);
    })();
    return () => {
      alive = false;
    };
  }, [setStations, selectStation]);

  const onConnected = useCallback(
    (next: Station[], _repoUrl: string, prCount?: number) => {
      setStations(next);
      if (next[0]) selectStation(next[0].id);
      setOpenPRs(prCount ?? null);
      try {
        localStorage.setItem(LS_CONNECTED, "1");
        localStorage.setItem(LS_REPO_ID, next[0]?.repoId ?? "");
      } catch {
        /* ignore */
      }
      setShowConnect(false);
    },
    [setStations, selectStation],
  );

  const onExploreDemo = useCallback(() => {
    try {
      sessionStorage.setItem(SS_DISMISSED, "1");
    } catch {
      /* ignore */
    }
    setShowConnect(false);
  }, []);

  const onTune = useCallback((id: string) => selectStation(id), [selectStation]);
  const onEnter = useCallback(
    (id: string) => router.push(`/station/${id}`),
    [router],
  );

  // Broadcast ticker items (built from data we already have — no extra fetch).
  const ticker = useMemo(() => {
    const items: string[] = [];
    if (openPRs && openPRs > 0)
      items.push(`${openPRs} PR${openPRs > 1 ? "s" : ""} open`);
    for (const s of stations) {
      items.push(
        `${s.branchName.toUpperCase()} ${s.frequency} — ${riskLabel(s.riskLevel)}`,
      );
    }
    items.push(
      `${stations.length} station${stations.length === 1 ? "" : "s"} live on Code Freak FM`,
    );
    return items;
  }, [stations, openPRs]);

  return (
    <div className="relative flex h-screen w-full flex-col overflow-hidden bg-canvas text-ink">
      {/* live header */}
      <header className="flex shrink-0 flex-col items-center gap-1 pt-7">
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-[11px] uppercase tracking-[0.34em] text-ink-faint">
            Code Freak FM
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#e03f4f]/30 px-2 py-0.5">
            <span className="cf-live-dot inline-block h-1.5 w-1.5 rounded-full bg-[#e03f4f]" />
            <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.22em] text-[#e03f4f]">
              Live
            </span>
          </span>
          {clock ? (
            <span className="font-mono text-[11px] tabular-nums text-ink-faint">
              {clock}
            </span>
          ) : null}
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-faint">
          {stations.length} station{stations.length === 1 ? "" : "s"} on air
        </span>
        <Link
          href="/today"
          className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#e03f4f]/30 px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#e03f4f] transition-colors hover:bg-[#e03f4f]/[0.08]"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            className="h-3 w-3"
            aria-hidden
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Today&apos;s recap
          <span aria-hidden>→</span>
        </Link>
      </header>

      <main className="no-scrollbar flex min-w-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-6 pb-28">
        {stations.length ? (
          <>
            <div className="relative grid h-[360px] w-[360px] max-w-full shrink-0 place-items-center">
              <Ripple mainCircleSize={300} numCircles={2} mainCircleOpacity={0.2} />
              <div className="relative z-10">
                <OutlineDial
                  stations={stations}
                  currentStationId={currentStationId}
                  onTune={onTune}
                  onEnter={onEnter}
                  size={320}
                />
              </div>
            </div>

            <NowPlaying station={tuned} onEnter={onEnter} />

            <StationPresets
              stations={stations}
              currentStationId={currentStationId}
              onTune={onTune}
              onEnter={onEnter}
            />

            {/* broadcast ticker */}
            <div className="cf-ticker-mask relative w-full max-w-xl overflow-hidden">
              <div className="cf-ticker-track">
                {[0, 1].map((dup) => (
                  <span
                    key={dup}
                    className="flex shrink-0 items-center"
                    aria-hidden={dup === 1}
                  >
                    {ticker.map((t, i) => (
                      <span
                        key={`${dup}-${i}`}
                        className="flex items-center font-mono text-[10px] uppercase tracking-[0.18em] text-ink-faint"
                      >
                        <span className="px-4">{t}</span>
                        <span className="text-[#e03f4f]/30">·</span>
                      </span>
                    ))}
                  </span>
                ))}
              </div>
            </div>
          </>
        ) : (
          <p className="text-sm text-ink-faint">No stations yet — connect a repo.</p>
        )}
      </main>

      <Dock onConnectGitHub={() => setShowConnect(true)} />

      {showConnect ? (
        <GitHubConnectModal onConnected={onConnected} onExploreDemo={onExploreDemo} />
      ) : null}
    </div>
  );
}
