import type {
  AffiliationEntry,
  ApplicationProfile,
  AutonomySettings,
  CompanyStageOption,
  ConfigSection,
  DiscoveryCadence,
  DreamJobRubric,
  EeoPreference,
  EmploymentTypeOption,
  EquityPreference,
  GmailLabelOption,
  JobSourceConfig,
  ProfileAffiliations,
  ProseTone,
  ResumeExportFormat,
  RoleLevelOption,
  ScoringWeights,
  SearchConfigState,
  TailoringAggressiveness,
  WorkModeOption,
} from "./types";

export const CONFIG_SECTIONS: {
  id: ConfigSection;
  label: string;
  description: string;
}[] = [
  {
    id: "roles",
    label: "Target Roles & EA Filters",
    description:
      "Titles, role scope, remote & healthcare gates, full-USD comp, and exclusions.",
  },
  {
    id: "context",
    label: "Context & Affiliations",
    description:
      "Background affiliations (schools & past employers), application profile, highlights, and dealbreakers.",
  },
  {
    id: "voice",
    label: "Writing & Voice",
    description:
      "Resume defaults, prose tone, style guardrails, and outbound voice memory.",
  },
  {
    id: "autopilot",
    label: "Autopilot & Memory",
    description:
      "3-channel discovery cadence, match threshold, scoring weights, and job-matching memory.",
  },
];

export const ROLE_LEVEL_OPTIONS: RoleLevelOption[] = [
  "C-Suite / Founder Support",
  "VP / SVP Support",
  "Senior EA / Lead",
  "Chief of Staff Hybrid",
  "Executive Operations",
  "Individual Contributor / Manager",
];

/** Backward-compatible alias for legacy references. */
export const SENIORITY_OPTIONS = ROLE_LEVEL_OPTIONS;

export const WORK_MODE_OPTIONS: WorkModeOption[] = [
  "Remote",
  "Hybrid",
  "On-site",
];

export const EMPLOYMENT_TYPE_OPTIONS: {
  value: EmploymentTypeOption;
  label: string;
  hint: string;
}[] = [
  {
    value: "w2_full_time",
    label: "W-2 Full-Time",
    hint: "Salaried employee with full company benefits",
  },
  {
    value: "w2_part_time",
    label: "W-2 Part-Time",
    hint: "Employee payroll, reduced hours",
  },
  {
    value: "contract_1099",
    label: "1099 Contract",
    hint: "Independent contractor engagement",
  },
  {
    value: "fractional",
    label: "Fractional",
    hint: "Retained multi-client executive support",
  },
];

export const COMPANY_STAGE_OPTIONS: CompanyStageOption[] = [
  "Seed",
  "Series A–B",
  "Series C–D",
  "Growth / Private",
  "Public",
  "Non-Profit / Higher Ed",
];

export const EQUITY_PREFERENCES: EquityPreference[] = [
  "Balanced",
  "Cash-heavy",
  "High-upside equity",
];

export const RESUME_EXPORT_FORMATS: ResumeExportFormat[] = [
  "PDF",
  "DOCX",
  "Markdown",
];

export const TAILORING_LEVELS: TailoringAggressiveness[] = [
  "Light polish",
  "Targeted tweaks",
  "Deep rewrite",
];

export const PROSE_TONES: ProseTone[] = [
  "Warm & Direct",
  "Concise Executive",
  "Warm & Narrative",
  "Polished Formal",
];

export const DISCOVERY_CADENCES: DiscoveryCadence[] = [
  "Every 6h",
  "Daily",
  "Manual",
];

export const EEO_PREFERENCE_OPTIONS: EeoPreference[] = [
  "Decline to self-identify",
  "Skip / Manual",
  "Provide",
];

export const TIMEZONE_OPTIONS: string[] = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Anchorage",
  "Pacific/Honolulu",
  "Europe/London",
];

