import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeAffiliations, normalizeDreamJobRubric } from "@/lib/config/data";
import type { ProfileAffiliations } from "@/lib/config/types";
import { isSupabaseConfigured } from "@/lib/env";
import {
  formatOpenDuration,
  formatPostedDate,
  formatRelativeTime,
} from "@/lib/jobs/comp";
import {
  DEFAULT_JOBS_SEARCH_CONFIG,
  INITIAL_AGENT_MEMORY,
  MOCK_DISCOVERED_JOBS,
} from "@/lib/jobs/mock-data";
import type {
  AgentFeedbackEntry,
  ConnectionTier,
  DiscoveredJob,
  DiscoveryChannel,
  DiscoveryRunSummary,
  EmployerKind,
  EmploymentType,
  HealthcareStatus,
  JobInboxStatus,
  JobSourceKind,
  JobsSearchConfigSnapshot,
  JobsWorkspaceHydration,
  MatchBreakdown,
  RemoteStatus,
  RemoteVerification,
  ScoreExplanations,
} from "@/lib/jobs/types";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export interface JobRowMapContext {
  opportunityByJobId?: Map<string, { id: string; code: string }>;
  resumeNameById?: Map<string, string>;
}

/**
 * Maps a raw `discovered_jobs` Supabase row into the serialized `DiscoveredJob` DTO.
 */
export function mapDbRowToDiscoveredJob(
  row: Record<string, unknown>,
  ctx: JobRowMapContext = {}
): DiscoveredJob {
  const id = String(row.id ?? "");
  const opp = ctx.opportunityByJobId?.get(id);
  const resumeId =
    typeof row.recommended_resume_variant_id === "string"
      ? row.recommended_resume_variant_id
      : null;
  const resumeName =
    (resumeId ? ctx.resumeNameById?.get(resumeId) : null) ??
    "Default Executive Resume";

  const discoveredAt =
    typeof row.discovered_at === "string"
      ? row.discovered_at
      : typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString();
  const postedAt =
    typeof row.exa_published_date === "string" && row.exa_published_date.trim()
      ? row.exa_published_date.trim()
      : null;
  const postedDateLabel = formatPostedDate(postedAt);
  const openDuration = formatOpenDuration(postedAt);

  const fitScore = clampScore(row.fit_score);
  const conversionScore = clampScore(row.conversion_score);
  const priorityScore = clampScore(row.priority_score ?? fitScore);
  const bestConnectionTier = normalizeConnectionTier(row.best_connection_tier);
  const connectionSummary =
    typeof row.connection_summary === "string" && row.connection_summary.trim()
      ? row.connection_summary.trim()
      : null;

  return {
    id,
    canonicalUrl: String(row.canonical_url ?? row.apply_url ?? ""),
    dedupeHash: String(row.dedupe_hash ?? id),
    applyUrl: String(row.apply_url ?? row.canonical_url ?? ""),
    externalJobId:
      typeof row.external_job_id === "string" ? row.external_job_id : null,
    sourceKind:
      row.source_kind === "buying_trigger"
        ? ("buying_trigger" as JobSourceKind)
        : "job_posting",
    discoveryChannel: normalizeChannel(row.discovery_channel),
    source: typeof row.source === "string" && row.source ? row.source : "Direct",
    title: String(row.title ?? "Untitled Role"),
    company: String(row.company ?? "Unknown Company"),
    companyDomain: String(row.company_domain ?? ""),
    companyStage:
      typeof row.company_stage === "string" && row.company_stage.trim()
        ? row.company_stage.trim()
        : "Direct Employer",
    remoteStatus: normalizeRemoteStatus(row.remote_status),
    remoteVerification: normalizeRemoteVerification(row.remote_verification),
    employmentType: normalizeEmploymentType(row.employment_type),
    healthcareStatus: normalizeHealthcareStatus(row.healthcare_status),
    employerKind: normalizeEmployerKind(row.employer_kind),
    location: String(row.location ?? "US Remote"),
    salaryMinUsd:
      typeof row.salary_min_usd === "number" && Number.isFinite(row.salary_min_usd)
        ? row.salary_min_usd
        : null,
    salaryMaxUsd:
      typeof row.salary_max_usd === "number" && Number.isFinite(row.salary_max_usd)
        ? row.salary_max_usd
        : null,
    compRawText:
      typeof row.comp_raw_text === "string" ? row.comp_raw_text : null,
    benefitsSummary:
      typeof row.benefits_summary === "string" ? row.benefits_summary : null,
    status: normalizeInboxStatus(row.status),
    isExpired: Boolean(row.is_expired),
    fitScore,
    conversionScore,
    priorityScore,
    matchScore: priorityScore,
    matchBreakdown:
      row.match_breakdown && typeof row.match_breakdown === "object"
        ? (row.match_breakdown as MatchBreakdown)
        : {},
    scoreExplanations:
      row.score_explanations && typeof row.score_explanations === "object"
        ? (row.score_explanations as ScoreExplanations)
        : {},
    bestConnectionTier,
    connectionSummary,
    warmPathsCount: bestConnectionTier === "cold" ? 0 : 1,
    warmPathHighlight: connectionSummary,
    recommendedResumeVariantId: resumeId,
    recommendedResume: resumeName,
    opportunityId: opp?.id ?? null,
    opportunityCode: opp?.code ?? null,
    agentSummary: String(row.agent_summary ?? ""),
    agentRationale: String(row.agent_rationale ?? ""),
    matchStrengths: toStringArray(row.match_strengths),
    matchGaps: toStringArray(row.match_gaps),
    description: String(row.description ?? ""),
    responsibilities: toStringArray(row.responsibilities),
    requirements: toStringArray(row.requirements),
    skills: toStringArray(row.skills),
    discoveredAt,
    discoveredAgo: formatRelativeTime(discoveredAt),
    postedAt,
    postedDateLabel,
    openDurationLabel: openDuration.label,
    daysOpen: openDuration.daysOpen,
  };
}

