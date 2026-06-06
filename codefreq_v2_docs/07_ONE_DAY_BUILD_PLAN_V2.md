# CodeFreq V2 One-Day Hackathon Build Plan

## Build priority

The product must feel like radio first.

Do not spend the day building a perfect code analysis tool.

Spend the day building a magical live demo where repo updates become broadcasts.

## Team roles

### Person 1: Frontend / Demo Experience

Build:

- Radio dial UI
- Station page
- Go Live button
- Mode toggles
- Code highlight panel
- Voice drop recording UI
- Demo polish

### Person 2: Backend / Repo Analysis

Build:

- Pasted diff input
- Demo repo loader
- Repo analyzer prompt
- Station state
- Broadcast generation endpoint
- Patch generation

### Person 3: Voice / Agent Layer

Build:

- Audio playback
- ElevenLabs voice generation
- Call-In voice loop
- Senior-Junior audio generation
- Fallbacks for latency

If only two people, combine backend and voice.

## Timeline

### Hour 1: Lock demo story

- Choose demo repo/diff.
- Add one obvious realistic bug.
- Define stations: main, dev, checkout, hotfix.
- Write exact final demo script.

### Hours 2-3: Build static radio shell

- Radio dial
- Station page
- Now Playing panel
- Code viewer
- Broadcast transcript panel
- Optimist/Skeptic toggle

### Hours 3-4: Repo analysis

- Pasted diff parser
- LLM analyzer endpoint
- JSON analysis result
- Highlight risky file
- Generate patch diff

### Hours 4-5: Voice generation

- Generate broadcast audio
- Generate Skeptic audio
- Generate Senior-Junior audio
- Add audio player
- Add station sound effect or jingle

### Hours 5-6: Call-In agent

- Push-to-talk recording
- Transcribe question
- Answer using station context
- Generate voice response
- Show answer transcript

### Hours 6-7: Human broadcast drops

- Record voice drop
- Save local audio
- Transcribe or manually summarize
- Add to station feed
- Generate station bulletin

### Hours 7-8: Senior-Junior mode

- Generate two-agent script
- Play as multi-voice dialogue
- Show review checklist

### Hours 8-9: Polish and fallbacks

- Pre-generate critical audio
- Add loading states
- Add fallback text mode
- Prepare backup demo
- Rehearse 5 times

## Demo-critical path

These must work:

1. Radio dial loads.
2. Go Live plays audio.
3. Code highlight appears.
4. Skeptic mode changes tone.
5. Senior-Junior mode plays.
6. Call-In answers one judge question.
7. Patch appears.
8. Human voice drop posts to station.

## Cut if running out of time

Cut in this order:

1. GitHub webhook
2. Real branch fetching
3. Phone call-in
4. Real multi-user broadcast channel
5. Fancy voice remixing
6. Persistent database

Do not cut:

- Radio concept
- Live voice
- Code highlight
- Call-In
- Senior-Junior mode

## Fallback ladder

### Best version

Live repo analysis + live voice agent + real voice drop.

### Safe version

Preloaded demo diff + live voice agent + local voice drop.

### Emergency version

Pre-generated broadcast audio + typed call-in + patch display.

## Demo rehearsal checklist

Before presenting:

- Audio volume tested
- Mic permission tested
- All environment variables loaded
- Demo diff preloaded
- Backup transcript ready
- Backup audio files ready
- Browser refreshed
- Network fallback ready
- Final pitch memorized

## Final pitch

> CodeFreq is the first FM radio station for software teams. Every branch is a station, every PR is breaking news, and every teammate can tune in, call in, or drop an update without digging through GitHub and Slack.
