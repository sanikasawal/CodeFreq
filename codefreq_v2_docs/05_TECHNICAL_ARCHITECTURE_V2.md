# CodeFreq V2 Technical Architecture

## Simple architecture

```text
GitHub / pasted diff
        ↓
Repo Analyzer
        ↓
Station State
        ↓
Broadcast Script Generator
        ↓
Voice Layer
        ↓
Radio UI + Code Highlight
        ↓
Call-In Agent + Tools
```

## Core concepts

### Repo

A GitHub repository.

### Station

A branch inside a repo.

Each station has:

- Branch name
- Frequency label
- Recent commits
- Open PRs
- Risk level
- Human voice drops
- AI generated broadcasts
- Role mode: Default, Optimist, Skeptic, Senior-Junior, Coach

### Broadcast

A generated radio segment.

Types:

- Morning Recap
- Breaking PR News
- Merge Traffic
- Security Weather
- Patch Desk
- Senior-Junior Onboarding
- Nadia’s Corner
- Human Developer Drop

### Call-In Session

A live voice conversation with repo context.

It should support interruption.

## Data model

### Station

```ts
type Station = {
  id: string;
  repoId: string;
  branchName: string;
  frequency: string;
  displayName: string;
  riskLevel: "low" | "medium" | "high";
  currentMode: "default" | "optimist" | "skeptic" | "senior_junior" | "coach";
  lastBroadcastAt?: string;
};
```

### BroadcastItem

```ts
type BroadcastItem = {
  id: string;
  stationId: string;
  type: "ai_broadcast" | "human_drop" | "call_in" | "patch";
  title: string;
  transcript: string;
  audioUrl?: string;
  createdBy: "ai" | "human";
  createdAt: string;
  relatedFiles?: CodeReference[];
};
```

### CodeReference

```ts
type CodeReference = {
  filePath: string;
  startLine?: number;
  endLine?: number;
  reason: string;
  riskLevel?: "low" | "medium" | "high";
};
```

### RepoAnalysis

```ts
type RepoAnalysis = {
  stationId: string;
  repoSummary: string;
  topStory: string;
  riskLevel: "low" | "medium" | "high";
  recentChanges: string[];
  riskyFiles: CodeReference[];
  suggestedPatch?: string;
  reviewPriority: string[];
  managerSummary: string;
};
```

## Frontend

Recommended stack:

- Next.js
- React
- Tailwind
- Monaco Editor or Shiki for code display
- Browser MediaRecorder for voice drops
- WebSocket for call-in agent

## Backend

Recommended stack:

- Next.js API routes or Express/FastAPI
- GitHub API or pasted diff parser
- LLM for repo analysis and script generation
- ElevenLabs for voice
- Optional database: Supabase or simple JSON store for hackathon

## Voice layer

### Main live agent

Use a real-time voice pipeline for Call-In mode.

The pipeline:

```text
User speech
   ↓
Realtime transcription
   ↓
LLM with repo context and tools
   ↓
Streaming TTS
   ↓
Audio back to user
```

### Interrupt behavior

When user starts talking:

1. Lower or pause current broadcast audio.
2. Capture speech.
3. Stop current TTS if needed.
4. Answer the user.
5. Resume station mode.

### Tool calls for the agent

The call-in agent should be able to call these tools:

```ts
getStationState(stationId)
getRecentChanges(stationId)
getRiskyFiles(stationId)
getSuggestedPatch(stationId)
explainFile(filePath)
createPatch(filePath, issue)
publishHumanDrop(stationId, audio, transcript)
generateSeniorJuniorSegment(stationId)
generateCoachSegment(stationId)
```

## API endpoints

### POST /api/analyze

Input:

```json
{
  "repoUrl": "...",
  "branch": "dev",
  "diff": "..."
}
```

Output:

```json
{
  "station": {},
  "analysis": {}
}
```

### POST /api/broadcast

Creates a station broadcast.

Input:

```json
{
  "stationId": "dev-1023",
  "mode": "skeptic"
}
```

Output:

```json
{
  "script": [],
  "audioUrl": "...",
  "highlights": []
}
```

### POST /api/voice-drop

Stores a human voice message.

Input:

- stationId
- audio file

Output:

```json
{
  "transcript": "...",
  "summary": "...",
  "broadcastItem": {}
}
```

### WS /api/call-in

Live call-in session.

Supports:

- audio input
- partial transcript
- agent response
- TTS chunks
- interruption events
- tool calls

## Hackathon simplifications

To ship in one day:

- Use pasted diff first.
- Use one demo repo.
- Store station state in memory or local JSON.
- Pre-generate station jingle if needed.
- Use push-to-talk instead of always-listening interruption if latency gets risky.
- Use real voice for call-in only. Broadcasts can be generated on button click.
- Human voice drops can be stored locally in browser state.

## Most important engineering rule

Protect the live demo.

Voice latency kills the magic.

For every live voice feature, build a fallback:

- Live call-in fallback: push-to-talk text input
- Broadcast fallback: pre-generated audio
- Voice drop fallback: record locally and show transcript
- Senior-Junior fallback: generated transcript with play button
- GitHub fallback: pasted diff
