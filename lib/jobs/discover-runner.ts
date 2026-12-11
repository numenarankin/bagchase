import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  canonicalizeJobUrl,
  computeJobDedupeHash,
  discoverAtsFeedsForBoards,
  extractCompanyDomainFromCompanyName,
  parseAtsBoardUrl,
  type AtsBoardTarget,
} from "@/lib/jobs/ats-feeds";
import { searchComposioJobSearch } from "@/lib/jobs/composio-jobs";
import {
  extractJobFromExternalUrl,
  searchExaAtsDomains,
  searchExaBuyingTriggers,
  searchExaDreamJobSemantic,
} from "@/lib/jobs/exa-discovery";
import { searchFirecrawlJobs } from "@/lib/jobs/firecrawl-jobs";
import { searchJSearchJobs } from "@/lib/jobs/jsearch";
import {
  loadUserScoringContext,
  mapDbRowToDiscoveredJob,
} from "@/lib/jobs/queries";
import {
  computeFourTierAffinity,
  extractEaJobDetails,
  scoreAndEmbedJob,
} from "@/lib/jobs/scoring";
import type { DiscoveredJob, RawCandidateJob } from "@/lib/jobs/types";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

export interface RunDiscoveryOptions {
  supabase: SupabaseClient;
  userId: string;
  triggerKind: "cron" | "manual" | "url_import" | "trigger_scan";
  maxJobsToScore?: number;
  requestedChannels?: string[];
}

export interface RunDiscoveryResult {
  runId: string | null;
  status: "completed" | "partial" | "failed";
  channelsUsed: string[];
  evaluatedCount: number;
  matchedCount: number;
  dedupedCount: number;
  warnings: string[];
  jobs: DiscoveredJob[];
}

function buildSearchQueries(
  targetTitles: string[],
  rubricQueries: string[],
  dreamJobPrompt: string
): string[] {
  const out: string[] = [];
  for (const q of rubricQueries) {
    if (q.trim()) out.push(q.trim());
  }
  if (out.length === 0) {
    for (const title of targetTitles.slice(0, 3)) {
      out.push(`${title} remote W-2 full-time benefits`);
    }
  }
  if (out.length === 0 && dreamJobPrompt.trim()) {
    out.push(dreamJobPrompt.trim().slice(0, 140));
  }
  if (out.length === 0) {
    out.push("Executive Assistant remote W-2 direct hire");
  }
  return Array.from(new Set(out)).slice(0, 4);
}

/**
 * Persists newly discovered Greenhouse/Ashby/Lever board slugs into `company_ats_sources`
 * via service_role (non-fatal if admin client is unavailable).
 */
async function cacheDiscoveredAtsSlugs(candidates: RawCandidateJob[]): Promise<void> {
  const admin = tryCreateAdminSupabaseClient();
  if (!admin) return;

  const rows: Array<{
    company_domain: string;
    company_name: string;
    ats_provider: string;
    board_slug: string;
    last_checked_at: string;
  }> = [];
  const seen = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const c of candidates) {
    const parsed = parseAtsBoardUrl(c.applyUrl || c.canonicalUrl);
    if (!parsed) continue;
    if (seen.has(c.companyDomain)) continue;
    seen.add(c.companyDomain);
    rows.push({
      company_domain: c.companyDomain,
      company_name: c.company,
      ats_provider: parsed.provider,
      board_slug: parsed.boardSlug,
      last_checked_at: nowIso,
    });
  }

  if (rows.length > 0) {
    try {
      await admin
        .from("company_ats_sources")
        .upsert(rows, { onConflict: "company_domain" });
    } catch {
      // Cache write is best-effort
    }
  }
}

/**
 * Multi-Channel Discovery, Dedupe, EA Extraction, 4-Tier Affinity, Embedding & Dual-Axis Scoring Orchestrator.
 * Shared by both `POST /api/jobs/scan` and `GET /api/cron/discover-jobs`.
 */
