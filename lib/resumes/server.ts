import "server-only";

import crypto from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { normalizeApplicationProfile } from "@/lib/applications/prompt-template";
import { DEFAULT_APPLICATION_PROFILE } from "@/lib/applications/types";
import { isOpenRouterConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import {
  FALLBACK_CANDIDATE_PROFILE,
  INITIAL_CONTEXT_ITEMS,
  INITIAL_RESUME_VARIANTS,
  TARGET_ROLES,
} from "./data";
import type {
  CandidateContextItem,
  CandidateProfileSummary,
  ContextCategory,
  MatchEvaluation,
  MatchSignalItem,
  RemoteWorkMode,
  ResumeEducation,
  ResumeExperience,
  ResumeLineage,
  ResumeRevision,
  ResumeTweak,
  ResumeVariant,
  ResumesWorkspaceData,
  TargetRole,
  TweakTargetSection,
} from "./types";

export interface AuthedRouteContext {
  supabase: SupabaseClient;
  user: User;
}

/**
 * Lazily authenticates an API route caller via cookie-scoped Supabase client.
 * Returns a clean `503` setup response if env vars are missing, or `401` if signed out.
 */
export async function requireAuthedSupabase(): Promise<
  { ok: true; ctx: AuthedRouteContext } | { ok: false; response: NextResponse }
> {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.",
          setupRequired: true,
        },
        { status: 503 }
      ),
    };
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  return { ok: true, ctx: { supabase, user } };
}

export function computeResumeContentHash(payload: {
  name?: string;
  version?: string;
  archetype?: string;
  candidateName?: string;
  headline?: string;
  contactLine?: string;
  summary?: string;
  skills?: string[];
  highlights?: string[];
  experience?: ResumeExperience[];
  education?: ResumeEducation[];
}): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex")
    .slice(0, 32);
}

export function computeContextNotesHash(
  notes: Array<{ id: string; active: boolean; updatedAt?: string; updated_at?: string }>
): string {
  const activeKey = notes
    .filter((n) => n.active)
    .map((n) => `${n.id}:${n.updatedAt ?? n.updated_at ?? ""}`)
    .sort()
    .join("|");
  return crypto.createHash("sha256").update(activeKey).digest("hex").slice(0, 32);
}

export function formatShortDate(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "Just now";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric",
    });
  }
}

export function formatSalaryRange(
  minUsd: number | null | undefined,
  maxUsd: number | null | undefined,
  fallbackRaw?: string | null
): { compRange: string; compMidK: number } {
  if (minUsd && maxUsd) {
    const minK = Math.round(minUsd / 1000);
    const maxK = Math.round(maxUsd / 1000);
    return {
      compRange: `$${minK}k – $${maxK}k`,
      compMidK: Math.round((minK + maxK) / 2),
    };
  }
  if (minUsd) {
    const minK = Math.round(minUsd / 1000);
    return { compRange: `$${minK}k+`, compMidK: minK };
  }
  if (maxUsd) {
    const maxK = Math.round(maxUsd / 1000);
    return { compRange: `Up to $${maxK}k`, compMidK: maxK };
  }
  return { compRange: fallbackRaw?.trim() || "Comp unlisted", compMidK: 100 };
}