export const DEFAULT_JOB_SOURCES: JobSourceConfig[] = [
  {
    id: "ats_feeds",
    name: "Direct ATS Feeds (Greenhouse, Ashby, Lever)",
    kind: "Channel A · Structured JSON",
    channel: "ats_feeds",
    enabled: true,
  },
  {
    id: "exa_ats",
    name: "Exa ATS Career Pages (Workable, BambooHR, Rippling, Workday)",
    kind: "Channel A · ATS Index",
    channel: "exa_ats",
    enabled: true,
  },
  {
    id: "linkedin_jobs",
    name: "LinkedIn Jobs Aggregator (JSearch)",
    kind: "Channel B · External Safe API",
    channel: "linkedin_jobs",
    enabled: true,
  },
  {
    id: "exa_general",
    name: "Pure Exa Semantic Discovery & Remote Boards",
    kind: "Channel C · Semantic Web",
    channel: "exa_general",
    enabled: true,
  },
];

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  roleFit: 30,
  compensationFit: 20,
  benefitsAndHealthcare: 15,
  remoteAndLocation: 15,
  cultureAndRedFlags: 10,
  connectionAndAffinity: 10,
  rubricAndRoleFit: 30,
  companyAndExecFit: 10,
  fitWeight: 0.65,
  conversionWeight: 0.35,
};

export const DEFAULT_AUTONOMY_SETTINGS: AutonomySettings = {
  moveCards: "ask",
  draftReplies: "auto",
  prepareOutboundQueue: "auto",
  tailorResumes: "ask",
  logMemory: "auto",
  learnStyleFromEdits: "auto",
};

export const DEFAULT_GMAIL_LABELS: GmailLabelOption[] = [
  { id: "recruiting", name: "Recruiting", enabled: true },
  { id: "interviews", name: "Interviews", enabled: true },
  { id: "offers", name: "Offers", enabled: true },
  { id: "warm-intros", name: "Warm Intros", enabled: true },
  { id: "rejections", name: "Rejections", enabled: false },
];

export const INITIAL_DREAM_JOB_RUBRIC: DreamJobRubric = {
  mustHaves: [
    "100% US Remote (no disguised hybrid)",
    "W-2 Full-Time employment",
    "Confirmed medical/dental/vision healthcare benefits",
    "Direct hire (no VA or staffing agency mills)",
    "Base salary at or above $95,000/yr",
  ],
  idealTraits: [
    "1:1 support for CEO, Founder, or C-Suite executive",
    "High-trust ownership over calendar, travel, and board prep",
    "Collaborative, low-ego leadership culture",
  ],
  redFlags: [
    "Virtual assistant / staffing agency placements",
    "1099 independent contractor without healthcare",
    "Unlisted pay or hourly rates under $45/hr",
    "Mandatory weekly in-office days disguised as remote",
  ],
  searchQueries: [
    "Remote Executive Assistant to CEO W-2 benefits direct hire",
    "Senior Executive Assistant US remote full-time medical benefits",
    "Executive Partner to Founder remote $100k+ direct hire",
  ],
};

export const INITIAL_AFFILIATIONS: ProfileAffiliations = {
  schools: [],
  pastEmployers: [],
  cities: [],
  communities: [],
};

export const INITIAL_APPLICATION_PROFILE: ApplicationProfile = {
  phone: "",
  city: "",
  state: "",
  zip: "",
  linkedinUrl: "",
  portfolioUrl: "",
  workAuthorizedUs: true,
  requiresSponsorship: false,
  noticePeriod: "2 weeks",
  earliestStartDate: "",
  pronouns: "",
  eeoPreference: "Decline to self-identify",
};

