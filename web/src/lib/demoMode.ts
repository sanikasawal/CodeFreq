// src/lib/demoMode.ts
// The fallback ladder / demo-mode design (PLAN.md §11). Demo-protection is the
// prime directive: "voice latency kills the magic." A single demoMode switch plus
// per-feature flags. Build the static/canned path first; layer live voice on top.

export type DemoLevel = 'best' | 'safe' | 'emergency';
// best:      live LLM analysis + live agent call-in + live voice drop
// safe:      canned diff + live agent call-in + local voice drop   (DEFAULT for demo)
// emergency: pre-generated /public audio + typed call-in + static patch

export type DemoConfig = {
  level: DemoLevel;
  /** false => serve /public/audio manifest instead of live TTS. */
  liveBroadcast: boolean;
  /** false => push-to-talk TEXT via sendUserMessage() / /api/call-in/text. */
  liveCallIn: boolean;
  /** false => record locally + canned transcript. */
  liveVoiceDrop: boolean;
  /** false => use fixtures/expectedAnalysis.json (riskiest live dep; default off). */
  liveAnalysis: boolean;
};

export const demoConfig: DemoConfig = {
  level: (process.env.NEXT_PUBLIC_DEMO_LEVEL as DemoLevel) ?? 'safe',
  liveBroadcast: false, // false => serve /public/audio manifest
  liveCallIn: true, // false => push-to-talk TEXT via sendUserMessage()/api/call-in/text
  liveVoiceDrop: true, // false => record locally + canned transcript
  liveAnalysis: false, // false => use fixtures/expectedAnalysis.json (riskiest live dep; default off)
};

/**
 * Resolve the effective DemoConfig given an optional URL override.
 * `?demo=emergency` forces all-static (panic button). `?demo=best`/`?demo=safe`
 * set the level; per-feature flags follow the level defaults below.
 */
export function resolveDemoConfig(urlLevel?: string | null): DemoConfig {
  const level: DemoLevel =
    urlLevel === 'best' || urlLevel === 'safe' || urlLevel === 'emergency'
      ? urlLevel
      : demoConfig.level;

  switch (level) {
    case 'best':
      return {
        level,
        liveBroadcast: true,
        liveCallIn: true,
        liveVoiceDrop: true,
        liveAnalysis: true,
      };
    case 'emergency':
      return {
        level,
        liveBroadcast: false,
        liveCallIn: false,
        liveVoiceDrop: false,
        liveAnalysis: false,
      };
    case 'safe':
    default:
      return { ...demoConfig, level };
  }
}
