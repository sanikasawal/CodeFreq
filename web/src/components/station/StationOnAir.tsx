"use client";

// src/components/station/StationOnAir.tsx — STATION page (3-column, two-color).
// LEFT  = Tune the station (Optimist/Skeptic/Senior·Junior/Nadia) + Call-in + Drop
// CENTER = the waveform player + branch/freq + now-playing line
// RIGHT  = the station REPORT/doc (top) + the two-sided transcript/feed (below)
// Global Dock at the bottom.
//
// Tune-plays fix: BroadcastPlayer now reads the queue fresh, and we prime() the
// audio on the tap gesture, so picking a tone reliably generates + plays it.
// Call-in is grounded with the FULL report (see CallInButton stationContext).

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { RepoAnalysis, Station, StationMode } from "@/lib/types";
import { goLiveBroadcast, seniorJunior, nadia, analyze } from "@/lib/clientApi";
import { isDemoMode, demoCallInFor } from "@/lib/demoScript";
import { useUIStore, selectActiveSegment } from "@/state/store";
import { riskLabel } from "@/lib/risk";
import { Orb } from "@/components/ui";
import { Ripple } from "@/components/ui/ripple";
import { Dock } from "@/components/Dock";
import {
  BroadcastPlayer,
  type BroadcastPlayerHandle,
} from "@/components/BroadcastPlayer";
import { StationFeed } from "./StationFeed";
import { CallIn } from "./CallIn";
import { RecordDropButton, type VoiceDrop } from "./RecordDropButton";
import type { FeedRow } from "./FeedItem";

export type StationOnAirProps = {
  station: Station;
  analysis: RepoAnalysis;
};

type LensKey = "optimist" | "skeptic" | "senior_junior" | "coach";

const TONES: { key: LensKey; mode: StationMode; label: string; blurb: string }[] = [
  { key: "optimist", mode: "optimist", label: "Optimist", blurb: "Same facts, hopeful lens" },
  { key: "skeptic", mode: "skeptic", label: "Skeptic", blurb: "Same facts, sharper lens" },
  { key: "senior_junior", mode: "senior_junior", label: "Senior · Junior", blurb: "Mentor walkthrough" },
  { key: "coach", mode: "coach", label: "Nadia's Corner", blurb: "People & process" },
];

let rowSeq = 0;
function nextId(prefix: string): string {
  rowSeq += 1;
  return `${prefix}-${rowSeq}`;
}

