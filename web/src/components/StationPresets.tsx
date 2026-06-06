"use client";

// src/components/StationPresets.tsx
// The PRIMARY station selector — a row of "preset" buttons (like car-radio presets),
// one per branch, each showing branch + frequency + a risk pip. This is the clear,
// obvious way to pick a station (the dial drag/scroll is now secondary/decorative).
//   - click a preset            -> TUNE to it (needle flies there, Now-Playing updates)
//   - click the ACTIVE preset   -> ENTER that station
//   - double-click any preset   -> ENTER it
// The active preset auto-scrolls into view. Risk is shown 2-color (pip fill intensity
// = level; the accessible label carries the actual risk).

import { useEffect, useRef } from "react";
import type { RiskLevel, Station } from "@/lib/types";
import { riskLabel } from "@/lib/risk";

export type StationPresetsProps = {
  stations: Station[];
  currentStationId: string | null;
  onTune: (stationId: string) => void;
  onEnter: (stationId: string) => void;
};

function RiskPip({ level, active }: { level: RiskLevel; active: boolean }) {
  const ink = active ? "#fffaf0" : "#e03f4f";
  if (level === "high") {
    return (
      <span
        aria-hidden
        className="inline-block h-2 w-2 shrink-0 rounded-full"
        style={{ background: ink }}
      />
    );
  }
  if (level === "medium") {
    return (
      <span
        aria-hidden
        className="inline-block h-2 w-2 shrink-0 rounded-full border"
        style={{
          borderColor: ink,
          background: active ? "rgba(255,250,240,0.55)" : "rgba(224,63,79,0.45)",
        }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="inline-block h-2 w-2 shrink-0 rounded-full border"
      style={{ borderColor: ink }}
    />
  );
}

export function StationPresets({
  stations,
  currentStationId,
  onTune,
  onEnter,
}: StationPresetsProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [currentStationId]);

  if (!stations.length) return null;

  return (
    <div className="cf-ticker-mask no-scrollbar w-full overflow-x-auto">
      <div className="mx-auto flex w-fit items-stretch gap-2 px-6">
        {stations.map((st) => {
          const active = st.id === currentStationId;
          return (
            <button
              key={st.id}
              ref={active ? activeRef : undefined}
              type="button"
              onClick={() => (active ? onEnter(st.id) : onTune(st.id))}
              onDoubleClick={() => onEnter(st.id)}
              aria-pressed={active}
              title={
                active
                  ? `Enter ${st.displayName}`
                  : `Tune to ${st.displayName} — ${riskLabel(st.riskLevel)}`
              }
              className={`flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 transition-all ${
                active
                  ? "border-[#e03f4f] bg-[#e03f4f] text-[#fffaf0] shadow-[0_6px_20px_-8px_rgba(224,63,79,0.65)]"
                  : "border-[#e03f4f]/25 text-[#e03f4f] hover:border-[#e03f4f]/60 hover:bg-[#e03f4f]/[0.06]"
              }`}
            >
              <RiskPip level={st.riskLevel} active={active} />
              <span className="font-display text-xs font-bold tracking-tight">
                {st.branchName.toUpperCase()}
              </span>
              <span
                className={`font-mono text-[10px] ${
                  active ? "text-[#fffaf0]/80" : "text-[#e03f4f]/60"
                }`}
              >
                {st.frequency}
              </span>
              {active ? (
                <span
                  aria-hidden
                  className="ml-0.5 font-mono text-[11px] font-semibold text-[#fffaf0]/90"
                >
                  →
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
