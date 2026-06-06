// src/app/api/stations/route.ts
// OWNED BY TRACK D. PLAN.md §5: GET /api/stations -> Station[].
// Seeds the store from fixtures if empty (static floor), then returns stations.
// Optional ?repo=owner/repo filter returns ONLY that connected GitHub repo's
// branch-stations (the GitHub-first dial uses this after connecting), excluding
// the seeded demo stations.

import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import type { Station } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  seedStore();
  const repo = new URL(req.url).searchParams.get('repo');
  let stations: Station[] = [...store.stations.values()];
  if (repo) stations = stations.filter((s) => s.repoId === repo);
  return Response.json(stations, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