function ReportDoc({ analysis }: { analysis: RepoAnalysis }) {
  const H = ({ children }: { children: React.ReactNode }) => (
    <h3 className="font-display text-[11px] font-bold uppercase tracking-[0.18em] text-ink">
      {children}
    </h3>
  );
  return (
    <div className="flex flex-col gap-3.5 text-sm">
      <div>
        <H>Top story</H>
        <p className="mt-1 leading-relaxed text-ink-dim">{analysis.topStory}</p>
      </div>
      {analysis.repoSummary ? (
        <div>
          <H>Summary</H>
          <p className="mt-1 leading-relaxed text-ink-dim">{analysis.repoSummary}</p>
        </div>
      ) : null}
      {analysis.riskyFiles?.length ? (
        <div>
          <H>Risky files</H>
          <ul className="mt-1 flex flex-col gap-1.5">
            {analysis.riskyFiles.slice(0, 5).map((f, i) => (
              <li key={i} className="leading-snug text-ink-dim">
                <span className="font-mono text-[12px] text-ink">
                  {f.filePath}
                  {f.startLine ? `:${f.startLine}` : ""}
                </span>{" "}
                — {f.reason}{" "}
                <span className="opacity-60">
                  ({riskLabel(f.riskLevel ?? analysis.riskLevel)})
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {analysis.recentChanges?.length ? (
        <div>
          <H>Recent changes</H>
          <ul className="mt-1 list-disc pl-4 text-ink-dim">
            {analysis.recentChanges.slice(0, 5).map((c, i) => (
              <li key={i} className="leading-snug">
                {c}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {analysis.reviewPriority?.length ? (
        <div>
          <H>Review priority</H>
          <ol className="mt-1 list-decimal pl-4 text-ink-dim">
            {analysis.reviewPriority.slice(0, 5).map((c, i) => (
              <li key={i} className="leading-snug">
                {c}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {analysis.suggestedPatch ? (
        <div>
          <H>Suggested patch</H>
          <pre className="mt-1 overflow-x-auto whitespace-pre rounded-[12px] border border-hairline bg-[#e03f4f]/[0.04] p-3 font-mono text-[11px] leading-relaxed text-ink-dim">
            {analysis.suggestedPatch}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

export function StationOnAir({
  station,
  analysis: initialAnalysis,
}: StationOnAirProps) {
  const router = useRouter();
  const playerRef = useRef<BroadcastPlayerHandle | null>(null);

  const [analysis, setAnalysis] = useState<RepoAnalysis>(initialAnalysis);
  const [pulling, setPulling] = useState(false);

  const selectStation = useUIStore((s) => s.selectStation);
  const setQueue = useUIStore((s) => s.setQueue);
  const storeGoLive = useUIStore((s) => s.goLive);
  const setMode = useUIStore((s) => s.setMode);
  const mode = useUIStore((s) => s.mode);
  const queue = useUIStore((s) => s.broadcastQueue);
  const playerStatus = useUIStore((s) => s.playerStatus);
  const callStatus = useUIStore((s) => s.callStatus);
  const active = useUIStore(selectActiveSegment);

  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<FeedRow[]>([]);

  useEffect(() => {
    selectStation(station.id);
  }, [station.id, selectStation]);

  // Pull the real report for this station (GitHub-backed → live analysis).
  useEffect(() => {
    let alive = true;
    setPulling(true);
    (async () => {
      const res = await analyze(station.id);
      if (!alive) return;
      setAnalysis(res.analysis);
      setPulling(false);
    })();
    return () => {
      alive = false;
    };
  }, [station.id]);

  const pushRow = useCallback((row: FeedRow) => {
    setRows((r) => [...r, row]);
  }, []);

  const runBroadcast = useCallback(
    async (nextMode: StationMode) => {
      setBusy(true);
      storeGoLive(nextMode);
      try {
        const { script } = await goLiveBroadcast(station.id, nextMode);
        setQueue(script);
        playerRef.current?.play();
      } finally {
        setBusy(false);
      }
    },
    [station.id, storeGoLive, setQueue],
  );

  const handleGoLive = useCallback(() => {
    void runBroadcast(mode === "default" ? "default" : mode);
  }, [runBroadcast, mode]);

  const onOrbClick = useCallback(() => {
    playerRef.current?.prime(); // unlock audio on the gesture
    if (busy || playerStatus === "loading" || callStatus === "live") return;
    if (queue.length === 0) {
      handleGoLive();
      return;
    }
    if (playerStatus === "playing") playerRef.current?.pause();
    else playerRef.current?.play();
  }, [busy, playerStatus, callStatus, queue.length, handleGoLive]);

  const handlePickLens = useCallback(
    (lens: LensKey, lensMode: StationMode) => {
      playerRef.current?.prime();
      if (busy || callStatus === "live") return;
      setBusy(true);
      setMode(lensMode);
      pushRow({
        id: nextId("lens"),
        kind: "ai_broadcast",
        author: "RJ Anchor",
        text: `Tuning to the ${lens.replace("_", "–")} lens — same facts, fresh take.`,
        time: "now",
      });

      if (lens === "optimist" || lens === "skeptic") {
        void runBroadcast(lensMode);
        return;
      }

      void (async () => {
        try {
          if (lens === "senior_junior") {
            storeGoLive("senior_junior");
            const res = await seniorJunior(station.id);
            const ref = analysis.riskyFiles[0] ?? null;
            setQueue(
              res.turns.map((t) => ({
                speaker: t.speaker,
                text: t.text,
                highlight: ref,
                audioUrl: t.audioUrl,
              })),
            );
            res.reviewChecklist.forEach((c, i) =>
              pushRow({
                id: nextId("sj-check"),
                kind: "ai_broadcast",
                author: "Senior Developer",
                text: `Checklist ${i + 1}: ${c}`,
                time: "now",
              }),
            );
            playerRef.current?.play();
          } else {
            storeGoLive("coach");
            const res = await nadia(station.id);
            setQueue([
              {
                speaker: "Nadia",
                text: res.coachSegment,
                highlight: null,
                audioUrl: res.audioUrl,
              },
              { speaker: "Nadia", text: `Team action: ${res.teamAction}`, highlight: null },
            ]);
            pushRow({
              id: nextId("nadia"),
              kind: "ai_broadcast",
              author: "Nadia",
              text: res.managerUpdate,
              time: "now",
            });
            playerRef.current?.play();
          }
        } finally {
          setBusy(false);
        }
      })();
    },
    [busy, callStatus, station.id, analysis, setMode, runBroadcast, setQueue, storeGoLive, pushRow],
  );

  const surfaceHighlight = useCallback(
    (filePath: string) => {
      pushRow({
        id: nextId("highlight"),
        kind: "repo_event",
        author: "security_weather",
        text: `Spotlighting ${filePath}.`,
        time: "now",
      });
    },
    [pushRow],
  );
  const surfacePatch = useCallback(
    (diff?: string) => {
      const patch = diff ?? analysis.suggestedPatch ?? null;
      if (!patch) return;
      pushRow({ id: nextId("patch"), kind: "patch", author: "Patch Desk", text: patch, time: "now" });
    },
    [analysis.suggestedPatch, pushRow],
  );

  const handleSend = useCallback(
    (text: string) => {
      pushRow({ id: nextId("you"), kind: "call_in", author: "You", text, time: "now" });

      // DEMO: answer from the scripted call-in set (closest by word overlap).
      if (isDemoMode()) {
        const turns = demoCallInFor(station.id);
        const words = text.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
        let best = turns[0];
        let bestScore = -1;
        for (const tn of turns) {
          const hay = `${tn.q} ${tn.a}`.toLowerCase();
          let s = 0;
          for (const w of words) if (hay.includes(w)) s += 1;
          if (s > bestScore) {
            bestScore = s;
            best = tn;
          }
        }
        if (best) {
          pushRow({ id: nextId("rj"), kind: "ai_broadcast", author: "RJ Anchor", text: best.a, time: "now" });
          if (best.highlight?.filePath) surfaceHighlight(best.highlight.filePath);
        }
        return;
      }

      void (async () => {
        try {
          const res = await fetch("/api/call-in/text", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ stationId: station.id, question: text }),
            cache: "no-store",
          });
          if (!res.ok) throw new Error(String(res.status));
          const data = (await res.json()) as {
            answer: string;
            highlight?: { filePath: string };
            patch?: string;
          };
          pushRow({ id: nextId("rj"), kind: "ai_broadcast", author: "RJ Anchor", text: data.answer, time: "now" });
          if (data.highlight?.filePath) surfaceHighlight(data.highlight.filePath);
          if (data.patch) surfacePatch(data.patch);
        } catch {
          const ref = analysis.riskyFiles[0];
          pushRow({
            id: nextId("rj"),
            kind: "ai_broadcast",
            author: "RJ Anchor",
            text: ref
              ? `Good question — that's the ${ref.filePath} line. Patch Desk has a guard queued before ${station.branchName} ships.`
              : `Copy that — we'll fold it into the next segment on ${station.branchName}.`,
            time: "now",
          });
        }
      })();
    },
    [analysis, station.id, station.branchName, pushRow, surfaceHighlight, surfacePatch],
  );

  const handleCallStart = useCallback(() => {
    playerRef.current?.pause(); // silence the radio so it doesn't talk over the caller
    pushRow({
      id: nextId("call"),
      kind: "call_in",
      author: "You",
      text: "📞 You're on the air — ask the RJ anything about this branch.",
      time: "now",
    });
  }, [pushRow]);
  const handleCallEnd = useCallback(() => {
    pushRow({
      id: nextId("call-end"),
      kind: "ai_broadcast",
      author: "RJ Anchor",
      text: "Thanks for calling in — tap the orb to resume the broadcast.",
      time: "now",
    });
  }, [pushRow]);
  const handleCallTranscript = useCallback(
    (author: "You" | "RJ Anchor", text: string) => {
      const t = text.trim();
      if (!t) return;
      pushRow({
        id: nextId("call-turn"),
        kind: author === "You" ? "call_in" : "ai_broadcast",
        author,
        text: t,
        time: "now",
      });
    },
    [pushRow],
  );

  const handleDrop = useCallback(
    (drop: VoiceDrop) => {
      pushRow({
        id: nextId("drop"),
        kind: "human_drop",
        author: "You",
        text: drop.transcript,
        audioUrl: drop.audioUrl,
        emotion: drop.emotion ?? undefined,
        time: "now",
      });
      if (drop.bulletin) {
        pushRow({
          id: nextId("drop-bulletin"),
          kind: "ai_broadcast",
          author: "RJ Anchor",
          text: drop.bulletin,
          time: "now",
        });
      }
    },
    [pushRow],
  );

  const isPlaying = playerStatus === "playing";
  const sublabel =
    busy || pulling
      ? "PREPARING…"
      : callStatus === "live"
        ? "ON CALL"
        : isPlaying
          ? "ON AIR"
          : "TAP TO PLAY";

  return (
    <div className="relative flex h-screen w-full flex-col overflow-hidden bg-canvas text-ink">
      {/* header */}
      <header className="flex items-center gap-4 border-b border-hairline px-6 py-3">
        <button
          type="button"
          onClick={() => router.push("/")}
          className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-faint transition-colors hover:text-ink"
        >
          ← Dial
        </button>
        <div className="flex items-baseline gap-2">
          <span className="font-display text-lg font-extrabold tracking-tight text-ink">
            {station.branchName.toUpperCase()}
          </span>
          <span className="font-mono text-sm text-ink-dim">{station.frequency}</span>
        </div>
        <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-ink">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#e03f4f] opacity-70" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#e03f4f]" />
          </span>
          On Air
        </span>
        <span className="ml-auto font-mono text-xs text-ink-faint">
          {riskLabel(station.riskLevel)}
        </span>
      </header>

      {/* 3 columns */}
      <div className="grid min-h-0 flex-1 gap-5 px-6 py-5 pb-28 lg:grid-cols-[270px_1fr_380px]">
        {/* LEFT — tune + call/drop */}
        <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto">
          <div>
            <h2 className="mb-2 font-display text-sm font-bold uppercase tracking-[0.18em] text-ink">
              Tune the station
            </h2>
            <div className="flex flex-col gap-2">
              {TONES.map((t) => {
                const activeTone = mode === t.mode;
                return (
                  <button
                    key={t.key}
                    type="button"
                    disabled={busy}
                    onClick={() => handlePickLens(t.key, t.mode)}
                    aria-pressed={activeTone}
                    className={`flex flex-col rounded-[14px] border px-4 py-3 text-left transition-colors disabled:opacity-50 ${
                      activeTone
                        ? "border-[#e03f4f] bg-[#e03f4f] text-[#fffaf0]"
                        : "border-[#e03f4f]/25 text-ink hover:bg-[#e03f4f]/[0.06]"
                    }`}
                  >
                    <span className="flex items-center justify-between text-sm font-semibold">
                      {t.label}
                      {activeTone ? <span className="text-xs">● on</span> : null}
                    </span>
                    <span
                      className={`text-[11px] ${activeTone ? "text-[#fffaf0]/80" : "text-ink-faint"}`}
                    >
                      {t.blurb}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <CallIn
              station={station}
              analysis={analysis}
              onCallStart={handleCallStart}
              onCallEnd={handleCallEnd}
              onTranscript={handleCallTranscript}
              onHighlight={surfaceHighlight}
              onShowPatch={surfacePatch}
              voiceId={process.env.NEXT_PUBLIC_VOICE_RJ_ANCHOR || undefined}
            />
            <RecordDropButton stationId={station.id} onDrop={handleDrop} />
          </div>
        </aside>

        {/* CENTER — player (waveform orb over a ripple) */}
        <section className="flex min-w-0 flex-col items-center justify-center gap-6">
          <div className="relative grid h-[420px] w-[420px] max-w-full place-items-center">
            <Ripple mainCircleSize={300} numCircles={5} />
            <Orb
              size={260}
              onClick={onOrbClick}
              label={station.frequency}
              sublabel={sublabel}
              className="relative z-10"
            />
          </div>
          <p className="max-w-md text-center text-sm leading-relaxed text-ink-dim">
            {active?.text ??
              (pulling
                ? "Pulling the live report from GitHub…"
                : busy
                  ? "Preparing your broadcast…"
                  : analysis.topStory)}
          </p>
        </section>

        {/* RIGHT — report/doc + transcript */}
        <aside className="flex min-h-0 flex-col gap-4">
          <div className="frosted min-h-0 flex-1 overflow-y-auto rounded-[16px] p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold uppercase tracking-[0.18em] text-ink">
                Report
              </h2>
              {pulling ? (
                <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  pulling…
                </span>
              ) : null}
            </div>
            <ReportDoc analysis={analysis} />
          </div>

          <StationFeed
            analysis={analysis}
            rows={rows}
            onSend={handleSend}
            className="min-h-[28vh] flex-1"
          />
        </aside>
      </div>

      <BroadcastPlayer ref={playerRef} />
      <Dock />
    </div>
  );
}
