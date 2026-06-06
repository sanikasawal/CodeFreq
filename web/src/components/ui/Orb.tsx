"use client";

// src/components/ui/Orb.tsx
// THE PLAYER — a FLAT circle (same 2-color language as the dial) with an animated
// WAVEFORM inside. No gradients. The bars animate (anime.js) while the agent talks
// / a call is live / a broadcast is preparing; idle = short calm bars. Honors
// prefers-reduced-motion. State is derived from the store unless `state` overrides.
//
// Keeps the `Orb` name + props so existing call sites (station, today) don't change.

import { useEffect, useRef, useState } from "react";
import { animate, stagger } from "animejs";
import { useUIStore } from "@/state/store";

type OrbState = "idle" | "talking" | "call" | "loading" | "static";

export type OrbProps = {
  size?: number;
  label?: string;
  sublabel?: string;
  onClick?: () => void;
  state?: Exclude<OrbState, "static">;
  className?: string;
};

const BAR_COUNT = 7;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

export function Orb({
  size = 280,
  label,
  sublabel,
  onClick,
  state: override,
  className = "",
}: OrbProps) {
  const playerStatus = useUIStore((s) => s.playerStatus);
  const callStatus = useUIStore((s) => s.callStatus);

  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);

  const resolved: OrbState = reduced
    ? "static"
    : override ??
      (callStatus === "live"
        ? "call"
        : playerStatus === "loading"
          ? "loading"
          : playerStatus === "playing" || playerStatus === "ducked"
            ? "talking"
            : "idle");

  const waveRef = useRef<HTMLDivElement | null>(null);

  // Animate the waveform bars per state (anime.js on the bar elements' scaleY).
  useEffect(() => {
    const root = waveRef.current;
    if (!root) return;
    const bars = root.querySelectorAll<HTMLElement>(".wave-bar");

    if (resolved === "static") {
      bars.forEach((b) => (b.style.transform = "scaleY(0.3)"));
      return;
    }

    const cfg =
      resolved === "talking"
        ? { min: 0.25, max: 1, dur: 340, stag: 70, ease: "inOutSine" }
        : resolved === "call"
          ? { min: 0.3, max: 1, dur: 220, stag: 50, ease: "inOutQuad" }
          : resolved === "loading"
            ? { min: 0.4, max: 0.72, dur: 680, stag: 90, ease: "inOutSine" }
            : { min: 0.18, max: 0.34, dur: 1400, stag: 120, ease: "inOutSine" }; // idle

    const anim = animate(bars, {
      scaleY: [cfg.min, cfg.max],
      duration: cfg.dur,
      delay: stagger(cfg.stag),
      loop: true,
      alternate: true,
      ease: cfg.ease,
    });

    return () => {
      try {
        anim.revert();
      } catch {
        try {
          anim.pause();
        } catch {
          /* ignore */
        }
      }
      bars.forEach((b) => (b.style.transform = "scaleY(0.3)"));
    };
  }, [resolved]);

  const mainSize = Math.round(size * 0.12);
  const subSize = Math.max(10, Math.round(size * 0.042));

  return (
    <button
      type="button"
      onClick={() => onClick?.()}
      aria-label={label ? `${label} player` : "player"}
      className={`relative inline-grid place-items-center rounded-full outline-none transition-[filter] hover:brightness-105 focus-visible:ring-2 focus-visible:ring-[#e03f4f] ${className}`}
      style={{ width: size, height: size }}
    >
      <div className="player-circle">
        {label ? (
          <span
            style={{ fontSize: mainSize }}
            className="font-bold leading-none tracking-tight tabular-nums text-[#e03f4f]"
          >
            {label}
          </span>
        ) : null}

        <div ref={waveRef} className="wave" aria-hidden>
          {Array.from({ length: BAR_COUNT }, (_, i) => (
            <span key={i} className="wave-bar" />
          ))}
        </div>

        {sublabel ? (
          <span
            style={{ fontSize: subSize }}
            className="font-semibold uppercase tracking-[0.25em] text-[#e03f4f] opacity-80"
          >
            {sublabel}
          </span>
        ) : null}
      </div>
    </button>
  );
}
