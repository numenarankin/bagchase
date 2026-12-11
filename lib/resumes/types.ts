import type { ApplicationProfile } from "@/lib/applications/types";

export type ResumeArchetype = string;

export interface ResumeExperience {
  id: string;
  company: string;
  role: string;
  period: string;
  location: string;
  bullets: string[];
}

export interface ResumeEducation {
  id?: string;
  school: string;
  degree: string;
  year: string;
  detail?: string;
}

export interface ResumeLineage {
  parentId: string;
  parentName: string;
  targetRoleId: string;
  targetCompany: string;
  targetRoleTitle: string;
  appliedTweaksCount: number;
  projectedScore: number;
}

export interface ResumeVariant {
  id: string;
  name: string;
  shortName?: string;
  version: string;
  archetype: ResumeArchetype;
  updatedAt: string;
  candidateName: string;
  headline: string;
  contactLine: string;
  summary: string;
  skills: string[];
  highlights: string[];
  experience: ResumeExperience[];
  education: ResumeEducation[];
  lineage?: ResumeLineage;
  isDefault?: boolean;
  parentVariantId?: string | null;
  targetOpportunityId?: string | null;
  targetDiscoveredJobId?: string | null;
  sourceStoragePath?: string | null;
  sourceFileName?: string | null;
  sourceMimeType?: string | null;
  parseStatus?: "uploading" | "parsing" | "ready" | "failed";
  revisionNumber?: number;
  contentHash?: string;
}

export interface ResumeRevision {
  id: string;
  variantId: string;
  revisionNumber: number;
  changeSummary: string;
  snapshot: {
    name?: string;
    version?: string;
    archetype?: string;
    candidateName?: string;
    headline?: string;
    contactLine?: string;
    summary?: string;
    skills?: string[];
    highlights?: string[];
    experience?: ResumeExperience[];
    education?: ResumeEducation[];
  };
  createdAt: string;
}

export type ContextCategory =
  | "highlights"
  | "skills"
  | "preferences"
  | "dealbreakers"
  | "goals"
  | "notes";

export interface CandidateContextItem {
  id: string;
  category: ContextCategory;
  title: string;
  detail: string;
  tags: string[];
  active: boolean;
  /** Keywords that boost match relevance for jobs sharing these signals. */
  matchKeywords: string[];
  /** Score weight (1–4) when active and relevant to a role. */
  impactWeight: number;
  severity?: "hard" | "soft";
  impactMetric?: string | null;
  updatedAt: string;
}

export type RemoteWorkMode = "Remote" | "Hybrid" | "On-site";

export type TweakTargetSection =
  | { kind: "summary" }
  | { kind: "experience"; experienceId: string; bulletIndex: number; label: string }
  | { kind: "skills"; addSkills: string[] };

export interface ResumeTweak {
  id: string;
  roleId: string;
  sectionLabel: string;
  title: string;
  rationale: string;
  /** Grounding source label, e.g. "Candidate Context · Board Deck Prep" or "JD Requirement". */
  groundedIn: string;
  sourceContextNoteId?: string | null;
  scoreLift: number;
  before: string;
  after: string;
  target: TweakTargetSection;
  status?: "pending" | "applied" | "dismissed";
}

export interface TargetRole {
  id: string;
  opportunityId?: string | null;
  discoveredJobId?: string | null;
  isInboxJob?: boolean;
  company: string;
  companyDomain?: string;
  title: string;
  location: string;
  remoteMode: RemoteWorkMode;
  compRange: string;
  compMidK: number;
  salaryMinUsd?: number | null;
  salaryMaxUsd?: number | null;
  stage: "Saved" | "Applied" | "Outreach" | "Interviewing" | "Offer" | "Closed" | "Lost";
  fitScore?: number;
  conversionScore?: number;
  priorityScore?: number;
  jobUrl?: string;
  tailoredResumeId?: string | null;
  recommendedArchetype: ResumeArchetype;
  preferredVariantId: string;
  requiredSkills: string[];
  preferredSignals: string[];
  roleSummary: string;
  description?: string;
  tweaks: ResumeTweak[];
}

export interface MatchSignalItem {
  id: string;
  title: string;
  detail: string;
  source: "resume" | "context" | "both";
}

export interface MatchEvaluation {
  overallScore: number;
  /** Role-agnostic skills & domain fit score (0–100). */
  skillsScore: number;
  /** Backwards-compatible alias of `skillsScore`. */
  technicalScore: number;
  scopeScore: number;
  contextScore: number;
  activeContextMatched: CandidateContextItem[];
  strengths: MatchSignalItem[];
  gaps: MatchSignalItem[];
  evaluatorKind?: "heuristic" | "llm";
  scoredAt?: string;
}

export interface CandidateProfileSummary {
  fullName: string;
  replyToEmail: string;
  headline: string;
  location: string;
  timezone: string;
  linkedinUrl: string;
  defaultResumeVariantId: string | null;
}

export interface ResumesWorkspaceData {
  configured: boolean;
  authenticated: boolean;
  openRouterConfigured: boolean;
  profile: CandidateProfileSummary;
  applicationProfile?: ApplicationProfile;
  tailoringAggressiveness: "light" | "targeted" | "deep";
  variants: ResumeVariant[];
  contextItems: CandidateContextItem[];
  targetRoles: TargetRole[];
  savedTweaksByKey: Record<string, ResumeTweak[]>;
  cachedScoresByKey: Record<string, MatchEvaluation>;
}
