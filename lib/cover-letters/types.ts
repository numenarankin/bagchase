import type {
  ApplicationProfile,
  ApplicationPromptRecord,
  BrowserPromptResumeOption,
  BrowserPromptTargetOption,
} from "@/lib/applications/types";

export type RemoteStatus = "Remote" | "Hybrid" | "On-site";

export interface TargetJob {
  id: string;
  opportunityId?: string | null;
  discoveredJobId?: string | null;
  company: string;
  companyDomain?: string;
  role: string;
  team: string;
  location: string;
  remoteStatus: RemoteStatus;
  hiringManager: string;
  matchScore: number;
  fitScore?: number;
  conversionScore?: number;
  resumeVariant: string;
  resumeVariantId?: string | null;
  keySignals: string[];
  productObservation: string;
  proofAngle: string;
  technicalDepth: string;
  referralContext?: string;
  outreachHooks?: string[];
  connectionTier?: "direct_1st" | "inferred_2nd_bridge" | "shared_affinity" | "cold";
  connectionSummary?: string | null;
  description?: string;
  applyUrl?: string;
  stage?: string;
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
  isSystemSeed?: boolean;
  sourceFileName?: string | null;
}

export type StyleProfileId =
  | "crisp-operator"
  | "warm-craftsman"
  | "executive-brief"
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
  | "Email"
  | "Executive Bio"
  | "Memo / Note";

export interface VoiceDna {
  toneSummary?: string;
  signatureOpeners?: string[];
  signoffStyle?: string;
  sentenceRhythm?: string;
  preferredTransitions?: string[];
  vocabularyNotes?: string;
}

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
  voiceDna?: VoiceDna;
  dnaExtractedAt?: string | null;
  sourceFileName?: string | null;
}

export interface LearnedVoiceRule {
  id: string;
  summary: string;
  sentiment: "positive" | "negative";
  sourceLabel: string;
  origin: string;
  evidenceCount: number;
  active: boolean;
}

export interface EmphasisOption {
  id: string;
  label: string;
  hint: string;
}

export type DraftStatus = "Polishing" | "Ready" | "Sent";

export interface GroundingMeta {
  exaHooksUsed?: string[];
  sampleIdsUsed?: string[];
  voiceRuleIdsUsed?: string[];
  connectionTier?: string;
  resumeVariantName?: string;
  modelId?: string;
}

export interface CoverLetterVersion {
  id: string;
  coverLetterId: string;
  versionNumber: number;
  sourceKind: "ai_generated" | "manual" | "cliche_scrub" | "restored";
  content: string;
  wordCount: number;
  voiceMatchPct: number;
  createdAt: string;
}

export interface SavedDraft {
  id: string;
  title: string;
  jobId: string;
  opportunityId?: string | null;
  discoveredJobId?: string | null;
  resumeVariantId?: string | null;
  company: string;
  role: string;
  hiringManager?: string;
  templateId: string;
  templateName: string;
  styleProfileId: StyleProfileId;
  intensity: StyleIntensity;
  emphasisIds?: string[];
  customPoints?: string;
  originalAiContent?: string | null;
  content: string;
  voiceMatchPct: number;
  wordCount: number;
  savedAt: string;
  status: DraftStatus;
  versionNumber?: number;
  groundingMeta?: GroundingMeta;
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

export interface CoverLettersWorkspaceData {
  configured: boolean;
  authenticated: boolean;
  openRouterConfigured: boolean;
  candidateName: string;
  candidateEmail: string;
  candidateLocation: string;
  candidateTimezone: string;
  applicationProfile: ApplicationProfile;
  avoidPhrases: string[];
  defaultIntensity: StyleIntensity;
  drafts: SavedDraft[];
  templates: CoverLetterTemplate[];
  samples: WritingSample[];
  voiceRules: LearnedVoiceRule[];
  targetJobs: TargetJob[];
  resumeOptions: BrowserPromptResumeOption[];
  promptTargets: BrowserPromptTargetOption[];
  applicationPrompts: ApplicationPromptRecord[];
}
