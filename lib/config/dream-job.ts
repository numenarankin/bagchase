import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  generateEmbedding,
  generateStructuredJson,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import {
  DEFAULT_AUTONOMY_SETTINGS,
  DEFAULT_GMAIL_LABELS,
  DEFAULT_JOB_SOURCES,
  DEFAULT_SCORING_WEIGHTS,
  fromDbDiscoveryCadence,
  fromDbJobSources,
  fromDbMirroringIntensity,
  fromDbResumeExportFormat,
  fromDbTailoringAggressiveness,
  INITIAL_AFFILIATIONS,
  INITIAL_APPLICATION_PROFILE,
  INITIAL_SEARCH_CONFIG,
  normalizeAffiliations,
  normalizeApplicationProfile,
  normalizeAutonomySettings,
  normalizeDreamJobRubric,
  normalizeScoringWeights,
} from "@/lib/config/data";
import type {
  CompanyStageOption,
  ConfigWorkspaceHydration,
  DealbreakerItem,
  DreamJobRubric,
  EmploymentTypeOption,
  ExperienceHighlightItem,
  GmailLabelOption,
  GmailScope,
  IntegrationStatusKind,
  MemoryRuleCategory,
  MemoryRuleItem,
  MemoryRuleOrigin,
  ProseTone,
  ResumeVariantSummary,
  RoleLevelOption,
  SearchConfigState,
  SettingsWorkspaceHydration,
  WorkModeOption,
} from "@/lib/config/types";
import {
  getEnv,
  isComposioConfigured,
  isEncryptionConfigured,
  isExaConfigured,
  isHunterConfigured,
  isJSearchConfigured,
  isOpenRouterConfigured,
  isSupabaseConfigured,
} from "@/lib/env";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import { checkJSearchSpendLimit, getWeeklyApiSpend } from "@/lib/usage/ledger";

const distillOutputSchema = z.object({
  mustHaves: z
    .array(z.string().trim().min(1).max(160))
    .min(2)
    .max(8)
    .describe("Concrete non-negotiable requirements extracted from the prompt."),
  idealTraits: z
    .array(z.string().trim().min(1).max(160))
    .min(2)
    .max(8)
    .describe("Strong positive traits, executive style, or scope preferences."),
  redFlags: z
    .array(z.string().trim().min(1).max(160))
    .min(2)
    .max(8)
    .describe("Dealbreakers, agency/staffing flags, or mismatches to avoid."),
  searchQueries: z
    .array(z.string().trim().min(1).max(180))
    .min(2)
    .max(6)
    .describe(
      "Natural-language search queries for Exa and LinkedIn Jobs discovery."
    ),
  inferredCompFloorUsd: z
    .number()
    .int()
    .min(30_000)
    .max(1_000_000)
    .nullable()
    .optional(),
  inferredTitles: z.array(z.string().trim().min(1).max(100)).max(6).optional(),
});

export interface DreamJobDistillationResult {
  rubric: DreamJobRubric;
  embedding: number[] | null;
  embeddingVectorLiteral: string | null;
  inferredCompFloorUsd?: number | null;
  inferredTitles?: string[];
  mode: "openrouter" | "fallback";
  modelId: string | null;
  warning?: string;
}

function dedupeStrings(items: string[], max = 8): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Deterministic EA-aware rubric extractor used when `OPENROUTER_API_KEY` is not
 * yet configured or if OpenRouter is temporarily unavailable.
 */
