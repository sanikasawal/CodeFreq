# CodeFreq Feature Spec

## Feature map

### P0 for hackathon

These are required for the demo.

1. Branch stations
2. Go Live broadcast
3. PR / diff analysis
4. Synchronized code highlight
5. Interruptible voice call-in
6. Optimist / Skeptic role toggle
7. Senior-Junior onboarding conversation
8. Human voice drop recording
9. Patch recommendation

### P1 after demo works

These improve polish.

1. Station jingle
2. Sound effects
3. Human drop transcription
4. Broadcast history
5. Manager Minute / Nadia’s Corner
6. Review priority ranking
7. Release confidence score

### P2 if time allows

These are stretch features.

1. GitHub webhook for real-time commits and PRs
2. Phone call-in number
3. GitHub comment posting
4. Real Slack replacement feed
5. Multiple repos
6. Team member voice identities

## Feature: Branch Stations

### User story

As a developer, I want every branch to feel like a station so I can tune into the exact part of the repo I care about.

### UI

A radio dial with station cards.

Example:

```text
MAIN 101.1
Stable branch
2 merges today
Low risk

DEV 102.3
Active branch
3 PRs open
Medium risk

CHECKOUT 103.7
Feature branch
1 risky file
High risk
```

### Acceptance criteria

- User can select a station.
- Selected station changes the branch context.
- Broadcast uses that branch context.
- Station page shows current branch, recent changes, and risk level.

## Feature: Go Live Broadcast

### User story

As a user, I want to press Go Live and immediately hear a useful repo update.

### Behavior

The broadcast should include:

- Station intro
- Branch recap
- Top story
- Risk alert
- Review recommendation
- Next action

### Example output

> You are tuned into Code Freak FM, live from Dev 102.3. Since the last check-in, three commits landed and one PR opened. Top story: checkout flow is changing. Patch Desk is watching `app/api/checkout.ts` because the new code reads `subscriptionId` before confirming the user exists.

### Acceptance criteria

- Broadcast starts within a few seconds.
- Text appears on screen while audio plays.
- Important file and line are highlighted.
- User can stop or interrupt.

## Feature: Interruptible Call-In Agent

### User story

As a user, I want to ask questions out loud while listening to a station.

### Behavior

The user clicks Call In or starts speaking.

The station pauses or ducks audio.

The agent listens, answers, and returns to the broadcast.

### Example questions

- What changed since yesterday?
- What is the riskiest file?
- Explain this like I am new.
- What should I review first?
- Who should review this?
- What would you patch?

### Acceptance criteria

- User can ask a voice question.
- Agent answers using branch or PR context.
- Agent can be interrupted again.
- Answer does not sound like a generic chatbot. It stays in station style.

## Feature: Human Broadcast Drops

### User story

As a developer, I want to record a short update and post it to the branch station so teammates can hear it in context.

### Behavior

User records audio.

User chooses station.

CodeFreq posts the voice drop.

CodeFreq optionally generates a polished station bulletin.

### Example

Human recording:

> I pushed the auth refactor. Please check session timeout and redirect behavior.

Station bulletin:

> Developer drop from Vishal: auth refactor is ready for review. Focus on session timeout and redirect behavior.

### Why this is not Slack

Slack is a river of messages.

CodeFreq is organized by branch and code context.

A voice drop belongs to the exact station it affects.

### Acceptance criteria

- User can record a message.
- Message appears in the station feed.
- Audio can be played back.
- Transcription or summary appears next to it.

## Feature: Senior-Junior Mode

### User story

As a new developer, I want to understand the repo without knowing what questions to ask.

### Behavior

Two agents talk to each other:

- Senior Developer explains.
- Junior Developer asks naive questions.

The conversation should teach the user:

- What this branch does
- What files matter
- How data flows
- What is risky
- What to review first

### Example

Senior: This branch changes the checkout flow.

Junior: What is checkout flow?

Senior: It is the path from user selection to subscription creation.

Junior: Why is it risky?

Senior: Because it touches payments and assumes a user exists before reading the subscription ID.

### Acceptance criteria

- User can start the mode from any station.
- Conversation uses real repo context.
- Junior asks useful beginner questions.
- User can interrupt and ask their own question.

## Feature: Optimist and Skeptic Roles

### User story

As a user, I want to hear the same repo update through different lenses.

### Optimist mode

Focus:

- Progress
- What shipped
- Why the team is close
- Positive momentum
- Clear next steps

Example:

> The checkout branch is making solid progress. The structure is cleaner and most of the new flow is in place. One small guard would make this much safer to merge.

### Skeptic mode

Focus:

- Bugs
- Missing tests
- Risky assumptions
- Ownership gaps
- Things that could break production

Example:

> Checkout is not merge-ready yet. The PR reads `subscriptionId` from a user object without proving that the user exists. That is a production crash waiting for the right edge case.

### Acceptance criteria

- User can switch between Optimist and Skeptic.
- The facts stay the same.
- The tone changes.
- Skeptic mode should surface at least one concrete concern.
- Optimist mode should still mention risks, but with constructive framing.

## Feature: Nadia’s Corner / Team Coach

### User story

As a manager or teammate, I want help turning technical updates into better team behavior and communication.

### Behavior

Nadia is not the main station host.

Nadia appears when the issue becomes human, not only technical.

Trigger examples:

- Risky PR needs a reviewer.
- Junior developer needs onboarding.
- A bug was introduced and the team needs a blameless explanation.
- Manager needs a standup summary.
- There is disagreement between Optimist and Skeptic readings.

### Example segment

> Nadia’s Corner: This is a good moment for a senior backend reviewer to pair with the author for ten minutes. The message to the team should be simple: checkout is close, but payment-adjacent changes need one extra safety check before merge.

### Acceptance criteria

- Nadia segment is optional.
- It gives team/process advice, not code advice only.
- It should feel like coaching, not generic motivational talk.
- It should be short.
