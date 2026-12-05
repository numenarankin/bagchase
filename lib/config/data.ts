import {
  CANDIDATE_PROFILE,
  CANONICAL_RESUME_VARIANTS,
} from "@/lib/bagchase/canonical";
import type {
  CompanyStageOption,
  ConfigSection,
  DiscoveryCadence,
  EquityPreference,
  ProseTone,
  ResumeExportFormat,
  SearchConfigState,
  SeniorityOption,
  TailoringAggressiveness,
  WorkModeOption,
} from "./types";

export const CONFIG_STORAGE_KEY = "bagchase.search-config.v1";

export const CONFIG_SECTIONS: {
  id: ConfigSection;
  label: string;
  description: string;
}[] = [
  {
    id: "roles",
    label: "Target Roles",
    description: "Titles, seniority, remote policy, compensation, and company criteria.",
  },
  {
    id: "context",
    label: "Candidate Context",
    description: "Skills, quantified highlights, career goals, dealbreakers, and notes.",
  },
  {
    id: "voice",
    label: "Writing & Voice",
    description: "Resume tailoring defaults, prose tone, style guardrails, and bio.",
  },
  {
    id: "autopilot",
    label: "Autopilot & Memory",
    description: "Discovery cadence, match threshold, scoring weights, and agent memory.",
  },
];

export const SENIORITY_OPTIONS: SeniorityOption[] = [
  "Senior (L5)",
  "Staff (L6)",
  "Senior Staff (L6+)",
  "Principal",
  "Founding Engineer",
  "Engineering Manager",
];

export const WORK_MODE_OPTIONS: WorkModeOption[] = [
  "Remote",
  "Hybrid",
  "On-site",
];

export const COMPANY_STAGE_OPTIONS: CompanyStageOption[] = [
  "Seed",
  "Series A–B",
  "Series C–D",
  "Late Stage / Pre-IPO",
  "Public",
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
  "LaTeX",
];

export const TAILORING_LEVELS: TailoringAggressiveness[] = [
  "Light polish",
  "Targeted tweaks",
  "Deep rewrite",
];

export const PROSE_TONES: ProseTone[] = [
  "Direct & Technical",
  "Warm & Narrative",
  "Concise Executive",
  "Builder Memo",
];

export const DISCOVERY_CADENCES: DiscoveryCadence[] = [
  "Every 6h",
  "Daily",
  "Manual",
];

