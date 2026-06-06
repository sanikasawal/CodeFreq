"use client";

// src/components/station/RecordDropModal.tsx
// The record-a-drop sheet, opened by RecordDropButton. Owns the MediaRecorder
// state machine, instant local playback, the typed-transcript confirm/fallback,
// and the POST to /api/voice-drop (via clientApi.postVoiceDrop, which falls back to
// a canned bulletin on error so the feed always updates).
//
// Phases:
//   permission -> recording -> review (playback + transcript) -> sending
// If the mic is unavailable/denied we jump straight to `review` with no audio and a
// typed-transcript box (the route requires a transcript regardless).

import { useCallback, useEffect, useRef, useState } from "react";
import { postVoiceDrop } from "@/lib/clientApi";
import type { VoiceDrop } from "./RecordDropButton";

type Phase = "idle" | "recording" | "review" | "sending";

export type RecordDropModalProps = {
  stationId: string;
  onDrop?: (drop: VoiceDrop) => void;
  onClose: () => void;
};

/** A typed seed so the transcript box is never empty for a quick demo drop. */
const SEED_TRANSCRIPT = "Heads up — pushing the checkout guard now.";

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return candidates.find((t) => MediaRecorder.isTypeSupported?.(t));
}

export function RecordDropModal({
  stationId,
  onDrop,
  onClose,
}: RecordDropModalProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [micDenied, setMicDenied] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const blobRef = useRef<Blob | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // The current objectURL, mirrored in a ref so unmount cleanup sees the latest
  // value. Set to null once handed to the parent feed (it must NOT be revoked then —
  // the feed row plays the same url).
  const audioUrlRef = useRef<string | null>(null);

  const setAudio = useCallback((url: string | null) => {
    // Revoke any previous *unsent* url before replacing it.
    const prev = audioUrlRef.current;
    if (prev && prev !== url) URL.revokeObjectURL(prev);
    audioUrlRef.current = url;
    setAudioUrl(url);
  }, []);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // --- begin recording -----------------------------------------------------
  const start = useCallback(async () => {
    setNotice(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicDenied(true);
      setTranscript(SEED_TRANSCRIPT);
      setPhase("review");
      setNotice("Recording isn't supported here — type your drop instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const rec = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stopTracks();
        clearTimer();
        const blob = new Blob(chunksRef.current, {
          type: rec.mimeType || "audio/webm",
        });
        blobRef.current = blob;
        setAudio(URL.createObjectURL(blob));
        setTranscript((t) => t || SEED_TRANSCRIPT);
        setPhase("review");
      };
      recorderRef.current = rec;
      rec.start();
      setSeconds(0);
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
      setPhase("recording");
    } catch {
      setMicDenied(true);
      setTranscript(SEED_TRANSCRIPT);
      setPhase("review");
      setNotice("Mic permission denied — type your drop and send it on air.");
      stopTracks();
    }
  }, [stopTracks, clearTimer, setAudio]);

  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
    recorderRef.current = null;
  }, []);

  // --- send to the station --------------------------------------------------
  const send = useCallback(async () => {
    const text = transcript.trim();
    if (!text) {
      setNotice("Add a quick transcript so the RJ can read it on air.");
      return;
    }
    setPhase("sending");
    const blob = blobRef.current;
    const form = new FormData();
    form.append("stationId", stationId);
    form.append("transcript", text);
    if (blob) {
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      form.append("audio", blob, `drop.${ext}`);
    }
    // clientApi.postVoiceDrop never throws — it falls back to a canned bulletin so
    // the feed always updates and the local recording still plays.
    const res = await postVoiceDrop(form);
    // Hand the recording's objectURL to the parent feed and stop owning it here, so
    // unmount cleanup won't revoke a url the feed row is still playing.
    const handedOff = audioUrl ?? undefined;
    audioUrlRef.current = null;
    onDrop?.({
      transcript: res.transcript || text,
      bulletin: res.bulletin,
      audioUrl: handedOff,
      bulletinAudioUrl: res.bulletinAudioUrl,
      emotion: res.emotion,
    });
    if (!res.ok) {
      // The live route errored; we still emitted a drop with a canned bulletin.
      console.warn("[CodeFreq][voice-drop] used canned bulletin fallback");
    }
    onClose();
  }, [transcript, stationId, audioUrl, onDrop, onClose]);

  // --- cleanup on unmount ---------------------------------------------------
  useEffect(() => {
    return () => {
      clearTimer();
      stopTracks();
      recorderRef.current?.stop();
      // Revoke the recording url ONLY if it wasn't handed to the parent feed
      // (audioUrlRef is nulled in send()). The ref always holds the latest value.
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, [clearTimer, stopTracks]);

  // Close on Escape (but not mid-recording — stop first).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && phase !== "recording" && phase !== "sending") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, onClose]);

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(
    seconds % 60,
  ).padStart(2, "0")}`;

  const recording = phase === "recording";
  const sending = phase === "sending";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Record a voice drop"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      {/* scrim */}
      <button
        type="button"
        aria-label="Close"
        onClick={() => {
          if (!recording && !sending) onClose();
        }}
        className="absolute inset-0 bg-[#e03f4f]/15"
      />

      {/* sheet */}
      <div className="frosted-strong relative z-10 w-full max-w-md rounded-[22px] bg-canvas p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg text-ink">Drop a voice note</h2>
            <p className="mt-0.5 text-xs text-ink-faint">
              Record a quick update — the RJ reads a bulletin on air.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!recording && !sending) onClose();
            }}
            disabled={recording || sending}
            aria-label="Close"
            className="rounded-sm px-2 py-1 text-ink-faint transition-colors hover:text-ink disabled:opacity-40"
          >
            ✕
          </button>
        </div>

        {/* body */}
        <div className="mt-5 flex flex-col gap-4">
          {phase === "idle" ? (
            <div className="flex flex-col items-center gap-3 py-4">
              <button
                type="button"
                onClick={() => void start()}
                className="inline-flex items-center gap-2 rounded-full bg-[#e03f4f] px-6 py-3 text-sm font-semibold text-[#fffaf0]"
              >
                <span aria-hidden className="text-base">
                  🎙️
                </span>
                Start recording
              </button>
              <button
                type="button"
                onClick={() => {
                  setMicDenied(false);
                  setTranscript((t) => t || SEED_TRANSCRIPT);
                  setPhase("review");
                }}
                className="text-xs text-ink-faint underline-offset-2 hover:text-ink-dim hover:underline"
              >
                or type it instead
              </button>
            </div>
          ) : null}

          {recording ? (
            <div className="flex flex-col items-center gap-4 py-2">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="inline-block h-3 w-3 animate-pulse rounded-full bg-[#e03f4f] shadow-[0_0_12px_rgba(224,63,79,0.7)]"
                />
                <span className="font-mono text-2xl tabular-nums text-ink">
                  {mmss}
                </span>
              </div>
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 rounded-full border border-accent-pink/70 bg-accent-pink/15 px-6 py-2.5 text-sm font-semibold text-accent-pink transition-colors hover:bg-accent-pink/25"
              >
                <span aria-hidden>⏹</span>
                Stop
              </button>
            </div>
          ) : null}

          {(phase === "review" || sending) ? (
            <>
              {audioUrl ? (
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                    Your recording
                  </span>
                  <audio controls src={audioUrl} className="mt-1.5 h-9 w-full" />
                </div>
              ) : null}

              <label className="flex flex-col gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
                  {micDenied || !audioUrl ? "Type your drop" : "Transcript"}
                </span>
                <textarea
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  rows={3}
                  disabled={sending}
                  placeholder="e.g. Pushing the checkout null-guard now; watch the 404 path."
                  className="w-full resize-none rounded-[12px] border border-hairline bg-transparent px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-[#e03f4f]/60 focus:outline-none disabled:opacity-60"
                />
              </label>
            </>
          ) : null}

          {notice ? (
            <p className="text-xs text-ink-dim">{notice}</p>
          ) : null}
        </div>

        {/* footer */}
        {(phase === "review" || sending) ? (
          <div className="mt-5 flex items-center justify-end gap-2">
            {audioUrl && !sending ? (
              <button
                type="button"
                onClick={() => {
                  setAudio(null);
                  blobRef.current = null;
                  setSeconds(0);
                  setPhase("idle");
                }}
                className="rounded-sm border border-hairline px-3 py-1.5 text-sm text-ink-dim transition-colors hover:text-ink"
              >
                Re-record
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void send()}
              disabled={sending || !transcript.trim()}
              className="inline-flex items-center gap-2 rounded-full bg-[#e03f4f] px-5 py-2 text-sm font-semibold text-[#fffaf0] disabled:opacity-40"
            >
              {sending ? "Sending…" : "Send on air"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