export const INITIAL_SEARCH_CONFIG: SearchConfigState = {
  // 0. Dream Job ICP Anchor
  dreamJobPrompt:
    "100% US remote W-2 full-time Executive Assistant or Senior Executive Assistant supporting a founder, CEO, or C-suite executive directly. Must offer strong pay ($95,000–$130,000+) and full healthcare benefits (medical, dental, vision). Direct hire only—no VA agencies, staffing mills, or 1099 contracts. Looking for a warm, high-trust leadership team where I can own complex calendaring, board prep, executive travel, and strategic operations.",
  dreamJobRubric: INITIAL_DREAM_JOB_RUBRIC,
  dreamJobHasEmbedding: false,

  // 1. Target Roles & EA Filters
  targetTitles: [
    "Executive Assistant",
    "Senior Executive Assistant",
    "Executive Partner",
    "Executive Assistant to CEO",
  ],
  roleLevels: [
    "C-Suite / Founder Support",
    "VP / SVP Support",
    "Senior EA / Lead",
  ],
  seniorityLevels: [
    "C-Suite / Founder Support",
    "VP / SVP Support",
    "Senior EA / Lead",
  ],
  workModes: ["Remote"],
  preferredLocations: ["US Remote"],
  timezoneWindow: "US Central / US Eastern / US Pacific",
  openToRelocation: false,
  workAuthorization: "US Authorized (No Sponsorship Required)",
  requiresHealthcare: true,
  employmentTypes: ["w2_full_time"],
  excludeAgencies: true,
  compFloorUsd: 95_000,
  compTargetUsd: 120_000,
  compFloorK: 95,
  compTargetK: 120,
  companyStages: ["Seed", "Series A–B", "Series C–D", "Growth / Private", "Public"],
  teamSizePreference: "20–500 employees · founder-led or mission-driven",
  targetIndustries: [],
  dreamCompanies: [],
  excludedCompanies: ["Belay", "Boldly", "Athena", "VA & staffing agencies"],

  // 2. Candidate Context Library
  primarySkills: [
    "Executive Calendaring",
    "Board & Offsite Prep",
    "Complex Domestic & Intl Travel",
    "Google Workspace",
    "Slack & Notion",
    "Inbox Triage & Stakeholder Comms",
  ],
  secondarySkills: [
    "Expense & Vendor Ops",
    "Microsoft 365",
    "Event Coordination",
    "Chief of Staff Support",
    "Confidential Project Tracking",
  ],
  experienceHighlights: [],
  careerGoals:
    "Partner long-term with a thoughtful founder or C-suite executive as a trusted remote Executive Assistant—owning scheduling, board logistics, and operational leverage so leadership stays focused on highest-priority work.",
  dealbreakers: [
    {
      id: "default-db-1",
      rule: "Must be 100% US Remote W-2 with confirmed healthcare benefits",
      severity: "hard",
      active: true,
    },
    {
      id: "default-db-2",
      rule: "Exclude VA agencies, staffing mills, and 1099 contractor roles",
      severity: "hard",
      active: true,
    },
  ],
  availabilityNote: "2 weeks notice · Flexible for video interviews Mon–Fri CT",
  recruiterNotes:
    "Emphasize discretion, proactive anticipation of executive needs, calm communication under pressure, and seamless remote partnership.",

  // 3. Writing, Resume & Voice
  defaultResumeVariantId: "",
  resumeExportFormat: "PDF",
  tailoringAggressiveness: "Targeted tweaks",
  proseTone: "Warm & Direct",
  mirroringIntensity: 75,
  avoidPhrases: [
    "Hope this email finds you well",
    "I am writing to express my interest",
    "synergy",
    "rockstar",
    "passionate self-starter",
  ],
  elevatorPitch:
    "I'm a remote Executive Assistant who partners closely with founders and senior leaders to run complex calendars, board prep, travel, and day-to-day operational details—bringing calm, proactive execution so executives can stay focused on strategy.",

  // 4. Autopilot, Sources & Agent Memory
  discoveryCadence: "Every 6h",
  matchScoreThreshold: 75,
  jobSources: DEFAULT_JOB_SOURCES,
  customCareerUrls: [],
  enableTriggerSourcing: false,
  dailySendLimit: 20,
  scoringWeights: DEFAULT_SCORING_WEIGHTS,
  autonomySettings: DEFAULT_AUTONOMY_SETTINGS,
  followUpApplicationDays: 5,
  followUpRecruiterDays: 3,
  followUpInterviewDays: 2,
  memoryRules: [],
  configVersion: 1,
};

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatHourlyEquivalent(annualUsd: number): string {
  const safe = Number.isFinite(annualUsd) && annualUsd > 0 ? annualUsd : 0;
  const hourly = safe / 2080;
  return `≈ $${hourly.toFixed(2)}/hr`;
}