export async function runDiscoveryForUser(
  options: RunDiscoveryOptions
): Promise<RunDiscoveryResult> {
  const { supabase, userId, triggerKind } = options;
  const maxJobsToScore = options.maxJobsToScore ?? 15;
  const warnings: string[] = [];

  const ctx = await loadUserScoringContext(supabase, userId);
  const { searchConfig } = ctx;
  const queries = buildSearchQueries(
    searchConfig.targetTitles,
    searchConfig.dreamJobRubric.searchQueries,
    searchConfig.dreamJobPrompt
  );

  const allowChannel = (name: string, configEnabled: boolean) => {
    if (options.requestedChannels && options.requestedChannels.length > 0) {
      return options.requestedChannels.includes(name);
    }
    return configEnabled;
  };

  // Create `discovery_runs` row
  const { data: runRow } = await supabase
    .from("discovery_runs")
    .insert({
      user_id: userId,
      trigger_kind: triggerKind,
      channels_used: [],
      status: "running",
      exa_queries: queries,
    })
    .select("id")
    .single();

  const runId = runRow?.id ? String(runRow.id) : null;
  const channelsUsed: string[] = [];
  const rawCandidates: RawCandidateJob[] = [];

  // Load known ATS boards from shared `company_ats_sources` + user's `custom_career_urls`
  const atsBoards: AtsBoardTarget[] = [];
  for (const customUrl of ctx.customCareerUrls) {
    const parsed = parseAtsBoardUrl(customUrl);
    if (parsed) {
      atsBoards.push({
        companyDomain: parsed.companyDomainGuess,
        companyName: parsed.companyNameGuess,
        atsProvider: parsed.provider,
        boardSlug: parsed.boardSlug,
      });
    }
  }

  if (allowChannel("ats_feeds", searchConfig.jobSources.ats_feeds)) {
    const { data: cachedBoards } = await supabase
      .from("company_ats_sources")
      .select("company_domain, company_name, ats_provider, board_slug")
      .in("ats_provider", ["greenhouse", "ashby", "lever"])
      .order("last_checked_at", { ascending: false })
      .limit(10);

    for (const b of (cachedBoards ?? []) as Array<Record<string, unknown>>) {
      atsBoards.push({
        companyDomain: String(b.company_domain),
        companyName: String(b.company_name),
        atsProvider: String(b.ats_provider) as AtsBoardTarget["atsProvider"],
        boardSlug: String(b.board_slug),
      });
    }
  }

  // Run all enabled channels in parallel with failure isolation
  const tasks: Array<{ name: string; run: () => Promise<void> }> = [];

  if (allowChannel("ats_feeds", searchConfig.jobSources.ats_feeds) && atsBoards.length > 0) {
    tasks.push({
      name: "ats_feeds",
      run: async () => {
        const res = await discoverAtsFeedsForBoards(
          atsBoards,
          searchConfig.targetTitles,
          10
        );
        if (res.jobs.length > 0) channelsUsed.push("ats_feeds");
        rawCandidates.push(...res.jobs);
        if (res.errors.length > 0) {
          warnings.push(...res.errors.slice(0, 3));
        }
      },
    });
  }

  if (allowChannel("exa_ats", searchConfig.jobSources.exa_ats)) {
    tasks.push({
      name: "exa_ats",
      run: async () => {
        const res = await searchExaAtsDomains({
          queries: queries.slice(0, 2),
          userId,
          numResultsPerQuery: 6,
        });
        if (res.skipped && res.reason) {
          warnings.push(`Exa ATS skipped: ${res.reason}`);
        } else {
          channelsUsed.push("exa_ats");
          rawCandidates.push(...res.jobs);
        }
      },
    });
  }

  if (allowChannel("linkedin_jobs", searchConfig.jobSources.linkedin_jobs)) {
    tasks.push({
      name: "linkedin_jobs",
      run: async () => {
        const res = await searchJSearchJobs({
          queries: queries.slice(0, 2),
          userId,
          remoteOnly: true,
          datePosted: "week",
          maxQueries: 2,
        });
        if (res.spendCapHit && res.reason) {
          warnings.push(res.reason);
        } else if (res.skipped && res.reason) {
          warnings.push(`LinkedIn/JSearch skipped: ${res.reason}`);
        } else {
          channelsUsed.push("linkedin_jobs");
          rawCandidates.push(...res.jobs);
        }
      },
    });
  }

  if (allowChannel("exa_general", searchConfig.jobSources.exa_general)) {
    tasks.push({
      name: "exa_general",
      run: async () => {
        const res = await searchExaDreamJobSemantic({
          dreamJobPrompt: searchConfig.dreamJobPrompt,
          queries: queries.slice(0, 2),
          userId,
          numResults: 6,
        });
        if (res.skipped && res.reason) {
          warnings.push(`Exa semantic skipped: ${res.reason}`);
        } else {
          channelsUsed.push("exa_general");
          rawCandidates.push(...res.jobs);
        }

        if (searchConfig.enableTriggerSourcing && !res.skipped) {
          const triggers = await searchExaBuyingTriggers({
            targetTitles: searchConfig.targetTitles,
            userId,
            numResults: 4,
          });
          if (triggers.jobs.length > 0) {
            channelsUsed.push("buying_triggers");
            rawCandidates.push(...triggers.jobs);
          }
        }
      },
    });
  }

  // Optional 3rd & 4th sources (gracefully skipped when unconfigured)
  if (allowChannel("firecrawl", true)) {
    tasks.push({
      name: "firecrawl",
      run: async () => {
        const res = await searchFirecrawlJobs({
          queries: queries.slice(0, 1),
          userId,
          limitPerQuery: 4,
        });
        if (!res.skipped && res.jobs.length > 0) {
          channelsUsed.push("firecrawl");
          rawCandidates.push(...res.jobs);
        }
      },
    });
  }

  if (allowChannel("composio_jobs", true)) {
    tasks.push({
      name: "composio_jobs",
      run: async () => {
        const res = await searchComposioJobSearch({
          queries: queries.slice(0, 1),
          userId,
          remoteOnly: true,
          limit: 6,
        });
        if (!res.skipped && res.jobs.length > 0) {
          channelsUsed.push("composio_jobs");
          rawCandidates.push(...res.jobs);
        }
      },
    });
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));
  let channelFailures = 0;
  for (let i = 0; i < settled.length; i += 1) {
    if (settled[i].status === "rejected") {
      channelFailures += 1;
      const err = (settled[i] as PromiseRejectedResult).reason;
      warnings.push(
        `Channel ${tasks[i].name} error: ${err instanceof Error ? err.message : "unknown"}`
      );
    }
  }

  // Cache any newly discovered ATS slugs for future direct JSON hydration
  void cacheDiscoveredAtsSlugs(rawCandidates);

  // Pre-LLM Deduplication against existing `discovered_jobs` + `excluded_companies`
  const { data: existingRows } = await supabase
    .from("discovered_jobs")
    .select("canonical_url, dedupe_hash")
    .eq("user_id", userId)
    .limit(2000);

  const existingUrls = new Set<string>();
  const existingHashes = new Set<string>();
  for (const r of (existingRows ?? []) as Array<Record<string, unknown>>) {
    if (typeof r.canonical_url === "string") existingUrls.add(r.canonical_url);
    if (typeof r.dedupe_hash === "string") existingHashes.add(r.dedupe_hash);
  }

  const excludedCompanies = new Set(
    searchConfig.excludedCompanies.map((c) => c.toLowerCase().trim()).filter(Boolean)
  );

  const uniqueCandidates: Array<{ candidate: RawCandidateJob; dedupeHash: string }> = [];
  let dedupedCount = 0;

  for (const candidate of rawCandidates) {
    const canonicalUrl = canonicalizeJobUrl(candidate.canonicalUrl || candidate.applyUrl);
    const dedupeHash = computeJobDedupeHash(
      candidate.companyDomain,
      candidate.title,
      candidate.location
    );

    if (
      excludedCompanies.has(candidate.company.toLowerCase().trim()) ||
      existingUrls.has(canonicalUrl) ||
      existingHashes.has(dedupeHash)
    ) {
      dedupedCount += 1;
      continue;
    }

    existingUrls.add(canonicalUrl);
    existingHashes.add(dedupeHash);
    uniqueCandidates.push({
      candidate: { ...candidate, canonicalUrl },
      dedupeHash,
    });
  }

  const startedAtMs = Date.now();
  const softDeadlineMs = startedAtMs + 42_000; // Finish gracefully well under 60s Vercel limits
  const truncated = uniqueCandidates.length > maxJobsToScore;
  const toProcess = uniqueCandidates.slice(0, maxJobsToScore);

  const resumeNameById = new Map(ctx.resumeVariants.map((rv) => [rv.id, rv.name]));
  const persistedJobs: DiscoveredJob[] = [];
  let evaluatedCount = 0;
  let matchedCount = 0;
  let hitTimeBudget = false;

  const CONCURRENCY = 6;
  for (let offset = 0; offset < toProcess.length; offset += CONCURRENCY) {
    if (offset > 0 && Date.now() >= softDeadlineMs) {
      hitTimeBudget = true;
      break;
    }

    const batch = toProcess.slice(offset, offset + CONCURRENCY);
    await Promise.all(
      batch.map(async ({ candidate, dedupeHash }) => {
        try {
          evaluatedCount += 1;
          const extracted = await extractEaJobDetails(candidate, userId);

          // Guard against degenerate 1-char/punctuation extracted titles (e.g. ",")
          const cleanTitle =
            extracted.title && /[a-z0-9]{2,}/i.test(extracted.title)
              ? extracted.title
              : candidate.title && /[a-z0-9]{2,}/i.test(candidate.title)
                ? candidate.title
                : "Executive Assistant";
          extracted.title = cleanTitle;

          const affinity = await computeFourTierAffinity({
            supabase,
            userId,
            company: extracted.company,
            companyDomain: candidate.companyDomain,
            description: candidate.description,
            profileAffiliations: ctx.profileAffiliations,
          });

          const scored = await scoreAndEmbedJob({
            supabase,
            userId,
            candidate,
            extracted,
            affinity,
            searchConfig,
            memoryRules: ctx.memoryRules,
            dealbreakers: ctx.dealbreakers,
            resumeVariants: ctx.resumeVariants,
          });

          const insertPayload: Record<string, unknown> = {
            user_id: userId,
            canonical_url: candidate.canonicalUrl,
            dedupe_hash: dedupeHash,
            apply_url: candidate.applyUrl,
            external_job_id: candidate.externalJobId ?? null,
            source_kind: candidate.sourceKind,
            discovery_channel: candidate.discoveryChannel,
            source: candidate.source,
            title: extracted.title,
            company: extracted.company,
            company_domain: candidate.companyDomain,
            company_stage: extracted.companyStage ?? null,
            remote_status: extracted.remoteStatus,
            remote_verification: extracted.remoteVerification,
            employment_type: extracted.employmentType,
            healthcare_status: extracted.healthcareStatus,
            employer_kind: extracted.employerKind,
            location: extracted.location,
            salary_min_usd: extracted.salaryMinUsd ?? null,
            salary_max_usd: extracted.salaryMaxUsd ?? null,
            comp_raw_text: extracted.compRawText ?? null,
            benefits_summary: extracted.benefitsSummary ?? null,
            status: "inbox",
            is_expired: false,
            fit_score: scored.fitScore,
            conversion_score: scored.conversionScore,
            priority_score: scored.priorityScore,
            match_breakdown: scored.matchBreakdown,
            score_explanations: scored.scoreExplanations,
            best_connection_tier: affinity.bestConnectionTier,
            connection_summary: affinity.connectionSummary,
            scored_config_version: searchConfig.configVersion,
            recommended_resume_variant_id: scored.recommendedResumeVariantId,
            agent_summary: scored.agentSummary,
            agent_rationale: scored.agentRationale,
            match_strengths: scored.matchStrengths,
            match_gaps: scored.matchGaps,
            description: candidate.description.slice(0, 14_000),
            responsibilities: extracted.responsibilities,
            requirements: extracted.requirements,
            skills: extracted.skills,
            exa_document_id: candidate.exaDocumentId ?? null,
            exa_published_date: candidate.publishedAt ?? null,
            scan_run_id: runId,
          };

          if (scored.embeddingLiteral) {
            insertPayload.embedding = scored.embeddingLiteral;
          }

          const { data: inserted, error: insertErr } = await supabase
            .from("discovered_jobs")
            .upsert(insertPayload, { onConflict: "user_id,canonical_url" })
            .select("*")
            .single();

          if (!insertErr && inserted) {
            const dto = mapDbRowToDiscoveredJob(inserted as Record<string, unknown>, {
              resumeNameById,
            });
            persistedJobs.push(dto);
            if (scored.fitScore >= searchConfig.matchScoreThreshold) {
              matchedCount += 1;
            }
          }
        } catch (err) {
          warnings.push(
            `Scoring failed for ${candidate.company}: ${
              err instanceof Error ? err.message : "unknown error"
            }`
          );
        }
      })
    );
  }

  const finalStatus: "completed" | "partial" | "failed" =
    channelFailures > 0 && persistedJobs.length === 0 && rawCandidates.length === 0
      ? "failed"
      : truncated || hitTimeBudget || channelFailures > 0
        ? "partial"
        : "completed";

  if (runId) {
    await supabase
      .from("discovery_runs")
      .update({
        channels_used: Array.from(new Set(channelsUsed)),
        status: finalStatus,
        evaluated_count: evaluatedCount,
        matched_count: matchedCount,
        deduped_count: dedupedCount,
        error_message: warnings.length > 0 ? warnings.join(" | ").slice(0, 1000) : null,
        completed_at: new Date().toISOString(),
      })
      .eq("id", runId)
      .eq("user_id", userId);
  }

  return {
    runId,
    status: finalStatus,
    channelsUsed: Array.from(new Set(channelsUsed)),
    evaluatedCount,
    matchedCount,
    dedupedCount,
    warnings,
    jobs: persistedJobs.sort((a, b) => b.priorityScore - a.priorityScore),
  };
}

