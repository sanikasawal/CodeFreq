// src/app/api/call-in/signed-url/route.ts
// OWNED BY TRACK CALL-IN. PLAN.md §8 — live interruptible call-in (signed-URL transport).
//
// GET -> mint a short-lived signed WebSocket URL for the ElevenLabs Conversational
// Agent so the browser can open a private realtime session WITHOUT ever seeing the
// API key. The key (ELEVENLABS_API_KEY) and agent id (ELEVENLABS_AGENT_ID) are
// server-only. The signed URL expires (~15 min) and is single-use per session.
//
// Response: { signedUrl } on success, or { error } with a non-200 status. The
// CallInButton treats any failure as "fall back to the text box" — the demo never
// breaks if the realtime path is unavailable.
//
// NOTE on transport: this route powers the WebSocket (signedUrl) transport. The
// SDK's SessionConfig union makes signedUrl and conversationToken mutually
// exclusive (verified in @elevenlabs/client BaseConnection.d.ts), so the button
// passes { signedUrl } only. Native barge-in still works over WebSocket via VAD;
// a separate /token route would be needed for the WebRTC variant.

export const dynamic = 'force-dynamic';

const SIGNED_URL_ENDPOINT =
  'https://api.elevenlabs.io/v1/convai/conversation/get-signed-url';

export async function GET() {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const agentId = process.env.ELEVENLABS_AGENT_ID;

  if (!apiKey || !agentId) {
    // Demo-safe: missing creds -> client falls back to the text box.
    return Response.json(
      { error: 'call-in not configured (ELEVENLABS_API_KEY / ELEVENLABS_AGENT_ID)' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const res = await fetch(
      `${SIGNED_URL_ENDPOINT}?agent_id=${encodeURIComponent(agentId)}`,
      {
        method: 'GET',
        headers: { 'xi-api-key': apiKey },
        cache: 'no-store',
      },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn(
        `[CodeFreq][call-in] signed-url upstream ${res.status}: ${detail.slice(0, 200)}`,
      );
      return Response.json(
        { error: `signed-url upstream ${res.status}` },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const data = (await res.json()) as { signed_url?: string };
    if (!data.signed_url) {
      return Response.json(
        { error: 'signed-url missing from upstream response' },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    return Response.json(
      { signedUrl: data.signed_url },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.warn(
      '[CodeFreq][call-in] signed-url fetch failed.',
      err instanceof Error ? err.message : err,
    );
    return Response.json(
      { error: 'signed-url fetch failed' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
