// src/lib/types.ts
// CodeFreq shared data model — the SINGLE SOURCE OF TRUTH (PLAN.md §4).
// Every track (A Brain / B Voice / C Frontend / D Analyzer) imports from here.
// Reconciles doc 05 (RepoAnalysis) by adding `onboardingSummary` (doc 06 analyzer
// prompt emits it) and `releaseConfidence` (P1).

export type RiskLevel = 'low' | 'medium' | 'high';

export type StationMode =
  | 'default'
  | 'optimist'
  | 'skeptic'
  | 'senior_junior'
  | 'coach';

export type PersonaKey =
  | 'rj_anchor'
  | 'patch_desk'
  | 'security_weather'
  | 'merge_traffic'
  | 'senior'
  | 'junior'
  | 'optimist'
  | 'skeptic'
  | 'nadia';

export type CodeReference = {
  filePath: string;
  startLine?: number | null;
  endLine?: number | null;
  reason: string;
  riskLevel?: RiskLevel;
};

export type Station = {
  id: string; // e.g. 'dev-1023'
  repoId: string;
  branchName: string; // 'dev'
  frequency: string; // '102.3'
  displayName: string; // 'Dev 102.3'
  riskLevel: RiskLevel;
  currentMode: StationMode;
  lastBroadcastAt?: string;
};

export type BroadcastSegment = {
  speaker: string; // matches a PersonaKey label, e.g. 'RJ Anchor'
  text: string;
  highlight?: CodeReference | null;
  audioUrl?: string; // per-segment audio (preferred)
  voiceId?: string;
};

export type BroadcastItem = {
  id: string;
  stationId: string;
  type: 'ai_broadcast' | 'human_drop' | 'call_in' | 'patch';
  title: string;
  transcript: string;
  segments?: BroadcastSegment[];
  audioUrl?: string; // single combined clip (drops/fallback)
  createdBy: 'ai' | 'human';
  createdAt: string; // ISO
  relatedFiles?: CodeReference[];
  /** ValenceAI-detected emotion of a human voice drop (PLAN integrations §2). */
  emotion?: { main: string; confidence: number; all?: Record<string, number> };
};

export type RepoAnalysis = {
  stationId: string;
  repoSummary: string;
  topStory: string;
  riskLevel: RiskLevel;
  recentChanges: string[];
  riskyFiles: CodeReference[];
  suggestedPatch?: string | null; // unified diff string
  reviewPriority: string[];
  managerSummary: string;
  onboardingSummary: string; // added (doc 06 emits it; doc 05 omitted it)
  releaseConfidence?: { score: number; label: string }; // P1
};

export type SeniorJuniorResult = {
  turns: {
    speaker: 'Senior Developer' | 'Junior Developer';
    text: string;
    audioUrl?: string;
  }[];
  reviewChecklist: string[];
};

export type VoiceDropSummary = {
  cleanTranscript: string;
  stationBulletin: string;
  actionItems: string[];
  mentionedFiles: string[];
  riskFlags: string[];
};

export type NadiaResult = {
  coachSegment: string;
  teamAction: string;
  managerUpdate: string;
};