/**
 * Imports, extracts, cross-references 4-tier affinity, embeds, and scores a single
 * job from a URL (SSRF-validated) and/or pasted raw job description.
 */
export async function importAndScoreSingleJob(params: {
  supabase: SupabaseClient;
  userId: string;
  url?: string;
  rawJd?: string;
  company?: string;
  title?: string;
}): Promise<{ job: DiscoveredJob; isDuplicate: boolean }> {
  const { supabase, userId } = params;
  let candidate: RawCandidateJob;

  if (params.url && params.url.trim()) {
    // Runs mandatory `assertSafeExternalUrlResolved()` inside `extractJobFromExternalUrl`
    candidate = await extractJobFromExternalUrl(params.url.trim(), userId);
    if (params.rawJd && params.rawJd.trim().length > 20) {
      candidate.description = `${params.rawJd.trim()}\n\n${candidate.description}`.trim();
    }
    if (params.company?.trim()) {
      candidate.company = params.company.trim();
      candidate.companyDomain = extractCompanyDomainFromCompanyName(
        params.company.trim()
      );
    }
    if (params.title?.trim()) {
      candidate.title = params.title.trim();
    }
  } else {
    const company = params.company?.trim() || "Direct Employer";
    const title = params.title?.trim() || "Executive Assistant";
    const companyDomain = extractCompanyDomainFromCompanyName(company);
    const dedupeSlug = computeJobDedupeHash(
      companyDomain,
      title,
      params.rawJd?.slice(0, 120) ?? "pasted"
    ).slice(0, 12);
    const syntheticUrl = `https://bagchase.local/pasted-jd/${dedupeSlug}`;

    candidate = {
      canonicalUrl: syntheticUrl,
      applyUrl: syntheticUrl,
      sourceKind: "job_posting",
      discoveryChannel: "manual_url",
      source: "Pasted JD",
      title,
      company,
      companyDomain,
      location: /\bremote\b/i.test(params.rawJd ?? "") ? "US Remote" : "United States",
      remoteHint: /\bremote\b/i.test(params.rawJd ?? "") ? "Remote" : null,
      description: params.rawJd?.trim() ?? "",
    };
  }

  const ctx = await loadUserScoringContext(supabase, userId);
  const extracted = await extractEaJobDetails(candidate, userId);

  if (params.company?.trim()) extracted.company = params.company.trim();
  if (params.title?.trim()) extracted.title = params.title.trim();

  const dedupeHash = computeJobDedupeHash(
    candidate.companyDomain,
    extracted.title,
    extracted.location
  );

  // Check if already exists for this user (two clean parameterized `.eq()` queries
  // to avoid PostgREST `.or()` filter syntax issues with commas/parentheses in URLs)
  const { data: existingByUrl } = await supabase
    .from("discovered_jobs")
    .select("*")
    .eq("user_id", userId)
    .eq("canonical_url", candidate.canonicalUrl)
    .limit(1)
    .maybeSingle();

  let existing = existingByUrl;
  if (!existing) {
    const { data: existingByHash } = await supabase
      .from("discovered_jobs")
      .select("*")
      .eq("user_id", userId)
      .eq("dedupe_hash", dedupeHash)
      .limit(1)
      .maybeSingle();
    existing = existingByHash;
  }

  const affinity = await computeFourTierAffinity({
    supabase,
    userId,
    company: extracted.company,
    companyDomain: candidate.companyDomain,
    description: candidate.description,
    profileAffiliations: ctx.profileAffiliations,
  });

  const scored = await scoreAndEmbedJob({
    supabase,
    userId,
    candidate,
    extracted,
    affinity,
    searchConfig: ctx.searchConfig,
    memoryRules: ctx.memoryRules,
    dealbreakers: ctx.dealbreakers,
    resumeVariants: ctx.resumeVariants,
  });

  // Record a lightweight url_import run
  const { data: runRow } = await supabase
    .from("discovery_runs")
    .insert({
      user_id: userId,
      trigger_kind: "url_import",
      channels_used: ["manual_url"],
      status: "completed",
      evaluated_count: 1,
      matched_count: scored.priorityScore >= ctx.searchConfig.matchScoreThreshold ? 1 : 0,
      deduped_count: existing ? 1 : 0,
      completed_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  const rowPayload: Record<string, unknown> = {
    user_id: userId,
    canonical_url: existing?.canonical_url ?? candidate.canonicalUrl,
    dedupe_hash: existing?.dedupe_hash ?? dedupeHash,
    apply_url: candidate.applyUrl,
    external_job_id: candidate.externalJobId ?? null,
    source_kind: candidate.sourceKind,
    discovery_channel: "manual_url",
    source: candidate.source,
    title: extracted.title,
    company: extracted.company,
    company_domain: candidate.companyDomain,
    company_stage: extracted.companyStage ?? null,
    remote_status: extracted.remoteStatus,
    remote_verification: extracted.remoteVerification,
    employment_type: extracted.employmentType,
    healthcare_status: extracted.healthcareStatus,
    employer_kind: extracted.employerKind,
    location: extracted.location,
    salary_min_usd: extracted.salaryMinUsd ?? null,
    salary_max_usd: extracted.salaryMaxUsd ?? null,
    comp_raw_text: extracted.compRawText ?? null,
    benefits_summary: extracted.benefitsSummary ?? null,
    status: existing?.status ?? "inbox",
    is_expired: false,
    fit_score: scored.fitScore,
    conversion_score: scored.conversionScore,
    priority_score: scored.priorityScore,
    match_breakdown: scored.matchBreakdown,
    score_explanations: scored.scoreExplanations,
    best_connection_tier: affinity.bestConnectionTier,
    connection_summary: affinity.connectionSummary,
    scored_config_version: ctx.searchConfig.configVersion,
    recommended_resume_variant_id: scored.recommendedResumeVariantId,
    agent_summary: scored.agentSummary,
    agent_rationale: scored.agentRationale,
    match_strengths: scored.matchStrengths,
    match_gaps: scored.matchGaps,
    description: candidate.description.slice(0, 14_000),
    responsibilities: extracted.responsibilities,
    requirements: extracted.requirements,
    skills: extracted.skills,
    exa_document_id: candidate.exaDocumentId ?? null,
    exa_published_date: candidate.publishedAt ?? null,
    scan_run_id: runRow?.id ?? null,
  };

  if (scored.embeddingLiteral) {
    rowPayload.embedding = scored.embeddingLiteral;
  }

  let savedRow: Record<string, unknown>;
  if (existing?.id) {
    const { data, error } = await supabase
      .from("discovered_jobs")
      .update(rowPayload)
      .eq("id", existing.id)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (error || !data) {
      throw new Error(error?.message ?? "Failed to update imported job.");
    }
    savedRow = data as Record<string, unknown>;
  } else {
    const { data, error } = await supabase
      .from("discovered_jobs")
      .insert(rowPayload)
      .select("*")
      .single();
    if (error || !data) {
      throw new Error(error?.message ?? "Failed to insert imported job.");
    }
    savedRow = data as Record<string, unknown>;
  }

  const resumeNameById = new Map(ctx.resumeVariants.map((rv) => [rv.id, rv.name]));
  return {
    job: mapDbRowToDiscoveredJob(savedRow, { resumeNameById }),
    isDuplicate: Boolean(existing),
  };
}