export const INITIAL_SEARCH_CONFIG: SearchConfigState = {
  // 1. Target Roles & Preferences
  targetTitles: [
    "Staff Software Engineer",
    "Staff Product Engineer",
    "Senior Product Engineer",
    "Founding Full-Stack Engineer",
  ],
  seniorityLevels: ["Senior (L5)", "Staff (L6)", "Founding Engineer"],
  workModes: ["Remote", "Hybrid"],
  preferredLocations: ["US Remote", "San Francisco, CA", "New York, NY"],
  timezoneWindow: "US Pacific – US Eastern (UTC-8 to UTC-5)",
  openToRelocation: false,
  workAuthorization: "US Citizen / Authorized without sponsorship",
  compFloorK: Math.round(CANDIDATE_PROFILE.compFloor / 1000),
  compTargetK: 250,
  equityPreference: "Balanced",
  companyStages: ["Series A–B", "Series C–D", "Late Stage / Pre-IPO"],
  teamSizePreference: "25–500 engineers · high-autonomy product pods",
  targetIndustries: [
    "Developer Tools",
    "Fintech Infrastructure",
    "AI-Native Products",
    "Workflow & Productivity",
  ],
  dreamCompanies: ["Stripe", "Anthropic", "Linear", "Modal", "Cursor", "Vercel"],
  excludedCompanies: ["Crypto / Web3 exchanges", "AdTech networks", "Defense contractors"],

  // 2. Candidate Context Library
  primarySkills: [
    "TypeScript",
    "React",
    "Next.js",
    "Go",
    "PostgreSQL",
    "Distributed Systems",
    "API Design",
  ],
  secondarySkills: ["Rust", "Kafka", "ClickHouse", "gRPC", "Kubernetes", "AI Agents"],
  experienceHighlights: [
    {
      id: "hl-1",
      title: "Idempotent billing & metering pipeline at RelayDB",
      detail:
        "Architected an event ingestion and billing pipeline processing 14M+ daily webhook and metering events with zero double-charges.",
      impactMetric: "99.995% uptime · 14M events/day",
    },
    {
      id: "hl-2",
      title: "Multi-region PostgreSQL & ClickHouse shard rebalancing",
      detail:
        "Led a 6-engineer zero-downtime migration that dramatically cut query tail latency and cloud database spend.",
      impactMetric: "p99 latency -64% (410ms → 148ms) · $380k/yr saved",
    },
    {
      id: "hl-3",
      title: "Double-entry enterprise invoicing at Lattice Cloud",
      detail:
        "Built automated usage metering and reconciliation services powering enterprise contracts with zero billing incidents.",
      impactMetric: "$42M ARR automated",
    },
  ],
  careerGoals:
    "Over the next 18–24 months, I want to operate as a high-leverage Staff IC or Founding Engineer owning end-to-end product surfaces and core infrastructure—staying close to customers and shipping fast rather than pure committee architecture.",
  dealbreakers: [
    {
      id: "db-1",
      rule: "No 5-day mandatory on-site roles",
      severity: "hard",
      active: true,
    },
    {
      id: "db-2",
      rule: "Base compensation must meet or exceed $215k floor",
      severity: "hard",
      active: true,
    },
    {
      id: "db-3",
      rule: "Skip pure legacy maintenance teams without product roadmap ownership",
      severity: "hard",
      active: true,
    },
    {
      id: "db-4",
      rule: "Avoid heavy 24/7 pager rotations (>1 week/month)",
      severity: "soft",
      active: true,
    },
  ],
  availabilityNote: "2–4 weeks notice · Open to interviews Tue–Thu mornings PT",
  recruiterNotes:
    "Best positioned around the intersection of product craft (React/TypeScript) and high-reliability financial/data systems. Emphasize hands-on shipping speed and cross-functional ownership.",

  // 3. Writing, Resume & Voice
  defaultResumeVariantId: CANONICAL_RESUME_VARIANTS[0].id,
  resumeExportFormat: "PDF",
  tailoringAggressiveness: "Targeted tweaks",
  proseTone: "Direct & Technical",
  mirroringIntensity: 85,
  avoidPhrases: [
    "passionate self-starter",
    "synergy",
    "rockstar",
    "I am writing to express my interest",
    "fast-paced environment",
  ],
  elevatorPitch:
    "I'm a Staff Product & Systems Engineer with 9+ years building high-reliability web products, billing/data infrastructure, and developer tools. I love owning the full loop—from TypeScript UI craft down to distributed storage—and turning messy operational workflows into fast, calm software.",

  // 4. Autopilot, Sources & Agent Memory
  discoveryCadence: "Every 6h",
  matchScoreThreshold: 80,
  jobSources: [
    { id: "greenhouse", name: "Greenhouse", kind: "Direct ATS", enabled: true },
    { id: "ashby", name: "Ashby", kind: "Direct ATS", enabled: true },
    { id: "lever", name: "Lever", kind: "Direct ATS", enabled: true },
    {
      id: "yc",
      name: "YC Work at a Startup",
      kind: "Startup board",
      enabled: true,
    },
    {
      id: "linkedin",
      name: "LinkedIn",
      kind: "Listings + network",
      enabled: false,
    },
  ],
  customCareerUrls: [
    "https://stripe.com/jobs",
    "https://anthropic.com/careers",
    "https://linear.app/careers",
  ],
  scoringWeights: {
    technicalFit: 30,
    compensationFit: 25,
    remoteAndLocation: 20,
    domainAndStage: 15,
    warmPaths: 10,
  },
  followUpApplicationDays: 5,
  followUpRecruiterDays: 3,
  followUpInterviewDays: 2,
  memoryRules: [
    {
      id: "mem-1",
      sentiment: "positive",
      summary:
        "Boost roles in developer tools, fintech infra, and AI-native product teams (+8 weight).",
      source: "Prior calibration · 2d ago",
      active: true,
    },
    {
      id: "mem-2",
      sentiment: "negative",
      summary:
        "Hard filter: require Remote or flexible Hybrid; penalize base salary under $185k.",
      source: "Prior calibration · 4d ago",
      active: true,
    },
  ],
};

export function computeConfigReadiness(config: SearchConfigState): {
  score: number;
  completedChecks: number;
  totalChecks: number;
  missingItems: string[];
} {
  const checks: { label: string; passed: boolean }[] = [
    { label: "Target job titles", passed: config.targetTitles.length > 0 },
    { label: "Seniority & work mode", passed: config.seniorityLevels.length > 0 && config.workModes.length > 0 },
    { label: "Compensation targets", passed: config.compFloorK > 0 && config.compTargetK >= config.compFloorK },
    { label: "Primary technical skills", passed: config.primarySkills.length >= 3 },
    { label: "Experience highlights", passed: config.experienceHighlights.length > 0 },
    { label: "Career goals & dealbreakers", passed: config.careerGoals.trim().length > 20 && config.dealbreakers.some((d) => d.active) },
    { label: "Voice & elevator pitch", passed: config.elevatorPitch.trim().length > 20 },
    { label: "Active job sources", passed: config.jobSources.some((s) => s.enabled) },
  ];

  const completedChecks = checks.filter((c) => c.passed).length;
  const totalChecks = checks.length;
  const score = Math.round((completedChecks / totalChecks) * 100);
  const missingItems = checks.filter((c) => !c.passed).map((c) => c.label);

  return { score, completedChecks, totalChecks, missingItems };
}
