"use client";

// src/components/BroadcastPlayer.tsx
// The audio engine. Owns ONE <audio> element (registered on the store via
// setAudioEl) and walks the broadcastQueue:
//   - if the active segment has an audioUrl -> play it; advance on 'ended'.
//   - else (text-only) -> advance on a TIMER (~55ms/char) so the transcript +
//     waveform still sync to the active segment.
//
// IMPORTANT (tune-doesn't-play fix): play()/playSegment()/skip()/prev() read the
// queue + index FRESH from the store (useUIStore.getState()) instead of a captured
// closure. A caller can `setQueue(script)` and then immediately `play()` in the
// same tick — the fresh read guarantees we play the NEW queue, not the stale one.
//
// `prime()` does a muted play()/pause() inside a user gesture to unlock the audio
// element so a later programmatic play() (after an await) isn't autoplay-blocked.

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import { useUIStore, setAudioEl } from "@/state/store";

const MS_PER_CHAR = 55;
const MIN_SEGMENT_MS = 1800;

export type BroadcastPlayerHandle = {
  play: () => void;
  pause: () => void;
  stop: () => void;
  skip: () => void;
  prev: () => void;
  /** Unlock the <audio> element on a user gesture (muted play/pause). */
  prime: () => void;
};

export type BroadcastPlayerProps = {
  onQueueEnd?: () => void;
  className?: string;
};

export const BroadcastPlayer = forwardRef<
  BroadcastPlayerHandle,
  BroadcastPlayerProps
>(function BroadcastPlayer({ onQueueEnd, className = "" }, ref) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const playerStatus = useUIStore((s) => s.playerStatus);
  const index = useUIStore((s) => s.currentSegmentIndex);

  const advanceSegment = useUIStore((s) => s.advanceSegment);
  const setSegmentIndex = useUIStore((s) => s.setSegmentIndex);
  const setPlayerStatus = useUIStore((s) => s.setPlayerStatus);
  const storeStop = useUIStore((s) => s.stop);

  useEffect(() => {
    setAudioEl(audioRef.current);
    return () => setAudioEl(null);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTextTimer = useCallback(
    (text: string) => {
      clearTimer();
      const ms = Math.max(MIN_SEGMENT_MS, text.length * MS_PER_CHAR);
      timerRef.current = setTimeout(() => advanceSegment(), ms);
    },
    [advanceSegment, clearTimer],
  );

  // Play a segment by index, reading the FRESH queue from the store.
  const playSegment = useCallback(
    (i: number) => {
      clearTimer();
      const seg = useUIStore.getState().broadcastQueue[i];
      if (!seg) {
        setPlayerStatus("stopped");
        onQueueEnd?.();
        return;
      }
      setPlayerStatus("playing");
      const el = audioRef.current;
      if (seg.audioUrl && el) {
        el.src = seg.audioUrl;
        el.currentTime = 0;
        el.volume = 1;
        void el.play().catch(() => startTextTimer(seg.text));
      } else {
        startTextTimer(seg.text);
      }
    },
    [clearTimer, setPlayerStatus, onQueueEnd, startTextTimer],
  );

  // Re-run playback whenever the active index changes WHILE playing.
  useEffect(() => {
    if (playerStatus === "playing") playSegment(index);
    return clearTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useImperativeHandle(
    ref,
    (): BroadcastPlayerHandle => ({
      play: () => {
        const { broadcastQueue: q, currentSegmentIndex: idx } =
          useUIStore.getState();
        if (q.length === 0) return;
        const el = audioRef.current;
        const seg = q[idx];
        if (seg?.audioUrl && el && el.paused && el.src) {
          el.volume = 1;
          setPlayerStatus("playing");
          void el.play().catch(() => startTextTimer(seg.text));
          return;
        }
        playSegment(idx);
      },
      pause: () => {
        clearTimer();
        audioRef.current?.pause();
        setPlayerStatus("paused");
      },
      stop: () => {
        clearTimer();
        storeStop();
      },
      skip: () => {
        clearTimer();
        const { broadcastQueue: q, currentSegmentIndex: idx } =
          useUIStore.getState();
        const next = idx + 1;
        if (next >= q.length) {
          storeStop();
          onQueueEnd?.();
          return;
        }
        setSegmentIndex(next);
        playSegment(next);
      },
      prev: () => {
        clearTimer();
        const { currentSegmentIndex: idx } = useUIStore.getState();
        const p = Math.max(idx - 1, 0);
        setSegmentIndex(p);
        playSegment(p);
      },
      prime: () => {
        const el = audioRef.current;
        if (!el) return;
        const prevMuted = el.muted;
        el.muted = true;
        void el
          .play()
          .then(() => {
            el.pause();
            try {
              el.currentTime = 0;
            } catch {
              /* ignore */
            }
            el.muted = prevMuted;
          })
          .catch(() => {
            el.muted = prevMuted;
          });
      },
    }),
    [
      playSegment,
      startTextTimer,
      clearTimer,
      storeStop,
      setSegmentIndex,
      setPlayerStatus,
      onQueueEnd,
    ],
  );

  const handleEnded = useCallback(() => advanceSegment(), [advanceSegment]);

  return (
    <audio
      ref={audioRef}
      onEnded={handleEnded}
      preload="auto"
      className={className}
      style={{ display: "none" }}
    />
  );
});
