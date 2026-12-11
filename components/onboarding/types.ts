import { z } from "zod";
import { isHttpOrHttpsUrl } from "@/lib/security/url";

export const DEFAULT_EA_DREAM_JOB_PROMPT =
  "Remote full-time W-2 Executive Assistant supporting a CEO, Founder, or C-suite executive at a high-growth company, $90,000+ base salary, comprehensive healthcare benefits, direct hire — no VA agencies, staffing mills, or 1099 contracts.";

export interface DreamJobRubric {
  mustHaves: string[];
  idealTraits: string[];
  redFlags: string[];
  searchQueries: string[];
}

export interface SchoolAffiliation {
  name: string;
  aliases: string[];
  degree?: string;
  years?: string;
}

export interface PastEmployerAffiliation {
  name: string;
  aliases: string[];
  role?: string;
  years?: string;
}

export interface CandidateAffiliations {
  schools: SchoolAffiliation[];
  pastEmployers: PastEmployerAffiliation[];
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
  eeoPreference: string;
}

export interface OnboardingResumeSummary {
  id: string;
  name: string;
  version: string;
  headline: string;
  experienceCount: number;
  skillCount: number;
  sourceFileName: string | null;
  hasRawText: boolean;
}

export interface OnboardingGmailState {
  status: "connected" | "disconnected" | "reauth_required" | "error";
  externalEmail: string | null;
  permissionScope: "read-only" | "draft-creation" | "full-send";
  dailySendLimit: number;
}

export interface OnboardingConnectionsState {
  importedCount: number;
  lastImportedAt: string | null;
}

export interface OnboardingInitialState {
  supabaseConfigured: boolean;
  openrouterConfigured: boolean;
  composioConfigured: boolean;
  authenticated: boolean;
  userEmail: string;
  initialStep: number;
  onboardingCompletedAt: string | null;
  profile: {
    fullName: string;
    replyToEmail: string;
    headline: string;
    location: string;
    timezone: string;
    affiliations: CandidateAffiliations;
    applicationProfile: ApplicationProfile;
  };
  dreamJob: {
    prompt: string;
    rubric: DreamJobRubric;
    workModes: string[];
    requiresHealthcare: boolean;
    employmentTypes: string[];
    excludeAgencies: boolean;
    compFloorUsd: number;
    compTargetUsd: number;
    configVersion: number;
  };
  resume: OnboardingResumeSummary | null;
  connections: OnboardingConnectionsState;
  gmail: OnboardingGmailState;
}

// ---------------------------------------------------------------------------
// Zod Schemas
// ---------------------------------------------------------------------------

export const dreamJobRubricSchema = z.object({
  mustHaves: z.array(z.string().trim().min(1)).default([]),
  idealTraits: z.array(z.string().trim().min(1)).default([]),
  redFlags: z.array(z.string().trim().min(1)).default([]),
  searchQueries: z.array(z.string().trim().min(1)).default([]),
});

export const dreamJobStepSchema = z.object({
  step: z.literal("dream_job"),
  dreamJobPrompt: z
    .string()
    .trim()
    .min(10, "Please describe your dream role in at least a sentence.")
    .max(4000, "Dream Job prompt must be under 4,000 characters."),
  workModes: z.array(z.string().trim().min(1)).min(1).default(["Remote"]),
  requiresHealthcare: z.boolean().default(true),
  employmentTypes: z
    .array(z.string().trim().min(1))
    .min(1)
    .default(["w2_full_time"]),
  excludeAgencies: z.boolean().default(true),
  compFloorUsd: z.coerce.number().int().min(0).max(1_000_000).default(90000),
  compTargetUsd: z.coerce
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .optional(),
  rubricOverride: dreamJobRubricSchema.optional(),
});

export const schoolAffiliationSchema = z.object({
  name: z.string().trim().min(1).max(160),
  aliases: z.array(z.string().trim().min(1).max(80)).default([]),
  degree: z.string().trim().max(120).optional().default(""),
  years: z.string().trim().max(40).optional().default(""),
});

export const pastEmployerAffiliationSchema = z.object({
  name: z.string().trim().min(1).max(160),
  aliases: z.array(z.string().trim().min(1).max(80)).default([]),
  role: z.string().trim().max(120).optional().default(""),
  years: z.string().trim().max(40).optional().default(""),
});

export const affiliationsSchema = z.object({
  schools: z.array(schoolAffiliationSchema).default([]),
  pastEmployers: z.array(pastEmployerAffiliationSchema).default([]),
  cities: z.array(z.string().trim().min(1).max(80)).default([]),
  communities: z.array(z.string().trim().min(1).max(100)).default([]),
});

export const affiliationsStepSchema = z.object({
  step: z.literal("affiliations"),
  affiliations: affiliationsSchema,
});

