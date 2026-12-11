import "server-only";

import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import Exa from "exa-js";
import { z } from "zod";
import { generateStructuredJson } from "@/lib/ai/openrouter";
import { getEnv, isExaConfigured, isOpenRouterConfigured } from "@/lib/env";
import { safeExternalFetch } from "@/lib/jobs/ats-feeds";
import { buildResumeExportFilename } from "@/lib/resumes/exporter";
import { mapResumeVariantRow } from "@/lib/resumes/server";
import type { ResumeVariant } from "@/lib/resumes/types";
import {
  assertSafeExternalUrlResolved,
  UnsafeUrlError,
} from "@/lib/security/encryption";
import {
  assembleBrowserPromptMarkdown,
  computeSalaryExpectation,
  getMissingApplicationProfileFields,
  normalizeApplicationProfile,
} from "./prompt-template";
import type {
  ApplicationPromptRecord,
  PreansweredQuestion,
} from "./types";

export const browserPromptRequestSchema = z.object({
  opportunityId: z.string().uuid().optional().nullable(),
  discoveredJobId: z.string().uuid().optional().nullable(),
  sourceUrl: z.string().trim().max(2000).optional().nullable(),
  rawJobDescription: z.string().trim().max(30000).optional().nullable(),
  company: z.string().trim().max(160).optional().nullable(),
  role: z.string().trim().max(200).optional().nullable(),
  resumeVariantId: z.string().uuid().optional().nullable(),
  coverLetterId: z.string().uuid().optional().nullable(),
  salaryExpectationOverride: z.string().trim().max(240).optional().nullable(),
  extraQuestions: z.string().trim().max(4000).optional().nullable(),
  saveToPipeline: z.boolean().optional().default(false),
});

export type BrowserPromptRequestInput = z.infer<
  typeof browserPromptRequestSchema
>;

export const updateBrowserPromptSchema = z.object({
  preansweredQuestions: z
    .array(
      z.object({
        id: z.string().min(1),
        question: z.string().min(1),
        answer: z.string(),
        groundingSource: z.string().default("Edited by candidate"),
      })
    )
    .optional(),
  markCopied: z.boolean().optional(),
});

export const applicationProfilePatchSchema = z.object({
  phone: z.string().trim().max(40).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(60).optional(),
  zip: z.string().trim().max(24).optional(),
  linkedinUrl: z.string().trim().max(300).optional(),
  portfolioUrl: z.string().trim().max(300).optional(),
  workAuthorizedUs: z.boolean().optional(),
  requiresSponsorship: z.boolean().optional(),
  noticePeriod: z.string().trim().max(80).optional(),
  earliestStartDate: z.string().trim().max(80).optional(),
  pronouns: z.string().trim().max(60).optional(),
  eeoPreference: z.string().trim().max(120).optional(),
});

const extractedJobSchema = z.object({
  company: z.string().default(""),
  role: z.string().default(""),
  location: z.string().default(""),
  salaryMinUsd: z.number().int().positive().nullable().optional(),
  salaryMaxUsd: z.number().int().positive().nullable().optional(),
  description: z.string().default(""),
  detectedQuestions: z.array(z.string()).default([]),
});

const screeningAnswersAiSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string(),
        answer: z.string(),
        groundingSource: z.string(),
      })
    )
    .min(3)
    .max(8),
});

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export interface HydratedExternalJob {
  company: string;
  role: string;
  location: string;
  description: string;
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
  detectedQuestions: string[];
  companyDomain: string;
  hydrationSource: "greenhouse" | "ashby" | "lever" | "exa" | "fetch" | "raw";
}

function extractDomainFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const atsHosts = [
      "boards.greenhouse.io",
      "job-boards.greenhouse.io",
      "jobs.ashbyhq.com",
      "jobs.lever.co",
      "linkedin.com",
      "myworkdayjobs.com",
    ];
    if (atsHosts.some((h) => host === h || host.endsWith(`.${h}`))) {
      return "";
    }
    return host;
  } catch {
    return "";
  }
}

