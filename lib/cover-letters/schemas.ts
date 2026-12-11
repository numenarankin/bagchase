import { z } from "zod";

export const styleProfileIdSchema = z.enum([
  "crisp-operator",
  "warm-craftsman",
  "executive-brief",
  "technical-memo",
]);

export const styleIntensitySchema = z.enum(["subtle", "balanced", "strict"]);

export const draftStatusSchema = z.enum(["Polishing", "Ready", "Sent"]);

export const sampleSourceTypeSchema = z.enum([
  "Cover Letter",
  "Email",
  "Executive Bio",
  "Memo / Note",
]);

export const createCoverLetterSchema = z.object({
  opportunityId: z.string().uuid().optional().nullable(),
  discoveredJobId: z.string().uuid().optional().nullable(),
  resumeVariantId: z.string().uuid().optional().nullable(),
  templateId: z.string().uuid().optional().nullable(),
  templateName: z.string().trim().max(160).default(""),
  title: z.string().trim().min(1, "Title is required").max(180),
  company: z.string().trim().min(1, "Company is required").max(140),
  role: z.string().trim().min(1, "Role is required").max(160),
  hiringManager: z.string().trim().max(120).default("Hiring Team"),
  styleProfileId: styleProfileIdSchema.default("crisp-operator"),
  intensity: styleIntensitySchema.default("balanced"),
  emphasisIds: z.array(z.string().trim().max(60)).max(12).default([]),
  customPoints: z.string().max(4000).default(""),
  originalAiContent: z.string().max(20000).nullable().optional(),
  content: z.string().max(20000),
  voiceMatchPct: z.number().int().min(0).max(100).default(0),
  status: draftStatusSchema.default("Polishing"),
  groundingMeta: z.record(z.string(), z.unknown()).optional(),
  sourceKind: z
    .enum(["ai_generated", "manual", "cliche_scrub", "restored"])
    .default("manual"),
});

export const updateCoverLetterSchema = createCoverLetterSchema
  .partial()
  .extend({
    createVersion: z.boolean().optional(),
    learnFromEdit: z.boolean().optional(),
  });

export const generateCoverLetterRequestSchema = z.object({
  opportunityId: z.string().uuid().optional().nullable(),
  discoveredJobId: z.string().uuid().optional().nullable(),
  resumeVariantId: z.string().uuid().optional().nullable(),
  templateId: z.string().uuid().optional().nullable(),
  templateBody: z.string().max(8000).optional(),
  company: z.string().trim().min(1).max(140),
  role: z.string().trim().min(1).max(160),
  hiringManager: z.string().trim().max(120).default("Hiring Team"),
  jobDescription: z.string().max(12000).optional(),
  styleProfileId: styleProfileIdSchema.default("crisp-operator"),
  intensity: styleIntensitySchema.default("balanced"),
  emphasisIds: z.array(z.string().trim().max(60)).max(12).default([]),
  customPoints: z.string().max(4000).default(""),
  avoidPhrases: z.array(z.string().trim().max(80)).max(40).optional(),
});

export const polishCoverLetterRequestSchema = z.object({
  content: z.string().trim().min(10).max(20000),
  avoidPhrases: z.array(z.string().trim().max(80)).max(40).default([]),
  styleProfileId: styleProfileIdSchema.default("crisp-operator"),
  instruction: z.string().trim().max(400).optional(),
});

export const createTemplateSchema = z.object({
  name: z.string().trim().min(1, "Template name is required").max(160),
  kind: z.enum(["template", "example"]).default("template"),
  description: z.string().trim().max(500).default(""),
  structure: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  outcomeBadge: z.string().trim().max(60).nullable().optional(),
  wordTarget: z.string().trim().max(60).default("180–230 words"),
  body: z.string().trim().min(10, "Template body is required").max(12000),
  sourceStoragePath: z.string().trim().max(500).nullable().optional(),
  sourceFileName: z.string().trim().max(255).nullable().optional(),
});

export const updateTemplateSchema = createTemplateSchema.partial();

export const createWritingSampleSchema = z.object({
  title: z.string().trim().min(1, "Sample title is required").max(160),
  sourceType: sampleSourceTypeSchema.default("Cover Letter"),
  active: z.boolean().default(true),
  fullText: z.string().trim().min(25, "Sample text should be at least 25 characters").max(25000),
  sourceStoragePath: z.string().trim().max(500).nullable().optional(),
  sourceFileName: z.string().trim().max(255).nullable().optional(),
});

export const updateWritingSampleSchema = createWritingSampleSchema.partial();

export const voiceDnaAiSchema = z.object({
  directnessScore: z.number().min(40).max(100),
  detectedPatterns: z.array(z.string()).min(2).max(5),
  toneSummary: z.string(),
  signatureOpeners: z.array(z.string()).max(4).default([]),
  signoffStyle: z.string().default("Best,"),
  sentenceRhythm: z.string().default("Crisp, varied sentences"),
  preferredTransitions: z.array(z.string()).max(5).default([]),
  vocabularyNotes: z.string().default(""),
});

export const templateExtractAiSchema = z.object({
  suggestedName: z.string().default(""),
  description: z.string().default(""),
  structure: z.array(z.string()).max(8).default([]),
  tags: z.array(z.string()).max(6).default([]),
  wordTarget: z.string().default("180–230 words"),
});

export const styleDiffRuleAiSchema = z.object({
  shouldLearn: z.boolean(),
  summary: z.string().default(""),
  sentiment: z.enum(["positive", "negative"]).default("positive"),
});
