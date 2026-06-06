// src/lib/demoScript.ts
// THE SCRIPTED DEMO (PLAN.md §1 demo-protection, taken to its logical end).
//
// "Start with demo credentials" in the GitHub modal flips on DEMO MODE: the entire
// app then runs off this hand-authored script for the demo repo
// (github.com/sanikasawal/moliment_dem) — NO live GitHub, NO live Claude, NO live
// ElevenLabs. Every station, report, broadcast (all tones), Senior·Junior walkthrough,
// Nadia segment, and call-in answer is pre-written here, so a presenter can drive a
// flawless demo offline / in any browser (Brave WebRTC quirks included).
//
// Audio: each spoken line points at a deterministic /audio/demo/*.mp3 produced by
// `npm run demogen` (scripts/demogen.ts uses the SAME path formula below). If a clip
// is missing, BroadcastPlayer falls back to text-timed playback — so the demo works
// even with zero audio. With audio, the real persona voices play.
//
// CLIENT-SAFE: imports only types. isDemoMode()/setDemoMode() gate the clientApi seam.

import type {
  Station,
  RepoAnalysis,
  BroadcastSegment,
  SeniorJuniorResult,
  NadiaResult,
  StationMode,
  CodeReference,
} from "./types";

export const DEMO_GH_REPO_URL = "github.com/sanikasawal/moliment_dem";
export const DEMO_GH_REPO_ID = "sanikasawal/moliment_dem";

const AUDIO = "/audio/demo";

// ---------------------------------------------------------------------------
// Demo-mode flag (localStorage). Client-only; SSR-safe (returns false on server).
// ---------------------------------------------------------------------------
const DEMO_KEY = "cf.demo";