export function mapSearchConfigRowToSnapshot(
  row: Record<string, unknown> | null | undefined
): JobsSearchConfigSnapshot {
  if (!row) return DEFAULT_JOBS_SEARCH_CONFIG;

  const rawSources =
    row.job_sources && typeof row.job_sources === "object"
      ? (row.job_sources as Record<string, unknown>)
      : {};
  const rawWeights =
    row.scoring_weights && typeof row.scoring_weights === "object"
      ? (row.scoring_weights as Record<string, unknown>)
      : {};

  const fitWeight =
    typeof rawWeights.fitWeight === "number" && rawWeights.fitWeight > 0
      ? rawWeights.fitWeight
      : 0.65;
  const conversionWeight =
    typeof rawWeights.conversionWeight === "number" && rawWeights.conversionWeight >= 0
      ? rawWeights.conversionWeight
      : Number((1 - fitWeight).toFixed(2));

  const cadence =
    row.discovery_cadence === "daily" || row.discovery_cadence === "manual"
      ? row.discovery_cadence
      : "every_6h";

  return {
    dreamJobPrompt:
      typeof row.dream_job_prompt === "string" && row.dream_job_prompt.trim()
        ? row.dream_job_prompt
        : DEFAULT_JOBS_SEARCH_CONFIG.dreamJobPrompt,
    dreamJobRubric: normalizeDreamJobRubric(row.dream_job_rubric),
    targetTitles:
      toStringArray(row.target_titles).length > 0
        ? toStringArray(row.target_titles)
        : DEFAULT_JOBS_SEARCH_CONFIG.targetTitles,
    compFloorUsd:
      typeof row.comp_floor_usd === "number" && row.comp_floor_usd >= 0
        ? row.comp_floor_usd
        : DEFAULT_JOBS_SEARCH_CONFIG.compFloorUsd,
    compTargetUsd:
      typeof row.comp_target_usd === "number" && row.comp_target_usd >= 0
        ? row.comp_target_usd
        : DEFAULT_JOBS_SEARCH_CONFIG.compTargetUsd,
    requiresHealthcare:
      typeof row.requires_healthcare === "boolean"
        ? row.requires_healthcare
        : DEFAULT_JOBS_SEARCH_CONFIG.requiresHealthcare,
    employmentTypes:
      toStringArray(row.employment_types).length > 0
        ? toStringArray(row.employment_types)
        : DEFAULT_JOBS_SEARCH_CONFIG.employmentTypes,
    excludeAgencies:
      typeof row.exclude_agencies === "boolean"
        ? row.exclude_agencies
        : DEFAULT_JOBS_SEARCH_CONFIG.excludeAgencies,
    excludedCompanies: toStringArray(row.excluded_companies),
    discoveryCadence: cadence,
    matchScoreThreshold:
      typeof row.match_score_threshold === "number"
        ? row.match_score_threshold
        : DEFAULT_JOBS_SEARCH_CONFIG.matchScoreThreshold,
    enableTriggerSourcing: Boolean(row.enable_trigger_sourcing),
    jobSources: {
      ats_feeds:
        typeof rawSources.ats_feeds === "boolean" ? rawSources.ats_feeds : true,
      exa_ats:
        typeof rawSources.exa_ats === "boolean" ? rawSources.exa_ats : true,
      linkedin_jobs:
        typeof rawSources.linkedin_jobs === "boolean"
          ? rawSources.linkedin_jobs
          : true,
      exa_general:
        typeof rawSources.exa_general === "boolean"
          ? rawSources.exa_general
          : true,
      providers:
        toStringArray(rawSources.providers).length > 0
          ? toStringArray(rawSources.providers)
          : DEFAULT_JOBS_SEARCH_CONFIG.jobSources.providers,
    },
    scoringWeights: { fitWeight, conversionWeight },
    configVersion:
      typeof row.config_version === "number" ? row.config_version : 1,
  };
}