export function extractDeterministicRubric(prompt: string): {
  rubric: DreamJobRubric;
  inferredCompFloorUsd: number | null;
  inferredTitles: string[];
} {
  const text = prompt.trim();
  const lower = text.toLowerCase();

  const mustHaves: string[] = [];
  const idealTraits: string[] = [];
  const redFlags: string[] = [];
  const inferredTitles: string[] = [];

  if (/\bremote\b|\bwfh\b|\bwork from home\b/.test(lower)) {
    mustHaves.push("100% US Remote (true remote, not disguised hybrid)");
  }
  if (/\bw-?2\b|\bfull[- ]?time\b|\bsalaried\b/.test(lower)) {
    mustHaves.push("W-2 Full-Time salaried employment");
  }
  if (/\bhealth\b|\bmedical\b|\bdental\b|\bbenefits\b|\bvision\b/.test(lower)) {
    mustHaves.push("Confirmed medical, dental & vision healthcare benefits");
  }
  if (/\bdirect[- ]?hire\b|\bno (va|staffing|agenc)/.test(lower)) {
    mustHaves.push("Direct hire employer (not a VA or staffing agency)");
  }

  // Parse dollar comp mentions e.g. "$95k", "$95,000", "$110k-$130k", "$45/hr"
  let inferredCompFloorUsd: number | null = null;
  const annualMatch = text.match(/\$\s?(\d{2,3})(?:,(\d{3})|\s?k)\b/i);
  if (annualMatch) {
    const num = Number.parseInt(annualMatch[1], 10);
    const full = annualMatch[2]
      ? Number.parseInt(`${annualMatch[1]}${annualMatch[2]}`, 10)
      : num * 1000;
    if (Number.isFinite(full) && full >= 40_000 && full <= 500_000) {
      inferredCompFloorUsd = full;
      mustHaves.push(
        `Annual base compensation of $${full.toLocaleString("en-US")}+`
      );
    }
  } else {
    const hourlyMatch = text.match(/\$\s?(\d{2,3})(?:\.\d+)?\s*\/\s*h/i);
    if (hourlyMatch) {
      const hr = Number.parseInt(hourlyMatch[1], 10);
      if (Number.isFinite(hr) && hr >= 25 && hr <= 250) {
        inferredCompFloorUsd = Math.round(hr * 2080);
        mustHaves.push(`Equivalent pay ≥ $${inferredCompFloorUsd.toLocaleString("en-US")}/yr (~$${hr}/hr)`);
      }
    }
  }

  // Titles
  if (/senior executive assistant|\bsr\.?\s*ea\b/.test(lower)) {
    inferredTitles.push("Senior Executive Assistant");
  }
  if (/executive assistant|\bea\b/.test(lower)) {
    inferredTitles.push("Executive Assistant");
  }
  if (/executive partner/.test(lower)) {
    inferredTitles.push("Executive Partner");
  }
  if (/chief of staff/.test(lower)) {
    inferredTitles.push("Chief of Staff");
  }
  if (/executive operations|operations/.test(lower)) {
    inferredTitles.push("Executive Operations Manager");
  }
  if (inferredTitles.length === 0) {
    inferredTitles.push("Executive Assistant", "Senior Executive Assistant");
  }

  // Ideal traits
  if (/\bceo\b|\bfounder\b|\bc-?suite\b|\bpresident\b/.test(lower)) {
    idealTraits.push("Direct 1:1 partnership with CEO, Founder, or C-Suite executive");
  }
  if (/\bcalendar\b|\bboard\b|\btravel\b|\boffsite\b/.test(lower)) {
    idealTraits.push("Ownership of complex calendaring, travel & board prep");
  }
  if (/\btrust\b|\bautonom\b|\bstrategic\b|\bcollaborat\b|\bwarm\b/.test(lower)) {
    idealTraits.push("High-trust, collaborative leadership culture");
  }
  if (idealTraits.length < 2) {
    idealTraits.push(
      "Clear executive scope with proactive operational ownership",
      "Transparent compensation range and benefits listed upfront"
    );
  }

  // Red flags
  if (/\bva\b|\bstaffing\b|\bagenc|\bbelay\b|\bboldly\b/.test(lower)) {
    redFlags.push("VA agency or third-party staffing mill placement");
  } else {
    redFlags.push("Virtual assistant / staffing agency listings");
  }
  if (/\b1099\b|\bcontract/.test(lower) || /\bw-?2\b/.test(lower)) {
    redFlags.push("1099 contractor engagement without W-2 healthcare benefits");
  }
  if (/\bremote\b/.test(lower)) {
    redFlags.push("Hybrid or mandatory in-office days disguised as remote");
  }
  if (inferredCompFloorUsd) {
    redFlags.push(
      `Pay below $${inferredCompFloorUsd.toLocaleString("en-US")}/yr floor`
    );
  }

  if (mustHaves.length < 2) {
    mustHaves.push(
      "Aligned role scope matching candidate's Dream Job prompt",
      "Direct-hire employer with transparent compensation"
    );
  }

  const primaryTitle = inferredTitles[0] ?? "Executive Assistant";
  const remoteToken = /\bremote\b/.test(lower) ? "US remote" : "";
  const compToken = inferredCompFloorUsd
    ? `$${Math.round(inferredCompFloorUsd / 1000)}k+`
    : "";

  const searchQueries = dedupeStrings(
    [
      `${remoteToken} ${primaryTitle} W-2 benefits direct hire`.replace(/\s+/g, " ").trim(),
      `${primaryTitle} to CEO Founder ${remoteToken} ${compToken}`.replace(/\s+/g, " ").trim(),
      `Senior Executive Assistant ${remoteToken} full-time medical dental vision`.replace(/\s+/g, " ").trim(),
      `Executive Partner ${remoteToken} direct hire`.replace(/\s+/g, " ").trim(),
    ],
    5
  );

  return {
    rubric: {
      mustHaves: dedupeStrings(mustHaves, 7),
      idealTraits: dedupeStrings(idealTraits, 6),
      redFlags: dedupeStrings(redFlags, 6),
      searchQueries,
    },
    inferredCompFloorUsd,
    inferredTitles: dedupeStrings(inferredTitles, 5),
  };
}

/**
 * Distills a plain-English Dream Job prompt into a structured rubric via
 * OpenRouter `fast` (`generateStructuredJson`) and generates a 1536-dim
 * `pgvector` embedding in parallel. Gracefully falls back when OpenRouter
 * is not configured yet.
 */
