'use client';

// src/hooks/useGitHubSync.ts
// OWNED BY TRACK: GitHub real-time. research/08_integrations.md §1.6.
//
// Client polling hook for the DEMO-SAFE GitHub path. Gated on
// NEXT_PUBLIC_GITHUB_ENABLED (default OFF = dormant): when off, the hook never
// fetches and the demo runs entirely from seeded fixtures.
//
// When enabled it polls POST /api/github/sync every `intervalMs` (~30s) for a
// repo URL (an explicit arg, or NEXT_PUBLIC_GITHUB_REPO_URL). It exposes:
//   - openPRCount   : number | null   -> "● N PRs open" pill
//   - lastPR        : flash state      -> "PR #N opened" toast
//   - stations      : merged live branch-stations from the latest sync
//   - status        : 'idle' | 'syncing' | 'ok' | 'error'
//   - error         : last error message (e.g. token missing), for a quiet hint
//   - sync()        : manual one-shot (used by the "Connect GitHub" input)
//
// Every fetch is wrapped so a poll failure can NEVER crash the demo.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Station } from '@/lib/types';

export const GITHUB_ENABLED =
  process.env.NEXT_PUBLIC_GITHUB_ENABLED === 'true';

export const GITHUB_DEFAULT_REPO_URL =
  process.env.NEXT_PUBLIC_GITHUB_REPO_URL ?? null;

type SyncStation = { id: string; branchName: string; frequency: string };
type SyncBroadcast = { number: number; stationId: string; broadcastId: string };
type SyncResponse = {
  stations: SyncStation[];
  prs: { number: number; title: string; headRef: string; stationId: string | null }[];
  broadcasts: SyncBroadcast[];
  openPRCount: number;
};

export type GitHubSyncStatus = 'idle' | 'syncing' | 'ok' | 'error';

export type UseGitHubSync = {
  enabled: boolean;
  repoUrl: string | null;
  openPRCount: number | null;
  lastPR: { number: number; at: number } | null;
  stations: Station[];
  status: GitHubSyncStatus;
  error: string | null;
  /** Run a single sync now (resolves to the parsed response, or null on failure). */
  sync: () => Promise<SyncResponse | null>;
};

/** Map the sync route's lightweight station rows to full Station objects (low risk default). */
function toStations(rows: SyncStation[], repoId: string): Station[] {
  return rows.map((r) => ({
    id: r.id,
    repoId,
    branchName: r.branchName,
    frequency: r.frequency,
    displayName: `${r.branchName} ${r.frequency}`,
    riskLevel: 'low',
    currentMode: 'default',
  }));
}

export function useGitHubSync(
  repoUrlArg?: string | null,
  intervalMs = 30_000,
): UseGitHubSync {
  const repoUrl = (repoUrlArg ?? GITHUB_DEFAULT_REPO_URL) || null;

  const [openPRCount, setOpenPRCount] = useState<number | null>(null);
  const [lastPR, setLastPR] = useState<{ number: number; at: number } | null>(
    null,
  );
  const [stations, setStations] = useState<Station[]>([]);
  const [status, setStatus] = useState<GitHubSyncStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  // Track which PR numbers we've already flashed, so we only toast genuinely-new ones.
  const seenPRs = useRef<Set<number>>(new Set());
  const inFlight = useRef(false);

  const sync = useCallback(async (): Promise<SyncResponse | null> => {
    if (!repoUrl || inFlight.current) return null;
    inFlight.current = true;
    setStatus('syncing');
    try {
      const res = await fetch('/api/github/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl }),
        cache: 'no-store',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as
          | { error?: string }
          | null;
        setError(data?.error ?? `sync failed (${res.status})`);
        setStatus('error');
        return null;
      }
      const data = (await res.json()) as SyncResponse;
      setError(null);
      setOpenPRCount(data.openPRCount);
      setStations(toStations(data.stations, repoUrl));

      // Flash the newest PR we haven't seen before.
      const fresh = data.broadcasts.filter((b) => !seenPRs.current.has(b.number));
      if (fresh.length) {
        fresh.forEach((b) => seenPRs.current.add(b.number));
        const newest = fresh.reduce((a, b) => (b.number > a.number ? b : a));
        setLastPR({ number: newest.number, at: Date.now() });
      }
      setStatus('ok');
      return data;
    } catch (e) {
      // Swallow — the demo must not crash on a poll failure.
      setError(e instanceof Error ? e.message : 'network error');
      setStatus('error');
      return null;
    } finally {
      inFlight.current = false;
    }
  }, [repoUrl]);

  // Poll on an interval ONLY when globally enabled and a repo is configured.
  // The first sync is deferred to a timer tick (not called synchronously in the
  // effect body) so it doesn't trigger a cascading render on mount.
  useEffect(() => {
    if (!GITHUB_ENABLED || !repoUrl) return;
    const kickoff = setTimeout(() => void sync(), 0);
    const timer = setInterval(() => void sync(), intervalMs);
    return () => {
      clearTimeout(kickoff);
      clearInterval(timer);
    };
  }, [repoUrl, intervalMs, sync]);

  return {
    enabled: GITHUB_ENABLED,
    repoUrl,
    openPRCount,
    lastPR,
    stations,
    status,
    error,
    sync,
  };
}