export async function loadUserScoringContext(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  searchConfig: JobsSearchConfigSnapshot;
  customCareerUrls: string[];
  profileAffiliations: ProfileAffiliations | null;
  memoryRules: Array<{ sentiment: string; summary: string; evidenceCount: number }>;
  dealbreakers: Array<{ rule: string; severity: string }>;
  resumeVariants: Array<{ id: string; name: string; isDefault: boolean }>;
}> {
  const [configRes, profileRes, memoryRes, dealbreakersRes, resumesRes] =
    await Promise.all([
      supabase
        .from("search_configs")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("profiles")
        .select("affiliations")
        .eq("id", userId)
        .maybeSingle(),
      supabase
        .from("agent_memory_rules")
        .select("sentiment, summary, evidence_count")
        .eq("user_id", userId)
        .eq("category", "job_matching")
        .eq("active", true)
        .is("superseded_by", null)
        .order("evidence_count", { ascending: false })
        .limit(20),
      supabase
        .from("candidate_context_notes")
        .select("title, severity")
        .eq("user_id", userId)
        .eq("category", "dealbreakers")
        .eq("active", true)
        .limit(15),
      supabase
        .from("resume_variants")
        .select("id, name, is_default")
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .limit(10),
    ]);

  const configRow = configRes.data as Record<string, unknown> | null;
  return {
    searchConfig: mapSearchConfigRowToSnapshot(configRow),
    customCareerUrls: toStringArray(configRow?.custom_career_urls),
    profileAffiliations: profileRes.data?.affiliations
      ? normalizeAffiliations(profileRes.data.affiliations)
      : null,
    memoryRules: ((memoryRes.data ?? []) as Array<Record<string, unknown>>).map(
      (r) => ({
        sentiment: String(r.sentiment ?? "positive"),
        summary: String(r.summary ?? ""),
        evidenceCount: Number(r.evidence_count ?? 1),
      })
    ),
    dealbreakers: (
      (dealbreakersRes.data ?? []) as Array<Record<string, unknown>>
    ).map((d) => ({
      rule: String(d.title ?? ""),
      severity: String(d.severity ?? "hard"),
    })),
    resumeVariants: (
      (resumesRes.data ?? []) as Array<Record<string, unknown>>
    ).map((rv) => ({
      id: String(rv.id),
      name: String(rv.name ?? "Resume"),
      isDefault: Boolean(rv.is_default),
    })),
  };
}

/**
 * Loads full `/jobs` hydration data inside a `<Suspense>` Server Component.
 * Never throws when Supabase env vars are missing or user is signed out.
 */
