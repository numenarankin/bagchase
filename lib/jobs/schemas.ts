import { z } from "zod";

export const remoteVerificationSchema = z.enum([
  "true_remote",
  "state_restricted",
  "hybrid_disguised",
  "onsite",
  "unclear",
]);

export const remoteStatusSchema = z.enum(["Remote", "Hybrid", "On-site"]);

export const employmentTypeSchema = z.enum([
  "w2_full_time",
  "w2_part_time",
  "contract_1099",
  "fractional",
  "unclear",
]);

export const healthcareStatusSchema = z.enum(["confirmed", "unlisted", "none"]);

export const employerKindSchema = z.enum([
  "direct_hire",
  "staffing_agency",
  "va_agency",
]);

export const connectionTierSchema = z.enum([
  "direct_1st",
  "inferred_2nd_bridge",
  "shared_affinity",
  "cold",
]);

export const eaExtractionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().min(1).max(160),
  companyStage: z.string().trim().max(120).nullable().optional(),
  location: z.string().trim().max(160).default("US Remote"),
  remoteStatus: remoteStatusSchema,
  remoteVerification: remoteVerificationSchema,
  employmentType: employmentTypeSchema,
  healthcareStatus: healthcareStatusSchema,
  employerKind: employerKindSchema,
  salaryMinUsd: z.number().int().min(0).max(2_000_000).nullable().optional(),
  salaryMaxUsd: z.number().int().min(0).max(2_000_000).nullable().optional(),
  compRawText: z.string().trim().max(240).nullable().optional(),
  benefitsSummary: z.string().trim().max(500).nullable().optional(),
  responsibilities: z.array(z.string().trim().min(1).max(280)).max(8).default([]),
  requirements: z.array(z.string().trim().min(1).max(280)).max(8).default([]),
  skills: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
});

export type EaExtractionOutput = z.infer<typeof eaExtractionSchema>;

export const dualAxisScoringSchema = z.object({
  fitScore: z.number().int().min(0).max(100),
  matchBreakdown: z.object({
    roleFit: z.number().int().min(0).max(100),
    compensationFit: z.number().int().min(0).max(100),
    benefitsAndHealthcare: z.number().int().min(0).max(100),
    remoteAndLocation: z.number().int().min(0).max(100),
    cultureAndRedFlags: z.number().int().min(0).max(100),
  }),
  agentSummary: z.string().trim().min(1).max(260),
  agentRationale: z.string().trim().min(1).max(1200),
  matchStrengths: z.array(z.string().trim().min(1).max(220)).min(1).max(6),
  matchGaps: z.array(z.string().trim().min(1).max(220)).max(6).default([]),
  fitSummary: z.string().trim().max(260).optional(),
  recommendedResumeName: z.string().trim().max(120).nullable().optional(),
});

export type DualAxisScoringOutput = z.infer<typeof dualAxisScoringSchema>;

export const memoryConsolidationSchema = z.object({
  action: z.enum(["merge", "supersede", "create"]),
  targetRuleId: z.string().trim().nullable().optional(),
  sentiment: z.enum(["positive", "negative"]),
  summary: z.string().trim().min(4).max(260),
  structuredRule: z
    .object({
      kind: z.string().trim().max(60).optional(),
      field: z.string().trim().max(60).optional(),
      operator: z.string().trim().max(40).optional(),
      value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
      scoreDelta: z.number().int().min(-40).max(40).optional(),
    })
    .optional(),
});

export type MemoryConsolidationOutput = z.infer<typeof memoryConsolidationSchema>;

export const importUrlRequestSchema = z
  .object({
    url: z.string().trim().url().max(2048).optional().or(z.literal("")),
    rawJd: z.string().trim().max(40_000).optional(),
    company: z.string().trim().max(160).optional(),
    title: z.string().trim().max(200).optional(),
  })
  .refine(
    (data) => Boolean((data.url && data.url.length > 0) || (data.rawJd && data.rawJd.length >= 20)),
    {
      message: "Provide either a valid job URL or at least 20 characters of pasted job description text.",
    }
  );

export const previewUrlRequestSchema = z.object({
  url: z.string().trim().url().max(2048),
});

export const jobPatchSchema = z.object({
  status: z.enum(["inbox", "pipeline", "dismissed"]).optional(),
  isExpired: z.boolean().optional(),
});

export const jobFeedbackRequestSchema = z.object({
  sentiment: z.enum(["positive", "negative"]),
  userScore: z.number().int().min(0).max(100).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  note: z.string().trim().max(2000).default(""),
});

export const memoryRulePatchSchema = z.object({
  summary: z.string().trim().min(3).max(400).optional(),
  sentiment: z.enum(["positive", "negative"]).optional(),
  active: z.boolean().optional(),
  promoteToDealbreaker: z.boolean().optional(),
});

export const scanRequestSchema = z.object({
  channels: z
    .array(z.enum(["ats_feeds", "exa_ats", "linkedin_jobs", "exa_general", "firecrawl", "composio_jobs"]))
    .optional(),
  maxJobs: z.number().int().min(1).max(500).optional(),
});

export const batchJobScoreItemSchema = z.object({
  index: z.number().int().min(0),
  fitScore: z.number().int().min(0).max(100),
  roleFit: z.number().int().min(0).max(100),
  compensationFit: z.number().int().min(0).max(100),
  benefitsAndHealthcare: z.number().int().min(0).max(100),
  remoteAndLocation: z.number().int().min(0).max(100),
  cultureAndRedFlags: z.number().int().min(0).max(100),
  remoteVerification: remoteVerificationSchema.optional(),
  employmentType: employmentTypeSchema.optional(),
  healthcareStatus: healthcareStatusSchema.optional(),
  employerKind: employerKindSchema.optional(),
  agentSummary: z.string().trim().min(1).max(240),
  agentRationale: z.string().trim().min(1).max(600),
  matchStrengths: z.array(z.string().trim().min(1).max(180)).min(1).max(4),
  matchGaps: z.array(z.string().trim().min(1).max(180)).max(4).default([]),
  recommendedResumeName: z.string().trim().max(120).nullable().optional(),
});

export const batchDualAxisScoringSchema = z.object({
  evaluations: z.array(batchJobScoreItemSchema),
});
