"use client";

// src/components/station/FeedItem.tsx
// One row in the station feed. Unifies the four feed sources into a consistent
// message row: AI broadcast bulletins, human voice drops, call-in transcript, and
// the live repo-event ticker. Persona-tinted left rail + a kind glyph.

import type { ReactNode } from "react";
import { personaUIForSpeaker } from "@/lib/uiPersonas";

/** Feed row kinds — superset of BroadcastItem['type'] plus the repo ticker. */
export type FeedKind =
  | "ai_broadcast"
  | "human_drop"
  | "call_in"
  | "patch"
  | "repo_event";

export type FeedRow = {
  id: string;
  kind: FeedKind;
  /** Display author, e.g. 'RJ Anchor', 'You', 'merge_traffic'. */
  author: string;
  text: string;
  /** ISO timestamp or a relative label like '2m ago'. */
  time?: string;
  /** Optional local audio (voice drop playback). */
  audioUrl?: string;
  /** ValenceAI mood on a human drop (BACKEND_ENDPOINTS §8). */
  emotion?: { main: string; confidence: number };
};

/** A glyph for a ValenceAI mood label. */
export function emoGlyph(main: string): string {
  const m = main.toLowerCase();
  if (m.includes("ang")) return "😠";
  if (m.includes("sad")) return "😔";
  if (m.includes("happy") || m.includes("joy")) return "😄";
  if (m.includes("excit")) return "🤩";
  if (m.includes("fear") || m.includes("anx")) return "😟";
  if (m.includes("calm") || m.includes("neutral")) return "😐";
  return "🎙️";
}

const KIND_GLYPH: Record<FeedKind, string> = {
  ai_broadcast: "🎙️",
  human_drop: "🎤",
  call_in: "📞",
  patch: "🔧",
  repo_event: "🚦",
};

const KIND_LABEL: Record<FeedKind, string> = {
  ai_broadcast: "On air",
  human_drop: "Voice drop",
  call_in: "Call-in",
  patch: "Patch desk",
  repo_event: "Repo ticker",
};

export type FeedItemProps = {
  row: FeedRow;
};

export function FeedItem({ row }: FeedItemProps): ReactNode {
  const ui = personaUIForSpeaker(row.author);
  // 2-color theme: every rail is the single red; the kind is shown by label/glyph.
  const accent = ui?.accent ?? "#e03f4f";
  const label = ui?.label ?? row.author;

  return (
    <li className="flex gap-3 px-1 py-2">
      <span
        aria-hidden
        className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border text-sm"
        style={{ borderColor: `${accent}55`, background: `${accent}1a` }}
      >
        {KIND_GLYPH[row.kind]}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="flex items-baseline gap-1.5 truncate">
            <span className="truncate text-sm font-medium" style={{ color: accent }}>
              {label}
            </span>
            <span className="shrink-0 font-mono text-[10px] uppercase tracking-widest text-ink-faint">
              {KIND_LABEL[row.kind]}
            </span>
          </span>
          {row.time ? (
            <span className="shrink-0 font-mono text-[10px] text-ink-faint">
              {row.time}
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 text-sm leading-snug text-ink-dim">{row.text}</p>
        {row.emotion ? (
          <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#e03f4f]/40 px-2 py-0.5 text-[10px] font-semibold text-[#e03f4f]">
            <span aria-hidden>{emoGlyph(row.emotion.main)}</span>
            {row.emotion.main} · {Math.round(row.emotion.confidence * 100)}%
          </span>
        ) : null}
        {row.audioUrl ? (
          <audio
            controls
            src={row.audioUrl}
            className="mt-1.5 h-8 w-full max-w-[260px]"
          />
        ) : null}
      </div>
    </li>
  );
}
