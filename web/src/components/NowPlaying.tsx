"use client";

// src/components/NowPlaying.tsx
// The "Now On Air" card under the dial. Shows the tuned station's identity + risk
// INSTANTLY from the Station object (no fetch), then streams in the real top story
// from /api/analyze (cached after first hit). Debounced ~420ms so spinning the dial
// through stations doesn't fire an analysis per station. The whole card is the
// "Enter station" affordance. Resilient: analyze() never throws (demo fallback).

import { useEffect, useRef, useState } from "react";
import type { RepoAnalysis, Station } from "@/lib/types";
import { analyze } from "@/lib/clientApi";
import { riskLabel } from "@/lib/risk";

export type NowPlayingProps = {
  station: Station | null;
  onEnter: (stationId: string) => void;
};

export function NowPlaying({ station, onEnter }: NowPlayingProps) {
  const [analysis, setAnalysis] = useState<RepoAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const reqRef = useRef(0);

  useEffect(() => {
    if (!station) {
      setAnalysis(null);
      setLoading(false);
      return;
    }
    const id = station.id;
    const my = ++reqRef.current;
    setAnalysis(null);
    setLoading(true);
    const t = setTimeout(() => {
      void analyze(id).then((res) => {
        if (reqRef.current === my) {
          setAnalysis(res.analysis);
          setLoading(false);
        }
      });
    }, 420);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [station?.id]);

  if (!station) {
    return (
      <div className="flex h-[76px] items-center justify-center">
        <span className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-faint">
          Turn the dial to tune in
        </span>
      </div>
    );
  }

  const level = analysis?.riskLevel ?? station.riskLevel;
  const high = level === "high";
  const med = level === "medium";
  const story = analysis?.topStory;

  return (
    <button
      type="button"
      onClick={() => onEnter(station.id)}
      className="frosted-strong group w-full max-w-xl rounded-[22px] px-5 py-4 text-left transition-colors hover:bg-[#e03f4f]/[0.07]"
      aria-label={`Enter ${station.displayName}`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="cf-live-dot inline-block h-2 w-2 shrink-0 rounded-full bg-[#e03f4f]" />
          <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.28em] text-ink-faint">
            Now on air
          </span>
          <span className="truncate font-display text-sm font-extrabold tracking-tight text-[#e03f4f]">
            {station.displayName}
          </span>
        </span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
            high
              ? "bg-[#e03f4f] text-[#fffaf0]"
              : med
                ? "bg-[#e03f4f]/15 text-[#e03f4f]"
                : "border border-[#e03f4f]/40 text-[#e03f4f]/80"
          }`}
        >
          {riskLabel(level)}
        </span>
      </div>

      <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-sm leading-snug text-ink-dim">
        {story ??
          (loading
            ? "Pulling the live report from the repo…"
            : "Tune in for the latest on this branch.")}
      </p>

      <span className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#e03f4f] opacity-80 transition-opacity group-hover:opacity-100">
        Enter station <span aria-hidden>→</span>
      </span>
    </button>
  );
}