export function isDemoMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DEMO_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDemoMode(on: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (on) window.localStorage.setItem(DEMO_KEY, "1");
    else window.localStorage.removeItem(DEMO_KEY);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Stations (the moliment_dem branches = stations)
// ---------------------------------------------------------------------------
export const STATION_MAIN = "gh-sanikasawal-moliment-dem-main";
export const STATION_CHECKOUT = "gh-sanikasawal-moliment-dem-checkout";
export const STATION_HOTFIX = "gh-sanikasawal-moliment-dem-hotfix-payment-null";

export const DEMO_GH_STATIONS: Station[] = [
  {
    id: STATION_MAIN,
    repoId: DEMO_GH_REPO_ID,
    branchName: "main",
    frequency: "104.5",
    displayName: "Main 104.5",
    riskLevel: "high",
    currentMode: "default",
  },
  {
    id: STATION_CHECKOUT,
    repoId: DEMO_GH_REPO_ID,
    branchName: "checkout",
    frequency: "102.3",
    displayName: "Checkout 102.3",
    riskLevel: "medium",
    currentMode: "default",
  },
  {
    id: STATION_HOTFIX,
    repoId: DEMO_GH_REPO_ID,
    branchName: "hotfix-payment-null",
    frequency: "99.1",
    displayName: "Hotfix 99.1",
    riskLevel: "high",
    currentMode: "default",
  },
];

export const DEMO_GH_OPEN_PRS = 2;

// ---------------------------------------------------------------------------
// Highlights / risky files (grounded in the real moliment_dem surface area:
// lib/stripe.ts, lib/db.ts, lib/logger.ts, app/api/health.ts).
// ---------------------------------------------------------------------------
const HL_STRIPE: CodeReference = {
  filePath: "lib/stripe.ts",
  startLine: 42,
  reason:
    "New subscriptions.retrieve runs before the user is null-checked — a missing customer throws on the live billing path",
  riskLevel: "high",
};
const HL_DB: CodeReference = {
  filePath: "lib/db.ts",
  startLine: 18,
  reason: "findUnique can return null, but callers read .subscriptionId directly",
  riskLevel: "medium",
};
const HL_LOGGER: CodeReference = {
  filePath: "lib/logger.ts",
  startLine: 27,
  reason: "Logs the full Stripe payload — may leak customer PII into logs",
  riskLevel: "medium",
};

const PATCH_STRIPE = `  const user = await db.user.findUnique({ where: { id: userId } });

- const sub = await stripe.subscriptions.retrieve(user.subscriptionId);
+ if (!user?.subscriptionId) {
+   return Response.json({ error: "No active subscription" }, { status: 404 });
+ }
+ const sub = await stripe.subscriptions.retrieve(user.subscriptionId);`;

// ---------------------------------------------------------------------------
// Reports (one per station)
// ---------------------------------------------------------------------------
export const DEMO_GH_ANALYSES: Record<string, RepoAnalysis> = {
  [STATION_MAIN]: {
    stationId: STATION_MAIN,
    repoSummary:
      "moliment_dem is a TypeScript payments service. Main just took a big swing at the Stripe integration — lib/stripe.ts grew +28/−0 and it sits right on the money path.",
    topStory: "lib/stripe.ts saw the most movement on main — +28/−0, right on the billing path.",
    riskLevel: "high",
    recentChanges: [
      "lib/stripe.ts (+28/−0)",
      "lib/db.ts (+27/−0)",
      "lib/logger.ts (+9/−0)",
      "app/api/health.ts (+4/−0)",
    ],
    riskyFiles: [HL_STRIPE, HL_DB, HL_LOGGER],
    suggestedPatch: PATCH_STRIPE,
    reviewPriority: [
      "Guard the user lookup in lib/stripe.ts before retrieve",
      "Confirm every lib/db.ts caller handles a null row",
      "Scrub PII out of lib/logger.ts before it ships",
    ],
    managerSummary:
      "Main carries one high-risk change on the billing path. The fix is a small null-guard — worth a quick pair review before release.",
    onboardingSummary:
      "New here? Main is the payments service. Start in lib/stripe.ts — that's where the money moves.",
    releaseConfidence: { score: 62, label: "Hold for a guard" },
  },
  [STATION_CHECKOUT]: {
    stationId: STATION_CHECKOUT,
    repoSummary:
      "The checkout branch reworks the cart-to-pay handoff: app/api/checkout.ts now creates the Stripe session inline and trusts the client total.",
    topStory: "checkout reshapes the pay handoff — app/api/checkout.ts builds the Stripe session inline.",
    riskLevel: "medium",
    recentChanges: [
      "app/api/checkout.ts (+34/−6)",
      "lib/cart.ts (+12/−2)",
      "components/PayButton.tsx (+8/−1)",
    ],
    riskyFiles: [
      {
        filePath: "app/api/checkout.ts",
        startLine: 51,
        reason: "Order total comes from the request body — trusting the client lets a caller underpay",
        riskLevel: "high",
      },
      {
        filePath: "lib/cart.ts",
        startLine: 9,
        reason: "Cart total recomputed in two places; they can drift",
        riskLevel: "medium",
      },
    ],
    suggestedPatch: `- const amount = body.total;
+ const amount = await computeCartTotal(body.cartId); // never trust the client total`,
    reviewPriority: [
      "Recompute the order total server-side in app/api/checkout.ts",
      "Unify the cart total in lib/cart.ts",
    ],
    managerSummary:
      "Checkout is medium risk: the new flow trusts the client-sent total. Recompute server-side before merge.",
    onboardingSummary:
      "Checkout owns the cart→pay handoff. The golden rule: the server, not the client, decides the amount.",
    releaseConfidence: { score: 71, label: "Close, recompute total" },
  },
  [STATION_HOTFIX]: {
    stationId: STATION_HOTFIX,
    repoSummary:
      "hotfix-payment-null patches a production crash: a null payment intent slipped past lib/stripe.ts and 500'd checkout for some users.",
    topStory: "hotfix-payment-null stops the prod crash — a null payment intent was reaching Stripe.",
    riskLevel: "high",
    recentChanges: ["lib/stripe.ts (+11/−3)", "app/api/webhook.ts (+6/−0)"],
    riskyFiles: [
      {
        filePath: "lib/stripe.ts",
        startLine: 58,
        reason: "Webhook handler dereferences event.data.object.payment_intent without a null check",
        riskLevel: "high",
      },
      {
        filePath: "app/api/webhook.ts",
        startLine: 14,
        reason: "No signature verification on the incoming Stripe webhook",
        riskLevel: "high",
      },
    ],
    suggestedPatch: `- const pi = event.data.object.payment_intent;
+ const pi = event.data.object?.payment_intent;
+ if (!pi) return Response.json({ received: true }); // ignore intents we can't resolve`,
    reviewPriority: [
      "Null-guard payment_intent in lib/stripe.ts",
      "Verify the Stripe webhook signature in app/api/webhook.ts",
    ],
    managerSummary:
      "Hotfix is high risk but urgent — it stops a live 500. Ship the null-guard; follow up on webhook signature verification.",
    onboardingSummary:
      "This branch is a live firefight: a null payment intent crashed checkout. The guard is one line; the webhook-signature gap is the real follow-up.",
    releaseConfidence: { score: 80, label: "Ship the guard now" },
  },
};

// ---------------------------------------------------------------------------
// Broadcast scripts (per station, per tone). Audio assigned deterministically.
// ---------------------------------------------------------------------------
type RawSeg = { speaker: string; text: string; highlight?: CodeReference | null };

function withAudio(
  stationId: string,
  mode: StationMode,
  segs: RawSeg[],
): BroadcastSegment[] {
  return segs.map((s, i) => ({
    speaker: s.speaker,
    text: s.text,
    highlight: s.highlight ?? null,
    audioUrl: `${AUDIO}/${stationId}__golive__${mode}__${i}.mp3`,
  }));
}

const MAIN_DEFAULT: RawSeg[] = [
  { speaker: "RJ Anchor", text: "Good evening, you're locked into Code Freak FM, Main one-oh-four-point-five — the sound of the moliment_dem payments service." },
  { speaker: "RJ Anchor", text: "Tonight's top story: lib/stripe.ts saw the most movement on main, plus twenty-eight lines, zero deletions — and it's sitting right on the billing path.", highlight: HL_STRIPE },
  { speaker: "RJ Anchor", text: "Here's the catch: a new subscriptions-retrieve call runs before we null-check the user. Miss a customer, and that line throws on live billing.", highlight: HL_STRIPE },
  { speaker: "Patch Desk", text: "Patch Desk has a fix queued — a quick null-guard that returns a clean 404 instead of crashing the pay flow.", highlight: HL_STRIPE },
  { speaker: "RJ Anchor", text: "So: scoped change, one sharp edge, an easy guard. Tune the dial for the Optimist or Skeptic take, or call in and ask me anything." },
];
const MAIN_OPTIMIST: RawSeg[] = [
  { speaker: "Optimist", text: "Love this one — the Stripe work on main is clean, focused, and zero deletions means nothing got ripped out underneath it.", highlight: HL_STRIPE },
  { speaker: "Optimist", text: "There's one thing to confirm before we celebrate: the user lookup needs a null-guard so a missing customer can't throw.", highlight: HL_STRIPE },
  { speaker: "Optimist", text: "Add that guard and this is a confident ship. Strong direction on the billing path." },
];
const MAIN_SKEPTIC: RawSeg[] = [
  { speaker: "Skeptic", text: "I wouldn't merge this yet. lib/stripe.ts calls subscriptions-retrieve on user.subscriptionId before we've proven the user exists.", highlight: HL_STRIPE },
  { speaker: "Skeptic", text: "And lib/logger.ts is now logging the full Stripe payload — that's customer PII sitting in our logs.", highlight: HL_LOGGER },
  { speaker: "Skeptic", text: "Same facts as the Optimist, sharper lens: guard the lookup, scrub the logs, then we talk release." },
];
const MAIN_CALLIN_ANSWERS: { q: string; a: string; highlight?: CodeReference | null }[] = [
  { q: "What's the riskiest change on this branch?", a: "Easy call — lib/stripe.ts, line forty-two. The new subscriptions-retrieve fires before we null-check the user, so a missing customer throws right on the live billing path.", highlight: HL_STRIPE },
  { q: "Is it safe to merge right now?", a: "Not quite. The logic's clean, but that unguarded user lookup can 500 checkout. Land the null-guard first, then it's a green light.", highlight: HL_STRIPE },
  { q: "What's the fix you'd suggest?", a: "Before the retrieve, check user-question-mark-dot-subscriptionId. If it's missing, return a 404 'no active subscription' instead of calling Stripe. One small guard.", highlight: HL_STRIPE },
  { q: "Why does lib/logger.ts matter here?", a: "Because it's now logging the entire Stripe payload — that's customer PII in your logs. Scrub it down to an id and a status before this ships.", highlight: HL_LOGGER },
];

const CHECKOUT_DEFAULT: RawSeg[] = [
  { speaker: "RJ Anchor", text: "You're on Checkout one-oh-two-point-three, where the cart meets the card on moliment_dem." },
  { speaker: "RJ Anchor", text: "Headline: app/api/checkout.ts now builds the Stripe session inline — but the order total is coming straight from the request body.", highlight: DEMO_GH_ANALYSES[STATION_CHECKOUT].riskyFiles[0] },
  { speaker: "RJ Anchor", text: "Trust the client total and a sharp caller can underpay. The cart total's also computed in two spots, so they can drift." },
  { speaker: "Patch Desk", text: "Patch Desk says recompute the amount server-side from the cart id — never trust the number the browser sends." },
];
const CHECKOUT_OPTIMIST: RawSeg[] = [
  { speaker: "Optimist", text: "The new checkout flow reads really well — fewer hops from cart to pay, and the PayButton is cleaner.", highlight: DEMO_GH_ANALYSES[STATION_CHECKOUT].riskyFiles[0] },
  { speaker: "Optimist", text: "One guardrail to add: compute the total on the server. Do that and this is a smooth upgrade." },
  { speaker: "Optimist", text: "Good momentum on the pay path — just lock the amount down server-side." },
];
const CHECKOUT_SKEPTIC: RawSeg[] = [
  { speaker: "Skeptic", text: "Red flag: app/api/checkout.ts trusts body-dot-total for the charge amount. That's the client deciding what to pay.", highlight: DEMO_GH_ANALYSES[STATION_CHECKOUT].riskyFiles[0] },
  { speaker: "Skeptic", text: "And the cart total lives in two places now — lib/cart.ts and the route — so they will drift eventually." },
  { speaker: "Skeptic", text: "Recompute server-side, single source of truth, then I'm comfortable." },
];
const CHECKOUT_CALLIN_ANSWERS: { q: string; a: string; highlight?: CodeReference | null }[] = [
  { q: "What's the biggest risk on checkout?", a: "The charge amount comes from the request body in app/api/checkout.ts. Trusting the client total means someone can underpay. Recompute it server-side.", highlight: DEMO_GH_ANALYSES[STATION_CHECKOUT].riskyFiles[0] },
  { q: "Is the cart logic solid?", a: "Mostly — but the total's computed in two places now, lib/cart.ts and the route. Unify it so they can't drift." },
  { q: "How do I make this mergeable?", a: "One change: derive the amount from the cart id on the server, not from body-dot-total. After that, checkout's in good shape." },
];

const HOTFIX_DEFAULT: RawSeg[] = [
  { speaker: "RJ Anchor", text: "Breaking on Hotfix ninety-nine-point-one — this is the payment-null firefight on moliment_dem." },
  { speaker: "RJ Anchor", text: "A null payment intent was sliding into lib/stripe.ts and five-hundred-ing checkout for real users. This branch stops the bleeding.", highlight: DEMO_GH_ANALYSES[STATION_HOTFIX].riskyFiles[0] },
  { speaker: "RJ Anchor", text: "The guard is one line — optional-chain the payment intent and bail politely when it's missing. But there's a bigger gap: the webhook isn't verifying its Stripe signature." },
  { speaker: "Patch Desk", text: "Patch Desk: ship the null-guard now to stop the crash, then open a follow-up to verify the webhook signature in app/api/webhook.ts." },
];
const HOTFIX_OPTIMIST: RawSeg[] = [
  { speaker: "Optimist", text: "This is exactly the right hotfix — small, surgical, and it stops a live 500 today.", highlight: DEMO_GH_ANALYSES[STATION_HOTFIX].riskyFiles[0] },
  { speaker: "Optimist", text: "Ship the guard now. Just remember the webhook-signature check as the follow-up so this doesn't bite later." },
  { speaker: "Optimist", text: "Fast, focused, and it gets users checking out again. Nice work." },
];
const HOTFIX_SKEPTIC: RawSeg[] = [
  { speaker: "Skeptic", text: "The null-guard is correct, but don't close the ticket. app/api/webhook.ts still accepts unsigned Stripe webhooks.", highlight: DEMO_GH_ANALYSES[STATION_HOTFIX].riskyFiles[1] },
  { speaker: "Skeptic", text: "Without signature verification, anyone who finds the URL can post fake events. That's the real risk here." },
  { speaker: "Skeptic", text: "Same urgency, sharper lens: ship the guard, then verify the signature before you sleep on it." },
];
const HOTFIX_CALLIN_ANSWERS: { q: string; a: string; highlight?: CodeReference | null }[] = [
  { q: "What broke in production?", a: "A null payment intent reached lib/stripe.ts line fifty-eight and threw, which five-hundred-ed checkout for some users. This branch null-guards it.", highlight: DEMO_GH_ANALYSES[STATION_HOTFIX].riskyFiles[0] },
  { q: "Is the hotfix enough?", a: "It stops the crash, yes. But app/api/webhook.ts still doesn't verify the Stripe signature — that's the follow-up you can't skip.", highlight: DEMO_GH_ANALYSES[STATION_HOTFIX].riskyFiles[1] },
  { q: "Can I ship this now?", a: "Ship the guard now — it's a live fire. Just open the webhook-signature ticket in the same breath so it doesn't get forgotten." },
];

export const DEMO_GH_BROADCASTS: Record<
  string,
  Partial<Record<StationMode, BroadcastSegment[]>>
> = {
  [STATION_MAIN]: {
    default: withAudio(STATION_MAIN, "default", MAIN_DEFAULT),
    optimist: withAudio(STATION_MAIN, "optimist", MAIN_OPTIMIST),
    skeptic: withAudio(STATION_MAIN, "skeptic", MAIN_SKEPTIC),
  },
  [STATION_CHECKOUT]: {
    default: withAudio(STATION_CHECKOUT, "default", CHECKOUT_DEFAULT),
    optimist: withAudio(STATION_CHECKOUT, "optimist", CHECKOUT_OPTIMIST),
    skeptic: withAudio(STATION_CHECKOUT, "skeptic", CHECKOUT_SKEPTIC),
  },
  [STATION_HOTFIX]: {
    default: withAudio(STATION_HOTFIX, "default", HOTFIX_DEFAULT),
    optimist: withAudio(STATION_HOTFIX, "optimist", HOTFIX_OPTIMIST),
    skeptic: withAudio(STATION_HOTFIX, "skeptic", HOTFIX_SKEPTIC),
  },
};

// ---------------------------------------------------------------------------
// Senior · Junior walkthroughs (per station)
// ---------------------------------------------------------------------------
function sjAudio(stationId: string, turns: SeniorJuniorResult["turns"]): SeniorJuniorResult["turns"] {
  return turns.map((t, i) => ({ ...t, audioUrl: `${AUDIO}/${stationId}__sj__${i}.mp3` }));
}

export const DEMO_GH_SENIOR_JUNIOR: Record<string, SeniorJuniorResult> = {
  [STATION_MAIN]: {
    turns: sjAudio(STATION_MAIN, [
      { speaker: "Senior Developer", text: "Open lib/stripe.ts. What happens if db.user.findUnique returns null right before the retrieve call?" },
      { speaker: "Junior Developer", text: "Oh — we'd read subscriptionId off null and then call Stripe with undefined. That throws." },
      { speaker: "Senior Developer", text: "Exactly. Treat every database read as possibly-empty. Guard it, return a 404, and Stripe never sees a bad id." },
      { speaker: "Junior Developer", text: "Got it — null-check first, then retrieve. I'll add a test for the missing-user path too." },
    ]),
    reviewChecklist: [
      "Null-guard the user before subscriptions.retrieve in lib/stripe.ts",
      "Return 404 when the subscription is missing",
      "Add a test for the missing-user path",
      "Scrub PII from lib/logger.ts",
    ],
  },
  [STATION_CHECKOUT]: {
    turns: sjAudio(STATION_CHECKOUT, [
      { speaker: "Senior Developer", text: "In app/api/checkout.ts, where does the charge amount come from?" },
      { speaker: "Junior Developer", text: "From body.total… oh. That's whatever the browser sends. The client could change it." },
      { speaker: "Senior Developer", text: "Right. Money is never the client's decision. Recompute the total from the cart id on the server." },
      { speaker: "Junior Developer", text: "Makes sense — I'll call computeCartTotal and ignore body.total entirely." },
    ]),
    reviewChecklist: [
      "Recompute the order total server-side",
      "Unify cart total in lib/cart.ts",
      "Add a test that a tampered total is rejected",
    ],
  },
  [STATION_HOTFIX]: {
    turns: sjAudio(STATION_HOTFIX, [
      { speaker: "Senior Developer", text: "The crash is in the webhook handler. What's unsafe about event.data.object.payment_intent?" },
      { speaker: "Junior Developer", text: "If payment_intent is null, dereferencing it throws — and that's the 500 users saw." },
      { speaker: "Senior Developer", text: "Yes. Optional-chain it and return early. And while you're there — are we verifying the webhook signature?" },
      { speaker: "Junior Developer", text: "…we're not. I'll add signature verification as the follow-up so we don't trust unsigned events." },
    ]),
    reviewChecklist: [
      "Optional-chain payment_intent and return early when null",
      "Verify the Stripe webhook signature in app/api/webhook.ts",
      "Add a regression test for the null-intent event",
    ],
  },
};

// ---------------------------------------------------------------------------
// Nadia's Corner (per station) — short people/process beat, never code-only.
// ---------------------------------------------------------------------------
function nadiaEntry(
  stationId: string,
  n: NadiaResult,
): NadiaResult & { audioUrl: string } {
  return { ...n, audioUrl: `${AUDIO}/${stationId}__nadia__0.mp3` };
}

export const DEMO_GH_NADIA: Record<string, NadiaResult & { audioUrl?: string }> = {
  [STATION_MAIN]: nadiaEntry(STATION_MAIN, {
    coachSegment:
      "Two reviewers are circling lib/stripe.ts at once. A two-minute sync now beats a merge race later.",
    teamAction: "Pair on the null-guard, land it together, and split the logger PII cleanup.",
    managerUpdate:
      "Main has one high-risk billing line; a guard is scoped and a quick pairing will get it out cleanly.",
  }),
  [STATION_CHECKOUT]: nadiaEntry(STATION_CHECKOUT, {
    coachSegment:
      "The total-recompute touches both cart and checkout owners. Get them in the same thread before the rework drifts.",
    teamAction: "Agree on one source of truth for the cart total, then divide the edits.",
    managerUpdate:
      "Checkout is medium risk; alignment on the server-side total is the unblocker.",
  }),
  [STATION_HOTFIX]: nadiaEntry(STATION_HOTFIX, {
    coachSegment:
      "It's a live incident — keep it calm and visible. One person ships the guard, one opens the webhook follow-up.",
    teamAction: "Ship the guard now, file the signature-verification ticket immediately so it isn't lost in the rush.",
    managerUpdate:
      "Hotfix stops a production 500; the guard ships today, webhook signature is the tracked follow-up.",
  }),
};

// ---------------------------------------------------------------------------
// Call-in scripts (suggested questions + scripted, voiced answers)
// ---------------------------------------------------------------------------
export type DemoCallTurn = {
  q: string;
  a: string;
  highlight?: CodeReference | null;
  audioUrl: string;
};

function callAudio(
  stationId: string,
  answers: { q: string; a: string; highlight?: CodeReference | null }[],
): DemoCallTurn[] {
  return answers.map((x, i) => ({
    q: x.q,
    a: x.a,
    highlight: x.highlight ?? null,
    audioUrl: `${AUDIO}/${stationId}__callin__${i}.mp3`,
  }));
}

export const DEMO_GH_CALLIN: Record<string, DemoCallTurn[]> = {
  [STATION_MAIN]: callAudio(STATION_MAIN, MAIN_CALLIN_ANSWERS),
  [STATION_CHECKOUT]: callAudio(STATION_CHECKOUT, CHECKOUT_CALLIN_ANSWERS),
  [STATION_HOTFIX]: callAudio(STATION_HOTFIX, HOTFIX_CALLIN_ANSWERS),
};

// ---------------------------------------------------------------------------
// Lookups used by the clientApi seam + the station page.
// ---------------------------------------------------------------------------
export function demoStationById(id: string): Station | undefined {
  return DEMO_GH_STATIONS.find((s) => s.id === id);
}

export function demoAnalysisFor(id: string): RepoAnalysis {
  return DEMO_GH_ANALYSES[id] ?? DEMO_GH_ANALYSES[STATION_MAIN];
}

export function demoBroadcastFor(id: string, mode: StationMode): BroadcastSegment[] {
  const byMode = DEMO_GH_BROADCASTS[id] ?? DEMO_GH_BROADCASTS[STATION_MAIN];
  return byMode[mode] ?? byMode.default ?? [];
}

export function demoSeniorJuniorFor(id: string): SeniorJuniorResult {
  return DEMO_GH_SENIOR_JUNIOR[id] ?? DEMO_GH_SENIOR_JUNIOR[STATION_MAIN];
}

export function demoNadiaFor(id: string): NadiaResult & { audioUrl?: string } {
  return DEMO_GH_NADIA[id] ?? DEMO_GH_NADIA[STATION_MAIN];
}

export function demoCallInFor(id: string): DemoCallTurn[] {
  return DEMO_GH_CALLIN[id] ?? DEMO_GH_CALLIN[STATION_MAIN];
}
