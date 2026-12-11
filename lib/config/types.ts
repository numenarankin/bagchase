export type ConfigSection = "roles" | "context" | "voice" | "autopilot";

export type WorkModeOption = "Remote" | "Hybrid" | "On-site";

export type EmploymentTypeOption =
  | "w2_full_time"
  | "w2_part_time"
  | "contract_1099"
  | "fractional";

export type RoleLevelOption =
  | "C-Suite / Founder Support"
  | "VP / SVP Support"
  | "Senior EA / Lead"
  | "Chief of Staff Hybrid"
  | "Executive Operations"
  | "Individual Contributor / Manager";

/**
 * Backward-compatible alias for legacy imports. Prefer `RoleLevelOption`.
 */
export type SeniorityOption =
  | RoleLevelOption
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
  | "Growth / Private"
  | "Public"
  | "Non-Profit / Higher Ed"
  | "Late Stage / Pre-IPO";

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
  | "Warm & Direct"
  | "Concise Executive"
  | "Warm & Narrative"
  | "Polished Formal"
  | "Direct & Technical"
  | "Builder Memo";

export type DiscoveryCadence = "Every 6h" | "Daily" | "Manual";

export type MemoryRuleCategory = "job_matching" | "outbound_voice";

export type MemoryRuleOrigin =
  | "manual"
  | "job_feedback"
  | "draft_edit"
  | "calibration"
  | "orion"
  | "dream_job";

export type AutonomyMode = "ask" | "auto";

export type EeoPreference =
  | "Decline to self-identify"
  | "Skip / Manual"
  | "Provide";

export interface DreamJobRubric {
  mustHaves: string[];
  idealTraits: string[];
  redFlags: string[];
  searchQueries: string[];
}

export interface AffiliationEntry {
  id: string;
  name: string;
  aliases: string[];
  role?: string;
  years?: string;
}

export interface ProfileAffiliations {
  schools: AffiliationEntry[];
  pastEmployers: AffiliationEntry[];
  cities: string[];
  communities: string[];
}

export interface ApplicationProfile {
  phone: string;
  city: string;
  state: string;
  zip: string;
  linkedinUrl: string;
  portfolioUrl: string;
  workAuthorizedUs: boolean;
  requiresSponsorship: boolean;
  noticePeriod: string;
  earliestStartDate: string;
  pronouns: string;
  eeoPreference: EeoPreference;
}

export interface ExperienceHighlightItem {
  id: string;
  title: string;
  detail: string;
  impactMetric: string;
  active?: boolean;
}

export interface DealbreakerItem {
  id: string;
  rule: string;
  detail?: string;
  severity: "hard" | "soft";
  active: boolean;
}

export interface MemoryRuleItem {
  id: string;
  category: MemoryRuleCategory;
  sentiment: "positive" | "negative";
  summary: string;
  source: string;
  origin: MemoryRuleOrigin;
  evidenceCount: number;
  active: boolean;
}

export interface JobSourceConfig {
  id: string;
  name: string;
  kind: string;
  channel?: "ats_feeds" | "exa_ats" | "linkedin_jobs" | "exa_general";
  enabled: boolean;
}

export interface ScoringWeights {
  roleFit: number;
  compensationFit: number;
  benefitsAndHealthcare: number;
  remoteAndLocation: number;
  cultureAndRedFlags: number;
  connectionAndAffinity: number;
  /** Optional backward-compatibility keys synced when serialized. */
  technicalFit?: number;
  domainAndStage?: number;
  warmPaths?: number;
  rubricAndRoleFit?: number;
  companyAndExecFit?: number;
  fitWeight?: number;
  conversionWeight?: number;
}

export interface AutonomySettings {
  moveCards: AutonomyMode;
  draftReplies: AutonomyMode;
  prepareOutboundQueue: AutonomyMode;
  tailorResumes: AutonomyMode;
  logMemory: AutonomyMode;
  learnStyleFromEdits: AutonomyMode;
}

export interface ResumeVariantSummary {
  id: string;
  name: string;
  shortName: string;
  version: string;
  isDefault: boolean;
}

export interface SearchConfigState {
  // 0. Dream Job ICP Anchor
  dreamJobPrompt: string;
  dreamJobRubric: DreamJobRubric;
  dreamJobHasEmbedding?: boolean;