export const applicationProfileSchema = z.object({
  phone: z.string().trim().max(40).default(""),
  city: z.string().trim().max(80).default(""),
  state: z.string().trim().max(40).default(""),
  zip: z.string().trim().max(20).default(""),
  linkedinUrl: z
    .string()
    .trim()
    .max(300)
    .refine((val) => isHttpOrHttpsUrl(val), {
      message: "LinkedIn URL must start with http:// or https://.",
    })
    .default(""),
  portfolioUrl: z
    .string()
    .trim()
    .max(300)
    .refine((val) => isHttpOrHttpsUrl(val), {
      message: "Portfolio URL must start with http:// or https://.",
    })
    .default(""),
  workAuthorizedUs: z.boolean().default(true),
  requiresSponsorship: z.boolean().default(false),
  noticePeriod: z.string().trim().max(80).default("2 weeks"),
  earliestStartDate: z.string().trim().max(60).default(""),
  pronouns: z.string().trim().max(40).default(""),
  eeoPreference: z.string().trim().max(80).default("Decline to self-identify"),
});

export const applicationProfileStepSchema = z.object({
  step: z.literal("application_profile"),
  fullName: z.string().trim().min(1, "Full name is required.").max(120),
  replyToEmail: z
    .string()
    .trim()
    .email("Please enter a valid reply-to email."),
  headline: z.string().trim().max(180).default(""),
  location: z.string().trim().max(120).default(""),
  timezone: z.string().trim().max(80).default("America/Chicago"),
  applicationProfile: applicationProfileSchema,
});

export const gmailPreferencesStepSchema = z.object({
  step: z.literal("gmail_preferences"),
  permissionScope: z
    .enum(["read-only", "draft-creation", "full-send"])
    .default("draft-creation"),
  dailySendLimit: z.coerce.number().int().min(1).max(50).default(20),
});

export const completeStepSchema = z.object({
  step: z.literal("complete"),
});

export const DEFAULT_AFFILIATIONS: CandidateAffiliations = {
  schools: [],
  pastEmployers: [],
  cities: [],
  communities: [],
};