export async function loadJobsWorkspaceData(): Promise<JobsWorkspaceHydration> {
  if (!isSupabaseConfigured()) {
    return {
      persistenceMode: "demo",
      setupReason:
        "Supabase environment variables are not configured yet. Showing EA demo jobs — add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local to run live discovery & persistence.",
      timezone: "America/Chicago",
      jobs: MOCK_DISCOVERED_JOBS,
      memoryRules: INITIAL_AGENT_MEMORY,
      feedbackJobIds: [],
      latestRun: null,
      searchConfig: DEFAULT_JOBS_SEARCH_CONFIG,
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      persistenceMode: "demo",
      setupReason: "Supabase server client is unavailable.",
      timezone: "America/Chicago",
      jobs: MOCK_DISCOVERED_JOBS,
      memoryRules: INITIAL_AGENT_MEMORY,
      feedbackJobIds: [],
      latestRun: null,
      searchConfig: DEFAULT_JOBS_SEARCH_CONFIG,
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      persistenceMode: "demo",
      setupReason:
        "Sign in to run live 3-channel discovery, save feedback to agent memory, and promote jobs into your Pipeline.",
      timezone: "America/Chicago",
      jobs: MOCK_DISCOVERED_JOBS,
      memoryRules: INITIAL_AGENT_MEMORY,
      feedbackJobIds: [],
      latestRun: null,
      searchConfig: DEFAULT_JOBS_SEARCH_CONFIG,
    };
  }

  const [
    jobsRes,
    oppsRes,
    memoryRes,
    feedbackRes,
    runsRes,
    configRes,
    profileRes,
    resumesRes,
  ] = await Promise.all([
    supabase
      .from("discovered_jobs")
      .select("*")
      .eq("user_id", user.id)
      .order("priority_score", { ascending: false })
      .order("discovered_at", { ascending: false })
      .limit(500),
    supabase
      .from("opportunities")
      .select("id, code, discovered_job_id")
      .eq("user_id", user.id)
      .not("discovered_job_id", "is", null),
    supabase
      .from("agent_memory_rules")
      .select(
        "id, sentiment, summary, source_label, origin, evidence_count, structured_rule, active, created_at"
      )
      .eq("user_id", user.id)
      .eq("category", "job_matching")
      .eq("active", true)
      .is("superseded_by", null)
      .order("evidence_count", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(40),
    supabase
      .from("job_feedback")
      .select("job_id")
      .eq("user_id", user.id)
      .eq("signal_kind", "explicit")
      .limit(200),
    supabase
      .from("discovery_runs")
      .select(
        "id, trigger_kind, channels_used, status, evaluated_count, matched_count, deduped_count, error_message, started_at, completed_at"
      )
      .eq("user_id", user.id)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("search_configs")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("timezone")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("resume_variants")
      .select("id, name")
      .eq("user_id", user.id),
  ]);

  const opportunityByJobId = new Map<string, { id: string; code: string }>();
  for (const opp of (oppsRes.data ?? []) as Array<Record<string, unknown>>) {
    if (typeof opp.discovered_job_id === "string" && typeof opp.id === "string") {
      opportunityByJobId.set(opp.discovered_job_id, {
        id: opp.id,
        code: String(opp.code ?? ""),
      });
    }
  }

  const resumeNameById = new Map<string, string>();
  for (const rv of (resumesRes.data ?? []) as Array<Record<string, unknown>>) {
    if (typeof rv.id === "string" && typeof rv.name === "string") {
      resumeNameById.set(rv.id, rv.name);
    }
  }

  const jobs = ((jobsRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => mapDbRowToDiscoveredJob(row, { opportunityByJobId, resumeNameById })
  );

  const memoryRules: AgentFeedbackEntry[] = (
    (memoryRes.data ?? []) as Array<Record<string, unknown>>
  ).map((m) => {
    const createdAt =
      typeof m.created_at === "string" ? m.created_at : new Date().toISOString();
    return {
      id: String(m.id),
      jobId: null,
      jobLabel: String(m.source_label ?? "Agent Memory"),
      sentiment: m.sentiment === "negative" ? "negative" : "positive",
      tags: [],
      note: String(m.summary ?? ""),
      memorySummary: String(m.summary ?? ""),
      origin: normalizeOrigin(m.origin),
      evidenceCount: Number(m.evidence_count ?? 1),
      active: Boolean(m.active),
      createdAt,
      createdAtLabel: formatRelativeTime(createdAt),
      structuredRule:
        m.structured_rule && typeof m.structured_rule === "object"
          ? (m.structured_rule as Record<string, unknown>)
          : null,
    };
  });

  const feedbackJobIds = Array.from(
    new Set(
      ((feedbackRes.data ?? []) as Array<Record<string, unknown>>)
        .map((f) => (typeof f.job_id === "string" ? f.job_id : null))
        .filter((id): id is string => Boolean(id))
    )
  );

  const runRow = runsRes.data as Record<string, unknown> | null;
  const latestRun: DiscoveryRunSummary | null = runRow
    ? {
        id: String(runRow.id),
        triggerKind:
          runRow.trigger_kind === "cron" ||
          runRow.trigger_kind === "url_import" ||
          runRow.trigger_kind === "trigger_scan"
            ? runRow.trigger_kind
            : "manual",
        channelsUsed: toStringArray(runRow.channels_used),
        status:
          runRow.status === "completed" ||
          runRow.status === "partial" ||
          runRow.status === "failed"
            ? runRow.status
            : "running",
        evaluatedCount: Number(runRow.evaluated_count ?? 0),
        matchedCount: Number(runRow.matched_count ?? 0),
        dedupedCount: Number(runRow.deduped_count ?? 0),
        errorMessage:
          typeof runRow.error_message === "string" ? runRow.error_message : null,
        startedAt: String(runRow.started_at ?? new Date().toISOString()),
        completedAt:
          typeof runRow.completed_at === "string" ? runRow.completed_at : null,
      }
    : null;

  return {
    persistenceMode: "supabase",
    timezone:
      typeof profileRes.data?.timezone === "string" && profileRes.data.timezone
        ? profileRes.data.timezone
        : "America/Chicago",
    jobs,
    memoryRules,
    feedbackJobIds,
    latestRun,
    searchConfig: mapSearchConfigRowToSnapshot(
      configRes.data as Record<string, unknown> | null
    ),
  };
}

export async function loadSingleDiscoveredJob(
  supabase: SupabaseClient,
  userId: string,
  jobId: string
): Promise<DiscoveredJob | null> {
  const [jobRes, oppRes, resumesRes] = await Promise.all([
    supabase
      .from("discovered_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("opportunities")
      .select("id, code, discovered_job_id")
      .eq("user_id", userId)
      .eq("discovered_job_id", jobId)
      .maybeSingle(),
    supabase.from("resume_variants").select("id, name").eq("user_id", userId),
  ]);

  if (!jobRes.data) return null;

  const opportunityByJobId = new Map<string, { id: string; code: string }>();
  if (oppRes.data?.id) {
    opportunityByJobId.set(jobId, {
      id: String(oppRes.data.id),
      code: String(oppRes.data.code ?? ""),
    });
  }

  const resumeNameById = new Map<string, string>();
  for (const rv of (resumesRes.data ?? []) as Array<Record<string, unknown>>) {
    if (typeof rv.id === "string" && typeof rv.name === "string") {
      resumeNameById.set(rv.id, rv.name);
    }
  }

  return mapDbRowToDiscoveredJob(jobRes.data as Record<string, unknown>, {
    opportunityByJobId,
    resumeNameById,
  });
}

function clampScore(v: unknown): number {
  const num = Number(v ?? 0);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function toStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
}

function normalizeRemoteStatus(v: unknown): RemoteStatus {
  if (v === "Hybrid" || v === "On-site") return v;
  return "Remote";
}

function normalizeRemoteVerification(v: unknown): RemoteVerification {
  if (
    v === "true_remote" ||
    v === "state_restricted" ||
    v === "hybrid_disguised" ||
    v === "onsite"
  ) {
    return v;
  }
  return "unclear";
}

function normalizeEmploymentType(v: unknown): EmploymentType {
  if (
    v === "w2_full_time" ||
    v === "w2_part_time" ||
    v === "contract_1099" ||
    v === "fractional"
  ) {
    return v;
  }
  return "unclear";
}

function normalizeHealthcareStatus(v: unknown): HealthcareStatus {
  if (v === "confirmed" || v === "none") return v;
  return "unlisted";
}

function normalizeEmployerKind(v: unknown): EmployerKind {
  if (v === "staffing_agency" || v === "va_agency") return v;
  return "direct_hire";
}

function normalizeConnectionTier(v: unknown): ConnectionTier {
  if (
    v === "direct_1st" ||
    v === "inferred_2nd_bridge" ||
    v === "shared_affinity"
  ) {
    return v;
  }
  return "cold";
}

function normalizeInboxStatus(v: unknown): JobInboxStatus {
  if (v === "pipeline" || v === "dismissed") return v;
  return "inbox";
}

function normalizeChannel(v: unknown): DiscoveryChannel {
  if (
    v === "ats_feed" ||
    v === "exa_ats" ||
    v === "linkedin_jobs" ||
    v === "exa_general" ||
    v === "manual_url"
  ) {
    return v;
  }
  return "manual_url";
}

function normalizeOrigin(v: unknown): AgentFeedbackEntry["origin"] {
  if (
    v === "manual" ||
    v === "job_feedback" ||
    v === "draft_edit" ||
    v === "calibration" ||
    v === "orion" ||
    v === "dream_job"
  ) {
    return v;
  }
  return "manual";
}