export function mapResumeVariantRow(
  row: Record<string, unknown>,
  timeZone?: string
): ResumeVariant {
  const rawLineage = row.lineage_meta as Record<string, unknown> | null;
  let lineage: ResumeLineage | undefined;
  if (rawLineage && typeof rawLineage === "object") {
    lineage = {
      parentId: String(
        rawLineage.parentId ?? row.parent_variant_id ?? ""
      ),
      parentName: String(rawLineage.parentName ?? "Base Resume"),
      targetRoleId: String(
        rawLineage.targetRoleId ??
          row.target_opportunity_id ??
          row.target_discovered_job_id ??
          ""
      ),
      targetCompany: String(rawLineage.targetCompany ?? ""),
      targetRoleTitle: String(rawLineage.targetRoleTitle ?? ""),
      appliedTweaksCount: Number(rawLineage.appliedTweaksCount ?? 0),
      projectedScore: Number(rawLineage.projectedScore ?? 85),
    };
  }

  return {
    id: String(row.id),
    name: String(row.name ?? "Untitled Resume"),
    shortName: String(row.short_name ?? ""),
    version: String(row.version ?? "v1.0"),
    archetype: String(row.archetype ?? "C-Suite Executive Assistant"),
    updatedAt: formatShortDate(row.updated_at as string | null, timeZone),
    candidateName: String(row.candidate_name ?? ""),
    headline: String(row.headline ?? ""),
    contactLine: String(row.contact_line ?? ""),
    summary: String(row.summary ?? ""),
    skills: Array.isArray(row.skills) ? row.skills.map(String) : [],
    highlights: Array.isArray(row.highlights) ? row.highlights.map(String) : [],
    experience: Array.isArray(row.experience)
      ? (row.experience as ResumeExperience[])
      : [],
    education: Array.isArray(row.education)
      ? (row.education as ResumeEducation[])
      : [],
    lineage,
    isDefault: Boolean(row.is_default),
    parentVariantId: (row.parent_variant_id as string | null) ?? null,
    targetOpportunityId: (row.target_opportunity_id as string | null) ?? null,
    targetDiscoveredJobId: (row.target_discovered_job_id as string | null) ?? null,
    sourceStoragePath: (row.source_storage_path as string | null) ?? null,
    sourceFileName: (row.source_file_name as string | null) ?? null,
    sourceMimeType: (row.source_mime_type as string | null) ?? null,
    parseStatus:
      (row.parse_status as ResumeVariant["parseStatus"]) ?? "ready",
    revisionNumber: Number(row.revision_number ?? 1),
    contentHash: String(row.content_hash ?? ""),
  };
}

export function mapContextNoteRow(
  row: Record<string, unknown>,
  timeZone?: string
): CandidateContextItem {
  return {
    id: String(row.id),
    category: (row.category as ContextCategory) ?? "notes",
    title: String(row.title ?? ""),
    detail: String(row.detail ?? ""),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    active: Boolean(row.active),
    matchKeywords: Array.isArray(row.match_keywords)
      ? row.match_keywords.map(String)
      : [],
    impactWeight: Number(row.impact_weight ?? 2),
    severity: (row.severity as "hard" | "soft") ?? "soft",
    impactMetric: (row.impact_metric as string | null) ?? null,
    updatedAt: formatShortDate(row.updated_at as string | null, timeZone),
  };
}

export function mapRevisionRow(
  row: Record<string, unknown>,
  timeZone?: string
): ResumeRevision {
  return {
    id: String(row.id),
    variantId: String(row.variant_id),
    revisionNumber: Number(row.revision_number ?? 1),
    changeSummary: String(row.change_summary ?? "Edit"),
    snapshot: (row.snapshot as ResumeRevision["snapshot"]) ?? {},
    createdAt: formatShortDate(row.created_at as string | null, timeZone),
  };
}

export function mapTweakRow(row: Record<string, unknown>): ResumeTweak {
  const targetSpec = (row.target_spec as TweakTargetSection | null) ?? {
    kind: "summary",
  };
  return {
    id: String(row.id),
    roleId: String(row.opportunity_id ?? row.discovered_job_id ?? ""),
    sectionLabel: String(row.section_label ?? "Summary"),
    title: String(row.title ?? ""),
    rationale: String(row.rationale ?? ""),
    groundedIn: String(row.grounded_in ?? ""),
    sourceContextNoteId: (row.source_context_note_id as string | null) ?? null,
    scoreLift: Number(row.score_lift ?? 2),
    before: String(row.before_text ?? ""),
    after: String(row.after_text ?? ""),
    target: targetSpec,
    status: (row.status as ResumeTweak["status"]) ?? "pending",
  };
}