export const DEFAULT_APPLICATION_PROFILE: ApplicationProfile = {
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

export const DEFAULT_RUBRIC: DreamJobRubric = {
  mustHaves: [],
  idealTraits: [],
  redFlags: [],
  searchQueries: [],
};

/**
 * Deterministic fallback rubric builder when OpenRouter API key is not configured
 * or temporarily unreachable. Extracts clean EA + GTM gates directly from the prompt
 * and structured controls.
 */
export function buildDeterministicRubric(input: {
  dreamJobPrompt: string;
  workModes: string[];
  requiresHealthcare: boolean;
  employmentTypes: string[];
  excludeAgencies: boolean;
  compFloorUsd: number;
}): { rubric: DreamJobRubric; targetTitles: string[] } {
  const lower = input.dreamJobPrompt.toLowerCase();
  const mustHaves: string[] = [];
  const idealTraits: string[] = [];
  const redFlags: string[] = [];
  const targetTitles: string[] = [];

  if (input.workModes.includes("Remote") || lower.includes("remote")) {
    mustHaves.push("True US Remote");
  } else if (input.workModes.length > 0) {
    mustHaves.push(`Work mode: ${input.workModes.join(" / ")}`);
  }

  if (
    input.employmentTypes.includes("w2_full_time") ||
    lower.includes("w-2") ||
    lower.includes("w2") ||
    lower.includes("full-time")
  ) {
    mustHaves.push("Full-time W-2 employment");
  }

  if (input.requiresHealthcare || lower.includes("healthcare") || lower.includes("benefits")) {
    mustHaves.push("Comprehensive healthcare benefits");
  }

  if (input.compFloorUsd > 0) {
    mustHaves.push(`$${input.compFloorUsd.toLocaleString("en-US")}+ annual base`);
  }

  if (input.excludeAgencies || lower.includes("direct hire")) {
    mustHaves.push("Direct-hire employer");
    redFlags.push("VA agencies & staffing mills");
    redFlags.push("1099 / fractional-only contracts");
  }

  if (lower.includes("hybrid") === false && input.workModes.includes("Remote")) {
    redFlags.push("Disguised hybrid / on-site requirement");
  }
  if (lower.includes("no travel") || lower.includes("minimal travel")) {
    redFlags.push("Heavy mandatory travel");
  }

  if (lower.includes("ceo") || lower.includes("founder") || lower.includes("c-suite")) {
    idealTraits.push("Direct C-suite / Founder partnership");
  }
  if (lower.includes("high-growth") || lower.includes("startup") || lower.includes("series")) {
    idealTraits.push("High-growth company culture");
  }
  if (lower.includes("chief of staff") || lower.includes("operations") || lower.includes("ops")) {
    idealTraits.push("Strategic operations & Chief of Staff runway");
    targetTitles.push("Chief of Staff");
  }
  if (lower.includes("board") || lower.includes("calendar") || lower.includes("travel")) {
    idealTraits.push("Complex calendar, travel & board coordination");
  }
  if (idealTraits.length === 0) {
    idealTraits.push(
      "Direct executive partnership",
      "High autonomy & modern tooling",
      "Clear compensation transparency"
    );
  }

  if (
    lower.includes("executive assistant") ||
    lower.includes("ea ") ||
    lower.includes("c-suite")
  ) {
    targetTitles.unshift(
      "Executive Assistant",
      "Senior Executive Assistant",
      "Executive Partner"
    );
  }
  if (lower.includes("executive business partner")) {
    targetTitles.push("Executive Business Partner");
  }
  if (targetTitles.length === 0) {
    targetTitles.push("Executive Assistant", "Senior Executive Assistant", "Executive Partner");
  }

  const dedupedTitles = Array.from(new Set(targetTitles));
  const compK = input.compFloorUsd >= 1000 ? `${Math.round(input.compFloorUsd / 1000)}k` : "";

  const searchQueries = [
    `"Executive Assistant" remote W-2 benefits ${compK}`.trim(),
    `"Senior Executive Assistant" CEO OR Founder remote direct hire`,
    `"Executive Business Partner" OR "Executive Partner" remote full-time`,
  ];

  return {
    rubric: {
      mustHaves,
      idealTraits,
      redFlags,
      searchQueries,
    },
    targetTitles: dedupedTitles,
  };
}

export interface ParsedResumeResult {
  candidateName: string;
  headline: string;
  summary: string;
  skills: string[];
  highlights: string[];
  experience: Array<{
    company: string;
    role: string;
    years: string;
    bullets: string[];
  }>;
  education: Array<{
    school: string;
    degree: string;
    years: string;
  }>;
  suggestedAffiliations: CandidateAffiliations;
}

const KNOWN_EA_SKILLS = [
  "Calendar Management",
  "Executive Communications",
  "Board Preparation",
  "Travel Logistics",
  "Google Workspace",
  "Microsoft 365",
  "Slack",
  "Notion",
  "Asana",
  "Linear",
  "Salesforce",
  "HubSpot",
  "Concur",
  "Expensify",
  "Event Planning",
  "Project Management",
  "Chief of Staff",
  "Vendor Management",
  "Confidentiality",
  "Offsite Planning",
  "Stakeholder Management",
  "Zoom",
];

/**
 * Deterministic fallback resume parser when OpenRouter is not configured.
 */
export function buildDeterministicResumeParse(rawText: string): ParsedResumeResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const firstLine = lines[0] ?? "";
  const candidateName =
    firstLine.length >= 3 &&
    firstLine.length <= 60 &&
    !firstLine.includes("@") &&
    !/^(resume|curriculum vitae|summary|experience)/i.test(firstLine)
      ? firstLine
      : "";

  const headlineLine =
    lines.find(
      (l, i) =>
        i > 0 &&
        i <= 4 &&
        l.length <= 120 &&
        !l.includes("@") &&
        /(executive|assistant|chief of staff|operations|partner|coordinator)/i.test(l)
    ) ?? "Executive Assistant";

  const bulletLines = lines
    .filter((l) => /^[•\-*▪–—]/.test(l))
    .map((l) => l.replace(/^[•\-*▪–—]\s*/, "").trim())
    .filter((l) => l.length >= 20 && l.length <= 280);

  const lowerText = rawText.toLowerCase();
  const matchedSkills = KNOWN_EA_SKILLS.filter((skill) =>
    lowerText.includes(skill.toLowerCase())
  );

  // Extract obvious university / college names as suggested school affiliations
  const schoolMatches = new Set<string>();
  for (const line of lines) {
    const m = line.match(
      /\b([A-Z][A-Za-z&.\s]{2,50}(?:University|College|Institute of Technology|School of Business))\b/
    );
    if (m?.[1]) {
      schoolMatches.add(m[1].trim());
    }
    if (/\bSMU\b/.test(line)) {
      schoolMatches.add("Southern Methodist University");
    }
  }

  const schools: SchoolAffiliation[] = Array.from(schoolMatches)
    .slice(0, 4)
    .map((name) => ({
      name,
      aliases:
        name === "Southern Methodist University" ? ["SMU", "SMU Cox"] : [],
      degree: "",
      years: "",
    }));

  const summary =
    lines
      .slice(1, 6)
      .filter((l) => l.length > 45 && !/^[•\-*]/.test(l))
      .slice(0, 2)
      .join(" ") || rawText.slice(0, 280).trim();

  return {
    candidateName,
    headline: headlineLine,
    summary,
    skills:
      matchedSkills.length > 0
        ? matchedSkills
        : ["Executive Support", "Calendar Management", "Travel Logistics"],
    highlights: bulletLines.slice(0, 6),
    experience: [],
    education: schools.map((s) => ({
      school: s.name,
      degree: s.degree ?? "",
      years: s.years ?? "",
    })),
    suggestedAffiliations: {
      schools,
      pastEmployers: [],
      cities: [],
      communities: [],
    },
  };
}
