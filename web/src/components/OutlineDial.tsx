"use client";

// src/components/OutlineDial.tsx
// The HOME dial — an EXTENDED TOP ARC (more than a half-circle, gap at the bottom),
// flat 2-color (no gradient). Every station is a labeled point on the band (tick +
// frequency number); the tuned station gets a bright tick, a soft glow, a pulsing
// hub halo, and its branch + frequency rendered OUTSIDE the arc on the needle's
// diagonal. Turn by dragging around the arc, scrolling, arrow keys, or — easier —
// the preset rail / the dial ticks. Click a tick / the hub / Enter to tune in.
// On first mount the needle SWEEPS across the whole band (the "money shot"); each
// station change plays a soft tuning click.
//
// CLIENT-SAFE: @/lib/types only.

import { useCallback, useEffect, useRef, useState } from "react";
import { animate } from "animejs";
import type { Station } from "@/lib/types";

export type OutlineDialProps = {
  stations: Station[];
  currentStationId: string | null;
  onTune: (stationId: string) => void;
  onEnter: (stationId: string) => void;
  size?: number;
  className?: string;
};

const VB = 320;
const C = VB / 2;
const R = 118; // arc radius
const SWEEP = 250; // total arc degrees (extended top arc; gap at the bottom)

/** Station i angle in degrees, 0 = 12 o'clock (top), + = clockwise. Spread across SWEEP. */
function stationAngle(i: number, n: number): number {
  if (n <= 1) return 0;
  return -SWEEP / 2 + (i / (n - 1)) * SWEEP;
}
function rad(deg: number): number {
  return (deg * Math.PI) / 180;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
/** Polar from the TOP (0 = up, + = clockwise). */
function pt(deg: number, r: number): { x: number; y: number } {
  return {
    x: round2(C + r * Math.sin(rad(deg))),
    y: round2(C - r * Math.cos(rad(deg))),
  };
}
function arcPath(a1: number, a2: number, r: number): string {
  const s = pt(a1, r);
  const e = pt(a2, r);
  const large = Math.abs(a2 - a1) > 180 ? 1 : 0;
  return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
}
function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

// A soft "tuning click" on each station change. Lazily creates one AudioContext
// (resumed inside the tune gesture, so autoplay policy is satisfied). Best-effort:
// any failure is swallowed so the dial never breaks on audio.
let _tuneCtx: AudioContext | null = null;
function playTuneTick(): void {
  if (typeof window === "undefined") return;
  if (prefersReducedMotion()) return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    _tuneCtx = _tuneCtx ?? new Ctx();
    const ctx = _tuneCtx;
    if (ctx.state === "suspended") void ctx.resume();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(1320, t + 0.05);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.045, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  } catch {
    /* ignore — audio is a nice-to-have */
  }
}

