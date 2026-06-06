# CodeFreq V2 Product Blueprint

## Product name

CodeFreq

## Spoken name

Code Freak FM

## Tagline

Tune into your codebase.

## Simple explanation

CodeFreq turns a GitHub repo into an FM radio network.

- The repo is the radio network.
- Each branch is a station.
- Every commit is an update.
- Every pull request is breaking news.
- Every risky change is an alert.
- Every human can call in or drop a broadcast.
- The AI host keeps the team updated without forcing them to scroll through GitHub, Slack, CI, and Jira.

The user does not “ask a chatbot about code.”

The user tunes into the repo and hears what is happening.

## Product thesis

Software teams already have too much written noise: Slack threads, PR comments, CI logs, commit messages, incident channels, and standup updates. The information exists, but the team still has to read, interpret, and prioritize it.

CodeFreq turns that noise into a live audio layer. It gives a team the feeling of a real-time radio station for the repo: updates, recaps, warnings, onboarding explanations, and live call-ins.

The product wins because it feels playful in the demo, but the real value is serious:

- Faster PR understanding
- Faster onboarding
- Better awareness across branches
- Less repeated explanation from senior engineers
- Better risk detection before merge
- Better async communication than another Slack message

## What CodeFreq is not

CodeFreq is not a generic code chatbot.

CodeFreq is not just text-to-speech for PR summaries.

CodeFreq is not another Slack clone.

CodeFreq is an ambient engineering broadcast layer.

Slack is where teams send messages.

GitHub is where code changes happen.

CodeFreq is where the repo explains itself.

## Core product pillars

### 1. Stations

Each branch is a radio station.

Examples:

- `main` becomes Main 101.1
- `dev` becomes Dev 102.3
- `feature/checkout` becomes Checkout 103.7
- `hotfix/payment-null` becomes Hotfix 911.0

The user can switch stations like a radio dial.

Each station has its own broadcast history, voice tone, branch health, open PRs, recent commits, and team messages.

### 2. Live Broadcast

The station can go live at any time.

The AI RJ gives a spoken recap of what changed, what matters, what is risky, and what the team should look at next.

Example:

> You are tuned into Code Freak FM, live from the dev branch. Since yesterday, three commits landed, one PR opened, and checkout is seeing heavy traffic. Top story: a subscription update may crash when a missing user reaches the billing flow.

### 3. Interruptible Call-In Agent

A user can interrupt the broadcast and ask a question by voice.

Examples:

- “What changed since yesterday?”
- “What should I review first?”
- “Explain this branch like I’m new.”
- “Is anything risky before we merge?”
- “What did Vishal change?”
- “How would you fix this bug?”

The agent answers in the station voice, using repo context.

The key is that it should feel like calling into a radio show, not opening a chatbot.

### 4. Team Broadcast Drops

A human can record a short voice update and post it to a station.

Example:

> Hey team, I pushed the auth refactor. The main thing to review is the session timeout logic. I’m not fully sure about the redirect behavior.

CodeFreq can then do three things:

1. Post the original voice drop into the station.
2. Transcribe it.
3. Convert it into a cleaner station bulletin.

Example bulletin:

> Developer drop from Vishal: auth refactor is ready for review. Main review area is session timeout and redirect behavior.

This is different from Slack because the update lives inside the relevant code station, not inside a generic chat channel.

### 5. Senior-Junior Mode

This is the onboarding feature.

A new developer may not know what to ask. So CodeFreq creates a conversation between two AI roles:

- Senior Developer: explains the repo clearly.
- Junior Developer: asks the naive questions a real newcomer would ask.

The user listens and learns passively.

Example:

Senior: The checkout branch is mostly about subscription handling.

Junior: Wait, what does subscription handling mean here?

Senior: Good question. This app uses Stripe, so the code has to connect our internal user to a Stripe subscription ID.

Junior: What is the risky part?

Senior: The risky part is assuming the user always exists before reading `subscriptionId`.

This is stronger than a normal onboarding document because the beginner does not need to know what questions to ask.

### 6. Optimist and Skeptic Roles

The user can choose the tone of the station.

Optimist mode highlights progress, wins, and shipping momentum.

Skeptic mode hunts for risk, missing tests, unclear ownership, and fragile code.

Same repo. Same facts. Different lens.

Optimist example:

> Good news from the dev branch. The checkout flow is moving forward, the structure is cleaner, and the team is close to a shippable path.

Skeptic example:

> Caution from the dev branch. Checkout is moving, but the current PR touches payment flow without a clear null guard or a test for missing users.

This is valuable because teams need both energy and criticism.

### 7. Nadia / Coach Layer

The coach should not be the main RJ all the time.

The coach should appear as a special segment called Team Coach, Manager Minute, or Nadia’s Corner.

The radio station focuses on the code.

The coach focuses on the people around the code.

Examples:

- Who should review this?
- How should a junior developer approach this PR?
- What should the manager say in standup?
- How do we avoid blame while discussing a risky bug?
- What is the clearest way to communicate this change to non-engineers?

This keeps the product from becoming a generic workplace coach while still using the Nadia idea.

## Main user experience

### Morning flow

User opens CodeFreq.

They see a radio dial of repo branches.

They click `dev 102.3`.

The station plays:

> Good morning. You are tuned into Code Freak FM. Here is what happened while you were away.

Then CodeFreq gives:

- Yesterday’s commits
- Open PRs
- Risky files
- Test status
- Human voice drops
- Suggested review order

### Live PR flow

A new PR opens.

CodeFreq plays a breaking news alert.

> Breaking update from Feature 103.7. A new PR just landed in checkout. Patch Desk has detected one possible crash path.

The UI highlights the file and line.

The user can ask:

> What should I look at first?

The agent answers live.

### New developer flow

A new engineer joins.

They choose a branch and click Senior-Junior Mode.

Two agents talk through the repo.

The junior asks the questions the real user would not know to ask.

The user can interrupt whenever they want.

### Team broadcast flow

A developer records a 20-second update.

They choose the branch station.

The update becomes a broadcast drop.

CodeFreq transcribes, summarizes, and makes it playable inside that station.

## Hackathon “holy shit” sequence

1. Show radio dial: each branch is a station.
2. Click `dev 102.3`.
3. Station jingle plays.
4. AI RJ gives live repo update.
5. Breaking PR alert happens.
6. UI highlights risky code.
7. Click Skeptic mode and replay the same update with sharper risk language.
8. Click Senior-Junior mode and two agents explain the repo to a newcomer.
9. Judge uses Call-In and asks a repo question by voice.
10. CodeFreq answers live and shows a suggested patch.
11. Record a human voice drop and publish it into the station.

The product should feel like the repo is alive.

## One-line pitch

CodeFreq turns every branch in your repo into a live FM station, where AI hosts, human voice drops, and interruptible agents explain what changed, what matters, and what to fix next.