export function computeConfigReadiness(
  config: SearchConfigState,
  affiliations?: ProfileAffiliations,
  applicationProfile?: ApplicationProfile
): {
  score: number;
  completedChecks: number;
  totalChecks: number;
  missingItems: string[];
} {
  const hasRubric =
    config.dreamJobRubric.mustHaves.length > 0 ||
    config.dreamJobRubric.searchQueries.length > 0;
  const hasAffiliations = Boolean(
    affiliations &&
      (affiliations.schools.length > 0 ||
        affiliations.pastEmployers.length > 0 ||
        affiliations.cities.length > 0 ||
        affiliations.communities.length > 0)
  );
  const hasAppProfile = Boolean(
    applicationProfile &&
      applicationProfile.phone.trim().length >= 7 &&
      applicationProfile.city.trim().length > 0 &&
      applicationProfile.linkedinUrl.trim().length > 0
  );

  const checks: { label: string; passed: boolean }[] = [
    {
      label: "Dream Job prompt & rubric",
      passed: config.dreamJobPrompt.trim().length >= 40 && hasRubric,
    },
    {
      label: "Target titles & work mode",
      passed: config.targetTitles.length > 0 && config.workModes.length > 0,
    },
    {
      label: "EA gates & compensation floor",
      passed:
        config.compFloorUsd >= 40_000 &&
        config.compTargetUsd >= config.compFloorUsd &&
        config.employmentTypes.length > 0,
    },
    {
      label: "Background & affiliations",
      passed: hasAffiliations,
    },
    {
      label: "Application profile",
      passed: hasAppProfile,
    },
    {
      label: "Core skills & dealbreakers",
      passed:
        config.primarySkills.length >= 3 &&
        config.dealbreakers.some((d) => d.active),
    },
    {
      label: "Voice & elevator pitch",
      passed: config.elevatorPitch.trim().length > 20,
    },
    {
      label: "Active discovery channels",
      passed: config.jobSources.some((s) => s.enabled),
    },
  ];

  const completedChecks = checks.filter((c) => c.passed).length;
  const totalChecks = checks.length;
  const score = Math.round((completedChecks / totalChecks) * 100);
  const missingItems = checks.filter((c) => !c.passed).map((c) => c.label);

  return { score, completedChecks, totalChecks, missingItems };
}

// -----------------------------------------------------------------------------
// Bidirectional Postgres <-> UI Mappers (strictly matching 0001_extensions_and_core.sql)
// -----------------------------------------------------------------------------

export function toDbResumeExportFormat(
  val: ResumeExportFormat | string | undefined
): "pdf" | "docx" | "md" {
  switch ((val ?? "").toLowerCase()) {
    case "docx":
      return "docx";
    case "markdown":
    case "md":
      return "md";
    case "pdf":
    default:
      return "pdf";
  }
}

export function fromDbResumeExportFormat(
  val: string | null | undefined
): ResumeExportFormat {
  switch ((val ?? "").toLowerCase()) {
    case "docx":
      return "DOCX";
    case "md":
    case "markdown":
      return "Markdown";
    case "pdf":
    default:
      return "PDF";
  }
}

export function toDbTailoringAggressiveness(
  val: TailoringAggressiveness | string | undefined
): "light" | "targeted" | "deep" {
  const lower = (val ?? "").toLowerCase();
  if (lower.includes("light")) return "light";
  if (lower.includes("deep")) return "deep";
  return "targeted";
}

export function fromDbTailoringAggressiveness(
  val: string | null | undefined
): TailoringAggressiveness {
  const lower = (val ?? "").toLowerCase();
  if (lower.includes("light")) return "Light polish";
  if (lower.includes("deep")) return "Deep rewrite";
  return "Targeted tweaks";
}

export function toDbMirroringIntensity(
  val: number | string | undefined
): "subtle" | "balanced" | "strict" {
  if (typeof val === "string") {
    const lower = val.toLowerCase();
    if (lower === "subtle" || lower === "balanced" || lower === "strict") {
      return lower;
    }
  }
  const num = typeof val === "number" ? val : 75;
  if (num <= 45) return "subtle";
  if (num >= 85) return "strict";
  return "balanced";
}

