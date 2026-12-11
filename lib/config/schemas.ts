import { z } from "zod";
import { isHttpOrHttpsUrl, isSafeExternalUrl } from "@/lib/security/url";

const optionalHttpUrlSchema = z
  .string()
  .trim()
  .max(300)
  .refine((val) => isHttpOrHttpsUrl(val), {
    message: "Must be a valid http:// or https:// URL.",
  })
  .default("");

const safeExternalCareerUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(400)
  .refine((val) => isSafeExternalUrl(val), {
    message: "Must be a safe external http:// or https:// URL.",
  });

export const workModeSchema = z.enum(["Remote", "Hybrid", "On-site"]);

export const employmentTypeSchema = z.enum([
  "w2_full_time",
  "w2_part_time",
  "contract_1099",
  "fractional",
]);

export const resumeExportFormatSchema = z.enum([
  "PDF",
  "DOCX",
  "Markdown",
  "LaTeX",
  "pdf",
  "docx",
  "md",
]);

export const tailoringAggressivenessSchema = z.enum([
  "Light polish",
  "Targeted tweaks",
  "Deep rewrite",
  "light",
  "targeted",
  "deep",
]);

export const proseToneSchema = z.enum([
  "Warm & Direct",
  "Concise Executive",
  "Warm & Narrative",
  "Polished Formal",
  "Direct & Technical",
  "Builder Memo",
]);

export const discoveryCadenceSchema = z.enum([
  "Every 6h",
  "Daily",
  "Manual",
  "every_6h",
  "daily",
  "manual",
]);

export const autonomyModeSchema = z.enum(["ask", "auto"]);

export const memoryRuleCategorySchema = z.enum([
  "job_matching",
  "outbound_voice",
]);

export const memoryRuleOriginSchema = z.enum([
  "manual",
  "job_feedback",
  "draft_edit",
  "calibration",
  "orion",
  "dream_job",
]);

export const dreamJobRubricSchema = z.object({
  mustHaves: z.array(z.string().trim().min(1).max(200)).max(25),
  idealTraits: z.array(z.string().trim().min(1).max(200)).max(25),
  redFlags: z.array(z.string().trim().min(1).max(200)).max(25),
  searchQueries: z.array(z.string().trim().min(1).max(240)).max(20),
});

export const dreamJobPromptSchema = z.object({
  dreamJobPrompt: z
    .string()
    .trim()
    .min(10, "Please describe your dream job in at least 10 characters.")
    .max(4000, "Dream Job prompt must be 4,000 characters or fewer."),
});

export const affiliationEntrySchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(160),
  aliases: z.array(z.string().trim().min(1).max(120)).max(15).default([]),
  role: z.string().trim().max(160).optional(),
  years: z.string().trim().max(60).optional(),
});

export const profileAffiliationsSchema = z.object({
  schools: z.array(affiliationEntrySchema).max(20).default([]),
  pastEmployers: z.array(affiliationEntrySchema).max(30).default([]),
  cities: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  communities: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
});

export const eeoPreferenceSchema = z.enum([
  "Decline to self-identify",
  "Skip / Manual",
  "Provide",
]);

export const applicationProfileSchema = z.object({
  phone: z.string().trim().max(40).default(""),
  city: z.string().trim().max(100).default(""),
  state: z.string().trim().max(60).default(""),
  zip: z.string().trim().max(24).default(""),
  linkedinUrl: optionalHttpUrlSchema,
  portfolioUrl: optionalHttpUrlSchema,
  workAuthorizedUs: z.boolean().default(true),
  requiresSponsorship: z.boolean().default(false),
  noticePeriod: z.string().trim().max(100).default("2 weeks"),
  earliestStartDate: z.string().trim().max(60).default(""),
  pronouns: z.string().trim().max(40).default(""),
  eeoPreference: eeoPreferenceSchema.default("Decline to self-identify"),
});

export const jobSourceConfigSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  kind: z.string().trim().max(120).default(""),
  channel: z
    .enum(["ats_feeds", "exa_ats", "linkedin_jobs", "exa_general"])
    .optional(),
  enabled: z.boolean(),
});

