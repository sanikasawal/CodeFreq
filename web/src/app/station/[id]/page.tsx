// src/app/station/[id]/page.tsx
// Screen 2 — the STATION "On Air" page. Server component (Next.js 16 async params).
// Fetches { station, analysis } from the in-process store via GET /api/station/[id];
// on any miss it falls back to the client-safe demo data so the page ALWAYS renders.
// Then it hands off to the <StationOnAir> client island.

import type { Metadata } from "next";
import type { RepoAnalysis, Station } from "@/lib/types";
import { DEMO_STATIONS, DEMO_ANALYSIS, DEMO_STATION_ID } from "@/lib/demoData";
import { demoStationById, demoAnalysisFor } from "@/lib/demoScript";
import { StationOnAir } from "@/components/station/StationOnAir";

export const dynamic = "force-dynamic";

type StationApiResponse = {
  station: Station;
  analysis: RepoAnalysis | null;
};

/** Resolve a station from the demo set, defaulting to the demo station. */
function demoStation(id: string): Station {
  return (
    DEMO_STATIONS.find((s) => s.id === id) ??
    DEMO_STATIONS.find((s) => s.id === DEMO_STATION_ID) ??
    DEMO_STATIONS[0]
  );
}

/**
 * Fetch the station detail from our own API route. We import the route's GET
 * directly to avoid needing an absolute origin in a server component; on any
 * error we fall back to demo data (demo-protection prime directive).
 */
async function loadStation(
  id: string,
): Promise<{ station: Station; analysis: RepoAnalysis }> {
  // Demo repo stations (moliment_dem) are scripted and not in the store — resolve
  // them directly so the server render shows the correct branch + report. The
  // <StationOnAir> client island then drives the rest off the demo script.
  const demo = demoStationById(id);
  if (demo) return { station: demo, analysis: demoAnalysisFor(id) };

  try {
    const { GET } = await import("@/app/api/station/[id]/route");
    const res = await GET(new Request(`http://internal/api/station/${id}`), {
      params: Promise.resolve({ id }),
    });
    if (res.ok) {
      const data = (await res.json()) as StationApiResponse;
      return {
        station: data.station ?? demoStation(id),
        analysis: data.analysis ?? { ...DEMO_ANALYSIS, stationId: id },
      };
    }
  } catch {
    /* fall through to demo data */
  }
  return {
    station: demoStation(id),
    analysis: { ...DEMO_ANALYSIS, stationId: id },
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const station = demoStationById(id) ?? demoStation(id);
  return {
    title: `${station.displayName} — On Air · CodeFreq`,
    description: station.displayName,
  };
}

export default async function StationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { station, analysis } = await loadStation(id);

  return <StationOnAir station={station} analysis={analysis} />;
}
