// src/lib/github.ts
// OWNED BY TRACK: GitHub real-time. PLAN.md §1.8 / research/08_integrations.md §1.
//
// Mental model: branches = stations, open PRs = breaking-news broadcasts.
// This module is the ONLY place that talks to GitHub. Everything it produces
// funnels into the UNCHANGED analyzer path:
//
//   unified diff string -> parseUnifiedDiff() -> analyzeRepo() -> store
//
// DEMO-SAFE: the Octokit client is constructed LAZILY and only when GITHUB_TOKEN
// is present (getOctokit throws otherwise). Callers (the /api/github/sync route)
// catch that and degrade to seeded fixtures — the demo never depends on a token.
//
// SERVER-ONLY: imports `octokit` + `@/lib/store`; never import from client code.

import { Octokit } from 'octokit';
import { store } from './store';
import type { Station } from './types';

let _octokit: Octokit | null = null;

/** Lazy Octokit. Throws if GITHUB_TOKEN is unset so callers can degrade gracefully. */
export function getOctokit(): Octokit {
  if (!_octokit) {
    if (!process.env.GITHUB_TOKEN) {
      throw new Error('GITHUB_TOKEN not set');
    }
    _octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
  }
  return _octokit;
}

/** True if a GitHub token is configured (cheap, no client construction). */
export function hasGitHubToken(): boolean {
  return Boolean(process.env.GITHUB_TOKEN);
}

/** Extract owner + repo from https://github.com/owner/repo (.git + trailing path optional). */
export function parseRepoUrl(repoUrl: string): { owner: string; repo: string } {
  const trimmed = repoUrl.trim();
  // Accept full URLs, `git@github.com:owner/repo.git`, or a bare `owner/repo`.
  const m =
    trimmed.match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?(?:\/.*)?$/i) ??
    trimmed.match(/^([^/\s]+)\/([^/\s]+?)(?:\.git)?$/);
  if (!m) throw new Error(`Cannot parse GitHub URL: ${repoUrl}`);
  return { owner: m[1], repo: m[2] };
}

// Frequencies handed out to branch-stations in listing order, cycling if needed.
const BRANCH_FREQUENCIES = ['101.1', '102.3', '103.7', '104.5', '105.9', '107.1'];

/** Deterministic station id from a branch name + frequency (slug + freq, dot stripped). */
export function stationIdFor(branchName: string, frequency: string): string {
  const slug = branchName.replace(/[^a-z0-9]/gi, '-').toLowerCase();
  return `${slug}-${frequency.replace('.', '')}`;
}

/**
 * GLOBALLY-UNIQUE station id for a GitHub branch, namespaced by repo so a synced
 * branch (e.g. a repo's `dev`) can NEVER collide with a seeded demo station
 * (`dev-1023`) or with another repo's same-named branch. Without this, a synced
 * branch whose id aliased a seeded station returned the seeded demo's cached
 * analysis (the checkout mock) instead of the real branch report.
 */
export function githubStationId(owner: string, repo: string, branch: string): string {
  const s = (x: string) =>
    x
      .replace(/[^a-z0-9]/gi, '-')
      .toLowerCase()
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  return `gh-${s(owner)}-${s(repo)}-${s(branch)}`;
}

/**
 * Upsert the repo's branches as Stations. Does NOT overwrite a station that
 * already exists (so a seeded/live-analyzed station keeps its riskLevel + mode).
 * Returns the full set of stations for this repo, existing or newly created.
 */
export async function fetchAndUpsertBranches(
  owner: string,
  repo: string,
): Promise<Station[]> {
  const octokit = getOctokit();
  // Demo-safe bound: a single page (max 100 branches) instead of paginating the
  // whole repo. Large repos (e.g. vercel/next.js has thousands of branches) would
  // otherwise make the Connect-button sync hang for tens of seconds. 100 is plenty
  // to populate the dial; the demo never needs more.
  const { data: branches } = await octokit.rest.repos.listBranches({
    owner,
    repo,
    per_page: 100,
  });

  const out: Station[] = [];
  branches.forEach((b, i) => {
    const freq = BRANCH_FREQUENCIES[i % BRANCH_FREQUENCIES.length];
    const id = githubStationId(owner, repo, b.name); // repo-namespaced (no seed collision)
    const existing = store.stations.get(id);
    if (existing) {
      out.push(existing);
      return;
    }
    const station: Station = {
      id,
      repoId: `${owner}/${repo}`,
      branchName: b.name,
      frequency: freq,
      displayName: `${b.name} ${freq}`,
      riskLevel: 'low',
      currentMode: 'default',
    };
    store.stations.set(id, station);
    out.push(station);
  });

  return out;
}

export type OpenPR = {
  number: number;
  title: string;
  headRef: string;
  baseRef: string;
  htmlUrl: string;
  createdAt: string;
  user: string;
};

/** List open PRs (metadata only). */
export async function fetchOpenPRs(
  owner: string,
  repo: string,
): Promise<OpenPR[]> {
  const { data } = await getOctokit().rest.pulls.list({
    owner,
    repo,
    state: 'open',
    per_page: 30,
  });
  return data.map((pr) => ({
    number: pr.number,
    title: pr.title,
    headRef: pr.head.ref,
    baseRef: pr.base.ref,
    htmlUrl: pr.html_url,
    createdAt: pr.created_at,
    user: pr.user?.login ?? 'unknown',
  }));
}