export const scoringWeightsSchema = z.object({
  roleFit: z.number().min(0).max(100),
  compensationFit: z.number().min(0).max(100),
  benefitsAndHealthcare: z.number().min(0).max(100),
  remoteAndLocation: z.number().min(0).max(100),
  cultureAndRedFlags: z.number().min(0).max(100),
  connectionAndAffinity: z.number().min(0).max(100),
  rubricAndRoleFit: z.number().min(0).max(100).optional(),
  companyAndExecFit: z.number().min(0).max(100).optional(),
  fitWeight: z.number().min(0).max(1).optional(),
  conversionWeight: z.number().min(0).max(1).optional(),
});

export const autonomySettingsSchema = z.object({
  moveCards: autonomyModeSchema,
  draftReplies: autonomyModeSchema,
  prepareOutboundQueue: autonomyModeSchema,
  tailorResumes: autonomyModeSchema,
  logMemory: autonomyModeSchema,
  learnStyleFromEdits: autonomyModeSchema,
});

export const roleLevelSchema = z.enum([
  "C-Suite / Founder Support",
  "VP / SVP Support",
  "Senior EA / Lead",
  "Chief of Staff Hybrid",
  "Executive Operations",
  "Individual Contributor / Manager",
]);

export const companyStageSchema = z.enum([
  "Seed",
  "Series A–B",
  "Series C–D",
  "Growth / Private",
  "Public",
  "Non-Profit / Higher Ed",
  "Late Stage / Pre-IPO",
]);

export const configPatchSchema = z.object({
  dreamJobPrompt: z.string().max(4000).optional(),
  dreamJobRubric: dreamJobRubricSchema.optional(),
  targetTitles: z.array(z.string().trim().min(1).max(140)).max(40).optional(),
  roleLevels: z.array(roleLevelSchema).max(10).optional(),
  companyStages: z.array(companyStageSchema).max(10).optional(),
  teamSizePreference: z.string().max(240).optional(),
  workModes: z.array(workModeSchema).max(5).optional(),
  preferredLocations: z.array(z.string().trim().min(1).max(140)).max(30).optional(),
  timezoneWindow: z.string().max(160).optional(),
  workAuthorization: z.string().max(200).optional(),
  requiresHealthcare: z.boolean().optional(),
  employmentTypes: z.array(employmentTypeSchema).max(6).optional(),
  excludeAgencies: z.boolean().optional(),
  compFloorUsd: z.number().int().min(0).max(2_000_000).optional(),
  compTargetUsd: z.number().int().min(0).max(2_000_000).optional(),
  targetIndustries: z.array(z.string().trim().min(1).max(120)).max(40).optional(),
  dreamCompanies: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  excludedCompanies: z.array(z.string().trim().min(1).max(120)).max(80).optional(),
  primarySkills: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  secondarySkills: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  careerGoals: z.string().max(3000).optional(),
  availabilityNote: z.string().max(400).optional(),
  recruiterNotes: z.string().max(3000).optional(),
  defaultResumeVariantId: z.string().uuid().nullable().optional(),
  resumeExportFormat: resumeExportFormatSchema.optional(),
  tailoringAggressiveness: tailoringAggressivenessSchema.optional(),
  proseTone: proseToneSchema.optional(),
  mirroringIntensity: z.union([z.number().min(0).max(100), z.enum(["subtle", "balanced", "strict"])]).optional(),
  avoidPhrases: z.array(z.string().trim().min(1).max(160)).max(60).optional(),
  elevatorPitch: z.string().max(2000).optional(),
  discoveryCadence: discoveryCadenceSchema.optional(),
  matchScoreThreshold: z.number().int().min(0).max(100).optional(),
  jobSources: z.array(jobSourceConfigSchema).max(15).optional(),
  customCareerUrls: z.array(safeExternalCareerUrlSchema).max(40).optional(),
  enableTriggerSourcing: z.boolean().optional(),
  dailySendLimit: z.number().int().min(1).max(200).optional(),
  scoringWeights: scoringWeightsSchema.optional(),
  autonomySettings: autonomySettingsSchema.optional(),
  followUpApplicationDays: z.number().int().min(1).max(30).optional(),
  followUpRecruiterDays: z.number().int().min(1).max(30).optional(),
  followUpInterviewDays: z.number().int().min(1).max(30).optional(),
  affiliations: profileAffiliationsSchema.optional(),
  applicationProfile: applicationProfileSchema.optional(),
});

