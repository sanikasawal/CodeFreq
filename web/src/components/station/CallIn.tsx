"use client";

// src/components/station/CallIn.tsx — the LIVE, interruptible call-in (ElevenLabs
// Conversational AI). Renders the "Call In" trigger + the call modal, inside one
// ConversationProvider so the hook is shared.
//
// ALWAYS attempts the REAL live mic call — in demo mode too — because the live
// interruptible call is the headline feature. The demo only changes the FALLBACK:
//
//   live attempt (WebRTC token -> signed WebSocket URL -> public agent)
//     ├─ connects  -> two-way voice; suggested-question chips send to the live agent
//     └─ fails     -> demo: scripted, pre-voiced answers via chips (bulletproof)
//                     non-demo: grounded /api/call-in/text typing
//
// MIC: request/validate getUserMedia({ audio:true }) before startSession(), then
// prefer WebRTC so LiveKit publishes a real microphone track. useWakeLock:false
// avoids a Brave wake-lock hiccup; the signed WebSocket path remains a fallback.

import { useCallback, useEffect, useRef, useState } from "react";
import { ConversationProvider, useConversation } from "@elevenlabs/react";
import type { RepoAnalysis, Station } from "@/lib/types";
import { useUIStore } from "@/state/store";
import { Orb } from "@/components/ui";
import { isDemoMode, demoCallInFor, type DemoCallTurn } from "@/lib/demoScript";

const RAW_PUBLIC_AGENT = process.env.NEXT_PUBLIC_ELEVENLABS_AGENT_ID;
const PUBLIC_AGENT_ID =
  RAW_PUBLIC_AGENT && RAW_PUBLIC_AGENT !== "REPLACE_ME" ? RAW_PUBLIC_AGENT : null;
const ENABLE_REALTIME_OVERRIDES =
  process.env.NEXT_PUBLIC_ELEVENLABS_ENABLE_OVERRIDES === "1";

export type CallInProps = {
  station: Station;
  analysis: RepoAnalysis;
  onCallStart?: () => void;
  onCallEnd?: () => void;
  onTranscript?: (author: "You" | "RJ Anchor", text: string) => void;
  onHighlight?: (filePath: string) => void;
  onShowPatch?: () => void;
  voiceId?: string;
};

type Cred =
  | { kind: "webrtc"; token: string }
  | { kind: "websocket"; signedUrl: string }
  | null;
type LiveCredKind = Exclude<Cred, null>["kind"] | "public";

async function requestMicAccess(): Promise<string | null> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return "This browser cannot open the microphone for live call-in.";
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: { ideal: 1 },
      },
    });
    for (const track of stream.getTracks()) track.stop();
    return null;
  } catch (error) {
    if (error instanceof DOMException) {
      if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
        return "Microphone permission is blocked. Allow the mic for localhost, then call in again.";
      }
      if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
        return "No microphone was found. Connect or select a mic, then call in again.";
      }
    }
    return "The browser could not start the microphone. Check the site mic permission and input device.";
  }
}

export function CallIn(props: CallInProps) {
  return (
    <ConversationProvider>
      <CallInInner {...props} />
    </ConversationProvider>
  );
}

type Turn = { id: number; role: "you" | "rj"; text: string };
let turnSeq = 0;

async function fetchWebrtcCred(): Promise<Cred> {
  try {
    const r = await fetch("/api/call-in/token", { cache: "no-store" });
    if (r.ok) {
      const d = (await r.json()) as { token?: string };
      if (d?.token) return { kind: "webrtc", token: d.token };
    }
  } catch {
    /* fall through */
  }
  return null;
}

async function fetchWebsocketCred(): Promise<Cred> {
  try {
    const r = await fetch("/api/call-in/signed-url", { cache: "no-store" });
    if (r.ok) {
      const d = (await r.json()) as { signedUrl?: string };
      if (d?.signedUrl) return { kind: "websocket", signedUrl: d.signedUrl };
    }
  } catch {
    /* fall through */
  }
  return null;
}

async function fetchCreds(): Promise<Cred> {
  // WebRTC token first: it gives the demo the real browser mic track + lowest latency.
  return (await fetchWebrtcCred()) ?? (await fetchWebsocketCred());
}