export function mapScoreRow(
  row: Record<string, unknown>,
  contextItems: CandidateContextItem[]
): MatchEvaluation {
  const matchedIds = new Set(
    Array.isArray(row.matched_context_ids)
      ? row.matched_context_ids.map(String)
      : []
  );
  const skillsScore = Number(row.skills_score ?? 0);
  return {
    overallScore: Number(row.overall_score ?? 0),
    skillsScore,
    technicalScore: skillsScore,
    scopeScore: Number(row.scope_score ?? 0),
    contextScore: Number(row.context_score ?? 0),
    activeContextMatched: contextItems.filter((c) => matchedIds.has(c.id)),
    strengths: Array.isArray(row.strengths)
      ? (row.strengths as MatchSignalItem[])
      : [],
    gaps: Array.isArray(row.gaps) ? (row.gaps as MatchSignalItem[]) : [],
    evaluatorKind: (row.evaluator_kind as "heuristic" | "llm") ?? "heuristic",
    scoredAt: row.scored_at ? String(row.scored_at) : undefined,
  };
}

function inferRecommendedArchetype(roleTitle: string): string {
  const lower = roleTitle.toLowerCase();
  if (lower.includes("chief of staff") || lower.includes("operations")) {
    return "Chief of Staff & Operations";
  }
  if (lower.includes("founder") || lower.includes("startup")) {
    return "Founder / Startup EA";
  }
  if (lower.includes("board") || lower.includes("investor")) {
    return "Board & Investor Relations";
  }
  return "C-Suite Executive Assistant";
}

export function mapOpportunityToTargetRole(
  opp: Record<string, unknown>,
  job: Record<string, unknown> | null,
  defaultVariantId: string
): TargetRole {
  const { compRange, compMidK } = formatSalaryRange(
    (opp.salary_min_usd as number | null) ?? (job?.salary_min_usd as number | null),
    (opp.salary_max_usd as number | null) ?? (job?.salary_max_usd as number | null),
    job?.comp_raw_text as string | null
  );

  const roleTitle = String(opp.role ?? job?.title ?? "Executive Assistant");
  const skills = Array.isArray(job?.skills)
    ? job.skills.map(String)
    : Array.isArray(opp.tags)
      ? opp.tags.map(String)
      : [];

  const requirements = Array.isArray(job?.requirements)
    ? job.requirements.map(String)
    : [];

  const description = String(
    job?.description ?? job?.agent_summary ?? ""
  ).trim();

  const roleSummary =
    String(job?.agent_summary ?? "").trim() ||
    description.slice(0, 360) ||
    `${roleTitle} at ${String(opp.company ?? "")}.`;

  return {
    id: String(opp.id),
    opportunityId: String(opp.id),
    discoveredJobId: (opp.discovered_job_id as string | null) ?? null,
    isInboxJob: false,
    company: String(opp.company ?? ""),
    companyDomain: String(opp.company_domain ?? job?.company_domain ?? ""),
    title: roleTitle,
    location: String(opp.location ?? job?.location ?? "Remote"),
    remoteMode: (opp.remote_status as RemoteWorkMode) ?? "Remote",
    compRange,
    compMidK,
    salaryMinUsd: (opp.salary_min_usd as number | null) ?? null,
    salaryMaxUsd: (opp.salary_max_usd as number | null) ?? null,
    stage: (opp.stage as TargetRole["stage"]) ?? "Saved",
    fitScore: Number(opp.fit_score ?? 0),
    conversionScore: Number(opp.conversion_score ?? 0),
    priorityScore: Number(opp.priority_score ?? 0),
    jobUrl: String(opp.job_url ?? job?.apply_url ?? ""),
    tailoredResumeId: (opp.tailored_resume_id as string | null) ?? null,
    recommendedArchetype: inferRecommendedArchetype(roleTitle),
    preferredVariantId: String(
      opp.tailored_resume_id ?? opp.resume_variant_id ?? defaultVariantId
    ),
    requiredSkills: skills.slice(0, 10),
    preferredSignals: [
      ...skills.slice(0, 8),
      ...requirements.slice(0, 4),
      String(opp.company ?? "").toLowerCase(),
      String(opp.remote_status ?? "remote").toLowerCase(),
    ].filter(Boolean),
    roleSummary,
    description,
    tweaks: [],
  };
}