export const highlightCreateSchema = z.object({
  title: z.string().trim().min(2).max(200),
  detail: z.string().trim().max(1500).default(""),
  impactMetric: z.string().trim().max(160).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(15).optional(),
});

export const highlightUpdateSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  detail: z.string().trim().max(1500).optional(),
  impactMetric: z.string().trim().max(160).nullable().optional(),
  active: z.boolean().optional(),
});

export const dealbreakerCreateSchema = z.object({
  rule: z.string().trim().min(2).max(300),
  detail: z.string().trim().max(1000).optional(),
  severity: z.enum(["hard", "soft"]).default("hard"),
  active: z.boolean().default(true),
});

export const dealbreakerUpdateSchema = z.object({
  rule: z.string().trim().min(2).max(300).optional(),
  detail: z.string().trim().max(1000).optional(),
  severity: z.enum(["hard", "soft"]).optional(),
  active: z.boolean().optional(),
});

export const memoryRuleCreateSchema = z.object({
  category: memoryRuleCategorySchema.default("job_matching"),
  sentiment: z.enum(["positive", "negative"]).default("positive"),
  summary: z.string().trim().min(3).max(500),
  sourceLabel: z.string().trim().max(120).optional(),
  origin: memoryRuleOriginSchema.default("manual"),
  active: z.boolean().default(true),
});

export const memoryRuleUpdateSchema = z.object({
  summary: z.string().trim().min(3).max(500).optional(),
  sentiment: z.enum(["positive", "negative"]).optional(),
  active: z.boolean().optional(),
  promoteToDealbreaker: z.boolean().optional(),
});

export const gmailScopeSchema = z.enum([
  "read-only",
  "draft-creation",
  "full-send",
]);

export const settingsPatchSchema = z.object({
  profile: z
    .object({
      fullName: z.string().trim().max(140).optional(),
      replyToEmail: z.string().trim().max(200).optional(),
      headline: z.string().trim().max(200).optional(),
      location: z.string().trim().max(160).optional(),
      timezone: z.string().trim().max(80).optional(),
      defaultResumeVariantId: z.string().uuid().nullable().optional(),
    })
    .optional(),
  criteria: z
    .object({
      workModes: z.array(workModeSchema).max(5).optional(),
      compFloorUsd: z.number().int().min(0).max(2_000_000).optional(),
      requiresHealthcare: z.boolean().optional(),
      excludeAgencies: z.boolean().optional(),
      employmentTypes: z.array(employmentTypeSchema).max(6).optional(),
    })
    .optional(),
  autopilot: z
    .object({
      discoveryCadence: discoveryCadenceSchema.optional(),
      matchScoreThreshold: z.number().int().min(0).max(100).optional(),
      jobSources: z.array(jobSourceConfigSchema).max(15).optional(),
      enableTriggerSourcing: z.boolean().optional(),
    })
    .optional(),
  autonomy: autonomySettingsSchema.optional(),
  gmail: z
    .object({
      permissionScope: gmailScopeSchema.optional(),
      dailySendLimit: z.number().int().min(1).max(200).optional(),
      sendWindowStart: z
        .string()
        .regex(/^\d{2}:\d{2}$/, "Use HH:MM format")
        .optional(),
      sendWindowEnd: z
        .string()
        .regex(/^\d{2}:\d{2}$/, "Use HH:MM format")
        .optional(),
      autoDetectStage: z.boolean().optional(),
      syncedLabelIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
      labelToggle: z
        .object({
          id: z.string().trim().min(1).max(120),
          name: z.string().trim().min(1).max(120),
          enabled: z.boolean(),
        })
        .optional(),
    })
    .optional(),
  integration: z
    .object({
      provider: z.enum(["exa_network", "hunter", "jsearch"]),
      autoDiscoverWarmPaths: z.boolean().optional(),
      apiKey: z.string().trim().min(8).max(300).optional(),
      clearPersonalKey: z.boolean().optional(),
    })
    .optional(),
});

export type ConfigPatchInput = z.infer<typeof configPatchSchema>;
export type SettingsPatchInput = z.infer<typeof settingsPatchSchema>;
