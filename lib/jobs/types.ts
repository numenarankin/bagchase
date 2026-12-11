export type RemoteStatus = "Remote" | "Hybrid" | "On-site";

export type RemoteVerification =
  | "true_remote"
  | "state_restricted"
  | "hybrid_disguised"
  | "onsite"
  | "unclear";

export type EmploymentType =
  | "w2_full_time"
  | "w2_part_time"
  | "contract_1099"
  | "fractional"
  | "unclear";

export type HealthcareStatus = "confirmed" | "unlisted" | "none";

export type EmployerKind = "direct_hire" | "staffing_agency" | "va_agency";

export type ConnectionTier =
  | "direct_1st"
  | "inferred_2nd_bridge"
  | "shared_affinity"
  | "cold";

export type JobSourceKind = "job_posting" | "buying_trigger";

export type DiscoveryChannel =
  | "ats_feed"
  | "exa_ats"
  | "linkedin_jobs"
  | "exa_general"
  | "manual_url";

export type JobInboxStatus = "inbox" | "pipeline" | "dismissed";

export type FeedbackSentiment = "positive" | "negative";

export type FeedbackSignalKind =
  | "explicit"
  | "implicit_promote"
  | "implicit_apply"
  | "implicit_interview"
  | "implicit_dismiss";

export type JobSortMode =
  | "priority"
  | "fit"
  | "conversion"
  | "newest"
  | "comp";

export interface MatchBreakdown {
  roleFit?: number;
  compensationFit?: number;
  benefitsAndHealthcare?: number;
  remoteAndLocation?: number;
  cultureAndRedFlags?: number;
  connectionAndAffinity?: number;
}

export interface ScoreExplanations {
  fitSummary?: string;
  conversionSummary?: string;
  eaGateFlags?: string[];
  precedentsUsed?: number;
}

export interface AgentFeedbackEntry {
  id: string;
  jobId?: string | null;
  jobLabel: string;
  sentiment: FeedbackSentiment;
  userScore?: number | null;
  agentScore?: number | null;
  tags: string[];
  note: string;
  memorySummary: string;
  origin:
    | "manual"
    | "job_feedback"
    | "draft_edit"
    | "calibration"
    | "orion"
    | "dream_job";
  evidenceCount: number;
  active: boolean;
  createdAt: string;
  createdAtLabel: string;
  structuredRule?: Record<string, unknown> | null;
}

export interface DiscoveredJob {
  id: string;
  canonicalUrl: string;
  dedupeHash: string;
  applyUrl: string;
  externalJobId?: string | null;
  sourceKind: JobSourceKind;
  discoveryChannel: DiscoveryChannel;
  source: string;
  title: string;
  company: string;
  companyDomain: string;
  companyStage: string;
  remoteStatus: RemoteStatus;
  remoteVerification: RemoteVerification;
  employmentType: EmploymentType;
  healthcareStatus: HealthcareStatus;
  employerKind: EmployerKind;
  location: string;
  /** Full USD annual integers (e.g. 95000, NOT 95). */
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
  compRawText?: string | null;
  benefitsSummary?: string | null;
  status: JobInboxStatus;
  isExpired: boolean;
  fitScore: number;
  conversionScore: number;
  priorityScore: number;
  /** Alias kept in sync with `priorityScore` for convenience. */
  matchScore: number;
  matchBreakdown: MatchBreakdown;
  scoreExplanations: ScoreExplanations;
  bestConnectionTier: ConnectionTier;
  connectionSummary: string | null;
  warmPathsCount: number;
  warmPathHighlight?: string | null;
  recommendedResumeVariantId?: string | null;
  recommendedResume: string;
  opportunityId?: string | null;
  opportunityCode?: string | null;
  agentSummary: string;
  agentRationale: string;
  matchStrengths: string[];
  matchGaps: string[];
  description: string;
  responsibilities: string[];
  requirements: string[];
  skills: string[];
  discoveredAt: string;
  discoveredAgo: string;
  postedAt?: string | null;
  postedDateLabel?: string | null;
  openDurationLabel?: string | null;
  daysOpen?: number | null;
}

export interface DiscoveryRunSummary {
  id: string;
  triggerKind: "cron" | "manual" | "url_import" | "trigger_scan";
  channelsUsed: string[];
  status: "running" | "completed" | "partial" | "failed";
  evaluatedCount: number;
  matchedCount: number;
  dedupedCount: number;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface JobsSearchConfigSnapshot {
  dreamJobPrompt: string;
  dreamJobRubric: {
    mustHaves: string[];
    idealTraits: string[];
    redFlags: string[];
    searchQueries: string[];
  };
  targetTitles: string[];
  compFloorUsd: number;
  compTargetUsd: number;
  requiresHealthcare: boolean;
  employmentTypes: string[];
  excludeAgencies: boolean;
  excludedCompanies: string[];
  discoveryCadence: "every_6h" | "daily" | "manual";
  matchScoreThreshold: number;
  enableTriggerSourcing: boolean;
  jobSources: {
    ats_feeds: boolean;
    exa_ats: boolean;
    linkedin_jobs: boolean;
    exa_general: boolean;
    providers: string[];
  };
  scoringWeights: {
    fitWeight: number;
    conversionWeight: number;
  };
  configVersion: number;
}

export interface JobsWorkspaceHydration {
  persistenceMode: "supabase" | "demo";
  setupReason?: string;
  timezone: string;
  jobs: DiscoveredJob[];
  memoryRules: AgentFeedbackEntry[];
  feedbackJobIds: string[];
  latestRun: DiscoveryRunSummary | null;
  searchConfig: JobsSearchConfigSnapshot;
}

/**
 * Normalized raw candidate produced by every discovery channel
 * (ATS JSON, Exa ATS, JSearch, Exa Semantic, Firecrawl, Composio, Manual URL)
 * before deduplication, EA extraction, affinity cross-reference, and scoring.
 */
export interface RawCandidateJob {
  canonicalUrl: string;
  applyUrl: string;
  externalJobId?: string | null;
  sourceKind: JobSourceKind;
  discoveryChannel: DiscoveryChannel;
  source: string;
  title: string;
  company: string;
  companyDomain: string;
  companyStage?: string | null;
  location: string;
  remoteHint?: RemoteStatus | null;
  salaryMinUsd?: number | null;
  salaryMaxUsd?: number | null;
  compRawText?: string | null;
  employmentHint?: EmploymentType | null;
  description: string;
  publishedAt?: string | null;
  exaDocumentId?: string | null;
}