export function fromDbMirroringIntensity(
  val: string | number | null | undefined
): number {
  if (typeof val === "number") {
    return Number.isFinite(val) ? Math.max(0, Math.min(100, Math.round(val))) : 75;
  }
  switch ((val ?? "").toLowerCase()) {
    case "subtle":
      return 35;
    case "strict":
      return 95;
    case "balanced":
    default:
      return 75;
  }
}

export function toDbDiscoveryCadence(
  val: DiscoveryCadence | string | undefined
): "every_6h" | "daily" | "manual" {
  const lower = (val ?? "").toLowerCase();
  if (lower === "daily") return "daily";
  if (lower === "manual") return "manual";
  return "every_6h";
}

export function fromDbDiscoveryCadence(
  val: string | null | undefined
): DiscoveryCadence {
  const lower = (val ?? "").toLowerCase();
  if (lower === "daily") return "Daily";
  if (lower === "manual") return "Manual";
  return "Every 6h";
}

export function fromDbJobSources(raw: unknown): JobSourceConfig[] {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item, idx) => ({
        id: typeof item.id === "string" ? item.id : `src-${idx}`,
        name: typeof item.name === "string" ? item.name : "Job Source",
        kind: typeof item.kind === "string" ? item.kind : "Channel",
        channel:
          item.channel === "ats_feeds" ||
          item.channel === "exa_ats" ||
          item.channel === "linkedin_jobs" ||
          item.channel === "exa_general"
            ? item.channel
            : undefined,
        enabled: typeof item.enabled === "boolean" ? item.enabled : true,
      }));
  }

  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items) && obj.items.length > 0) {
      return fromDbJobSources(obj.items);
    }
    return DEFAULT_JOB_SOURCES.map((src) => {
      const key = src.channel ?? src.id;
      const enabled =
        typeof obj[key] === "boolean" ? (obj[key] as boolean) : src.enabled;
      return { ...src, enabled };
    });
  }

  return DEFAULT_JOB_SOURCES;
}

export function toDbJobSources(sources: JobSourceConfig[]): Record<string, unknown> {
  const byId = new Map(sources.map((s) => [s.channel ?? s.id, s.enabled]));
  return {
    ats_feeds: byId.get("ats_feeds") ?? true,
    exa_ats: byId.get("exa_ats") ?? true,
    linkedin_jobs: byId.get("linkedin_jobs") ?? true,
    exa_general: byId.get("exa_general") ?? true,
    providers: [
      "greenhouse",
      "ashby",
      "lever",
      "workable",
      "bamboohr",
      "rippling",
      "smartrecruiters",
      "workday",
    ],
    items: sources,
  };
}

export function normalizeScoringWeights(raw: unknown): ScoringWeights {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SCORING_WEIGHTS };
  }
  const obj = raw as Record<string, unknown>;
  const num = (key: string, fallback: number): number => {
    const v = obj[key];
    return typeof v === "number" && Number.isFinite(v)
      ? Math.max(0, Math.min(100, Math.round(v)))
      : fallback;
  };

  const roleFit = num(
    "roleFit",
    num("rubricAndRoleFit", num("technicalFit", DEFAULT_SCORING_WEIGHTS.roleFit))
  );
  const compensationFit = num(
    "compensationFit",
    DEFAULT_SCORING_WEIGHTS.compensationFit
  );
  const benefitsAndHealthcare = num(
    "benefitsAndHealthcare",
    DEFAULT_SCORING_WEIGHTS.benefitsAndHealthcare
  );
  const remoteAndLocation = num(
    "remoteAndLocation",
    DEFAULT_SCORING_WEIGHTS.remoteAndLocation
  );
  const cultureAndRedFlags = num(
    "cultureAndRedFlags",
    num("companyAndExecFit", num("domainAndStage", DEFAULT_SCORING_WEIGHTS.cultureAndRedFlags))
  );
  const connectionAndAffinity = num(
    "connectionAndAffinity",
    num("warmPaths", DEFAULT_SCORING_WEIGHTS.connectionAndAffinity)
  );

  return {
    roleFit,
    compensationFit,
    benefitsAndHealthcare,
    remoteAndLocation,
    cultureAndRedFlags,
    connectionAndAffinity,
    rubricAndRoleFit: roleFit,
    companyAndExecFit: cultureAndRedFlags,
    fitWeight: typeof obj.fitWeight === "number" ? obj.fitWeight : 0.65,
    conversionWeight:
      typeof obj.conversionWeight === "number" ? obj.conversionWeight : 0.35,
  };
}

