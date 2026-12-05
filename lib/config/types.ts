export type ConfigSection = "roles" | "context" | "voice" | "autopilot";

export type WorkModeOption = "Remote" | "Hybrid" | "On-site";

export type SeniorityOption =
  | "Senior (L5)"
  | "Staff (L6)"
  | "Senior Staff (L6+)"
  | "Principal"
  | "Founding Engineer"
  | "Engineering Manager";

export type CompanyStageOption =
  | "Seed"
  | "Series A–B"
  | "Series C–D"
  | "Late Stage / Pre-IPO"
  | "Public";

export type EquityPreference =
  | "Balanced"
  | "Cash-heavy"
  | "High-upside equity";

export type ResumeExportFormat = "PDF" | "DOCX" | "Markdown" | "LaTeX";

export type TailoringAggressiveness =
  | "Light polish"
  | "Targeted tweaks"
  | "Deep rewrite";

export type ProseTone =
  | "Direct & Technical"
  | "Warm & Narrative"
  | "Concise Executive"
  | "Builder Memo";

export type DiscoveryCadence = "Every 6h" | "Daily" | "Manual";

export interface ExperienceHighlightItem {
  id: string;
  title: string;
  detail: string;
  impactMetric: string;
}

export interface DealbreakerItem {
  id: string;
  rule: string;
  severity: "hard" | "soft";
  active: boolean;
}

export interface MemoryRuleItem {
  id: string;
  sentiment: "positive" | "negative";
  summary: string;
  source: string;
  active: boolean;
}

export interface JobSourceConfig {
  id: string;
  name: string;
  kind: string;
  enabled: boolean;
}

export interface ScoringWeights {
  technicalFit: number;
  compensationFit: number;
  remoteAndLocation: number;
  domainAndStage: number;
  warmPaths: number;
}

export interface SearchConfigState {
  // 1. Target Roles & Preferences
  targetTitles: string[];
  seniorityLevels: SeniorityOption[];
  workModes: WorkModeOption[];
  preferredLocations: string[];
  timezoneWindow: string;
  openToRelocation: boolean;
  workAuthorization: string;
  compFloorK: number;
  compTargetK: number;
  equityPreference: EquityPreference;
  companyStages: CompanyStageOption[];
  teamSizePreference: string;
  targetIndustries: string[];
  dreamCompanies: string[];
  excludedCompanies: string[];

  // 2. Candidate Context Library
  primarySkills: string[];
  secondarySkills: string[];
  experienceHighlights: ExperienceHighlightItem[];
  careerGoals: string;
  dealbreakers: DealbreakerItem[];
  availabilityNote: string;
  recruiterNotes: string;

  // 3. Writing, Resume & Voice
  defaultResumeVariantId: string;
  resumeExportFormat: ResumeExportFormat;
  tailoringAggressiveness: TailoringAggressiveness;
  proseTone: ProseTone;
  mirroringIntensity: number; // 1–100
  avoidPhrases: string[];
  elevatorPitch: string;

  // 4. Autopilot, Sources & Agent Memory
  discoveryCadence: DiscoveryCadence;
  matchScoreThreshold: number;
  jobSources: JobSourceConfig[];
  customCareerUrls: string[];
  scoringWeights: ScoringWeights;
  followUpApplicationDays: number;
  followUpRecruiterDays: number;
  followUpInterviewDays: number;
  memoryRules: MemoryRuleItem[];
}
