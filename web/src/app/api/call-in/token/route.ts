// src/app/api/call-in/token/route.ts
// OWNED BY TRACK CALL-IN. Companion to /signed-url, for the WebRTC transport.
//
// GET -> mint a short-lived WebRTC *conversation token* for the ElevenLabs
// Conversational Agent so the browser opens a private realtime session over WebRTC
// (robust, native duplex audio + barge-in) WITHOUT ever seeing the API key. The key
// (ELEVENLABS_API_KEY) and agent id (ELEVENLABS_AGENT_ID) stay server-only.
//
// Endpoint verified against installed @elevenlabs/elevenlabs-js
// (conversations.getWebrtcToken): GET /v1/convai/conversation/token?agent_id=...
// with `xi-api-key`, response { token }.
//
// Response: { token } on success, else { error } non-200. The CallIn client treats
// any failure as "fall back to the signed-url websocket, then the text box" — the
// demo never breaks if the realtime path is unavailable.

export const dynamic = 'force-dynamic';

const TOKEN_ENDPOINT = 'https://api.elevenlabs.io/v1/convai/conversation/token';

export async function GET() {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const agentId = process.env.ELEVENLABS_AGENT_ID;

  if (!apiKey || !agentId) {
    return Response.json(
      { error: 'call-in not configured (ELEVENLABS_API_KEY / ELEVENLABS_AGENT_ID)' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const res = await fetch(
      `${TOKEN_ENDPOINT}?agent_id=${encodeURIComponent(agentId)}`,
      { method: 'GET', headers: { 'xi-api-key': apiKey }, cache: 'no-store' },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn(
        `[CodeFreq][call-in] token upstream ${res.status}: ${detail.slice(0, 200)}`,
      );
      return Response.json(
        { error: `token upstream ${res.status}` },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const data = (await res.json()) as { token?: string };
    if (!data.token) {
      return Response.json(
        { error: 'token missing from upstream response' },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    return Response.json(
      { token: data.token },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.warn(
      '[CodeFreq][call-in] token fetch failed.',
      err instanceof Error ? err.message : err,
    );
    return Response.json(
      { error: 'token fetch failed' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