export async function distillDreamJobPrompt(
  prompt: string,
  userId?: string | null
): Promise<DreamJobDistillationResult> {
  const cleanedPrompt = prompt.trim();

  if (!isOpenRouterConfigured()) {
    const fallback = extractDeterministicRubric(cleanedPrompt);
    return {
      rubric: fallback.rubric,
      embedding: null,
      embeddingVectorLiteral: null,
      inferredCompFloorUsd: fallback.inferredCompFloorUsd,
      inferredTitles: fallback.inferredTitles,
      mode: "fallback",
      modelId: null,
      warning:
        "OPENROUTER_API_KEY is not configured yet — generated a deterministic starter rubric. Add OPENROUTER_API_KEY in .env.local to enable LLM distillation & pgvector embeddings.",
    };
  }

  const systemPrompt = [
    "You are BagChase's ICP & Dream Job Rubric Distiller for an Agentic GTM job-search CRM.",
    "Given a candidate's plain-English Dream Job description, extract concise, actionable criteria:",
    "- mustHaves: hard requirements (work mode, W-2/employment type, healthcare/benefits, direct-hire vs agency, comp floor, scope).",
    "- idealTraits: desirable leadership style, team culture, responsibilities, and positive signals.",
    "- redFlags: disqualifiers to penalize or exclude (e.g., VA/staffing mills, 1099 without benefits, hybrid disguised as remote, under-floor pay).",
    "- searchQueries: 4–6 clean, industry-broad search queries ready for LinkedIn/Indeed aggregators and Exa search.",
    "CRITICAL RULES FOR searchQueries:",
    "1. NEVER inject 'startup', 'venture-backed', 'SaaS', 'tech', or 'Chief of Staff' unless the candidate EXPLICITLY wrote those words. 'High-growth company' spans ALL industries (healthcare, finance, insurance, consumer, real estate, professional services, enterprise, nonprofits, tech).",
    "2. Keep queries clean and job-board friendly (e.g. 'Executive Assistant remote', 'Senior Executive Assistant remote W-2', 'Executive Business Partner remote', 'C-Suite Executive Assistant remote') — do NOT stuff long boolean clauses or salary strings into aggregator queries because job boards drop matches when queries are overly narrow.",
    "Keep each chip crisp (under 10–14 words), faithful to what the candidate wrote, and never invent engineering/tech requirements unless the prompt asks for them.",
  ].join("\n");

  const [structuredRes, embeddingRes] = await Promise.allSettled([
    generateStructuredJson({
      tier: "fast",
      feature: "dream_job_distill",
      userId,
      zdr: true,
      schema: distillOutputSchema,
      schemaName: "DreamJobRubric",
      system: systemPrompt,
      prompt: `Candidate Dream Job Prompt:\n\n${cleanedPrompt}`,
      temperature: 0.2,
      maxOutputTokens: 4096,
    }),
    generateEmbedding(cleanedPrompt, {
      userId,
      feature: "dream_job_embedding",
      zdr: true,
    }),
  ]);

  const embedding =
    embeddingRes.status === "fulfilled" &&
    Array.isArray(embeddingRes.value) &&
    embeddingRes.value.length > 0
      ? embeddingRes.value
      : null;

  if (structuredRes.status === "fulfilled") {
    const obj = structuredRes.value.object;
    return {
      rubric: {
        mustHaves: dedupeStrings(obj.mustHaves, 8),
        idealTraits: dedupeStrings(obj.idealTraits, 8),
        redFlags: dedupeStrings(obj.redFlags, 8),
        searchQueries: dedupeStrings(obj.searchQueries, 6),
      },
      embedding,
      embeddingVectorLiteral: embedding ? toPgVectorLiteral(embedding) : null,
      inferredCompFloorUsd: obj.inferredCompFloorUsd ?? null,
      inferredTitles: obj.inferredTitles,
      mode: "openrouter",
      modelId: structuredRes.value.modelId,
      warning: embedding
        ? undefined
        : "Rubric distilled via OpenRouter, but embedding generation did not return a vector.",
    };
  }

  const fallback = extractDeterministicRubric(cleanedPrompt);
  return {
    rubric: fallback.rubric,
    embedding,
    embeddingVectorLiteral: embedding ? toPgVectorLiteral(embedding) : null,
    inferredCompFloorUsd: fallback.inferredCompFloorUsd,
    inferredTitles: fallback.inferredTitles,
    mode: "fallback",
    modelId: null,
    warning:
      "OpenRouter distillation was unavailable — applied deterministic rubric fallback.",
  };
}

/**
 * Increments `search_configs.config_version` for a user so downstream scoring
 * cron jobs know cached job scores are stale.
 */
export async function bumpSearchConfigVersion(
  supabase: SupabaseClient,
  userId: string
): Promise<number> {
  const { data } = await supabase
    .from("search_configs")
    .select("config_version")
    .eq("user_id", userId)
    .maybeSingle();

  const nextVersion =
    (typeof data?.config_version === "number" ? data.config_version : 1) + 1;

  await supabase
    .from("search_configs")
    .upsert(
      { user_id: userId, config_version: nextVersion },
      { onConflict: "user_id" }
    );

  return nextVersion;
}

function normalizeWorkModes(raw: unknown): WorkModeOption[] {
  if (!Array.isArray(raw) || raw.length === 0) return ["Remote"];
  const allowed = new Set<WorkModeOption>(["Remote", "Hybrid", "On-site"]);
  const filtered = raw.filter(
    (item): item is WorkModeOption =>
      typeof item === "string" && allowed.has(item as WorkModeOption)
  );
  return filtered.length > 0 ? filtered : ["Remote"];
}

function normalizeEmploymentTypes(raw: unknown): EmploymentTypeOption[] {
  if (!Array.isArray(raw) || raw.length === 0) return ["w2_full_time"];
  const allowed = new Set<EmploymentTypeOption>([
    "w2_full_time",
    "w2_part_time",
    "contract_1099",
    "fractional",
  ]);
  const filtered = raw.filter(
    (item): item is EmploymentTypeOption =>
      typeof item === "string" && allowed.has(item as EmploymentTypeOption)
  );
  return filtered.length > 0 ? filtered : ["w2_full_time"];
}

function normalizeProseTone(raw: unknown): ProseTone {
  const allowed: ProseTone[] = [
    "Warm & Direct",
    "Concise Executive",
    "Warm & Narrative",
    "Polished Formal",
    "Direct & Technical",
    "Builder Memo",
  ];
  if (typeof raw === "string" && allowed.includes(raw as ProseTone)) {
    return raw as ProseTone;
  }
  return "Warm & Direct";
}