export function normalizeAutonomySettings(raw: unknown): AutonomySettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_AUTONOMY_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const pick = (key: keyof AutonomySettings): "ask" | "auto" => {
    const v = obj[key];
    return v === "ask" || v === "auto" ? v : DEFAULT_AUTONOMY_SETTINGS[key];
  };

  return {
    moveCards: pick("moveCards"),
    draftReplies: pick("draftReplies"),
    prepareOutboundQueue: pick("prepareOutboundQueue"),
    tailorResumes: pick("tailorResumes"),
    logMemory: pick("logMemory"),
    learnStyleFromEdits: pick("learnStyleFromEdits"),
  };
}

function toStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === "string")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function normalizeDreamJobRubric(raw: unknown): DreamJobRubric {
  if (!raw || typeof raw !== "object") {
    return { mustHaves: [], idealTraits: [], redFlags: [], searchQueries: [] };
  }
  const obj = raw as Record<string, unknown>;
  return {
    mustHaves: toStringArray(obj.mustHaves),
    idealTraits: toStringArray(obj.idealTraits),
    redFlags: toStringArray(obj.redFlags),
    searchQueries: toStringArray(obj.searchQueries),
  };
}

function normalizeAffiliationList(raw: unknown, prefix: string): AffiliationEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: AffiliationEntry[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    if (!name) return;
    result.push({
      id: typeof obj.id === "string" && obj.id ? obj.id : `${prefix}-${idx + 1}`,
      name,
      aliases: toStringArray(obj.aliases),
      role: typeof obj.role === "string" ? obj.role.trim() : undefined,
      years: typeof obj.years === "string" ? obj.years.trim() : undefined,
    });
  });
  return result;
}

export function normalizeAffiliations(raw: unknown): ProfileAffiliations {
  if (!raw || typeof raw !== "object") {
    return { ...INITIAL_AFFILIATIONS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    schools: normalizeAffiliationList(obj.schools, "school"),
    pastEmployers: normalizeAffiliationList(obj.pastEmployers, "emp"),
    cities: toStringArray(obj.cities),
    communities: toStringArray(obj.communities),
  };
}

export function normalizeApplicationProfile(raw: unknown): ApplicationProfile {
  if (!raw || typeof raw !== "object") {
    return { ...INITIAL_APPLICATION_PROFILE };
  }
  const obj = raw as Record<string, unknown>;
  const str = (k: string, fallback = ""): string =>
    typeof obj[k] === "string" ? (obj[k] as string) : fallback;
  const eeoRaw = str("eeoPreference", "Decline to self-identify");
  const eeoPreference: EeoPreference =
    eeoRaw === "Skip / Manual" || eeoRaw === "Provide"
      ? eeoRaw
      : "Decline to self-identify";

  return {
    phone: str("phone"),
    city: str("city"),
    state: str("state"),
    zip: str("zip"),
    linkedinUrl: str("linkedinUrl"),
    portfolioUrl: str("portfolioUrl"),
    workAuthorizedUs:
      typeof obj.workAuthorizedUs === "boolean" ? obj.workAuthorizedUs : true,
    requiresSponsorship:
      typeof obj.requiresSponsorship === "boolean"
        ? obj.requiresSponsorship
        : false,
    noticePeriod: str("noticePeriod", "2 weeks"),
    earliestStartDate: str("earliestStartDate"),
    pronouns: str("pronouns"),
    eeoPreference,
  };
}
