import { z } from "zod";

export const resumeExperienceSchema = z.object({
  id: z.string().trim().min(1).max(80),
  company: z.string().trim().max(160),
  role: z.string().trim().max(160),
  period: z.string().trim().max(100).default(""),
  location: z.string().trim().max(120).default(""),
  bullets: z.array(z.string().trim().min(1).max(600)).max(20).default([]),
});

export const resumeEducationSchema = z.object({
  id: z.string().trim().max(80).optional(),
  school: z.string().trim().min(1).max(160),
  degree: z.string().trim().max(200).default(""),
  year: z.string().trim().max(40).default(""),
  detail: z.string().trim().max(300).optional(),
});

export const createResumeVariantSchema = z.object({
  name: z.string().trim().min(1, "Variant name is required").max(120),
  shortName: z.string().trim().max(60).optional(),
  version: z.string().trim().min(1).max(40).default("v1.0"),
  archetype: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .default("C-Suite Executive Assistant"),
  candidateName: z.string().trim().max(120).default(""),
  headline: z.string().trim().max(220).default(""),
  contactLine: z.string().trim().max(260).default(""),
  summary: z.string().trim().max(2500).default(""),
  skills: z.array(z.string().trim().min(1).max(80)).max(60).default([]),
  highlights: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  experience: z.array(resumeExperienceSchema).max(20).default([]),
  education: z.array(resumeEducationSchema).max(10).default([]),
  isDefault: z.boolean().optional(),
  sourceStoragePath: z.string().trim().max(500).nullable().optional(),
  sourceFileName: z.string().trim().max(255).nullable().optional(),
  sourceMimeType: z.string().trim().max(160).nullable().optional(),
  rawText: z.string().max(80000).nullable().optional(),
  changeSummary: z.string().trim().max(200).optional(),
});

export const updateResumeVariantSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  shortName: z.string().trim().max(60).optional(),
  version: z.string().trim().min(1).max(40).optional(),
  archetype: z.string().trim().min(1).max(60).optional(),
  candidateName: z.string().trim().max(120).optional(),
  headline: z.string().trim().max(220).optional(),
  contactLine: z.string().trim().max(260).optional(),
  summary: z.string().trim().max(2500).optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(60).optional(),
  highlights: z.array(z.string().trim().min(1).max(300)).max(10).optional(),
  experience: z.array(resumeExperienceSchema).max(20).optional(),
  education: z.array(resumeEducationSchema).max(10).optional(),
  isDefault: z.boolean().optional(),
  createRevision: z.boolean().optional(),
  changeSummary: z.string().trim().max(200).optional(),
});

export const scoreResumeRequestSchema = z
  .object({
    variantId: z.string().uuid(),
    opportunityId: z.string().uuid().optional().nullable(),
    discoveredJobId: z.string().uuid().optional().nullable(),
    useAi: z.boolean().optional().default(true),
  })
  .refine(
    (data) => Boolean(data.opportunityId || data.discoveredJobId),
    "Provide either opportunityId or discoveredJobId."
  );

export const customTargetJobSchema = z.object({
  company: z.string().trim().min(1, "Company is required").max(160),
  title: z.string().trim().min(1, "Role title is required").max(200),
  description: z.string().trim().min(20, "Paste at least 20 characters of the job description").max(20000),
  location: z.string().trim().max(120).optional(),
});

export const tailorSuggestRequestSchema = z
  .object({
    baseVariantId: z.string().uuid(),
    opportunityId: z.string().uuid().optional().nullable(),
    discoveredJobId: z.string().uuid().optional().nullable(),
    customJob: customTargetJobSchema.optional().nullable(),
    forceRegenerate: z.boolean().optional().default(false),
  })
  .refine(
    (data) => Boolean(data.opportunityId || data.discoveredJobId || data.customJob),
    "Provide an opportunityId, discoveredJobId, or customJob."
  );