export function OutlineDial({
  stations,
  currentStationId,
  onTune,
  onEnter,
  size = 360,
  className = "",
}: OutlineDialProps) {
  const n = stations.length;
  const found = stations.findIndex((s) => s.id === currentStationId);
  const index = found < 0 ? 0 : found;
  const targetAngle = stationAngle(index, n);
  // Only label every station's frequency when the band isn't crowded.
  const showFreqLabels = n > 1 && n <= 10;

  const [angle, setAngle] = useState(targetAngle);
  const proxy = useRef({ a: targetAngle });
  const animRef = useRef<{ pause: () => void } | null>(null);
  const first = useRef(true);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    // First mount: SWEEP the needle in from the left end across the whole band.
    if (first.current) {
      first.current = false;
      if (prefersReducedMotion() || n <= 1) {
        proxy.current.a = targetAngle;
        setAngle(targetAngle);
        return;
      }
      proxy.current.a = -SWEEP / 2;
      setAngle(-SWEEP / 2);
      const intro = animate(proxy.current, {
        a: targetAngle,
        duration: 1150,
        ease: "outCubic",
        onUpdate: () => setAngle(proxy.current.a),
      });
      animRef.current = intro as unknown as { pause: () => void };
      return () => {
        intro.pause();
      };
    }
    if (prefersReducedMotion()) {
      proxy.current.a = targetAngle;
      setAngle(targetAngle);
      return;
    }
    animRef.current?.pause();
    const anim = animate(proxy.current, {
      a: targetAngle,
      duration: 600,
      ease: "outElastic(1, .7)",
      onUpdate: () => setAngle(proxy.current.a),
    });
    animRef.current = anim as unknown as { pause: () => void };
    return () => {
      anim.pause();
    };
  }, [targetAngle, n]);

  // clamp (no wrap — the arc has ends, with a gap at the bottom)
  const tune = useCallback(
    (i: number) => {
      if (n === 0) return;
      const clamped = Math.min(Math.max(i, 0), n - 1);
      const st = stations[clamped];
      if (st && st.id !== currentStationId) {
        playTuneTick();
        onTune(st.id);
      }
    },
    [stations, n, currentStationId, onTune],
  );

  const dragging = useRef(false);
  const angleToIndex = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg || n === 0) return;
      const r = svg.getBoundingClientRect();
      const dx = clientX - (r.left + r.width / 2);
      const dy = clientY - (r.top + r.height / 2);
      const deg = (Math.atan2(dx, -dy) * 180) / Math.PI; // 0 = up, + = cw
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < n; i++) {
        const d = Math.abs(stationAngle(i, n) - deg);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      tune(best);
    },
    [n, tune],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      dragging.current = true;
      angleToIndex(e.clientX, e.clientY);
    },
    [angleToIndex],
  );
  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (dragging.current) angleToIndex(e.clientX, e.clientY);
    },
    [angleToIndex],
  );
  const endDrag = useCallback((e: React.PointerEvent) => {
    dragging.current = false;
    try {
      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }, []);

  const wheelAccum = useRef(0);
  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      wheelAccum.current += e.deltaY;
      if (wheelAccum.current > 36) {
        wheelAccum.current = 0;
        tune(index + 1);
      } else if (wheelAccum.current < -36) {
        wheelAccum.current = 0;
        tune(index - 1);
      }
    },
    [index, tune],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        e.preventDefault();
        tune(index + 1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        e.preventDefault();
        tune(index - 1);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (stations[index]) onEnter(stations[index].id);
      }
    },
    [index, tune, stations, onEnter],
  );

  const tuned = stations[index];
  const tip = pt(angle, R - 16);
  // Anchor point just OUTSIDE the arc on the needle's radial.
  const labelP = pt(angle, R + 12);
  // Rotate to the needle's diagonal, flipped upright, and choose the side so the
  // label's INNER edge sits at the arc and the text grows OUTWARD (never over the
  // needle) — this is what makes it read the same on the left and the right.
  let labelRot = angle - 90;
  while (labelRot > 180) labelRot -= 360;
  while (labelRot < -180) labelRot += 360;
  let labelSide: "start" | "end" = "start";
  if (labelRot > 90) {
    labelRot -= 180;
    labelSide = "end";
  } else if (labelRot < -90) {
    labelRot += 180;
    labelSide = "end";
  }
  labelRot = round2(Math.max(-62, Math.min(62, labelRot)));

  return (
    <div
      className={`relative ${className}`}
      style={{ width: size, height: size }}
    >
      {/* breathing hub bloom (blurred solid — not a gradient) */}
      <span
        aria-hidden
        className="cf-hub-halo pointer-events-none absolute left-1/2 top-1/2 h-14 w-14 rounded-full"
        style={{ background: "rgba(224,63,79,0.22)", filter: "blur(9px)" }}
      />
      <svg
        ref={svgRef}
        viewBox={`0 0 ${VB} ${VB}`}
        width={size}
        height={size}
        role="slider"
        aria-label="Station dial"
        aria-valuetext={tuned?.displayName}
        aria-valuemin={0}
        aria-valuemax={Math.max(n - 1, 0)}
        aria-valuenow={index}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        className="dial-surface relative outline-none"
      >
        <defs>
          <filter id="cf-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="2.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* extended top arc */}
        <path
          d={arcPath(-SWEEP / 2, SWEEP / 2, R)}
          fill="none"
          stroke="#e03f4f"
          strokeOpacity={0.28}
          strokeWidth={1.5}
          strokeLinecap="round"
        />

        {/* minor ticks along the arc */}
        {Array.from({ length: 41 }, (_, i) => {
          const a = -SWEEP / 2 + (i / 40) * SWEEP;
          const o = pt(a, R + 1);
          const inn = pt(a, R - (i % 5 === 0 ? 9 : 5));
          return (
            <line
              key={`m${i}`}
              x1={o.x}
              y1={o.y}
              x2={inn.x}
              y2={inn.y}
              stroke="#e03f4f"
              strokeOpacity={i % 5 === 0 ? 0.4 : 0.16}
              strokeWidth={1}
            />
          );
        })}

        {/* station ticks + frequency labels + risk markers (the populated band) */}
        {stations.map((st, i) => {
          const a = stationAngle(i, n);
          const isTuned = i === index;
          const near = Math.abs(a - angle) < SWEEP / Math.max(n, 1) / 2;
          const o = pt(a, R + 5);
          const inn = pt(a, R - 16);
          const dot = pt(a, R - 16);
          const freqP = pt(a, R + 15);
          const riskP = pt(a, R + 25);
          return (
            <g key={st.id} className="cursor-pointer" onClick={() => tune(i)}>
              {/* fat invisible hit target */}
              <line
                x1={pt(a, R + 28).x}
                y1={pt(a, R + 28).y}
                x2={pt(a, R - 24).x}
                y2={pt(a, R - 24).y}
                stroke="transparent"
                strokeWidth={28}
              />
              <g filter={isTuned ? "url(#cf-glow)" : undefined}>
                <line
                  x1={o.x}
                  y1={o.y}
                  x2={inn.x}
                  y2={inn.y}
                  stroke="#e03f4f"
                  strokeOpacity={isTuned ? 1 : near ? 0.85 : 0.6}
                  strokeWidth={isTuned ? 3 : 1.8}
                  strokeLinecap="round"
                />
                {isTuned ? (
                  <circle cx={dot.x} cy={dot.y} r={4} fill="#e03f4f" />
                ) : null}
              </g>
              {/* high-risk marker: a small solid pip just outside the tick */}
              {st.riskLevel === "high" && !isTuned ? (
                <circle
                  cx={riskP.x}
                  cy={riskP.y}
                  r={1.7}
                  fill="#e03f4f"
                  fillOpacity={0.75}
                />
              ) : null}
              {/* frequency number for each non-tuned station */}
              {showFreqLabels && !isTuned ? (
                <text
                  x={freqP.x}
                  y={freqP.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontFamily="var(--font-mono)"
                  fontSize={8}
                  fill="#e03f4f"
                  fillOpacity={near ? 0.85 : 0.42}
                  className="pointer-events-none select-none"
                >
                  {st.frequency}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* needle + hub (hub click = tune in) */}
        <line
          x1={C}
          y1={C}
          x2={tip.x}
          y2={tip.y}
          stroke="#e03f4f"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
        <g filter="url(#cf-glow)">
          <circle
            cx={C}
            cy={C}
            r={9}
            fill="#e03f4f"
            className="cursor-pointer"
            onClick={() => tuned && onEnter(tuned.id)}
          />
        </g>
        <circle cx={C} cy={C} r={3.5} fill="#fffaf0" pointerEvents="none" />
      </svg>

      {/* external label: inner edge pinned just outside the arc, grows OUTWARD */}
      {tuned ? (
        <button
          type="button"
          onClick={() => onEnter(tuned.id)}
          className="absolute outline-none"
          style={{
            left: `${(labelP.x / VB) * 100}%`,
            top: `${(labelP.y / VB) * 100}%`,
            width: 0,
            height: 0,
          }}
          aria-label={`Tune in to ${tuned.displayName}`}
        >
          <span
            className={`absolute top-0 whitespace-nowrap leading-tight ${
              labelSide === "start" ? "left-0 text-left" : "right-0 text-right"
            }`}
            style={{
              transform: `translateY(-50%) rotate(${labelRot}deg)`,
              transformOrigin:
                labelSide === "start" ? "left center" : "right center",
            }}
          >
            <span className="block font-display text-base font-extrabold tracking-tight text-[#e03f4f]">
              {tuned.branchName.toUpperCase()}
            </span>
            <span className="block font-mono text-[11px] text-[#e03f4f]/70">
              {tuned.frequency}
            </span>
          </span>
        </button>
      ) : null}
    </div>
  );
}