  // 1. Target Roles & EA Filters
  targetTitles: string[];
  roleLevels: RoleLevelOption[];
  /** Backward-compatible mirror of `roleLevels`. */
  seniorityLevels: SeniorityOption[];
  workModes: WorkModeOption[];
  preferredLocations: string[];
  timezoneWindow: string;
  openToRelocation: boolean;
  workAuthorization: string;
  requiresHealthcare: boolean;
  employmentTypes: EmploymentTypeOption[];
  excludeAgencies: boolean;
  compFloorUsd: number;
  compTargetUsd: number;
  /** Backward-compatible $k mirrors kept synced with `compFloorUsd`/`compTargetUsd`. */
  compFloorK: number;
  compTargetK: number;
  equityPreference?: EquityPreference;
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
  mirroringIntensity: number; // 1–100 (mapped to DB subtle/balanced/strict)
  avoidPhrases: string[];
  elevatorPitch: string;

  // 4. Autopilot, Sources & Agent Memory
  discoveryCadence: DiscoveryCadence;
  matchScoreThreshold: number;
  jobSources: JobSourceConfig[];
  customCareerUrls: string[];
  enableTriggerSourcing: boolean;
  dailySendLimit: number;
  scoringWeights: ScoringWeights;
  autonomySettings: AutonomySettings;
  followUpApplicationDays: number;
  followUpRecruiterDays: number;
  followUpInterviewDays: number;
  memoryRules: MemoryRuleItem[];
  configVersion: number;
}

export interface ConfigWorkspaceHydration {
  config: SearchConfigState;
  affiliations: ProfileAffiliations;
  applicationProfile: ApplicationProfile;
  resumeVariants: ResumeVariantSummary[];
  sentEmailVoiceCount: number;
  persistenceMode: "supabase" | "demo";
  setupReason?: string;
  updatedAt: string | null;
}

export type SettingsTab =
  | "profile"
  | "gmail"
  | "integrations"
  | "autopilot"
  | "autonomy";

export type GmailScope = "read-only" | "draft-creation" | "full-send";

export type IntegrationStatusKind =
  | "connected"
  | "disconnected"
  | "reauth_required"
  | "error";

export interface GmailLabelOption {
  id: string;
  name: string;
  enabled: boolean;
}

export interface JSearchSpendStatus {
  provider: string;
  currentSpendUsd: number;
  limitUsd: number;
  remainingUsd: number;
  totalRequests: number;
  costPerRequestUsd: number;
  allowed: boolean;
  ledgerAvailable: boolean;
  windowDays: number;
}

export interface IntegrationCardStatus {
  provider: "exa_network" | "hunter" | "jsearch" | "linkedin_csv";
  status: IntegrationStatusKind;
  workspaceKeyConfigured: boolean;
  hasPersonalKey: boolean;
  keyLast4: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  config: Record<string, unknown>;
}

export interface GmailIntegrationStatus {
  provider: "gmail";
  managedVia: "composio";
  composioConfigured: boolean;
  status: IntegrationStatusKind;
  externalEmail: string | null;
  hasConnectedAccount: boolean;
  permissionScope: GmailScope;
  dailySendLimit: number;
  sentTodayCount: number;
  sendWindowStart: string;
  sendWindowEnd: string;
  autoDetectStage: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  labels: GmailLabelOption[];
}

export interface SettingsWorkspaceHydration {
  persistenceMode: "supabase" | "demo";
  setupReason?: string;
  profile: {
    fullName: string;
    replyToEmail: string;
    headline: string;
    location: string;
    timezone: string;
    defaultResumeVariantId: string;
    affiliationsCount: number;
    applicationProfileReady: boolean;
  };
  criteria: {
    workModes: WorkModeOption[];
    compFloorUsd: number;
    requiresHealthcare: boolean;
    excludeAgencies: boolean;
    employmentTypes: EmploymentTypeOption[];
  };
  autopilot: {
    discoveryCadence: DiscoveryCadence;
    matchScoreThreshold: number;
    jobSources: JobSourceConfig[];
    enableTriggerSourcing: boolean;
    configVersion: number;
    lastDiscoveryRun: {
      status: string;
      startedAt: string;
      completedAt: string | null;
      evaluatedCount: number;
      matchedCount: number;
    } | null;
  };
  autonomy: AutonomySettings;
  resumeVariants: ResumeVariantSummary[];
  gmail: GmailIntegrationStatus;
  integrations: {
    exa: IntegrationCardStatus;
    hunter: IntegrationCardStatus;
    jsearch: IntegrationCardStatus & { spend: JSearchSpendStatus };
    linkedinCsv: IntegrationCardStatus & {
      importedContactsCount: number;
      uniqueCompaniesCount: number;
    };
  };
  encryptionConfigured: boolean;
}