export function mapDiscoveredJobToTargetRole(
  job: Record<string, unknown>,
  defaultVariantId: string
): TargetRole {
  const { compRange, compMidK } = formatSalaryRange(
    job.salary_min_usd as number | null,
    job.salary_max_usd as number | null,
    job.comp_raw_text as string | null
  );
  const roleTitle = String(job.title ?? "Executive Assistant");
  const skills = Array.isArray(job.skills) ? job.skills.map(String) : [];
  const description = String(job.description ?? "").trim();

  return {
    id: String(job.id),
    opportunityId: null,
    discoveredJobId: String(job.id),
    isInboxJob: true,
    company: String(job.company ?? ""),
    companyDomain: String(job.company_domain ?? ""),
    title: roleTitle,
    location: String(job.location ?? "Remote"),
    remoteMode: (job.remote_status as RemoteWorkMode) ?? "Remote",
    compRange,
    compMidK,
    salaryMinUsd: (job.salary_min_usd as number | null) ?? null,
    salaryMaxUsd: (job.salary_max_usd as number | null) ?? null,
    stage: "Saved",
    fitScore: Number(job.fit_score ?? 0),
    conversionScore: Number(job.conversion_score ?? 0),
    priorityScore: Number(job.priority_score ?? 0),
    jobUrl: String(job.apply_url ?? job.canonical_url ?? ""),
    tailoredResumeId: null,
    recommendedArchetype: inferRecommendedArchetype(roleTitle),
    preferredVariantId: String(
      job.recommended_resume_variant_id ?? defaultVariantId
    ),
    requiredSkills: skills.slice(0, 10),
    preferredSignals: [
      ...skills.slice(0, 8),
      String(job.company ?? "").toLowerCase(),
      String(job.remote_status ?? "remote").toLowerCase(),
    ].filter(Boolean),
    roleSummary:
      String(job.agent_summary ?? "").trim() ||
      description.slice(0, 360) ||
      `${roleTitle} at ${String(job.company ?? "")}.`,
    description,
    tweaks: [],
  };
}

/**
 * Loads all initial workspace data for `app/resumes/page.tsx` inside `<Suspense>`.
 * Never throws when env vars are missing — returns clean preview/setup state.
 */
