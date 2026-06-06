"use client";

// src/app/drops/page.tsx — DROPS. A clean list of every human voice drop made
// across all stations (BACKEND_ENDPOINTS §8). Each row: station + frequency,
// transcript, ValenceAI emotion chip, the RJ bulletin audio, and a relative time.
// Two-color, minimal, with the global Dock at the bottom.

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAllDrops, type DropRow } from "@/lib/clientApi";
import { Dock } from "@/components/Dock";
import { emoGlyph } from "@/components/station/FeedItem";

function ago(iso: string): string {
  const t = Date.parse(iso);
  if (!t) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export default function DropsPage() {
  const [drops, setDrops] = useState<DropRow[] | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const d = await getAllDrops();
      if (alive) setDrops(d);
    })();
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="relative flex h-screen w-full flex-col overflow-hidden bg-canvas text-ink">
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden pb-28">
        <header className="flex items-baseline gap-4 border-b border-hairline px-8 py-5">
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink">
            Drops
          </h1>
          <span className="font-mono text-[11px] uppercase tracking-[0.28em] text-ink-faint">
            voice notes · all stations
          </span>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
          {drops === null ? (
            <p className="text-sm text-ink-faint">Loading drops…</p>
          ) : drops.length === 0 ? (
            <div className="mx-auto mt-24 max-w-sm text-center">
              <p className="font-display text-lg font-bold text-ink">No drops yet</p>
              <p className="mt-2 text-sm leading-relaxed text-ink-dim">
                Open a station and hit{" "}
                <span className="font-semibold text-ink">Drop</span> to record a voice
                note — it&apos;ll show up here for the whole team.
              </p>
            </div>
          ) : (
            <ul className="mx-auto flex max-w-2xl flex-col gap-3">
              {drops.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-col gap-2 rounded-[16px] border border-hairline bg-[#e03f4f]/[0.035] p-4"
                >
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/station/${d.stationId}`}
                      className="font-display text-sm font-bold text-ink hover:underline"
                    >
                      {d.stationName}
                    </Link>
                    <span className="font-mono text-xs text-ink-dim">
                      {d.frequency}
                    </span>
                    {d.emotion ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#e03f4f]/40 px-2 py-0.5 text-[10px] font-semibold text-[#e03f4f]">
                        <span aria-hidden>{emoGlyph(d.emotion.main)}</span>
                        {d.emotion.main} · {Math.round(d.emotion.confidence * 100)}%
                      </span>
                    ) : null}
                    <span className="ml-auto font-mono text-[10px] text-ink-faint">
                      {ago(d.createdAt)}
                    </span>
                  </div>

                  <p className="text-sm leading-snug text-ink-dim">{d.transcript}</p>

                  {d.audioUrl ? (
                    <audio
                      controls
                      src={d.audioUrl}
                      className="mt-1 h-9 w-full max-w-[340px]"
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>

      <Dock />
    </div>
  );
}