function toStringList(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  return raw
    .filter((v): v is string => typeof v === "string")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Loads full `/config` hydration payload from Supabase for the authenticated user.
 * Gracefully falls back to EA defaults + `persistenceMode: "demo"` if Supabase
 * env vars are unset or no session is active yet.
 */
export async function loadConfigWorkspaceData(): Promise<ConfigWorkspaceHydration> {
  if (!isSupabaseConfigured()) {
    return {
      config: INITIAL_SEARCH_CONFIG,
      affiliations: INITIAL_AFFILIATIONS,
      applicationProfile: INITIAL_APPLICATION_PROFILE,
      resumeVariants: [],
      sentEmailVoiceCount: 0,
      persistenceMode: "demo",
      setupReason:
        "Supabase environment variables are not set yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local to persist your Search Config.",
      updatedAt: null,
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      config: INITIAL_SEARCH_CONFIG,
      affiliations: INITIAL_AFFILIATIONS,
      applicationProfile: INITIAL_APPLICATION_PROFILE,
      resumeVariants: [],
      sentEmailVoiceCount: 0,
      persistenceMode: "demo",
      setupReason: "Supabase server client is unavailable.",
      updatedAt: null,
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      config: INITIAL_SEARCH_CONFIG,
      affiliations: INITIAL_AFFILIATIONS,
      applicationProfile: INITIAL_APPLICATION_PROFILE,
      resumeVariants: [],
      sentEmailVoiceCount: 0,
      persistenceMode: "demo",
      setupReason:
        "Sign in to save your Dream Job prompt, affiliations, and agent memory to Supabase.",
      updatedAt: null,
    };
  }

  const [
    profileRes,
    configRes,
    notesRes,
    memoryRes,
    resumesRes,
    gmailIntRes,
    sentVoiceRes,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("default_resume_variant_id, affiliations, application_profile, updated_at")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("search_configs")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("candidate_context_notes")
      .select("id, category, title, detail, severity, impact_metric, active, created_at")
      .eq("user_id", user.id)
      .in("category", ["highlights", "dealbreakers", "preferences"])
      .order("created_at", { ascending: false }),
    supabase
      .from("agent_memory_rules")
      .select(
        "id, category, sentiment, summary, source_label, origin, evidence_count, active, superseded_by, created_at"
      )
      .eq("user_id", user.id)
      .is("superseded_by", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("resume_variants")
      .select("id, name, short_name, version, is_default")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("connected_integrations")
      .select("daily_send_limit")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle(),
    supabase
      .from("outreach_messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .not("embedding", "is", null),
  ]);

  const row = configRes.data as Record<string, unknown> | null;
  const profileRow = profileRes.data as Record<string, unknown> | null;

  const notes = (notesRes.data ?? []) as Array<{
    id: string;
    category: string;
    title: string;
    detail: string;
    severity: string;
    impact_metric: string | null;
    active: boolean;
  }>;

  const experienceHighlights: ExperienceHighlightItem[] = notes
    .filter((n) => n.category === "highlights")
    .map((n) => ({
      id: n.id,
      title: n.title,
      detail: n.detail ?? "",
      impactMetric: n.impact_metric ?? "Verified highlight",
      active: n.active,
    }));

  const dealbreakers: DealbreakerItem[] = notes
    .filter((n) => n.category === "dealbreakers")
    .map((n) => ({
      id: n.id,
      rule: n.title,
      detail: n.detail ?? "",
      severity: n.severity === "soft" ? "soft" : "hard",
      active: n.active,
    }));

  const scopePrefNote = notes.find(
    (n) =>
      n.category === "preferences" && n.title === "__search_scope_preferences__"
  );
  let persistedRoleLevels: RoleLevelOption[] | undefined;
  let persistedCompanyStages: CompanyStageOption[] | undefined;
  let persistedTeamSizePreference: string | undefined;

  if (scopePrefNote?.detail) {
    try {
      const parsed = JSON.parse(scopePrefNote.detail) as Record<string, unknown>;
      if (Array.isArray(parsed.roleLevels)) {
        persistedRoleLevels = parsed.roleLevels.filter(
          (v): v is RoleLevelOption => typeof v === "string"
        );
      }
      if (Array.isArray(parsed.companyStages)) {
        persistedCompanyStages = parsed.companyStages.filter(
          (v): v is CompanyStageOption => typeof v === "string"
        );
      }
      if (typeof parsed.teamSizePreference === "string") {
        persistedTeamSizePreference = parsed.teamSizePreference;
      }
    } catch {
      // Ignore malformed legacy preference JSON
    }
  }

  const memoryRules: MemoryRuleItem[] = (
    (memoryRes.data ?? []) as Array<{
      id: string;
      category: string;
      sentiment: string;
      summary: string;
      source_label: string;
      origin: string;
      evidence_count: number;
      active: boolean;
    }>
  ).map((m) => ({
    id: m.id,
    category: (m.category === "outbound_voice"
      ? "outbound_voice"
      : "job_matching") as MemoryRuleCategory,
    sentiment: m.sentiment === "negative" ? "negative" : "positive",
    summary: m.summary,
    source: m.source_label || "Manual",
    origin: ([
      "manual",
      "job_feedback",
      "draft_edit",
      "calibration",
      "orion",
      "dream_job",
    ].includes(m.origin)
      ? m.origin
      : "manual") as MemoryRuleOrigin,
    evidenceCount: typeof m.evidence_count === "number" ? m.evidence_count : 1,
    active: m.active,
  }));

  const resumeVariants: ResumeVariantSummary[] = (
    (resumesRes.data ?? []) as Array<{
      id: string;
      name: string;
      short_name: string | null;
      version: string | null;
      is_default: boolean;
    }>
  ).map((rv) => ({
    id: rv.id,
    name: rv.name,
    shortName: rv.short_name || rv.name,
    version: rv.version || "v1.0",
    isDefault: Boolean(rv.is_default),
  }));

  const compFloorUsd =
    typeof row?.comp_floor_usd === "number"
      ? row.comp_floor_usd
      : INITIAL_SEARCH_CONFIG.compFloorUsd;
  const compTargetUsd =
    typeof row?.comp_target_usd === "number"
      ? row.comp_target_usd
      : INITIAL_SEARCH_CONFIG.compTargetUsd;

  const defaultResumeId =
    typeof profileRow?.default_resume_variant_id === "string"
      ? profileRow.default_resume_variant_id
      : resumeVariants.find((r) => r.isDefault)?.id ?? resumeVariants[0]?.id ?? "";

  const dailySendLimit =
    typeof gmailIntRes.data?.daily_send_limit === "number"
      ? gmailIntRes.data.daily_send_limit
      : INITIAL_SEARCH_CONFIG.dailySendLimit;

  const config: SearchConfigState = {
    ...INITIAL_SEARCH_CONFIG,
    dreamJobPrompt:
      typeof row?.dream_job_prompt === "string"
        ? row.dream_job_prompt
        : INITIAL_SEARCH_CONFIG.dreamJobPrompt,
    dreamJobRubric: row
      ? normalizeDreamJobRubric(row.dream_job_rubric)
      : INITIAL_SEARCH_CONFIG.dreamJobRubric,
    dreamJobHasEmbedding: Boolean(row?.dream_job_embedding),
    targetTitles: row
      ? toStringList(row.target_titles, INITIAL_SEARCH_CONFIG.targetTitles)
      : INITIAL_SEARCH_CONFIG.targetTitles,
    roleLevels: persistedRoleLevels ?? INITIAL_SEARCH_CONFIG.roleLevels,
    seniorityLevels: persistedRoleLevels ?? INITIAL_SEARCH_CONFIG.seniorityLevels,
    companyStages: persistedCompanyStages ?? INITIAL_SEARCH_CONFIG.companyStages,
    teamSizePreference:
      persistedTeamSizePreference ?? INITIAL_SEARCH_CONFIG.teamSizePreference,
    workModes: row
      ? normalizeWorkModes(row.work_modes)
      : INITIAL_SEARCH_CONFIG.workModes,
    preferredLocations: row
      ? toStringList(
          row.preferred_locations,
          INITIAL_SEARCH_CONFIG.preferredLocations
        )
      : INITIAL_SEARCH_CONFIG.preferredLocations,
    timezoneWindow:
      typeof row?.timezone_window === "string"
        ? row.timezone_window
        : INITIAL_SEARCH_CONFIG.timezoneWindow,
    workAuthorization:
      typeof row?.work_authorization === "string"
        ? row.work_authorization
        : INITIAL_SEARCH_CONFIG.workAuthorization,
    requiresHealthcare:
      typeof row?.requires_healthcare === "boolean"
        ? row.requires_healthcare
        : INITIAL_SEARCH_CONFIG.requiresHealthcare,
    employmentTypes: row
      ? normalizeEmploymentTypes(row.employment_types)
      : INITIAL_SEARCH_CONFIG.employmentTypes,
    excludeAgencies:
      typeof row?.exclude_agencies === "boolean"
        ? row.exclude_agencies
        : INITIAL_SEARCH_CONFIG.excludeAgencies,
    compFloorUsd,
    compTargetUsd,
    compFloorK: Math.round(compFloorUsd / 1000),
    compTargetK: Math.round(compTargetUsd / 1000),
    targetIndustries: row
      ? toStringList(row.target_industries, [])
      : INITIAL_SEARCH_CONFIG.targetIndustries,
    dreamCompanies: row
      ? toStringList(row.dream_companies, [])
      : INITIAL_SEARCH_CONFIG.dreamCompanies,
    excludedCompanies: row
      ? toStringList(row.excluded_companies, [])
      : INITIAL_SEARCH_CONFIG.excludedCompanies,
    primarySkills: row
      ? toStringList(row.primary_skills, [])
      : INITIAL_SEARCH_CONFIG.primarySkills,
    secondarySkills: row
      ? toStringList(row.secondary_skills, [])
      : INITIAL_SEARCH_CONFIG.secondarySkills,
    experienceHighlights,
    careerGoals:
      typeof row?.career_goals === "string"
        ? row.career_goals
        : INITIAL_SEARCH_CONFIG.careerGoals,
    dealbreakers,
    availabilityNote:
      typeof row?.availability_note === "string"
        ? row.availability_note
        : INITIAL_SEARCH_CONFIG.availabilityNote,
    recruiterNotes:
      typeof row?.recruiter_notes === "string"
        ? row.recruiter_notes
        : INITIAL_SEARCH_CONFIG.recruiterNotes,
    defaultResumeVariantId: defaultResumeId,
    resumeExportFormat: fromDbResumeExportFormat(
      typeof row?.resume_export_format === "string"
        ? row.resume_export_format
        : undefined
    ),
    tailoringAggressiveness: fromDbTailoringAggressiveness(
      typeof row?.tailoring_aggressiveness === "string"
        ? row.tailoring_aggressiveness
        : undefined
    ),
    proseTone: normalizeProseTone(row?.prose_tone),
    mirroringIntensity: fromDbMirroringIntensity(
      typeof row?.mirroring_intensity === "string" ||
        typeof row?.mirroring_intensity === "number"
        ? row.mirroring_intensity
        : undefined
    ),
    avoidPhrases: row
      ? toStringList(row.avoid_phrases, [])
      : INITIAL_SEARCH_CONFIG.avoidPhrases,
    elevatorPitch:
      typeof row?.elevator_pitch === "string"
        ? row.elevator_pitch
        : INITIAL_SEARCH_CONFIG.elevatorPitch,
    discoveryCadence: fromDbDiscoveryCadence(
      typeof row?.discovery_cadence === "string"
        ? row.discovery_cadence
        : undefined
    ),
    matchScoreThreshold:
      typeof row?.match_score_threshold === "number"
        ? row.match_score_threshold
        : INITIAL_SEARCH_CONFIG.matchScoreThreshold,
    jobSources: row ? fromDbJobSources(row.job_sources) : DEFAULT_JOB_SOURCES,
    customCareerUrls: row ? toStringList(row.custom_career_urls, []) : [],
    enableTriggerSourcing:
      typeof row?.enable_trigger_sourcing === "boolean"
        ? row.enable_trigger_sourcing
        : false,
    dailySendLimit,
    scoringWeights: row
      ? normalizeScoringWeights(row.scoring_weights)
      : DEFAULT_SCORING_WEIGHTS,
    autonomySettings: row
      ? normalizeAutonomySettings(row.autonomy_settings)
      : DEFAULT_AUTONOMY_SETTINGS,
    followUpApplicationDays:
      typeof row?.follow_up_application_days === "number"
        ? row.follow_up_application_days
        : 5,
    followUpRecruiterDays:
      typeof row?.follow_up_recruiter_days === "number"
        ? row.follow_up_recruiter_days
        : 3,
    followUpInterviewDays:
      typeof row?.follow_up_interview_days === "number"
        ? row.follow_up_interview_days
        : 2,
    memoryRules,
    configVersion:
      typeof row?.config_version === "number" ? row.config_version : 1,
  };

  return {
    config,
    affiliations: normalizeAffiliations(profileRow?.affiliations),
    applicationProfile: normalizeApplicationProfile(
      profileRow?.application_profile
    ),
    resumeVariants,
    sentEmailVoiceCount: sentVoiceRes.count ?? 0,
    persistenceMode: "supabase",
    updatedAt:
      typeof row?.updated_at === "string"
        ? row.updated_at
        : typeof profileRow?.updated_at === "string"
          ? profileRow.updated_at
          : null,
  };
}

/**
 * Computes sanitized integration status + live JSearch rolling 7-day spend
 * for `/settings` and `GET /api/integrations/status`. Never returns raw keys,
 * and never exposes server env configuration or spend totals before user auth.
 */
export async function loadSettingsWorkspaceData(): Promise<SettingsWorkspaceHydration> {
  const makeDemoHydration = (reason: string): SettingsWorkspaceHydration => ({
    persistenceMode: "demo",
    setupReason: reason,
    profile: {
      fullName: "",
      replyToEmail: "",
      headline: "Executive Assistant — C-Suite & Operations",
      location: "Dallas, TX",
      timezone: "America/Chicago",
      defaultResumeVariantId: "",
      affiliationsCount: 0,
      applicationProfileReady: false,
    },
    criteria: {
      workModes: ["Remote"],
      compFloorUsd: INITIAL_SEARCH_CONFIG.compFloorUsd,
      requiresHealthcare: true,
      excludeAgencies: true,
      employmentTypes: ["w2_full_time"],
    },
    autopilot: {
      discoveryCadence: "Every 6h",
      matchScoreThreshold: 75,
      jobSources: DEFAULT_JOB_SOURCES,
      enableTriggerSourcing: false,
      configVersion: 1,
      lastDiscoveryRun: null,
    },
    autonomy: DEFAULT_AUTONOMY_SETTINGS,
    resumeVariants: [],
    gmail: {
      provider: "gmail",
      managedVia: "composio",
      composioConfigured: false,
      status: "disconnected",
      externalEmail: null,
      hasConnectedAccount: false,
      permissionScope: "draft-creation",
      dailySendLimit: 20,
      sentTodayCount: 0,
      sendWindowStart: "08:30",
      sendWindowEnd: "17:30",
      autoDetectStage: true,
      lastSyncedAt: null,
      lastError: null,
      labels: DEFAULT_GMAIL_LABELS,
    },
    integrations: {
      exa: {
        provider: "exa_network",
        status: "disconnected",
        workspaceKeyConfigured: false,
        hasPersonalKey: false,
        keyLast4: null,
        lastSyncedAt: null,
        lastError: null,
        config: { autoDiscoverWarmPaths: true },
      },
      hunter: {
        provider: "hunter",
        status: "disconnected",
        workspaceKeyConfigured: false,
        hasPersonalKey: false,
        keyLast4: null,
        lastSyncedAt: null,
        lastError: null,
        config: { blockInvalidEmails: true },
      },
      jsearch: {
        provider: "jsearch",
        status: "disconnected",
        workspaceKeyConfigured: false,
        hasPersonalKey: false,
        keyLast4: null,
        lastSyncedAt: null,
        lastError: null,
        config: { provider: "jsearch" },
        spend: {
          provider: "jsearch",
          currentSpendUsd: 0,
          limitUsd: 50,
          remainingUsd: 0,
          totalRequests: 0,
          costPerRequestUsd: 0.005,
          allowed: false,
          ledgerAvailable: false,
          windowDays: 7,
        },
      },
      linkedinCsv: {
        provider: "linkedin_csv",
        status: "disconnected",
        workspaceKeyConfigured: true,
        hasPersonalKey: false,
        keyLast4: null,
        lastSyncedAt: null,
        lastError: null,
        config: {},
        importedContactsCount: 0,
        uniqueCompaniesCount: 0,
      },
    },
    encryptionConfigured: false,
  });

  if (!isSupabaseConfigured()) {
    return makeDemoHydration(
      "Supabase environment variables are not set yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local to save settings."
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return makeDemoHydration("Supabase server client is unavailable.");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return makeDemoHydration(
      "Sign in to load and persist your profile, Gmail connection, and autopilot settings."
    );
  }

  const env = getEnv();
  const startOfDayIso = new Date(
    new Date().setUTCHours(0, 0, 0, 0)
  ).toISOString();

  const admin = tryCreateAdminSupabaseClient();

  const [
    jsearchSpend,
    jsearchCheck,
    profileRes,
    configRes,
    resumesRes,
    integrationsRes,
    labelsRes,
    sentTodayRes,
    csvContactsRes,
    lastRunRes,
    secretsRes,
  ] = await Promise.all([
    getWeeklyApiSpend("jsearch", 7),
    checkJSearchSpendLimit(1),
    supabase
      .from("profiles")
      .select(
        "full_name, reply_to_email, headline, location, timezone, default_resume_variant_id, affiliations, application_profile"
      )
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("search_configs")
      .select(
        "work_modes, comp_floor_usd, requires_healthcare, exclude_agencies, employment_types, discovery_cadence, match_score_threshold, job_sources, enable_trigger_sourcing, autonomy_settings, config_version"
      )
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("resume_variants")
      .select("id, name, short_name, version, is_default")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("connected_integrations")
      .select(
        "id, provider, status, external_account_id, external_email, permission_scope, daily_send_limit, config, last_synced_at, last_error"
      )
      .eq("user_id", user.id),
    supabase
      .from("email_labels")
      .select("id, name, sync_enabled")
      .eq("user_id", user.id)
      .order("name", { ascending: true }),
    supabase
      .from("scheduled_emails")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("status", "sent")
      .gte("sent_at", startOfDayIso),
    supabase
      .from("contacts")
      .select("company")
      .eq("user_id", user.id)
      .eq("source", "linkedin_csv"),
    supabase
      .from("discovery_runs")
      .select("status, started_at, completed_at, evaluated_count, matched_count")
      .eq("user_id", user.id)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      ? admin
          .from("integration_secrets")
          .select("integration_id, key_last4, encrypted_api_key")
          .eq("user_id", user.id)
      : Promise.resolve({ data: null, error: null }),
  ]);

  const jsearchSpendStatus = {
    provider: env.linkedinJobsProvider,
    currentSpendUsd: jsearchSpend.totalCostUsd,
    limitUsd: jsearchCheck.limitUsd,
    remainingUsd: jsearchCheck.remainingUsd,
    totalRequests: jsearchSpend.totalRequests,
    costPerRequestUsd: jsearchCheck.costPerRequestUsd,
    allowed: jsearchCheck.allowed,
    ledgerAvailable: jsearchSpend.ledgerAvailable,
    windowDays: 7,
  };

  const profileRow = (profileRes.data ?? {}) as Record<string, unknown>;
  const configRow = (configRes.data ?? {}) as Record<string, unknown>;

  const affiliations = normalizeAffiliations(profileRow.affiliations);
  const affiliationsCount =
    affiliations.schools.length +
    affiliations.pastEmployers.length +
    affiliations.cities.length +
    affiliations.communities.length;
  const appProfile = normalizeApplicationProfile(profileRow.application_profile);
  const applicationProfileReady = Boolean(
    appProfile.phone.trim() &&
      appProfile.city.trim() &&
      appProfile.linkedinUrl.trim()
  );

  const resumeVariants: ResumeVariantSummary[] = (
    (resumesRes.data ?? []) as Array<{
      id: string;
      name: string;
      short_name: string | null;
      version: string | null;
      is_default: boolean;
    }>
  ).map((rv) => ({
    id: rv.id,
    name: rv.name,
    shortName: rv.short_name || rv.name,
    version: rv.version || "v1.0",
    isDefault: Boolean(rv.is_default),
  }));

  type IntegrationRow = {
    id: string;
    provider: string;
    status: IntegrationStatusKind;
    external_account_id: string | null;
    external_email: string | null;
    permission_scope: string;
    daily_send_limit: number;
    config: Record<string, unknown> | null;
    last_synced_at: string | null;
    last_error: string | null;
  };

  const intRows = (integrationsRes.data ?? []) as IntegrationRow[];
  const byProvider = new Map(intRows.map((row) => [row.provider, row]));

  const secretByIntegrationId = new Map<
    string,
    { hasPersonalKey: boolean; keyLast4: string | null }
  >();
  if (Array.isArray(secretsRes.data)) {
    for (const row of secretsRes.data as Array<{
      integration_id: string;
      key_last4: string | null;
      encrypted_api_key: string | null;
    }>) {
      secretByIntegrationId.set(row.integration_id, {
        hasPersonalKey: Boolean(row.encrypted_api_key),
        keyLast4: row.key_last4 ?? null,
      });
    }
  }

  const gmailRow = byProvider.get("gmail");
  const gmailCfg = (gmailRow?.config ?? {}) as Record<string, unknown>;
  const labelsData = (labelsRes.data ?? []) as Array<{
    id: string;
    name: string;
    sync_enabled: boolean;
  }>;
  const syncedLabelIds = Array.isArray(gmailCfg.syncedLabelIds)
    ? new Set(
        gmailCfg.syncedLabelIds.filter((s): s is string => typeof s === "string")
      )
    : null;

  const gmailLabels: GmailLabelOption[] =
    labelsData.length > 0
      ? labelsData.map((l) => ({
          id: l.id,
          name: l.name,
          enabled: l.sync_enabled,
        }))
      : DEFAULT_GMAIL_LABELS.map((l) => ({
          ...l,
          enabled: syncedLabelIds ? syncedLabelIds.has(l.id) : l.enabled,
        }));

  const buildCard = (
    provider: "exa_network" | "hunter" | "jsearch",
    workspaceKeyConfigured: boolean,
    defaultConfig: Record<string, unknown>
  ) => {
    const row = byProvider.get(provider);
    const secret = row ? secretByIntegrationId.get(row.id) : undefined;
    const hasPersonalKey = secret?.hasPersonalKey ?? false;
    const status: IntegrationStatusKind =
      row?.status ??
      (hasPersonalKey || workspaceKeyConfigured ? "connected" : "disconnected");

    return {
      provider,
      status,
      workspaceKeyConfigured,
      hasPersonalKey,
      keyLast4: secret?.keyLast4 ?? null,
      lastSyncedAt: row?.last_synced_at ?? null,
      lastError: row?.last_error ?? null,
      config: { ...defaultConfig, ...(row?.config ?? {}) },
    };
  };

  const csvRows = (csvContactsRes.data ?? []) as Array<{
    company: string | null;
  }>;
  const uniqueCompanies = new Set(
    csvRows
      .map((r) => (r.company ?? "").trim().toLowerCase())
      .filter(Boolean)
  );
  const csvInt = byProvider.get("linkedin_csv");

  const lastRun = lastRunRes.data as {
    status: string;
    started_at: string;
    completed_at: string | null;
    evaluated_count: number;
    matched_count: number;
  } | null;

  const permissionScope: GmailScope =
    gmailRow?.permission_scope === "read-only" ||
    gmailRow?.permission_scope === "full-send"
      ? gmailRow.permission_scope
      : "draft-creation";

  return {
    persistenceMode: "supabase",
    profile: {
      fullName:
        typeof profileRow.full_name === "string" ? profileRow.full_name : "",
      replyToEmail:
        typeof profileRow.reply_to_email === "string" &&
        profileRow.reply_to_email
          ? profileRow.reply_to_email
          : user.email ?? "",
      headline:
        typeof profileRow.headline === "string" ? profileRow.headline : "",
      location:
        typeof profileRow.location === "string" ? profileRow.location : "",
      timezone:
        typeof profileRow.timezone === "string" && profileRow.timezone
          ? profileRow.timezone
          : "America/Chicago",
      defaultResumeVariantId:
        typeof profileRow.default_resume_variant_id === "string"
          ? profileRow.default_resume_variant_id
          : resumeVariants.find((r) => r.isDefault)?.id ??
            resumeVariants[0]?.id ??
            "",
      affiliationsCount,
      applicationProfileReady,
    },
    criteria: {
      workModes: normalizeWorkModes(configRow.work_modes),
      compFloorUsd:
        typeof configRow.comp_floor_usd === "number"
          ? configRow.comp_floor_usd
          : INITIAL_SEARCH_CONFIG.compFloorUsd,
      requiresHealthcare:
        typeof configRow.requires_healthcare === "boolean"
          ? configRow.requires_healthcare
          : true,
      excludeAgencies:
        typeof configRow.exclude_agencies === "boolean"
          ? configRow.exclude_agencies
          : true,
      employmentTypes: normalizeEmploymentTypes(configRow.employment_types),
    },
    autopilot: {
      discoveryCadence: fromDbDiscoveryCadence(
        typeof configRow.discovery_cadence === "string"
          ? configRow.discovery_cadence
          : undefined
      ),
      matchScoreThreshold:
        typeof configRow.match_score_threshold === "number"
          ? configRow.match_score_threshold
          : 75,
      jobSources: fromDbJobSources(configRow.job_sources),
      enableTriggerSourcing:
        typeof configRow.enable_trigger_sourcing === "boolean"
          ? configRow.enable_trigger_sourcing
          : false,
      configVersion:
        typeof configRow.config_version === "number"
          ? configRow.config_version
          : 1,
      lastDiscoveryRun: lastRun
        ? {
            status: lastRun.status,
            startedAt: lastRun.started_at,
            completedAt: lastRun.completed_at,
            evaluatedCount: lastRun.evaluated_count,
            matchedCount: lastRun.matched_count,
          }
        : null,
    },
    autonomy: normalizeAutonomySettings(configRow.autonomy_settings),
    resumeVariants,
    gmail: {
      provider: "gmail",
      managedVia: "composio",
      composioConfigured: isComposioConfigured(),
      status: gmailRow?.status ?? "disconnected",
      externalEmail: gmailRow?.external_email ?? null,
      hasConnectedAccount: Boolean(gmailRow?.external_account_id),
      permissionScope,
      dailySendLimit:
        typeof gmailRow?.daily_send_limit === "number"
          ? gmailRow.daily_send_limit
          : 20,
      sentTodayCount: sentTodayRes.count ?? 0,
      sendWindowStart:
        typeof gmailCfg.sendWindowStart === "string"
          ? gmailCfg.sendWindowStart
          : "08:30",
      sendWindowEnd:
        typeof gmailCfg.sendWindowEnd === "string"
          ? gmailCfg.sendWindowEnd
          : "17:30",
      autoDetectStage:
        typeof gmailCfg.autoDetectStage === "boolean"
          ? gmailCfg.autoDetectStage
          : true,
      lastSyncedAt: gmailRow?.last_synced_at ?? null,
      lastError: gmailRow?.last_error ?? null,
      labels: gmailLabels,
    },
    integrations: {
      exa: buildCard("exa_network", isExaConfigured(), {
        autoDiscoverWarmPaths: true,
      }),
      hunter: buildCard("hunter", isHunterConfigured(), {
        blockInvalidEmails: true,
      }),
      jsearch: {
        ...buildCard("jsearch", isJSearchConfigured(), {
          provider: env.linkedinJobsProvider,
        }),
        spend: jsearchSpendStatus,
      },
      linkedinCsv: {
        provider: "linkedin_csv",
        status:
          csvInt?.status ?? (csvRows.length > 0 ? "connected" : "disconnected"),
        workspaceKeyConfigured: true,
        hasPersonalKey: false,
        keyLast4: null,
        lastSyncedAt: csvInt?.last_synced_at ?? null,
        lastError: csvInt?.last_error ?? null,
        config: csvInt?.config ?? {},
        importedContactsCount: csvRows.length,
        uniqueCompaniesCount: uniqueCompanies.size,
      },
    },
    encryptionConfigured: isEncryptionConfigured(),
  };
}
