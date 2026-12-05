export type RemoteStatus = "Remote" | "Hybrid" | "On-site";

export interface TargetJob {
  id: string;
  company: string;
  role: string;
  team: string;
  location: string;
  remoteStatus: RemoteStatus;
  hiringManager: string;
  matchScore: number;
  resumeVariant: string;
  keySignals: string[];
  productObservation: string;
  proofAngle: string;
  technicalDepth: string;
  referralContext?: string;
}

export type TemplateKind = "template" | "example";

export interface CoverLetterTemplate {
  id: string;
  name: string;
  kind: TemplateKind;
  description: string;
  structure: string[];
  tags: string[];
  outcomeBadge?: string;
  wordTarget: string;
  useCount: number;
  updatedAt: string;
  body: string;
}

export type StyleProfileId =
  | "crisp-operator"
  | "warm-craftsman"
  | "technical-memo";

export type StyleIntensity = "subtle" | "balanced" | "strict";

export interface StyleProfilePreset {
  id: StyleProfileId;
  name: string;
  shortLabel: string;
  tagline: string;
  toneLabel: string;
  directnessBase: number;
  targetSentenceLength: number;
  cadenceLabel: string;
  signaturePatterns: string[];
  avoidedCliches: string[];
}

export type SampleSourceType =
  | "Cover Letter"
  | "Essay"
  | "Email"
  | "Technical Note";

export interface WritingSample {
  id: string;
  title: string;
  sourceType: SampleSourceType;
  active: boolean;
  addedAt: string;
  excerpt: string;
  fullText: string;
  avgSentenceWords: number;
  directnessScore: number;
  wordCount: number;
  detectedPatterns: string[];
}

export interface EmphasisOption {
  id: string;
  label: string;
  hint: string;
}

export type DraftStatus = "Polishing" | "Ready" | "Sent";

export interface SavedDraft {
  id: string;
  title: string;
  jobId: string;
  company: string;
  role: string;
  templateId: string;
  templateName: string;
  styleProfileId: StyleProfileId;
  intensity: StyleIntensity;
  content: string;
  voiceMatchPct: number;
  wordCount: number;
  savedAt: string;
  status: DraftStatus;
}

export interface VoiceAnalysis {
  voiceMatchPct: number;
  toneDirectness: number;
  toneLabel: string;
  corpusAvgSentenceWords: number;
  draftAvgSentenceWords: number;
  cadenceLabel: string;
  activeSampleCount: number;
  totalSampleCount: number;
  corpusWordCount: number;
  signaturePatterns: string[];
  detectedCliches: string[];
  wordCount: number;
  sentenceCount: number;
  readTimeLabel: string;
}
