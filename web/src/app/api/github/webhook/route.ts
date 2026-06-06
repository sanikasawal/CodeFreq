// src/app/api/github/webhook/route.ts
// OWNED BY TRACK: GitHub real-time. research/08_integrations.md §1.5 (SECONDARY).
//
// TRUE real-time path: PR opened/synchronized or push -> on-air. Needs a public
// endpoint (smee.io for local dev, or a deploy). Strictly secondary to the polling
// route (/api/github/sync), which is the demo-safe default and needs no public URL.
//
// Security: verifies GitHub's X-Hub-Signature-256 HMAC over the RAW body using
// GITHUB_WEBHOOK_SECRET (constant-time compare). runtime='nodejs' + force-dynamic
// because we need node crypto + the un-parsed raw body.
//
// Same UNCHANGED analyzer path as the polling route. Never throws to the caller —
// GitHub needs a fast response and retries on errors / non-2xx.

import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import {
  fetchPRDiff,
  fetchBranchDiff,
  findStationForBranch,
  hasGitHubToken,
} from '@/lib/github';
import { parseUnifiedDiff } from '@/lib/diff';
import { analyzeRepo } from '@/lib/analyzer';
import { store } from '@/lib/store';
import { seedStore } from '@/lib/seed';
import type { BroadcastItem } from '@/lib/types';

export const runtime = 'nodejs'; // raw body + node crypto need the node runtime
export const dynamic = 'force-dynamic';

const ZERO_SHA = '0000000000000000000000000000000000000000';

/** Constant-time HMAC-SHA256 verify of the raw body against X-Hub-Signature-256. */
function verifySignature(rawBody: string, sigHeader: string): boolean {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret || !sigHeader) return false;
  const expected = `sha256=${createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex')}`;
  // timingSafeEqual throws on length mismatch — guard first.
  if (expected.length !== sigHeader.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected), Buffer.from(sigHeader));
  } catch {
    return false;
  }
}

type WebhookRepo = { owner: { login: string }; name: string };
type PullRequestPayload = {
  action?: string;
  pull_request?: { number: number; title: string; head: { ref: string } };
  repository?: WebhookRepo;
};
type PushPayload = {
  ref?: string;
  before?: string;
  after?: string;
  repository?: WebhookRepo;
};

export async function POST(req: Request) {
  // 1) Raw body FIRST (signature is computed over the exact bytes GitHub sent).
  const rawBody = await req.text();
  const sig = req.headers.get('x-hub-signature-256') ?? '';
  const event = req.headers.get('x-github-event') ?? '';
  const delivery = req.headers.get('x-github-delivery') ?? '';

  if (!verifySignature(rawBody, sig)) {
    return Response.json(
      { error: 'invalid signature' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let payload: PullRequestPayload & PushPayload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return Response.json(
      { error: 'bad JSON' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // Without a token we can't fetch diffs — ack so GitHub stops retrying.
  if (!hasGitHubToken()) {
    return Response.json(
      { ok: true, note: 'GITHUB_TOKEN not configured; event ignored' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  seedStore();

  // 2) Process. Wrapped so processing errors never become a non-200 GitHub retries.
  try {
    if (
      event === 'pull_request' &&
      payload.pull_request &&
      payload.repository &&
      (payload.action === 'opened' || payload.action === 'synchronize')
    ) {
      const pr = payload.pull_request;
      const repo = payload.repository;
      const stationId = findStationForBranch(pr.head.ref);
      if (stationId) {
        const diff = await fetchPRDiff(repo.owner.login, repo.name, pr.number);
        if (diff && diff.trim()) {
          const parsed = parseUnifiedDiff(diff);
          const analysis = await analyzeRepo({
            stationId,
            branch: pr.head.ref,
            parsed,
          });
          const at = new Date().toISOString();
          store.diffs.set(stationId, diff);
          store.analyses.set(stationId, {
            analysis,
            parsed,
            diffHash: `pr-${pr.number}`,
            at,
          });
          const st = store.stations.get(stationId);
          if (st) {
            store.stations.set(stationId, {
              ...st,
              riskLevel: analysis.riskLevel,
              lastBroadcastAt: at,
            });
          }
          const item: BroadcastItem = {
            id: randomUUID(),
            stationId,
            type: 'ai_broadcast',
            title: `BREAKING: PR #${pr.number} — ${pr.title}`,
            transcript: analysis.topStory,
            createdBy: 'ai',
            createdAt: at,
            relatedFiles: analysis.riskyFiles,
          };
          store.broadcasts.set(stationId, [
            item,
            ...(store.broadcasts.get(stationId) ?? []),
          ]);
        }
      }
    } else if (event === 'push' && payload.ref && payload.repository) {
      const branchName = payload.ref.replace(/^refs\/heads\//, '');
      const { before, after } = payload;
      const repo = payload.repository;
      const stationId = findStationForBranch(branchName);
      if (stationId && before && after && before !== ZERO_SHA) {
        const diff = await fetchBranchDiff(
          repo.owner.login,
          repo.name,
          before,
          after,
        );
        if (diff && diff.trim()) {
          const parsed = parseUnifiedDiff(diff);
          const analysis = await analyzeRepo({
            stationId,
            branch: branchName,
            parsed,
          });
          const st = store.stations.get(stationId);
          const at = new Date().toISOString();
          store.diffs.set(stationId, diff);
          store.analyses.set(stationId, {
            analysis,
            parsed,
            diffHash: after.slice(0, 8),
            at,
          });
          if (st) {
            store.stations.set(stationId, {
              ...st,
              riskLevel: analysis.riskLevel,
              lastBroadcastAt: at,
            });
          }
        }
      }
    }
  } catch (e) {
    // Never throw — log + 200 so GitHub doesn't hammer retries (analysis is
    // best-effort here; the polling route + fixtures remain the safety net).
    console.error(`[github/webhook] processing error (delivery ${delivery}):`, e);
  }

  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
