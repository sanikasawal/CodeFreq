"use client";

// src/app/today/page.tsx — "Today's summary". A focused player: the waveform
// player plays a digest across all stations. Tap to play/pause. Global Dock at
// the bottom. Client-assembles the digest from each station's (cached) analysis;
// SEAM: swap to a real /api/summary when the backend exposes one.

import { useEffect, useMemo, useRef, useState } from "react";
import type { BroadcastSegment, RepoAnalysis } from "@/lib/types";
import { DEMO_ANALYSIS } from "@/lib/demoData";
import { analyze } from "@/lib/clientApi";
import { useUIStore, selectActiveSegment } from "@/state/store";
import { Dock } from "@/components/Dock";
import { Orb } from "@/components/ui";
import { Ripple } from "@/components/ui/ripple";
import {
  BroadcastPlayer,
  type BroadcastPlayerHandle,
} from "@/components/BroadcastPlayer";

export default function TodayPage() {
  const playerRef = useRef<BroadcastPlayerHandle | null>(null);

  const stations = useUIStore((s) => s.stations);
  const setQueue = useUIStore((s) => s.setQueue);
  const playerStatus = useUIStore((s) => s.playerStatus);
  const active = useUIStore(selectActiveSegment);
  const isPlaying = playerStatus === "playing";

  // Pull the REAL report for the first few stations (analyze → live GitHub report,
  // cached after first hit; falls back to demo analysis on error). Capped so we
  // don't fire 6 heavy analyses in parallel on first load (backend perf note).
  const [analyses, setAnalyses] = useState<Record<string, RepoAnalysis>>({});
  useEffect(() => {
    let alive = true;
    const ids = stations.slice(0, 4).map((s) => s.id);
    if (!ids.length) return;
    (async () => {
      const entries = await Promise.all(
        ids.map(async (id) => [id, (await analyze(id)).analysis] as const),
      );
      if (alive) setAnalyses(Object.fromEntries(entries));
    })();
    return () => {
      alive = false;
    };
  }, [stations]);

  const segments = useMemo<BroadcastSegment[]>(() => {
    const list = stations.length ? stations : [];
    const intro: BroadcastSegment = {
      speaker: "RJ Anchor",
      text: `Good morning. Here's today's summary across ${
        list.length || "your"
      } stations on Code Freak FM.`,
    };
    const perStation: BroadcastSegment[] = list.slice(0, 6).map((s) => ({
      speaker: "RJ Anchor",
      text: `${s.branchName.toUpperCase()} on ${s.frequency}: ${
        analyses[s.id]?.topStory ?? DEMO_ANALYSIS.topStory
      }`,
    }));
    const manager =
      list.map((s) => analyses[s.id]?.managerSummary).find(Boolean) ??
      DEMO_ANALYSIS.managerSummary;
    const outro: BroadcastSegment = { speaker: "RJ Anchor", text: manager };
    return [intro, ...perStation, outro];
  }, [stations, analyses]);

  useEffect(() => {
    setQueue(segments);
  }, [segments, setQueue]);

  const toggle = () => {
    playerRef.current?.prime();
    if (isPlaying) playerRef.current?.pause();
    else playerRef.current?.play();
  };

  return (
    <div className="relative flex h-screen w-full flex-col overflow-hidden bg-canvas text-ink">
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-9 px-6 pb-28">
        <div className="flex flex-col items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-[0.32em] text-ink-faint">
            Today on Code Freak FM
          </span>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink">
            The Daily Summary
          </h1>
        </div>

        <div className="relative grid h-[480px] w-[480px] max-w-full place-items-center">
          <Ripple mainCircleSize={340} numCircles={5} />
          <Orb
            size={300}
            onClick={toggle}
            className="relative z-10"
            sublabel={
              playerStatus === "loading"
                ? "PREPARING…"
                : isPlaying
                  ? "ON AIR"
                  : "TAP TO PLAY"
            }
          />
        </div>

        <p className="max-w-xl text-center text-base leading-relaxed text-ink-dim">
          {active?.text ??
            "Tap to hear what changed across every station this morning."}
        </p>

        <BroadcastPlayer ref={playerRef} />
      </main>

      <Dock />
    </div>
  );
}