function CallInInner({
  station,
  analysis,
  onCallStart,
  onCallEnd,
  onTranscript,
  onHighlight,
  onShowPatch,
  voiceId,
}: CallInProps) {
  const setCallStatus = useUIStore((s) => s.setCallStatus);

  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<
    "idle" | "connecting" | "live" | "text" | "scripted"
  >("idle");
  const [notice, setNotice] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const credRef = useRef<Cred>(null);
  const activeCredKindRef = useRef<LiveCredKind | null>(null);
  const pausedRef = useRef(false);
  const retriedRef = useRef(false);

  const cbRef = useRef({ onTranscript, onHighlight, onShowPatch, onCallStart, onCallEnd });
  useEffect(() => {
    cbRef.current = { onTranscript, onHighlight, onShowPatch, onCallStart, onCallEnd };
  }, [onTranscript, onHighlight, onShowPatch, onCallStart, onCallEnd]);

  // DEMO MODE: chips are live prompts; if the live line fails, they play scripted,
  // pre-voiced answers (bulletproof).
  const [demo] = useState(() => isDemoMode());
  const [demoSpeaking, setDemoSpeaking] = useState(false);
  const demoAudioRef = useRef<HTMLAudioElement | null>(null);
  const demoTurns = demoCallInFor(station.id);

  // Prefetch a real credential up front so the click connects synchronously.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const c = await fetchCreds();
      if (alive) credRef.current = c;
    })();
    return () => {
      alive = false;
    };
  }, []);

  const addTurn = useCallback((role: "you" | "rj", text: string) => {
    const t = text.trim();
    if (!t) return;
    turnSeq += 1;
    setTurns((prev) => [...prev, { id: turnSeq, role, text: t }]);
    queueMicrotask(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  // Play a scripted demo answer: push the Q + A into the transcript and voice the A.
  const askDemo = useCallback(
    (turn: DemoCallTurn, asked?: string) => {
      const q = (asked ?? turn.q).trim();
      addTurn("you", q);
      cbRef.current.onTranscript?.("You", q);
      window.setTimeout(() => {
        addTurn("rj", turn.a);
        cbRef.current.onTranscript?.("RJ Anchor", turn.a);
        if (turn.highlight?.filePath) cbRef.current.onHighlight?.(turn.highlight.filePath);
        const el = demoAudioRef.current;
        if (el && turn.audioUrl) {
          try {
            el.src = turn.audioUrl;
            setDemoSpeaking(true);
            void el.play().catch(() => setDemoSpeaking(false));
          } catch {
            setDemoSpeaking(false);
          }
        }
      }, 250);
    },
    [addTurn],
  );

  const pickDemoAnswer = useCallback(
    (text: string): DemoCallTurn => {
      const words = text.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
      let best = demoTurns[0];
      let bestScore = -1;
      for (const turn of demoTurns) {
        const hay = `${turn.q} ${turn.a}`.toLowerCase();
        let score = 0;
        for (const w of words) if (hay.includes(w)) score += 1;
        if (score > bestScore) {
          bestScore = score;
          best = turn;
        }
      }
      return best;
    },
    [demoTurns],
  );

  const resumePausedRadio = useCallback(() => {
    if (!pausedRef.current) return;
    cbRef.current.onCallEnd?.();
    pausedRef.current = false;
  }, []);

  // The live line couldn't connect. Demo -> scripted (voiced chips). Else -> text.
  const liveUnavailable = useCallback(
    (msg?: string) => {
      if (demo) {
        setPhase("scripted");
        setCallStatus("live");
        setNotice("Live line's busy — tap a question and the RJ answers.");
      } else {
        setPhase("text");
        resumePausedRadio();
        setCallStatus("idle");
        setNotice(msg ?? "Live voice unavailable — type to chat with the RJ.");
      }
    },
    [demo, resumePausedRadio, setCallStatus],
  );
  const liveUnavailableRef = useRef(liveUnavailable);
  useEffect(() => {
    liveUnavailableRef.current = liveUnavailable;
  }, [liveUnavailable]);

  const buildGrounding = useCallback(() => {
    const risky = analysis.riskyFiles
      .slice(0, 6)
      .map((f) => `${f.filePath}${f.startLine ? `:${f.startLine}` : ""} — ${f.reason}`)
      .join("; ");
    const recent = (analysis.recentChanges ?? []).slice(0, 6).join("; ");
    const review = (analysis.reviewPriority ?? []).slice(0, 6).join("; ");
    const stationContext = `CodeFreq station context for "${station.branchName} ${station.frequency}".
REPO: ${analysis.repoSummary ?? ""}
TOP STORY: ${analysis.topStory}
RISKY FILES: ${risky}
RECENT CHANGES: ${recent}
REVIEW PRIORITY: ${review}
MANAGER SUMMARY: ${analysis.managerSummary ?? ""}`;
    const dynamicVariables: Record<string, string | number | boolean> = {
      station_id: station.id,
      branch_name: station.branchName,
      frequency: station.frequency,
      repo_summary: analysis.repoSummary ?? "",
      top_story: analysis.topStory,
      risky_files: risky,
      recent_changes: recent,
      review_priority: review,
      manager_summary: analysis.managerSummary ?? "",
      has_patch: !!analysis.suggestedPatch,
    };
    const clientTools = {
      highlightFile: (params: { filePath?: string }) => {
        const fp = params?.filePath || analysis.riskyFiles[0]?.filePath;
        if (fp) cbRef.current.onHighlight?.(fp);
        return fp ? `Highlighted ${fp}` : "No file";
      },
      showPatch: () => {
        cbRef.current.onShowPatch?.();
        return "Patch shown";
      },
      playStationSfx: () => "ok",
    };
    const grounding: {
      dynamicVariables: Record<string, string | number | boolean>;
      clientTools: typeof clientTools;
      contextUpdate: string;
      overrides?: Record<string, unknown>;
    } = { dynamicVariables, clientTools, contextUpdate: stationContext };

    if (ENABLE_REALTIME_OVERRIDES) {
      const sysPrompt = `You are the live RJ host of CodeFreq station "${station.branchName} ${station.frequency}", a radio show about THIS exact git branch. You already have full context (below) — answer the caller specifically and concretely about this branch and its code. NEVER say you need more information. Keep replies short, radio-host energy.
${stationContext}`;
      const firstMessage = `You're live on Code Freak FM, ${station.branchName} ${station.frequency}. ${analysis.topStory} What do you want to dig into?`;
      const overrides: Record<string, unknown> = {
        agent: { prompt: { prompt: sysPrompt }, firstMessage },
      };
      if (voiceId) overrides.tts = { voiceId };
      grounding.overrides = overrides;
    }

    return grounding;
  }, [analysis, station, voiceId]);

  const conversation = useConversation({
    micMuted: false,
    onMessage: ({ message, source }: { message: string; source: string }) => {
      if (!message) return;
      const role = source === "user" ? "you" : "rj";
      addTurn(role, message);
      cbRef.current.onTranscript?.(role === "you" ? "You" : "RJ Anchor", message);
    },
    onConnect: () => {
      retriedRef.current = false;
      setPhase("live");
      setNotice(null);
      setCallStatus("live");
      try {
        conversation.sendContextualUpdate(buildGrounding().contextUpdate);
      } catch {
        /* context injection is best-effort; the voice session stays live */
      }
    },
    onDisconnect: () => {
      setCallStatus("idle");
      resumePausedRadio();
    },
    onError: (message: string) => {
      if (message) setNotice(message);
      // Likely a stale credential — refetch + retry once, then fall back.
      if (!retriedRef.current) {
        retriedRef.current = true;
        void (async () => {
          credRef.current =
            activeCredKindRef.current === "webrtc"
              ? await fetchWebsocketCred()
              : await fetchCreds();
          if (!connectRef.current(credRef.current)) liveUnavailableRef.current();
        })();
        return;
      }
      liveUnavailableRef.current(message);
    },
  });

  const connect = useCallback(
    (cred: Cred): boolean => {
      const grounding = buildGrounding();
      const start = (cfg: Record<string, unknown>) => {
        conversation.startSession({
          ...cfg,
          useWakeLock: false,
          ...(grounding.overrides ? { overrides: grounding.overrides } : {}),
          dynamicVariables: grounding.dynamicVariables,
          clientTools: grounding.clientTools,
        } as Parameters<typeof conversation.startSession>[0]);
      };
      try {
        if (cred?.kind === "websocket") {
          activeCredKindRef.current = "websocket";
          start({ signedUrl: cred.signedUrl, connectionType: "websocket" });
          return true;
        }
        if (cred?.kind === "webrtc") {
          activeCredKindRef.current = "webrtc";
          start({ conversationToken: cred.token, connectionType: "webrtc" });
          return true;
        }
        if (PUBLIC_AGENT_ID) {
          activeCredKindRef.current = "public";
          start({ agentId: PUBLIC_AGENT_ID, connectionType: "webrtc" });
          return true;
        }
      } catch {
        activeCredKindRef.current = null;
        return false;
      }
      return false;
    },
    [buildGrounding, conversation],
  );
  const connectRef = useRef(connect);
  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  // ALWAYS attempt the live mic call (demo included). Pause the radio immediately so
  // it never talks over the call; endCall always resumes.
  const startCall = useCallback(async () => {
    if (phase === "connecting" || phase === "live") return;
    setOpen(true);
    setNotice(null);
    setTurns([]);
    setDraft("");
    retriedRef.current = false;
    if (!pausedRef.current) {
      cbRef.current.onCallStart?.();
      pausedRef.current = true;
    }
    setCallStatus("connecting");
    setPhase("connecting");

    const micError = await requestMicAccess();
    if (micError) {
      liveUnavailable(micError);
      return;
    }

    if (!credRef.current) credRef.current = await fetchCreds();
    if (!connect(credRef.current)) {
      liveUnavailable("Live voice could not connect — type to chat with the RJ.");
    }
  }, [connect, phase, setCallStatus, liveUnavailable]);

  const endCall = useCallback(() => {
    try {
      conversation.endSession();
    } catch {
      /* ignore */
    }
    try {
      demoAudioRef.current?.pause();
    } catch {
      /* ignore */
    }
    setDemoSpeaking(false);
    resumePausedRadio();
    setCallStatus("idle");
    setOpen(false);
    setPhase("idle");
  }, [conversation, resumePausedRadio, setCallStatus]);

  // A suggested-question chip. Live -> ask the agent for real. Scripted -> voiced answer.
  const onChip = useCallback(
    (turn: DemoCallTurn) => {
      if (phase === "live") {
        addTurn("you", turn.q);
        cbRef.current.onTranscript?.("You", turn.q);
        try {
          conversation.sendUserMessage(turn.q);
        } catch {
          askDemo(turn);
        }
        return;
      }
      askDemo(turn);
    },
    [phase, conversation, addTurn, askDemo],
  );

  const send = useCallback(async () => {
    const q = draft.trim();
    if (!q) return;
    setDraft("");

    if (phase === "live") {
      addTurn("you", q);
      cbRef.current.onTranscript?.("You", q);
      try {
        conversation.sendUserMessage(q);
      } catch {
        /* ignore */
      }
      return;
    }

    // Demo (scripted/connecting): closest pre-voiced answer.
    if (demo) {
      askDemo(pickDemoAnswer(q), q);
      return;
    }

    // Non-demo text fallback: grounded server answer.
    addTurn("you", q);
    cbRef.current.onTranscript?.("You", q);
    try {
      const res = await fetch("/api/call-in/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stationId: station.id, question: q }),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { answer: string; highlight?: { filePath: string } };
      addTurn("rj", data.answer);
      cbRef.current.onTranscript?.("RJ Anchor", data.answer);
      if (data.highlight?.filePath) cbRef.current.onHighlight?.(data.highlight.filePath);
    } catch {
      const ref = analysis.riskyFiles[0];
      addTurn(
        "rj",
        ref
          ? `That's the ${ref.filePath} line — ${ref.reason}.`
          : `Copy that — we'll fold it into the next segment on ${station.branchName}.`,
      );
    }
  }, [draft, phase, demo, askDemo, pickDemoAnswer, conversation, station.id, station.branchName, analysis.riskyFiles, addTurn]);

  const isSpeaking = conversation.isSpeaking;
  const showChips = demo && (phase === "live" || phase === "connecting" || phase === "scripted");
  const statusLabel =
    phase === "live"
      ? isSpeaking
        ? "● RJ SPEAKING"
        : "● LISTENING"
      : phase === "scripted"
        ? demoSpeaking
          ? "● RJ SPEAKING"
          : "● ON AIR"
        : phase === "connecting"
          ? "CONNECTING…"
          : "TYPE TO CHAT";
  const orbState =
    phase === "live"
      ? "call"
      : phase === "scripted"
        ? demoSpeaking
          ? "call"
          : "idle"
        : phase === "connecting"
          ? "loading"
          : "idle";
  const orbSub =
    phase === "live"
      ? "on the air — just talk"
      : phase === "scripted"
        ? "tap a question below"
        : phase === "connecting"
          ? "connecting your line…"
          : "voice offline";

  return (
    <>
      <button
        type="button"
        onClick={startCall}
        className="inline-flex items-center gap-2 rounded-full border border-[#e03f4f]/30 px-4 py-2 text-sm font-semibold text-[#e03f4f] transition-colors hover:bg-[#e03f4f]/[0.06]"
      >
        <span aria-hidden>📞</span> Call In
      </button>

      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Call in"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#e03f4f]/15 p-4"
        >
          <div className="relative z-10 flex w-full max-w-md flex-col gap-4 rounded-[22px] border border-hairline bg-canvas p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span aria-hidden>📞</span>
                <span className="font-display text-base font-extrabold tracking-tight text-ink">
                  Call · {station.branchName.toUpperCase()}
                </span>
                <span className="font-mono text-xs text-ink-dim">{station.frequency}</span>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#e03f4f]">
                {statusLabel}
              </span>
            </div>

            <div className="flex flex-col items-center gap-1.5 py-1">
              <Orb size={140} state={orbState} />
              <span className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-faint">
                {orbSub}
              </span>
            </div>

            <div
              ref={scrollRef}
              className="min-h-[150px] max-h-[32vh] flex-1 overflow-y-auto rounded-[14px] border border-hairline bg-[#e03f4f]/[0.03] p-3"
              aria-live="polite"
            >
              {turns.length === 0 ? (
                <p className="mt-6 text-center text-xs text-ink-faint">
                  {phase === "connecting"
                    ? "Ringing the RJ… allow the mic, then just talk."
                    : phase === "live"
                      ? "You're on the air — just talk, or tap a question."
                      : phase === "scripted"
                        ? "Tap a question below — the RJ answers."
                        : "Ask the RJ about this branch — the bug, the patch, the risk."}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {turns.map((t) => (
                    <li key={t.id} className={t.role === "you" ? "flex justify-end" : "flex justify-start"}>
                      <span
                        className={`max-w-[80%] rounded-[14px] px-3 py-1.5 text-sm leading-snug ${
                          t.role === "you"
                            ? "bg-[#e03f4f] text-[#fffaf0]"
                            : "border border-hairline text-ink-dim"
                        }`}
                      >
                        {t.text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {showChips ? (
              <div className="flex flex-wrap gap-1.5">
                {demoTurns.map((t, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onChip(t)}
                    className="rounded-full border border-[#e03f4f]/30 px-3 py-1.5 text-left text-xs text-[#e03f4f] transition-colors hover:bg-[#e03f4f]/[0.06]"
                  >
                    {t.q}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Hidden player for scripted demo answers. */}
            <audio
              ref={demoAudioRef}
              onEnded={() => setDemoSpeaking(false)}
              onPause={() => setDemoSpeaking(false)}
              className="hidden"
            />

            {notice ? <p className="text-xs text-ink-dim">{notice}</p> : null}

            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={phase === "live" ? "…or type instead" : "Type a question…"}
                className="min-w-0 flex-1 rounded-full border border-hairline bg-transparent px-4 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-[#e03f4f]/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Send"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#e03f4f] text-[#fffaf0] disabled:opacity-40"
              >
                ↑
              </button>
            </form>

            <button
              type="button"
              onClick={endCall}
              className="rounded-full border border-[#e03f4f]/40 py-2.5 text-sm font-semibold text-[#e03f4f] transition-colors hover:bg-[#e03f4f]/[0.06]"
            >
              End call
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