export const inlineTweakApplySchema = z.object({
  id: z.string().min(1),
  roleId: z.string().default("custom"),
  sectionLabel: z.string().min(1),
  title: z.string().min(1),
  rationale: z.string().default(""),
  groundedIn: z.string().default(""),
  scoreLift: z.number().int().min(1).max(8).default(2),
  before: z.string().default(""),
  after: z.string().min(1),
  target: z.union([
    z.object({ kind: z.literal("summary") }),
    z.object({
      kind: z.literal("experience"),
      experienceId: z.string().min(1),
      bulletIndex: z.number().int().min(0),
      label: z.string().default(""),
    }),
    z.object({
      kind: z.literal("skills"),
      addSkills: z.array(z.string()),
    }),
  ]),
});

export const tailorApplyRequestSchema = z
  .object({
    baseVariantId: z.string().uuid(),
    opportunityId: z.string().uuid().optional().nullable(),
    discoveredJobId: z.string().uuid().optional().nullable(),
    customJob: customTargetJobSchema.optional().nullable(),
    tweakIds: z.array(z.string().uuid()).optional(),
    customTweaks: z.array(inlineTweakApplySchema).optional(),
  })
  .refine(
    (data) =>
      Boolean(
        (data.opportunityId || data.discoveredJobId) &&
          data.tweakIds &&
          data.tweakIds.length > 0
      ) ||
      Boolean(data.customJob && data.customTweaks && data.customTweaks.length > 0),
    "Select at least one tweak to apply."
  );

export const contextCategorySchema = z.enum([
  "highlights",
  "skills",
  "preferences",
  "dealbreakers",
  "goals",
  "notes",
]);

export const createContextNoteSchema = z.object({
  category: contextCategorySchema,
  title: z.string().trim().min(1, "Title is required").max(160),
  detail: z.string().trim().max(2500).default(""),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
  matchKeywords: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
  impactWeight: z.number().int().min(1).max(4).default(2),
  severity: z.enum(["hard", "soft"]).default("soft"),
  impactMetric: z.string().trim().max(120).nullable().optional(),
  active: z.boolean().default(true),
});

export const updateContextNoteSchema = createContextNoteSchema.partial();

export const parsedResumeAiSchema = z.object({
  candidateName: z.string().default(""),
  headline: z.string().default(""),
  contactLine: z.string().default(""),
  suggestedArchetype: z.string().default("C-Suite Executive Assistant"),
  summary: z.string().default(""),
  skills: z.array(z.string()).default([]),
  highlights: z.array(z.string()).default([]),
  experience: z
    .array(
      z.object({
        company: z.string(),
        role: z.string(),
        period: z.string().default(""),
        location: z.string().default(""),
        bullets: z.array(z.string()).default([]),
      })
    )
    .default([]),
  education: z
    .array(
      z.object({
        school: z.string(),
        degree: z.string().default(""),
        year: z.string().default(""),
        detail: z.string().optional(),
      })
    )
    .default([]),
});

export const aiTailorOutputSchema = z.object({
  overallScore: z.number().min(0).max(100),
  skillsScore: z.number().min(0).max(100),
  scopeScore: z.number().min(0).max(100),
  contextScore: z.number().min(0).max(100),
  strengths: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string(),
        source: z.enum(["resume", "context", "both"]),
      })
    )
    .max(4),
  gaps: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string(),
        source: z.enum(["resume", "context", "both"]),
      })
    )
    .max(3),
  tweaks: z
    .array(
      z.object({
        sectionKind: z.enum(["summary", "experience", "skills"]),
        sectionLabel: z.string(),
        experienceId: z.string().nullable().optional(),
        bulletIndex: z.number().int().min(0).nullable().optional(),
        addSkills: z.array(z.string()).optional(),
        title: z.string(),
        rationale: z.string(),
        groundedIn: z.string(),
        sourceContextNoteId: z.string().nullable().optional(),
        scoreLift: z.number().int().min(1).max(8),
        before: z.string(),
        after: z.string(),
      })
    )
    .min(1)
    .max(6),
});

export const aiScoreOutputSchema = z.object({
  overallScore: z.number().min(0).max(100),
  skillsScore: z.number().min(0).max(100),
  scopeScore: z.number().min(0).max(100),
  contextScore: z.number().min(0).max(100),
  strengths: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string(),
        source: z.enum(["resume", "context", "both"]),
      })
    )
    .max(4),
  gaps: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string(),
        source: z.enum(["resume", "context", "both"]),
      })
    )
    .max(3),
});