/**
 * Safely hydrates a job URL after SSRF + DNS resolution validation via
 * `assertSafeExternalUrlResolved()`. Tries Greenhouse/Ashby/Lever public JSON
 * APIs first, then Exa `/contents` (`livecrawl: "preferred"`), then safe HTML fetch.
 */
export async function hydrateExternalJobFromUrl(
  sourceUrl: string,
  userId?: string | null
): Promise<HydratedExternalJob> {
  const safeUrl = await assertSafeExternalUrlResolved(sourceUrl);
  const host = safeUrl.hostname.toLowerCase();
  const segments = safeUrl.pathname.split("/").filter(Boolean);

  // 1a. Greenhouse public JSON API: boards.greenhouse.io/{slug}/jobs/{jobId}
  if (
    (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io") &&
    segments.length >= 3 &&
    segments[1] === "jobs"
  ) {
    const slug = segments[0];
    const jobId = segments[2];
    const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(jobId)}?questions=true`;
    const res = await safeExternalFetch(
      apiUrl,
      { headers: { accept: "application/json" } },
      10_000
    );
    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        content?: string;
        location?: { name?: string };
        questions?: Array<{ label?: string }>;
      };
      const detectedQuestions = (data.questions ?? [])
        .map((q) => q.label?.trim() || "")
        .filter((q) => q.length > 8)
        .slice(0, 6);
      return {
        company: slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        role: data.title || "",
        location: data.location?.name || "",
        description: stripHtmlTags(data.content || ""),
        salaryMinUsd: null,
        salaryMaxUsd: null,
        detectedQuestions,
        companyDomain: "",
        hydrationSource: "greenhouse",
      };
    }
  }

  // 1b. Lever public JSON API: jobs.lever.co/{slug}/{postingId}
  if (host === "jobs.lever.co" && segments.length >= 2) {
    const slug = segments[0];
    const postingId = segments[1];
    const apiUrl = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}/${encodeURIComponent(postingId)}`;
    const res = await safeExternalFetch(
      apiUrl,
      { headers: { accept: "application/json" } },
      10_000
    );
    if (res.ok) {
      const data = (await res.json()) as {
        text?: string;
        descriptionPlain?: string;
        description?: string;
        categories?: { location?: string };
        salaryRange?: { min?: number; max?: number };
      };
      return {
        company: slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        role: data.text || "",
        location: data.categories?.location || "",
        description:
          data.descriptionPlain || stripHtmlTags(data.description || ""),
        salaryMinUsd: data.salaryRange?.min ?? null,
        salaryMaxUsd: data.salaryRange?.max ?? null,
        detectedQuestions: [],
        companyDomain: "",
        hydrationSource: "lever",
      };
    }
  }

  // 1c. Ashby public JSON API: jobs.ashbyhq.com/{slug}/{postingId}
  if (host === "jobs.ashbyhq.com" && segments.length >= 1) {
    const slug = segments[0];
    const postingId = segments[1] ?? "";
    const apiUrl = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`;
    const res = await safeExternalFetch(
      apiUrl,
      { headers: { accept: "application/json" } },
      10_000
    );
    if (res.ok) {
      const data = (await res.json()) as {
        jobs?: Array<{
          id?: string;
          jobUrl?: string;
          title?: string;
          location?: string;
          descriptionPlain?: string;
          descriptionHtml?: string;
        }>;
      };
      const matched =
        (postingId
          ? data.jobs?.find(
              (j) => j.id === postingId || j.jobUrl?.includes(postingId)
            )
          : data.jobs?.[0]) ?? null;
      if (matched) {
        return {
          company: slug
            .replace(/[-_]+/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase()),
          role: matched.title || "",
          location: matched.location || "",
          description:
            matched.descriptionPlain ||
            stripHtmlTags(matched.descriptionHtml || ""),
          salaryMinUsd: null,
          salaryMaxUsd: null,
          detectedQuestions: [],
          companyDomain: "",
          hydrationSource: "ashby",
        };
      }
    }
  }

  // 2. Exa /contents fallback
  let rawPageText = "";
  let hydrationSource: HydratedExternalJob["hydrationSource"] = "fetch";

  if (isExaConfigured()) {
    try {
      const exa = new Exa(getEnv().exaApiKey!);
      const exaRes = await exa.getContents([safeUrl.toString()], {
        text: { maxCharacters: 12000 },
        livecrawl: "preferred",
      });
      const first = exaRes.results?.[0];
      if (first?.text && first.text.trim().length > 80) {
        rawPageText = first.text.trim();
        hydrationSource = "exa";
      }
    } catch {
      // Fall through to safe direct fetch
    }
  }

  // 3. Safe direct HTML fetch fallback
  if (!rawPageText) {
    try {
      const res = await safeExternalFetch(
        safeUrl.toString(),
        {
          headers: {
            "user-agent": "BagChase-JobHydrator/1.0",
            accept: "text/html, text/plain, application/json",
          },
        },
        10_000
      );
      if (res.ok) {
        const html = await res.text();
        rawPageText = stripHtmlTags(html).slice(0, 12000);
      }
    } catch {
      // Leave empty; caller can still proceed with URL & manual fields
    }
  }

  if (rawPageText && isOpenRouterConfigured()) {
    try {
      const { object } = await generateStructuredJson({
        tier: "fast",
        feature: "browser_prompt_hydrate_url",
        userId,
        zdr: true,
        maxOutputTokens: 4096,
        schema: extractedJobSchema,
        schemaName: "HydratedJobPosting",
        system:
          "Extract the company name, role title, location, annual USD salary min/max (if listed), clean job description summary, and any portal screening questions from the provided job posting text. Never invent facts.",
        prompt: `URL: ${safeUrl.toString()}\n\nPAGE TEXT:\n${rawPageText.slice(0, 10000)}`,
      });
      return {
        company: object.company.trim(),
        role: object.role.trim(),
        location: object.location.trim(),
        description: object.description.trim() || rawPageText.slice(0, 6000),
        salaryMinUsd: object.salaryMinUsd ?? null,
        salaryMaxUsd: object.salaryMaxUsd ?? null,
        detectedQuestions: object.detectedQuestions.slice(0, 6),
        companyDomain: extractDomainFromUrl(safeUrl.toString()),
        hydrationSource,
      };
    } catch {
      // Fall back to raw text
    }
  }

  return {
    company: "",
    role: "",
    location: "",
    description: rawPageText.slice(0, 6000),
    salaryMinUsd: null,
    salaryMaxUsd: null,
    detectedQuestions: [],
    companyDomain: extractDomainFromUrl(safeUrl.toString()),
    hydrationSource,
  };
}

export function mapApplicationPromptRow(
  row: Record<string, unknown>,
  resumeFilenameFallback = "Resume.pdf"
): ApplicationPromptRecord {
  const resumeVariantId = (row.resume_variant_id as string | null) ?? null;
  const promptMarkdown = String(row.prompt_markdown ?? "");

  // Extract the exact filename referenced in the markdown if present
  const filenameMatch = promptMarkdown.match(
    /Upload resume file `([^`]+)` when prompted/
  );
  const resumeExportFilename = filenameMatch?.[1] || resumeFilenameFallback;

  const rawQuestions = Array.isArray(row.preanswered_questions)
    ? (row.preanswered_questions as Array<Record<string, unknown>>)
    : [];

  const preansweredQuestions: PreansweredQuestion[] = rawQuestions.map(
    (q, idx) => ({
      id: String(q.id || `q-${idx + 1}`),
      question: String(q.question || ""),
      answer: String(q.answer || ""),
      groundingSource: String(q.groundingSource || "Verified Profile"),
    })
  );

  return {
    id: String(row.id),
    opportunityId: (row.opportunity_id as string | null) ?? null,
    discoveredJobId: (row.discovered_job_id as string | null) ?? null,
    sourceUrl: String(row.source_url ?? ""),
    company: String(row.company ?? ""),
    role: String(row.role ?? ""),
    resumeVariantId,
    resumeExportUrl: resumeVariantId
      ? `/api/resumes/${resumeVariantId}/export?format=docx`
      : null,
    resumeExportFilename,
    promptMarkdown,
    preansweredQuestions,
    copiedAt: (row.copied_at as string | null) ?? null,
    markedAppliedAt: (row.marked_applied_at as string | null) ?? null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

function buildFallbackScreeningQuestions(params: {
  company: string;
  role: string;
  resumeVariant: ResumeVariant | null;
  salaryExpectation: string;
  outreachHooks: string[];
  extraQuestions: string[];
}): PreansweredQuestion[] {
  const {
    company,
    role,
    resumeVariant,
    salaryExpectation,
    outreachHooks,
    extraQuestions,
  } = params;

  const hookLine = outreachHooks[0]
    ? `I was particularly drawn to ${company} given ${outreachHooks[0]}.`
    : `${company}'s mission and remote executive culture align closely with the long-term partnership I'm seeking.`;

  const summarySnippet =
    resumeVariant?.summary ||
    "I bring extensive experience supporting senior executives with complex calendaring, confidential board preparation, travel logistics, and remote cross-functional operations.";

  const toolsList =
    resumeVariant?.skills.slice(0, 8).join(", ") ||
    "Google Workspace, Microsoft 365, Slack, Notion, Zoom, and executive travel/expense systems";

  const base: PreansweredQuestion[] = [
    {
      id: "q-why-company",
      question: `Why are you interested in the ${role} role at ${company}?`,
      answer: `${hookLine} ${summarySnippet.slice(0, 260)}`,
      groundingSource: outreachHooks[0]
        ? "Exa Company Hook + Resume Summary"
        : "Resume Summary",
    },
    {
      id: "q-exec-support",
      question:
        "Describe your experience supporting C-suite executives or founders in a remote environment.",
      answer:
        resumeVariant?.experience[0]?.bullets.slice(0, 2).join(" ") ||
        summarySnippet,
      groundingSource: resumeVariant
        ? `Resume · ${resumeVariant.name}`
        : "Candidate Profile",
    },
    {
      id: "q-tools",
      question:
        "Which calendar, travel, and executive operations tools do you use daily?",
      answer: `I work daily across ${toolsList}, keeping multi-timezone schedules, travel itineraries, and leadership briefs organized asynchronously.`,
      groundingSource: resumeVariant
        ? `Resume Skills · ${resumeVariant.name}`
        : "Candidate Profile",
    },
    {
      id: "q-salary",
      question: "What are your salary expectations for this role?",
      answer: salaryExpectation,
      groundingSource: "Calibrated Search Config",
    },
  ];

  extraQuestions.forEach((q, idx) => {
    base.push({
      id: `q-extra-${idx + 1}`,
      question: q,
      answer:
        "Based on my verified resume and experience above, please review and tailor this response before submitting.",
      groundingSource: "Custom Portal Question",
    });
  });

  return base;
}

/**
 * Full server-side AI Browser Application Prompt pipeline:
 * 1. Resolves opportunity / discovered job / pasted URL (SSRF-checked) / raw JD
 * 2. Loads profile, tailored resume, active candidate_context_notes, Exa hooks, cover letter
 * 3. Generates truthful pre-answered EA portal screening questions via OpenRouter `deep`
 * 4. DETERMINISTICALLY assembles prompt markdown with mandatory safety guardrails
 * 5. Persists to `application_prompts`
 */
export async function generateBrowserApplicationPrompt(params: {
  supabase: SupabaseClient;
  userId: string;
  userEmail?: string | null;
  input: BrowserPromptRequestInput;
}): Promise<{
  id: string;
  prompt: ApplicationPromptRecord;
  promptMarkdown: string;
  preansweredQuestions: PreansweredQuestion[];
  resumeExportUrl: string | null;
  resumeExportFilename: string;
  missingProfileFields: string[];
}> {
  const { supabase, userId, userEmail, input } = params;

  // 1. Load user profile, search config, active context notes, and active voice rules in parallel
  const [profileRes, configRes, contextRes, voiceRulesRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase
      .from("search_configs")
      .select("comp_floor_usd, comp_target_usd, avoid_phrases, elevator_pitch")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("candidate_context_notes")
      .select("id, category, title, detail, impact_metric")
      .eq("user_id", userId)
      .eq("active", true)
      .neq("title", "__search_scope_preferences__")
      .limit(20),
    supabase
      .from("agent_memory_rules")
      .select("summary")
      .eq("user_id", userId)
      .eq("category", "outbound_voice")
      .eq("active", true)
      .limit(10),
  ]);

  const profileRow = (profileRes.data as Record<string, unknown> | null) ?? {};
  const configRow = (configRes.data as Record<string, unknown> | null) ?? {};
  const applicationProfile = normalizeApplicationProfile(
    profileRow.application_profile as Record<string, unknown> | null
  );
  const candidateName = String(profileRow.full_name || "");
  const replyToEmail = String(profileRow.reply_to_email || userEmail || "");
  const location = String(profileRow.location || "");
  const timezone = String(profileRow.timezone || "America/Chicago");

  // 2. Resolve job context from opportunityId / discoveredJobId / sourceUrl / rawJobDescription
  let resolvedOpportunityId: string | null = input.opportunityId ?? null;
  let resolvedDiscoveredJobId: string | null = input.discoveredJobId ?? null;
  let company = input.company?.trim() || "";
  let role = input.role?.trim() || "";
  let sourceUrl = input.sourceUrl?.trim() || "";
  let jdText = input.rawJobDescription?.trim() || "";
  let companyDomain = "";
  let salaryMinUsd: number | null = null;
  let salaryMaxUsd: number | null = null;
  let preferredResumeId: string | null = input.resumeVariantId ?? null;
  let detectedPortalQuestions: string[] = [];

  if (resolvedOpportunityId) {
    const { data: opp } = await supabase
      .from("opportunities")
      .select("*")
      .eq("id", resolvedOpportunityId)
      .eq("user_id", userId)
      .maybeSingle();

    if (opp) {
      company = company || String(opp.company ?? "");
      role = role || String(opp.role ?? "");
      sourceUrl = sourceUrl || String(opp.job_url ?? "");
      companyDomain = String(opp.company_domain ?? "");
      salaryMinUsd = (opp.salary_min_usd as number | null) ?? null;
      salaryMaxUsd = (opp.salary_max_usd as number | null) ?? null;
      preferredResumeId =
        preferredResumeId ||
        (opp.tailored_resume_id as string | null) ||
        (opp.resume_variant_id as string | null);
      if (opp.discovered_job_id) {
        resolvedDiscoveredJobId = String(opp.discovered_job_id);
      }
    }
  }

  if (resolvedDiscoveredJobId) {
    const { data: job } = await supabase
      .from("discovered_jobs")
      .select("*")
      .eq("id", resolvedDiscoveredJobId)
      .eq("user_id", userId)
      .maybeSingle();

    if (job) {
      company = company || String(job.company ?? "");
      role = role || String(job.title ?? "");
      sourceUrl =
        sourceUrl || String(job.apply_url ?? job.canonical_url ?? "");
      companyDomain = companyDomain || String(job.company_domain ?? "");
      salaryMinUsd = salaryMinUsd ?? (job.salary_min_usd as number | null);
      salaryMaxUsd = salaryMaxUsd ?? (job.salary_max_usd as number | null);
      jdText = jdText || String(job.description ?? job.agent_summary ?? "");
      preferredResumeId =
        preferredResumeId ||
        (job.recommended_resume_variant_id as string | null);
    }
  }

  // Hydrate external URL when sourceUrl is supplied without JD text
  if (sourceUrl && jdText.length < 100) {
    const hydrated = await hydrateExternalJobFromUrl(sourceUrl, userId);
    company = company || hydrated.company;
    role = role || hydrated.role;
    jdText = jdText || hydrated.description;
    companyDomain = companyDomain || hydrated.companyDomain;
    salaryMinUsd = salaryMinUsd ?? hydrated.salaryMinUsd;
    salaryMaxUsd = salaryMaxUsd ?? hydrated.salaryMaxUsd;
    detectedPortalQuestions = hydrated.detectedQuestions;
  } else if (sourceUrl) {
    // Still validate sourceUrl for SSRF/scheme safety even when JD text was supplied
    await assertSafeExternalUrlResolved(sourceUrl);
  }

  company = company || "Target Company";
  role = role || "Executive Assistant";

  // 3. Load resume variant (selected -> opportunity tailored -> default -> latest)
  let resumeVariant: ResumeVariant | null = null;
  const targetResumeId =
    preferredResumeId ||
    (profileRow.default_resume_variant_id as string | null);

  if (targetResumeId) {
    const { data: rv } = await supabase
      .from("resume_variants")
      .select("*")
      .eq("id", targetResumeId)
      .eq("user_id", userId)
      .maybeSingle();
    if (rv) resumeVariant = mapResumeVariantRow(rv as Record<string, unknown>);
  }

  if (!resumeVariant) {
    const { data: fallbackRv } = await supabase
      .from("resume_variants")
      .select("*")
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (fallbackRv) {
      resumeVariant = mapResumeVariantRow(fallbackRv as Record<string, unknown>);
    }
  }

  // 4. Load optional cover letter & Exa company_profiles outreach_hooks
  let coverLetterText: string | null = null;
  if (input.coverLetterId) {
    const { data: cl } = await supabase
      .from("cover_letters")
      .select("content")
      .eq("id", input.coverLetterId)
      .eq("user_id", userId)
      .maybeSingle();
    if (cl?.content) coverLetterText = String(cl.content);
  } else if (resolvedOpportunityId) {
    const { data: cl } = await supabase
      .from("cover_letters")
      .select("content")
      .eq("opportunity_id", resolvedOpportunityId)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (cl?.content) coverLetterText = String(cl.content);
  }

  let outreachHooks: string[] = [];
  if (companyDomain) {
    const { data: cp } = await supabase
      .from("company_profiles")
      .select("outreach_hooks, summary")
      .eq("company_domain", companyDomain)
      .maybeSingle();
    if (cp && Array.isArray(cp.outreach_hooks)) {
      outreachHooks = cp.outreach_hooks
        .map((h) =>
          typeof h === "string"
            ? h
            : typeof h === "object" && h !== null
              ? String(
                  (h as { hook?: string; summary?: string; title?: string })
                    .hook ??
                    (h as { summary?: string }).summary ??
                    (h as { title?: string }).title ??
                    ""
                )
              : ""
        )
        .filter(Boolean)
        .slice(0, 4);
    }
  }

  // 5. Calibrate salary expectation & parse extra questions
  const salaryExpectation = computeSalaryExpectation({
    jobMinUsd: salaryMinUsd,
    jobMaxUsd: salaryMaxUsd,
    compFloorUsd: (configRow.comp_floor_usd as number | null) ?? null,
    compTargetUsd: (configRow.comp_target_usd as number | null) ?? null,
    override: input.salaryExpectationOverride,
  });

  const extraQuestionsList = [
    ...detectedPortalQuestions,
    ...(input.extraQuestions || "")
      .split(/\r?\n+/)
      .map((line) => line.replace(/^[-*•\d.)]+\s*/, "").trim())
      .filter((line) => line.length > 6),
  ].slice(0, 6);

  // 6. Generate pre-answered EA portal screening questions via OpenRouter `deep`
  let preansweredQuestions: PreansweredQuestion[];
  const activeNotes = (contextRes.data ?? []) as Array<{
    id: string;
    category: string;
    title: string;
    detail: string;
    impact_metric: string | null;
  }>;
  const voiceRules = (voiceRulesRes.data ?? []).map((r) =>
    String((r as { summary: string }).summary)
  );
  const avoidPhrases = Array.isArray(configRow.avoid_phrases)
    ? configRow.avoid_phrases.map(String)
    : [];

  if (isOpenRouterConfigured()) {
    try {
      const { object } = await generateStructuredJson({
        tier: "deep",
        feature: "browser_prompt_screening_answers",
        userId,
        zdr: true,
        maxOutputTokens: 4096,
        schema: screeningAnswersAiSchema,
        schemaName: "PortalScreeningAnswers",
        system: [
          "You write concise, natural, truthful first-person answers to job-application portal screening questions for a candidate.",
          "STRICT TRUTHFULNESS RULES:",
          "- Cite ONLY employers, titles, tools, metrics, and stories explicitly present in the candidate's resume, active context notes, or profile below.",
          "- NEVER fabricate dates, employers, titles, certifications, tools, or metrics.",
          "- Keep each answer 2–4 crisp, human sentences (no robotic buzzwords).",
          avoidPhrases.length > 0
            ? `- Avoid these clichés: ${avoidPhrases.join(", ")}.`
            : "",
          voiceRules.length > 0
            ? `- Candidate voice rules:\n${voiceRules.map((r) => `  • ${r}`).join("\n")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
        prompt: [
          `TARGET COMPANY: ${company}`,
          `TARGET ROLE: ${role}`,
          outreachHooks.length > 0
            ? `EXA COMPANY HOOKS:\n${outreachHooks.map((h) => `- ${h}`).join("\n")}`
            : "",
          jdText ? `JOB DESCRIPTION:\n${jdText.slice(0, 6000)}` : "",
          `CALIBRATED SALARY EXPECTATION: ${salaryExpectation}`,
          "",
          "=== VERIFIED CANDIDATE RESUME ===",
          resumeVariant
            ? [
                `Name: ${resumeVariant.candidateName || candidateName}`,
                `Headline: ${resumeVariant.headline}`,
                `Summary: ${resumeVariant.summary}`,
                `Skills: ${resumeVariant.skills.join(", ")}`,
                ...resumeVariant.experience.map(
                  (e) =>
                    `${e.role} @ ${e.company} (${e.period}): ${e.bullets.join(" | ")}`
                ),
              ].join("\n")
            : `Name: ${candidateName}\nHeadline: ${String(profileRow.headline ?? "")}`,
          "",
          "=== ACTIVE CANDIDATE CONTEXT NOTES ===",
          activeNotes.length > 0
            ? activeNotes
                .map(
                  (n) =>
                    `[${n.category}] ${n.title}: ${n.detail}${n.impact_metric ? ` (${n.impact_metric})` : ""}`
                )
                .join("\n")
            : "None",
          "",
          "Generate answers for these core EA portal questions:",
          `1. Why are you interested in ${company}?`,
          "2. Describe your experience supporting C-suite executives or founders.",
          "3. What calendar, travel, and executive operations tools do you use?",
          "4. What are your salary expectations?",
          ...extraQuestionsList.map((q, idx) => `${idx + 5}. ${q}`),
        ]
          .filter(Boolean)
          .join("\n"),
      });

      preansweredQuestions = object.questions.map((q, idx) => ({
        id: `q-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
        question: q.question.trim(),
        answer: q.answer.trim(),
        groundingSource: q.groundingSource.trim() || "Resume & Context",
      }));
    } catch {
      preansweredQuestions = buildFallbackScreeningQuestions({
        company,
        role,
        resumeVariant,
        salaryExpectation,
        outreachHooks,
        extraQuestions: extraQuestionsList,
      });
    }
  } else {
    preansweredQuestions = buildFallbackScreeningQuestions({
      company,
      role,
      resumeVariant,
      salaryExpectation,
      outreachHooks,
      extraQuestions: extraQuestionsList,
    });
  }

  // 7. DETERMINISTICALLY assemble final prompt markdown (mandatory guardrails ALWAYS verbatim)
  const resumeExportFilename = resumeVariant
    ? buildResumeExportFilename(resumeVariant, "docx")
    : `${(candidateName || "Candidate").replace(/[^a-zA-Z0-9]+/g, "_")}_Resume.pdf`;

  const resumeHighlights = resumeVariant
    ? [
        ...resumeVariant.highlights,
        ...resumeVariant.experience
          .flatMap((e) => e.bullets.slice(0, 1))
          .slice(0, 3),
      ].slice(0, 5)
    : [];

  const promptMarkdown = assembleBrowserPromptMarkdown({
    sourceUrl,
    company,
    role,
    candidateName: candidateName || resumeVariant?.candidateName || "",
    email: replyToEmail,
    location,
    timezone,
    applicationProfile,
    salaryExpectation,
    resumeFilename: resumeExportFilename,
    resumeHighlights,
    coverLetterText,
    preansweredQuestions,
  });

  // 8. Optionally create a Pipeline Opportunity if requested and none exists
  if (input.saveToPipeline && !resolvedOpportunityId) {
    const { data: codeData } = await supabase.rpc("allocate_opportunity_code", {
      p_user_id: userId,
    });
    const code =
      typeof codeData === "string" && codeData
        ? codeData
        : `BC-${Math.floor(100 + Math.random() * 900)}`;

    const { data: createdOpp } = await supabase
      .from("opportunities")
      .insert({
        user_id: userId,
        code,
        discovered_job_id: resolvedDiscoveredJobId,
        stage: "Saved",
        company,
        company_domain: companyDomain,
        role,
        location: location || "Remote",
        job_url: sourceUrl,
        salary_min_usd: salaryMinUsd,
        salary_max_usd: salaryMaxUsd,
        resume_variant_id: resumeVariant?.id ?? null,
      })
      .select("id")
      .maybeSingle();

    if (createdOpp?.id) {
      resolvedOpportunityId = String(createdOpp.id);
    }
  }

  // 9. Persist to `application_prompts`
  const { data: savedRow, error: saveError } = await supabase
    .from("application_prompts")
    .insert({
      user_id: userId,
      opportunity_id: resolvedOpportunityId,
      discovered_job_id: resolvedDiscoveredJobId,
      source_url: sourceUrl,
      company,
      role,
      resume_variant_id: resumeVariant?.id ?? null,
      prompt_markdown: promptMarkdown,
      preanswered_questions: preansweredQuestions,
    })
    .select("*")
    .single();

  if (saveError || !savedRow) {
    throw new Error(saveError?.message || "Failed to persist application prompt");
  }

  const promptRecord = mapApplicationPromptRow(
    savedRow as Record<string, unknown>,
    resumeExportFilename
  );

  const missingProfileFields = getMissingApplicationProfileFields(
    applicationProfile,
    candidateName || resumeVariant?.candidateName || "",
    replyToEmail
  );

  return {
    id: promptRecord.id,
    prompt: promptRecord,
    promptMarkdown: promptRecord.promptMarkdown,
    preansweredQuestions: promptRecord.preansweredQuestions,
    resumeExportUrl: promptRecord.resumeExportUrl,
    resumeExportFilename,
    missingProfileFields,
  };
}

export { UnsafeUrlError };
