export type ResumeArchetype =
  | "Systems & Platform"
  | "Full-Stack & 0→1"
  | "AI & Applied ML"
  | "Frontend & DX";

export interface ResumeExperience {
  id: string;
  company: string;
  role: string;
  period: string;
  location: string;
  bullets: string[];
}

export interface ResumeEducation {
  school: string;
  degree: string;
  year: string;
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
  /** Optional score weight (1–4) when active and relevant to a role. */
  impactWeight: number;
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
  /** Grounding source label, e.g. "Candidate Context · Billing Ledger" or "Job Requirement". */
  groundedIn: string;
  scoreLift: number;
  before: string;
  after: string;
  target: TweakTargetSection;
}

export interface TargetRole {
  id: string;
  company: string;
  title: string;
  location: string;
  remoteMode: RemoteWorkMode;
  compRange: string;
  compMidK: number;
  stage: "Saved" | "Applied" | "Outreach" | "Interviewing";
  recommendedArchetype: ResumeArchetype;
  preferredVariantId: string;
  requiredSkills: string[];
  preferredSignals: string[];
  roleSummary: string;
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
  technicalScore: number;
  scopeScore: number;
  contextScore: number;
  activeContextMatched: CandidateContextItem[];
  strengths: MatchSignalItem[];
  gaps: MatchSignalItem[];
}