export async function loadResumesWorkspaceData(): Promise<ResumesWorkspaceData> {
  const openRouterConfigured = isOpenRouterConfigured();
  const supabase = await tryCreateServerSupabaseClient();

  if (!supabase) {
    return {
      configured: false,
      authenticated: false,
      openRouterConfigured,
      profile: FALLBACK_CANDIDATE_PROFILE,
      applicationProfile: DEFAULT_APPLICATION_PROFILE,
      tailoringAggressiveness: "targeted",
      variants: INITIAL_RESUME_VARIANTS,
      contextItems: INITIAL_CONTEXT_ITEMS,
      targetRoles: TARGET_ROLES,
      savedTweaksByKey: {},
      cachedScoresByKey: {},
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      configured: true,
      authenticated: false,
      openRouterConfigured,
      profile: FALLBACK_CANDIDATE_PROFILE,
      applicationProfile: DEFAULT_APPLICATION_PROFILE,
      tailoringAggressiveness: "targeted",
      variants: [],
      contextItems: [],
      targetRoles: [],
      savedTweaksByKey: {},
      cachedScoresByKey: {},
    };
  }

  const [
    profileRes,
    configRes,
    variantsRes,
    contextRes,
    oppsRes,
    inboxJobsRes,
    tweaksRes,
    scoresRes,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase
      .from("search_configs")
      .select("tailoring_aggressiveness")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("resume_variants")
      .select("*")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("candidate_context_notes")
      .select("*")
      .eq("user_id", user.id)
      .neq("title", "__search_scope_preferences__")
      .order("active", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("opportunities")
      .select("*")
      .eq("user_id", user.id)
      .order("priority_score", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(50),
    supabase
      .from("discovered_jobs")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "inbox")
      .eq("is_expired", false)
      .order("priority_score", { ascending: false })
      .limit(20),
    supabase
      .from("resume_tailoring_suggestions")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("resume_scores")
      .select("*")
      .eq("user_id", user.id)
      .order("scored_at", { ascending: false })
      .limit(200),
  ]);

  const profileRow = profileRes.data as Record<string, unknown> | null;
  const appProfile =
    (profileRow?.application_profile as Record<string, unknown> | null) ?? {};
  const applicationProfile = normalizeApplicationProfile(appProfile);
  const timeZone = String(profileRow?.timezone ?? "America/Chicago");

  const profile: CandidateProfileSummary = {
    fullName: String(
      profileRow?.full_name || user.user_metadata?.full_name || user.email || ""
    ),
    replyToEmail: String(profileRow?.reply_to_email || user.email || ""),
    headline: String(profileRow?.headline ?? ""),
    location: String(profileRow?.location ?? ""),
    timezone: timeZone,
    linkedinUrl: String(appProfile.linkedinUrl ?? ""),
    defaultResumeVariantId:
      (profileRow?.default_resume_variant_id as string | null) ?? null,
  };

  const variants = (variantsRes.data ?? []).map((row) =>
    mapResumeVariantRow(row as Record<string, unknown>, timeZone)
  );
  const defaultVariantId =
    variants.find((v) => v.isDefault)?.id ?? variants[0]?.id ?? "";

  const contextItems = (contextRes.data ?? []).map((row) =>
    mapContextNoteRow(row as Record<string, unknown>, timeZone)
  );

  // Hydrate discovered_jobs linked to opportunities so Tailor tab has full JD text
  const oppRows = (oppsRes.data ?? []) as Array<Record<string, unknown>>;
  const linkedJobIds = oppRows
    .map((o) => o.discovered_job_id as string | null)
    .filter((id): id is string => Boolean(id));

  const linkedJobsMap = new Map<string, Record<string, unknown>>();
  if (linkedJobIds.length > 0) {
    const { data: linkedJobs } = await supabase
      .from("discovered_jobs")
      .select("*")
      .eq("user_id", user.id)
      .in("id", linkedJobIds);
    for (const j of linkedJobs ?? []) {
      linkedJobsMap.set(String((j as Record<string, unknown>).id), j as Record<string, unknown>);
    }
  }

  const targetRoles: TargetRole[] = [
    ...oppRows.map((opp) => {
      const linkedJob = opp.discovered_job_id
        ? (linkedJobsMap.get(String(opp.discovered_job_id)) ?? null)
        : null;
      return mapOpportunityToTargetRole(opp, linkedJob, defaultVariantId);
    }),
    ...((inboxJobsRes.data ?? []) as Array<Record<string, unknown>>).map((job) =>
      mapDiscoveredJobToTargetRole(job, defaultVariantId)
    ),
  ];

  const savedTweaksByKey: Record<string, ResumeTweak[]> = {};
  for (const row of (tweaksRes.data ?? []) as Array<Record<string, unknown>>) {
    const targetId = String(row.opportunity_id ?? row.discovered_job_id ?? "");
    const baseId = String(row.base_variant_id ?? "");
    if (!targetId || !baseId) continue;
    const key = `${baseId}::${targetId}`;
    if (!savedTweaksByKey[key]) savedTweaksByKey[key] = [];
    savedTweaksByKey[key].push(mapTweakRow(row));
  }

  const cachedScoresByKey: Record<string, MatchEvaluation> = {};
  for (const row of (scoresRes.data ?? []) as Array<Record<string, unknown>>) {
    const targetId = String(row.opportunity_id ?? row.discovered_job_id ?? "");
    const variantId = String(row.variant_id ?? "");
    if (!targetId || !variantId) continue;
    const key = `${variantId}::${targetId}`;
    cachedScoresByKey[key] = mapScoreRow(row, contextItems);
  }

  const aggressivenessRaw = (
    configRes.data as { tailoring_aggressiveness?: string } | null
  )?.tailoring_aggressiveness;
  const tailoringAggressiveness =
    aggressivenessRaw === "light" || aggressivenessRaw === "deep"
      ? aggressivenessRaw
      : "targeted";

  return {
    configured: true,
    authenticated: true,
    openRouterConfigured,
    profile,
    applicationProfile,
    tailoringAggressiveness,
    variants,
    contextItems,
    targetRoles,
    savedTweaksByKey,
    cachedScoresByKey,
  };
}
