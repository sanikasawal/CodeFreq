// src/lib/assertAuth.ts
// Boot/route-time auth guard for the Claude MAX subscription (PLAN.md §6.1).
//
// Auth precedence (from the SDK docs): cloud creds > ANTHROPIC_AUTH_TOKEN >
// ANTHROPIC_API_KEY > apiKeyHelper > CLAUDE_CODE_OAUTH_TOKEN. So a present
// ANTHROPIC_API_KEY SILENTLY OVERRIDES the OAuth token — it MUST be unset.
//
// This is a CALLABLE function so brain routes can invoke it lazily (don't crash
// the whole app at import time during the static-floor phase). At module import
// we only log a warning if creds look wrong; the throw happens inside the routes
// that actually call the Agent SDK.

let warnedAtImport = false;

/**
 * Assert the Claude MAX subscription auth is correctly configured.
 * Throws if ANTHROPIC_API_KEY is set (it overrides the OAuth token) or if
 * CLAUDE_CODE_OAUTH_TOKEN is missing. Call this at the top of every brain route
 * (anything that calls the Claude Agent SDK).
 */
export function assertClaudeAuth(): void {
  if (process.env.ANTHROPIC_API_KEY) {
    throw new Error(
      'ANTHROPIC_API_KEY is set and silently overrides the MAX subscription token. Unset it.',
    );
  }
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    throw new Error(
      'CLAUDE_CODE_OAUTH_TOKEN missing — run `claude setup-token`.',
    );
  }
}

/**
 * Non-throwing check used at import time / boot to surface misconfiguration early
 * without crashing the static-floor demo. Returns a problem string or null.
 */
export function checkClaudeAuth(): string | null {
  if (process.env.ANTHROPIC_API_KEY) {
    return 'ANTHROPIC_API_KEY is set and will silently override the MAX subscription token. Unset it before using brain routes.';
  }
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    return 'CLAUDE_CODE_OAUTH_TOKEN missing — run `claude setup-token` before using brain routes.';
  }
  return null;
}

// Warn once at import time (does NOT throw — keeps the static floor running).
if (!warnedAtImport) {
  warnedAtImport = true;
  const problem = checkClaudeAuth();
  if (problem) {
    console.warn(`[CodeFreq][assertAuth] ${problem}`);
  }
}
