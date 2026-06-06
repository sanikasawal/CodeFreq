"use client";

// src/components/station/StationFeed.tsx
// RIGHT frosted card on Screen 2. A single scrolling stream that unifies:
//   - the live repo-event ticker (seeded from analysis.recentChanges + demo beats)
//   - AI broadcast bulletins, voice drops, and call-in transcript rows
// plus a "Type a message…" box at the bottom = the push-to-talk TEXT fallback.
//
// The text box echoes a canned RJ answer so the demo flows even though the live
// call-in text route is not built — see TODO(call-in-phase).

import { useEffect, useMemo, useRef, useState } from "react";
import type { RepoAnalysis } from "@/lib/types";
import { FrostedCard } from "@/components/ui";
import { FeedItem, type FeedRow } from "./FeedItem";

export type StationFeedProps = {
  analysis: RepoAnalysis;
  /** Externally-driven rows (drops, call-in, lens switches) appended by the parent. */
  rows: FeedRow[];
  /** Send a typed push-to-talk message; parent appends the user row + RJ reply. */
  onSend: (text: string) => void;
  className?: string;
};

/** Seed the ticker from the analysis recent changes + a couple of demo beats. */
function seedRows(analysis: RepoAnalysis): FeedRow[] {
  const changes = analysis.recentChanges ?? [];
  const seeded: FeedRow[] = changes.map((c, i) => ({
    id: `seed-repo-${i}`,
    kind: "repo_event",
    author: "merge_traffic",
    text: c,
    time: `${changes.length - i}m ago`,
  }));
  const ref = analysis.riskyFiles[0];
  if (ref) {
    seeded.push({
      id: "seed-weather",
      kind: "repo_event",
      author: "security_weather",
      text: `Risk front over ${ref.filePath}${ref.startLine ? ` (L${ref.startLine})` : ""}: ${ref.reason}.`,
      time: "now",
    });
  }
  seeded.push({
    id: "seed-anchor",
    kind: "ai_broadcast",
    author: "RJ Anchor",
    text: analysis.topStory,
    time: "now",
  });
  return seeded;
}

export function StationFeed({
  analysis,
  rows,
  onSend,
  className = "",
}: StationFeedProps) {
  const [draft, setDraft] = useState("");
  const seeded = useMemo(() => seedRows(analysis), [analysis]);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const allRows = [...seeded, ...rows];

  // Auto-scroll to the newest row when rows change.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rows.length]);

  function submit() {
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft("");
  }

  return (
    <FrostedCard variant="strong" padded={false} className={`flex flex-col ${className}`}>
      {/* header */}
      <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h2 className="font-display text-base text-ink">Station feed</h2>
        <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
          live · calls · drops · ticker
        </span>
      </div>

      {/* scrolling stream */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-1"
        aria-live="polite"
      >
        <ul className="divide-y divide-hairline/60">
          {allRows.map((row) => (
            <FeedItem key={row.id} row={row} />
          ))}
        </ul>
      </div>

      {/* push-to-talk text fallback */}
      <form
        className="flex items-center gap-2 border-t border-hairline px-3 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type a message…"
          aria-label="Send a message to the station"
          className="min-w-0 flex-1 rounded-full border border-hairline bg-transparent px-4 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:border-[#e03f4f]/60 focus:outline-none"
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={!draft.trim()}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#e03f4f] text-base text-[#fffaf0] transition-transform hover:scale-105 active:scale-95 disabled:opacity-40"
        >
          ↑
        </button>
      </form>
    </FrostedCard>
  );
}
