# CodeFreq V2 Hackathon Demo Script

## Demo goal

Make judges feel that the repo has become alive.

The demo should show four things:

1. Passive radio updates
2. Live interruptible conversation
3. Team broadcast drops
4. Senior-Junior onboarding

## Setup

Use a demo repo with one branch called `dev` and one PR that includes a realistic bug.

Bug example:

```ts
const user = await db.user.findUnique({ where: { id: userId } });
const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
```

The bug is that `user` can be null before reading `subscriptionId`.

## 3-minute demo

### 0:00 - Opening line

Say:

> CodeFreq turns your repo into an FM radio network. Every branch is a station, every PR is breaking news, and anyone on the team can tune in or call in.

### 0:15 - Show radio dial

Screen shows:

```text
MAIN 101.1
DEV 102.3
CHECKOUT 103.7
HOTFIX 911.0
```

Say:

> This is our repo. Each branch has its own station.

Click `DEV 102.3`.

### 0:30 - Go Live

Click `Go Live`.

Audio:

> You are tuned into Code Freak FM, live from Dev 102.3. Since the last check-in, three commits landed and one pull request opened. Top story: checkout is moving forward, but Patch Desk is watching one risky line in the billing flow.

UI highlights:

```text
app/api/checkout.ts
Line 47
Risk: user can be null
```

### 0:55 - Skeptic mode

Click `Skeptic`.

Audio:

> Skeptic desk here. I would not merge this yet. This PR assumes a user exists before reading `subscriptionId`. That is exactly the kind of edge case that becomes a production crash.

Say:

> Same facts, different lens. Optimist helps with momentum. Skeptic helps before merge.

### 1:20 - Senior-Junior Mode

Click `Senior-Junior`.

Audio:

Senior:

> This branch updates checkout, which connects our user record to Stripe subscription data.

Junior:

> Wait, why is that risky?

Senior:

> Because payment code has to handle missing users, expired sessions, and failed Stripe lookups. Right now this branch handles the happy path, but not the missing-user case.

Junior:

> So what should I review first?

Senior:

> Start with `app/api/checkout.ts`, especially the line that reads `user.subscriptionId`.

Say:

> This is for new engineers who do not even know what questions to ask yet.

### 1:55 - Judge call-in

Say:

> Now this becomes a live call-in station. Ask the repo anything.

Judge asks:

> What should I review first?

Agent answers:

> Great question, caller. Start with `app/api/checkout.ts`. This file has the highest risk because it touches payment state and assumes the user exists. Patch Desk recommends adding a guard before reading `subscriptionId`.

UI shows patch:

```diff
const user = await db.user.findUnique({ where: { id: userId } });

- const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
+ if (!user?.subscriptionId) {
+   return Response.json({ error: "Subscription not found" }, { status: 404 });
+ }
+ const subscription = await stripe.subscriptions.retrieve(user.subscriptionId);
```

### 2:35 - Human broadcast drop

Say:

> CodeFreq is not just AI talking at you. Developers can drop updates into the station too.

Record a quick message:

> I pushed the checkout branch. Main thing to review is missing-user behavior before Stripe lookup.

CodeFreq posts:

```text
Developer Drop from Vishal
Original audio playable
Summary: Checkout branch is ready for review. Focus on missing-user behavior before Stripe lookup.
```

Station voice says:

> New developer drop from Vishal: checkout is ready for review, with focus requested on missing-user behavior before Stripe lookup.

### 2:55 - Close

Say:

> GitHub tells you what changed. Slack tells you what people said. CodeFreq tells the team what it means.

## Backup demo if voice latency fails

Use pre-generated audio for the station broadcast and Senior-Junior mode.

Keep live call-in as push-to-talk text fallback.

Say:

> For the hackathon demo, we are showing the full voice flow. If network latency hits, the same station logic falls back to transcript mode.

## Best final line

> CodeFreq is the first radio station for software teams.
