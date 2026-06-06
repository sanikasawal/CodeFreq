"use client";

// src/components/station/RecordDropButton.tsx
// "Drop" affordance — record a quick voice note for the station, see/hear it
// instantly, confirm a transcript, then push it on air.
//
// Flow (opens RecordDropModal):
//   1. Request mic + capture via MediaRecorder; show a live recording state + stop.
//   2. On stop, keep a local objectURL for INSTANT playback (no server round-trip).
//   3. Confirm/edit a typed transcript (also the mic-denied fallback — the
//      /api/voice-drop route REQUIRES a transcript today, so we always send one).
//   4. POST the Blob + transcript to /api/voice-drop via clientApi.postVoiceDrop.
//      The route returns a station bulletin (summary) we hand back via onDrop so the
//      parent appends "Developer Drop from <name>" + playable audio + the bulletin.
//   5. Resilient: if the API errors, clientApi still returns a canned bulletin so the
//      feed updates and the local recording still plays — the demo never stalls.
//
// Live STT (transcribe the Blob server-side) is the Track B plug-in — see
// TODO(voice-phase) in the /api/voice-drop route.

import { useCallback, useState } from "react";
import { RecordDropModal } from "./RecordDropModal";

export type VoiceDrop = {
  transcript: string;
  bulletin: string;
  /** Local objectURL of the recorded human audio (instant playback). */
  audioUrl?: string;
  /** Server-synthesized RJ bulletin clip, if the route returned one. */
  bulletinAudioUrl?: string;
  /** ValenceAI mood detected on the recorded audio (BACKEND_ENDPOINTS §8). */
  emotion?: { main: string; confidence: number; all?: Record<string, number> } | null;
};

export type RecordDropButtonProps = {
  stationId: string;
  /** Emit the finished drop so the parent can push it into the station feed. */
  onDrop?: (drop: VoiceDrop) => void;
  className?: string;
};

export function RecordDropButton({
  stationId,
  onDrop,
  className = "",
}: RecordDropButtonProps) {
  const [open, setOpen] = useState(false);

  const handleClose = useCallback(() => setOpen(false), []);

  return (
    <div className={`flex flex-col items-end gap-1 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-sm border border-hairline px-3 py-1.5 text-sm font-medium text-ink-dim transition-colors hover:border-accent-amber/60 hover:text-ink"
      >
        <span aria-hidden>🎤</span>
        Drop
      </button>
      {open ? (
        <RecordDropModal
          stationId={stationId}
          onDrop={onDrop}
          onClose={handleClose}
        />
      ) : null}
    </div>
  );
}