/**
 * Fetch a PR's unified diff as a string.
 * NOTE: with mediaType.format='diff' the response body IS a raw diff string but
 * the generated TS types still describe the JSON shape — the cast is required
 * (upstream type gap, see research/08 §1.1). Not a bug.
 */
export async function fetchPRDiff(
  owner: string,
  repo: string,
  pull_number: number,
): Promise<string> {
  const res = await getOctokit().rest.pulls.get({
    owner,
    repo,
    pull_number,
    mediaType: { format: 'diff' },
  });
  return res.data as unknown as string;
}

/**
 * Diff between two refs: 'main...feature' or 'sha1...sha2' (for push events).
 * Same diff-string cast caveat as fetchPRDiff.
 */
export async function fetchBranchDiff(
  owner: string,
  repo: string,
  base: string,
  head: string,
): Promise<string> {
  const res = await getOctokit().rest.repos.compareCommitsWithBasehead({
    owner,
    repo,
    basehead: `${base}...${head}`,
    mediaType: { format: 'diff' },
  });
  return res.data as unknown as string;
}

/** Find a seeded/upserted station by its branch name (webhook lookup). */
export function findStationForBranch(branchName: string): string | null {
  for (const [id, s] of store.stations) {
    if (s.branchName === branchName) return id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// On-demand branch analysis support (so EVERY synced branch yields a real
// report, not just open-PR branches). research/08 §1: "extend analyze to fetch
// a branch diff from GitHub before analysis."
// ---------------------------------------------------------------------------

/** A station backed by a real GitHub repo has repoId 'owner/repo' (demo = 'codefreq-demo'). */
export function isGitHubRepoId(repoId: string): boolean {
  return repoId.includes('/') && repoId !== 'codefreq-demo';
}

/** Split a station's repoId ('owner/repo') back into owner + repo. */
export function parseRepoId(repoId: string): { owner: string; repo: string } {
  const [owner, ...rest] = repoId.split('/');
  return { owner, repo: rest.join('/') };
}

const _defaultBranchCache = new Map<string, string>();
/** The repo's default branch (cached per repo). */
export async function getDefaultBranch(owner: string, repo: string): Promise<string> {
  const k = `${owner}/${repo}`;
  const cached = _defaultBranchCache.get(k);
  if (cached) return cached;
  const { data } = await getOctokit().rest.repos.get({ owner, repo });
  const def = data.default_branch || 'main';
  _defaultBranchCache.set(k, def);
  return def;
}

/** Diffs above this many chars are truncated before analysis (bounds prompt cost). */
const MAX_DIFF_CHARS = 40_000;

/**
 * A meaningful unified diff for a branch-station:
 * - feature branch (!= default): everything it changes vs the default branch.
 * - default branch (or empty/failed compare): that branch's latest commit.
 * Truncated to MAX_DIFF_CHARS so a huge branch can't blow up the analyzer prompt.
 * Returns '' if nothing is found.
 */
export async function fetchStationDiff(
  owner: string,
  repo: string,
  branch: string,
  defaultBranch: string,
): Promise<string> {
  const octokit = getOctokit();
  const cap = (d: string) => (d.length > MAX_DIFF_CHARS ? d.slice(0, MAX_DIFF_CHARS) : d);

  // PRIMARY: the branch's latest-commit diff — always bounded, real, fast, and
  // works for both the default branch and feature branches. (compareCommits vs the
  // default branch can be huge or 422 on old/divergent branches, so we don't lead
  // with it.)
  try {
    const res = await octokit.rest.repos.getCommit({
      owner,
      repo,
      ref: branch,
      mediaType: { format: 'diff' },
    });
    const diff = res.data as unknown as string;
    if (diff && diff.trim()) return cap(diff);
  } catch (e) {
    console.warn(
      `[github] getCommit ${branch} failed; trying compare.`,
      e instanceof Error ? e.message : e,
    );
  }

  // SECONDARY: full branch-vs-default diff (for branches whose latest commit was
  // empty/merge). Only for non-default branches; capped so it can't blow up the prompt.
  if (branch !== defaultBranch) {
    try {
      const res = await octokit.rest.repos.compareCommitsWithBasehead({
        owner,
        repo,
        basehead: `${defaultBranch}...${branch}`,
        mediaType: { format: 'diff' },
      });
      const diff = res.data as unknown as string;
      if (diff && diff.trim()) return cap(diff);
    } catch (e) {
      console.warn(
        `[github] compare ${defaultBranch}...${branch} failed.`,
        e instanceof Error ? e.message : e,
      );
    }
  }

  return '';
}

/**
 * Create (or return the existing) station for ONE branch of a repo, without
 * listing every branch — used by /api/analyze {repoUrl, branch} so a specific
 * branch works even on repos with >100 branches. Dedups by (repoId, branchName)
 * so it never creates a second station for an already-synced branch.
 */
export function upsertBranchStation(
  owner: string,
  repo: string,
  branch: string,
): Station {
  const repoId = `${owner}/${repo}`;
  const existing = [...store.stations.values()].find(
    (s) => s.repoId === repoId && s.branchName === branch,
  );
  if (existing) return existing;
  const freq = BRANCH_FREQUENCIES[branch.length % BRANCH_FREQUENCIES.length];
  const id = githubStationId(owner, repo, branch);
  const station: Station = {
    id,
    repoId,
    branchName: branch,
    frequency: freq,
    displayName: `${branch} ${freq}`,
    riskLevel: 'low',
    currentMode: 'default',
  };
  store.stations.set(id, station);
  return station;
}
