// src/lib/demoData.ts
// Hardcoded demo source (PLAN.md §11 "pasted/hardcoded diff in demoData.ts").
// Bridges the committed fixtures into typed, importable data so the static floor,
// the store seed (Track D), and pregen (Track B) all share ONE source of truth.
//
// Foundation owns this bridge. Track D may extend the seeding logic, but keep
// DEMO_DIFF / DEMO_STATIONS / DEMO_ANALYSIS as the canonical exports.

import type { RepoAnalysis, Station } from './types';
import stationsJson from '../../fixtures/stations.json';
import expectedAnalysis from '../../fixtures/expectedAnalysis.json';

/** The 4 seed stations (PLAN.md §10.3). Mirrors fixtures/stations.json. */
export const DEMO_STATIONS: Station[] = stationsJson as Station[];

/**
 * The hardcoded RepoAnalysis fallback for the dev/checkout bug (PLAN.md §10.3).
 * Mirrors fixtures/expectedAnalysis.json. riskyFiles[0] = app/api/checkout.ts L47.
 * Returned by analyzeRepo when liveAnalysis is off or the live SDK call fails.
 */
export const DEMO_ANALYSIS: RepoAnalysis = expectedAnalysis as RepoAnalysis;

/** The station the demo analysis belongs to (Dev 102.3). */
export const DEMO_STATION_ID = 'dev-1023';

/**
 * The canonical demo diff (checkout.ts null-deref bug). Tuned so the added
 * `stripe.subscriptions.retrieve(user.subscriptionId)` line is NEW-FILE line 47
 * (verified with parse-diff). Mirrors fixtures/checkout.diff.
 */
export const DEMO_DIFF = `diff --git a/app/api/checkout.ts b/app/api/checkout.ts
index 1a2b3c4..5d6e7f8 100644
--- a/app/api/checkout.ts
+++ b/app/api/checkout.ts
@@ -40,9 +40,12 @@ export async function POST(req: Request) {
   const session = await getSession(req);
   const body = await req.json();
   const userId = body.userId as string;
   const planId = body.planId as string;

+  const user = await db.user.findUnique({ where: { id: userId } });
+
+  const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
   return Response.json({ ok: true, subscription });
 }
`;

/**
 * The suggested null-guard patch (doc 04 / PLAN.md §10.3), rendered as a Shiki diff.
 * Mirrors fixtures/suggestedPatch.txt.
 */
export const DEMO_SUGGESTED_PATCH = `  const user = await db.user.findUnique({ where: { id: userId } });

- const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
+ if (!user?.subscriptionId) {
+   return Response.json({ error: "Subscription not found" }, { status: 404 });
+ }
+ const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
`;
