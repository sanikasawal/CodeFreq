# CodeFreq — Project Guide for Claude Code

**CodeFreq** ("Code Freak FM") turns a GitHub repo into a **live FM radio network**.
Repo = network, branch = station (e.g. `dev` → "Dev 102.3"), commit = update, PR = breaking
news, risky change = alert. An AI "RJ" broadcasts what changed / what's risky; users can voice
**call in and interrupt**; humans record voice **drops**; there's a **Senior+Junior** onboarding
duo, an **Optimist/Skeptic** tone toggle, and a **Nadia's Corner** team-coach segment.

Full spec lives in [codefreq_v2_docs/](codefreq_v2_docs/). Master build plan: [PLAN.md](PLAN.md).
Research notes: [codefreq_v2_docs/research/](codefreq_v2_docs/research/).

## Locked stack
- **Brain:** Claude Agent SDK (TypeScript, `@anthropic-ai/claude-agent-sdk`) running on the user's
  **Claude MAX subscription** (NOT a metered `ANTHROPIC_API_KEY`). Model: `claude-opus-4-8`.
  Used for repo/diff analysis (strict JSON), broadcast scripts, Senior-Junior dialogue,
  Optimist/Skeptic rewrites, Nadia coaching, voice-drop summaries, and patch generation.
- **Voice:** ElevenLabs — **Conversational AI Agents** for the interruptible live call-in **and**
  **ElevenLabs TTS** for broadcast audio (multi-voice → personas).
- **App:** Next.js (App Router) + React + Tailwind. Hackathon mode: in-memory / JSON state, single
  demo repo, pasted-diff input acceptable. **No auth, no database.**

## NON-NEGOTIABLE INVARIANTS / GUARDRAILS
These come straight from the spec and must hold in every feature, prompt, and persona.

### Product positioning — CodeFreq is NOT
- ❌ a generic code chatbot
- ❌ just text-to-speech for PR summaries
- ❌ another Slack clone (voice drops live inside the relevant **branch station**, not a chat river)
- ❌ a generic workplace coach (the coach is a special segment, never the main host)

### Every agent / voice
- **Never sound like a generic chatbot** — even technical answers feel like calling into Code Freak FM.
- **Not cringe.** Fun, but tasteful.
- Call-in: **don't overuse radio jokes**; stay useful. If unsure, **say what you know and what needs
  checking** — never bluff.

### Per-persona rules
- **Optimist:** never pretend risky code is safe; **don't hide real problems** (frame risk constructively).
- **Skeptic:** **never invent bugs**; ground every claim in code evidence; **don't be mean**.
- **Senior Dev:** **not condescending**; explain concepts, not just lines.
- **Junior Dev:** naive but **not dumb**; realistic beginner questions; short turns.
- **Nadia / Coach:** **don't dominate the station**; speak only when there's a people/process layer;
  **no generic motivation, no therapy language**; short; not code-only advice.

### Optimist ↔ Skeptic toggle
- **Same facts, different lens** — never change the facts, only the tone.
- Skeptic must surface ≥1 concrete concern; Optimist must still mention risk.

### Repo analyzer / grounding
- **Never invent files or line numbers.** If a line number isn't available, return `null`.
- Prefer **one clear top story** over many weak observations; always explain *why* it matters.
- **Never silently truncate** input — surface options (chunk/summarize) instead.

### Engineering & build discipline
- **#1 rule: protect the live demo. Voice latency kills the magic.** Every live-voice feature MUST
  have a fallback: call-in → push-to-talk text; broadcast → pre-generated audio; voice drop → record
  locally + transcript; senior-junior → generated transcript + play button; GitHub → pasted diff.
- **Don't build a perfect code-analysis tool** — build the magical radio feeling first.
- **Never cut:** the radio concept, live voice, code highlight, Call-In, Senior-Junior mode.

## Working style for this repo
- **Ultracode is on:** use the Workflow tool + multiple agents for substantive tasks.
- The `UserPromptSubmit` hook auto-suggests **Vercel AI SDK / Auth.js / sign-in-with-vercel / nextjs**
  skills by lexical match — **mostly noise.** We use the **Anthropic Claude Agent SDK (not the Vercel
  AI SDK)** and need **no auth**. Don't run those skills just because the hook says "You must."
- **Verify live docs** for ElevenLabs and the Claude Agent SDK before writing code — training data on
  both is stale.
