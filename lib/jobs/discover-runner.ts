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
  batchScoreJobsWithLlm,
  computeDeterministicConversionScore,
  computeDeterministicFitScore,
  computeFourTierAffinity,
  evaluateEaGatePenalties,
  extractDeterministicEaDetails,
  extractEaJobDetails,
  scoreAndEmbedJob,
  type BatchScoreInputItem,
} from "@/lib/jobs/scoring";
import type { DiscoveredJob, RawCandidateJob } from "@/lib/jobs/types";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

export interface RunDiscoveryOptions {
  supabase: SupabaseClient;
  userId: string;
  triggerKind: "cron" | "manual" | "url_import" | "trigger_scan";
  maxJobsToScore?: number;
  immediateAiLimit?: number;
  requestedChannels?: string[];
}

export interface RunDiscoveryResult {
  runId: string | null;
  status: "completed" | "partial" | "failed";
  channelsUsed: string[];
  evaluatedCount: number;
  matchedCount: number;
  dedupedCount: number;
  pendingAiCount: number;
  warnings: string[];
  jobs: DiscoveredJob[];
}

/**
 * Strips hallucinated tech/startup bias from saved rubric queries unless the
 * candidate's Dream Job prompt explicitly asked for startups / Chief of Staff.
 */
function sanitizeQueryForIndustryBreadth(
  query: string,
  dreamJobPrompt: string
): string {
  const promptLower = dreamJobPrompt.toLowerCase();
  let cleaned = query.trim();
  if (!/\bstartup/i.test(promptLower)) {
    cleaned = cleaned.replace(/\bstartups?\b/gi, "").replace(/\bventure[- ]backed\b/gi, "");
  }
  if (!/\bchief of staff\b/i.test(promptLower)) {
    cleaned = cleaned.replace(/"?chief of staff"?/gi, "");
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

function buildSearchQueries(
  targetTitles: string[],
  rubricQueries: string[],
  dreamJobPrompt: string
): string[] {
  const out: string[] = [];
  for (const q of rubricQueries) {
    const cleaned = sanitizeQueryForIndustryBreadth(q, dreamJobPrompt);
    if (cleaned.length >= 6) out.push(cleaned);
  }
  for (const title of targetTitles.slice(0, 4)) {
    const t = title.replace(/\s*\(remote\)\s*/gi, "").trim();
    if (t) out.push(`${t} remote full-time benefits`);
  }
  if (out.length === 0 && dreamJobPrompt.trim()) {
    out.push(dreamJobPrompt.trim().slice(0, 140));
  }
  if (out.length === 0) {
    out.push("Executive Assistant remote full-time benefits");
  }
  return Array.from(new Set(out)).slice(0, 5);
}

/**
 * Builds clean, industry-broad job-board queries for JSearch (LinkedIn, Indeed,
 * Glassdoor, ZipRecruiter) — avoids stuffing boolean/salary/startup clauses that
 * filter out healthcare, finance, enterprise, insurance, and nonprofit employers.
 */
function buildBroadAggregatorQueries(
  targetTitles: string[],
  dreamJobPrompt: string
): string[] {
  const promptLower = dreamJobPrompt.toLowerCase();
  const wantsStartup = /\bstartup/i.test(promptLower);
  const wantsCos = /\bchief of staff\b/i.test(promptLower);

  const candidates: string[] = [];
  for (const raw of targetTitles) {
    let t = raw
      .replace(/\s*\(remote\)\s*/gi, "")
      .replace(/\s*\/\s*EA\b/gi, "")
      .trim();
    if (!wantsStartup) t = t.replace(/\bfounder\b/gi, "").replace(/\bstartup\b/gi, "");
    if (!wantsCos && /chief of staff/i.test(t)) continue;
    t = t.replace(/\s+/g, " ").trim();
    if (t.length >= 4) candidates.push(t);
  }

  // Always include core industry-neutral EA variants when searching for EA roles
  const combined = `${targetTitles.join(" ")} ${dreamJobPrompt}`.toLowerCase();
  if (/executive assistant|\bea\b/.test(combined)) {
    candidates.push(
      "Executive Assistant",
      "Senior Executive Assistant",
      "Executive Business Partner",
      "C-Suite Executive Assistant",
      "Administrative Business Partner"
    );
  }

  const deduped = Array.from(
    new Set(candidates.map((c) => c.trim()).filter(Boolean))
  );
  return (deduped.length > 0 ? deduped : ["Executive Assistant", "Senior Executive Assistant"]).slice(
    0,
    5
  );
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

const CHANNEL_TIMEOUT_MS = 18_000;

async function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Multi-Channel High-Volume Discovery, Dedupe, Bulk Ingest, and Batched Dual-Axis Scoring.
 *
 * Stage 1 (inside request, ~15–25s):
 * - Pulls up to 250–350 raw roles across ALL industries (JSearch 5x5 pages, Exa ATS across
 *   Workday/iCIMS/UKG/Taleo/ADP/Paycom/Paylocity/Greenhouse/Ashby/Lever, Exa Semantic,
 *   ATS feeds, Firecrawl, Composio job_search).
 * - Runs instant deterministic EA verification + 4-tier affinity + baseline scores on ALL
 *   surviving candidates (up to `maxJobsToScore`, default 250) and bulk-persists them immediately.
 * - Immediately AI-batch-scores the top `immediateAiLimit` (default 30) roles in parallel
 *   batches of 10 via Gemini 4 Hydrogen (~7–9s).
 *
 * Stage 2 (background via Next.js `after()` / cron, zero Vercel 60s timeout):
 * - `scorePendingDiscoveredJobsForUser()` finishes AI-scoring every remaining ingested job
 *   in parallel batches of 10 using the full server-side `maxDuration = 300` runtime.
 */
export async function runDiscoveryForUser(
  options: RunDiscoveryOptions
): Promise<RunDiscoveryResult> {
  const requestStartedAtMs = Date.now();
  const softDeadlineMs = requestStartedAtMs + 42_000;
  const { supabase, userId, triggerKind } = options;
  const maxJobsToIngest = options.maxJobsToScore ?? 250;
  const immediateAiLimit = options.immediateAiLimit ?? 30;
  const warnings: string[] = [];

  const ctx = await loadUserScoringContext(supabase, userId);
  const { searchConfig } = ctx;
  const queries = buildSearchQueries(
    searchConfig.targetTitles,
    searchConfig.dreamJobRubric.searchQueries,
    searchConfig.dreamJobPrompt
  );
  const aggregatorQueries = buildBroadAggregatorQueries(
    searchConfig.targetTitles,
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
      exa_queries: Array.from(new Set([...aggregatorQueries, ...queries])).slice(0, 8),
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
      .limit(15);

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
          15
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
          queries: queries.slice(0, 3),
          userId,
          numResultsPerQuery: 20,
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
          queries: aggregatorQueries,
          userId,
          remoteOnly: true,
          datePosted: "month",
          maxQueries: 5,
          numPages: 5,
          hydrateAtsLinks: false,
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
          numResults: 20,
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
            numResults: 6,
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
          queries: aggregatorQueries.slice(0, 1),
          userId,
          limitPerQuery: 10,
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
          queries: aggregatorQueries.slice(0, 1),
          userId,
          remoteOnly: true,
          limit: 25,
        });
        if (!res.skipped && res.jobs.length > 0) {
          channelsUsed.push("composio_jobs");
          rawCandidates.push(...res.jobs);
        }
      },
    });
  }

  const settled = await Promise.allSettled(
    tasks.map((t) => runWithTimeout(t.run(), CHANNEL_TIMEOUT_MS, t.name))
  );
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
    .limit(5000);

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

  const toIngest = uniqueCandidates.slice(0, maxJobsToIngest);
  const truncated = uniqueCandidates.length > maxJobsToIngest;
  const resumeNameById = new Map(ctx.resumeVariants.map((rv) => [rv.id, rv.name]));
  const defaultResumeId =
    ctx.resumeVariants.find((r) => r.isDefault)?.id ?? ctx.resumeVariants[0]?.id ?? null;

  const fitWeight =
    typeof searchConfig.scoringWeights.fitWeight === "number" &&
    searchConfig.scoringWeights.fitWeight > 0
      ? searchConfig.scoringWeights.fitWeight
      : 0.65;
  const conversionWeight =
    typeof searchConfig.scoringWeights.conversionWeight === "number" &&
    searchConfig.scoringWeights.conversionWeight >= 0
      ? searchConfig.scoringWeights.conversionWeight
      : 1 - fitWeight;
  const weightSum = fitWeight + conversionWeight || 1;

  // STAGE 1: Fast deterministic extraction + 4-tier affinity + baseline score on ALL candidates
  const preparedRows: Array<{
    payload: Record<string, unknown>;
    batchMeta: Omit<BatchScoreInputItem, "id">;
  }> = [];

  const AFFINITY_BATCH = 20;
  for (let i = 0; i < toIngest.length; i += AFFINITY_BATCH) {
    const slice = toIngest.slice(i, i + AFFINITY_BATCH);
    const preparedSlice = await Promise.all(
      slice.map(async ({ candidate, dedupeHash }) => {
        const extracted = extractDeterministicEaDetails(candidate);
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

        const gateInfo = evaluateEaGatePenalties(extracted, searchConfig);
        const conv = computeDeterministicConversionScore({
          extracted,
          affinity,
          publishedAt: candidate.publishedAt,
          sourceKind: candidate.sourceKind,
        });
        const detFit = computeDeterministicFitScore(extracted, searchConfig, gateInfo);
        const priorityScore = Math.max(
          0,
          Math.min(
            100,
            Math.round(
              (fitWeight / weightSum) * detFit.fitScore +
                (conversionWeight / weightSum) * conv.conversionScore
            )
          )
        );

        const payload: Record<string, unknown> = {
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
          fit_score: detFit.fitScore,
          conversion_score: conv.conversionScore,
          priority_score: priorityScore,
          match_breakdown: {
            ...detFit.matchBreakdown,
            connectionAndAffinity: conv.conversionScore,
          },
          score_explanations: {
            fitSummary: detFit.agentSummary,
            conversionSummary: conv.conversionSummary,
            eaGateFlags: gateInfo.flags,
            precedentsUsed: 0,
            aiScoringPending: true,
          },
          best_connection_tier: affinity.bestConnectionTier,
          connection_summary: affinity.connectionSummary,
          scored_config_version: searchConfig.configVersion,
          recommended_resume_variant_id: defaultResumeId,
          agent_summary: detFit.agentSummary,
          agent_rationale: detFit.agentRationale,
          match_strengths: detFit.matchStrengths,
          match_gaps: detFit.matchGaps,
          description: candidate.description.slice(0, 14_000),
          responsibilities: extracted.responsibilities,
          requirements: extracted.requirements,
          skills: extracted.skills,
          exa_document_id: candidate.exaDocumentId ?? null,
          exa_published_date: candidate.publishedAt ?? null,
          scan_run_id: runId,
        };

        return {
          payload,
          batchMeta: {
            title: extracted.title,
            company: extracted.company,
            location: extracted.location,
            remoteVerification: extracted.remoteVerification,
            employmentType: extracted.employmentType,
            healthcareStatus: extracted.healthcareStatus,
            employerKind: extracted.employerKind,
            salaryMinUsd: extracted.salaryMinUsd ?? null,
            salaryMaxUsd: extracted.salaryMaxUsd ?? null,
            compRawText: extracted.compRawText ?? null,
            benefitsSummary: extracted.benefitsSummary ?? null,
            description: candidate.description.slice(0, 2000),
            conversionScore: conv.conversionScore,
            connectionSummary: affinity.connectionSummary,
            bestConnectionTier: affinity.bestConnectionTier,
            eaGateFlags: gateInfo.flags,
            capScore: gateInfo.capScore,
          },
        };
      })
    );
    preparedRows.push(...preparedSlice);
  }

  // Sort highest deterministic priority first so top roles get AI-scored immediately
  preparedRows.sort(
    (a, b) => Number(b.payload.priority_score ?? 0) - Number(a.payload.priority_score ?? 0)
  );

  // Bulk upsert ALL surviving jobs into `discovered_jobs` in chunks of 50
  const insertedRowsById = new Map<
    string,
    { row: Record<string, unknown>; batchMeta: Omit<BatchScoreInputItem, "id"> }
  >();
  const UPSERT_CHUNK = 50;
  for (let i = 0; i < preparedRows.length; i += UPSERT_CHUNK) {
    const chunk = preparedRows.slice(i, i + UPSERT_CHUNK);
    const metaByUrl = new Map(
      chunk.map((item) => [String(item.payload.canonical_url), item.batchMeta])
    );
    const { data: insertedChunk, error: upsertErr } = await supabase
      .from("discovered_jobs")
      .upsert(
        chunk.map((c) => c.payload),
        { onConflict: "user_id,canonical_url" }
      )
      .select("*");

    if (upsertErr) {
      warnings.push(`Bulk upsert warning: ${upsertErr.message}`);
      continue;
    }

    for (const row of (insertedChunk ?? []) as Array<Record<string, unknown>>) {
      const id = String(row.id ?? "");
      const meta = metaByUrl.get(String(row.canonical_url ?? ""));
      if (id && meta) {
        insertedRowsById.set(id, { row, batchMeta: meta });
      }
    }
  }

  // STAGE 2A: Immediately AI-batch-score the top `immediateAiLimit` roles (10 per LLM call, 3 parallel = ~7s)
  const allInsertedEntries = Array.from(insertedRowsById.entries());
  const immediateEntries = allInsertedEntries.slice(0, immediateAiLimit);
  const LLM_BATCH_SIZE = 10;
  const immediateBatches: Array<BatchScoreInputItem[]> = [];
  for (let i = 0; i < immediateEntries.length; i += LLM_BATCH_SIZE) {
    immediateBatches.push(
      immediateEntries.slice(i, i + LLM_BATCH_SIZE).map(([id, entry]) => ({
        id,
        ...entry.batchMeta,
      }))
    );
  }

  let aiScoredNow = 0;
  if (immediateBatches.length > 0 && Date.now() < softDeadlineMs) {
    const remainingMs = Math.max(8_000, softDeadlineMs - Date.now());
    const batchResults = await Promise.allSettled(
      immediateBatches.map((batch) =>
        runWithTimeout(
          batchScoreJobsWithLlm({
            userId,
            items: batch,
            searchConfig,
            memoryRules: ctx.memoryRules,
            dealbreakers: ctx.dealbreakers,
            resumeVariants: ctx.resumeVariants,
          }),
          remainingMs,
          "batch_ai_score"
        )
      )
    );

    const updates: Array<Promise<void>> = [];
    for (const br of batchResults) {
      if (br.status !== "fulfilled") continue;
      for (const [jobId, scored] of br.value.entries()) {
        const existing = insertedRowsById.get(jobId);
        if (!existing) continue;
        aiScoredNow += 1;

        const prevExplanations =
          (existing.row.score_explanations as Record<string, unknown> | null) ?? {};
        const nextExplanations = {
          ...prevExplanations,
          fitSummary: scored.agentSummary,
          aiScoringPending: false,
        };

        const patch = {
          fit_score: scored.fitScore,
          priority_score: scored.priorityScore,
          match_breakdown: scored.matchBreakdown,
          score_explanations: nextExplanations,
          remote_verification: scored.remoteVerification,
          employment_type: scored.employmentType,
          healthcare_status: scored.healthcareStatus,
          employer_kind: scored.employerKind,
          agent_summary: scored.agentSummary,
          agent_rationale: scored.agentRationale,
          match_strengths: scored.matchStrengths,
          match_gaps: scored.matchGaps,
          recommended_resume_variant_id: scored.recommendedResumeVariantId,
        };

        Object.assign(existing.row, patch);

        updates.push(
          (async () => {
            await supabase
              .from("discovered_jobs")
              .update(patch)
              .eq("id", jobId)
              .eq("user_id", userId);
          })()
        );
      }
    }

    if (updates.length > 0) {
      await Promise.allSettled(updates);
    }
  }

  const persistedJobs: DiscoveredJob[] = [];
  let matchedCount = 0;
  for (const [, entry] of insertedRowsById.entries()) {
    const dto = mapDbRowToDiscoveredJob(entry.row, { resumeNameById });
    persistedJobs.push(dto);
    if (dto.fitScore >= searchConfig.matchScoreThreshold) {
      matchedCount += 1;
    }
  }

  const evaluatedCount = persistedJobs.length;
  const pendingAiCount = Math.max(0, evaluatedCount - aiScoredNow);

  const finalStatus: "completed" | "partial" | "failed" =
    channelFailures > 0 && persistedJobs.length === 0 && rawCandidates.length === 0
      ? "failed"
      : truncated || channelFailures > 0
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
    pendingAiCount,
    warnings,
    jobs: persistedJobs.sort((a, b) => b.priorityScore - a.priorityScore),
  };
}

/**
 * STAGE 2B (Background server-side batch AI scorer):
 * Invoked via Next.js `after()` (outside the client HTTP wait!) and by `/api/cron/discover-jobs`.
 * Drains all `discovered_jobs` rows with `score_explanations->>'aiScoringPending' = 'true'`
 * in parallel batches of 10 using Gemini 4 Hydrogen (~40 jobs every 8s).
 */
export async function scorePendingDiscoveredJobsForUser(params: {
  supabase: SupabaseClient;
  userId: string;
  maxJobs?: number;
  timeBudgetMs?: number;
}): Promise<{ scoredCount: number; remainingCount: number }> {
  const { supabase, userId } = params;
  const maxJobs = params.maxJobs ?? 220;
  const deadlineMs = Date.now() + (params.timeBudgetMs ?? 200_000);

  const { data: pendingRows } = await supabase
    .from("discovered_jobs")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "inbox")
    .eq("score_explanations->>aiScoringPending", "true")
    .order("priority_score", { ascending: false })
    .limit(maxJobs);

  const rows = (pendingRows ?? []) as Array<Record<string, unknown>>;
  if (rows.length === 0) {
    return { scoredCount: 0, remainingCount: 0 };
  }

  const ctx = await loadUserScoringContext(supabase, userId);
  const { searchConfig } = ctx;

  const items: BatchScoreInputItem[] = rows.map((row) => {
    const explanations = (row.score_explanations as Record<string, unknown> | null) ?? {};
    const eaGateFlags = Array.isArray(explanations.eaGateFlags)
      ? (explanations.eaGateFlags as string[])
      : [];
    const extractedLike = {
      title: String(row.title ?? "Executive Assistant"),
      company: String(row.company ?? "Company"),
      companyStage: typeof row.company_stage === "string" ? row.company_stage : null,
      location: String(row.location ?? "US Remote"),
      remoteStatus: (row.remote_status as "Remote" | "Hybrid" | "On-site") ?? "Remote",
      remoteVerification:
        (row.remote_verification as BatchScoreInputItem["remoteVerification"]) ?? "unclear",
      employmentType:
        (row.employment_type as BatchScoreInputItem["employmentType"]) ?? "unclear",
      healthcareStatus:
        (row.healthcare_status as BatchScoreInputItem["healthcareStatus"]) ?? "unlisted",
      employerKind:
        (row.employer_kind as BatchScoreInputItem["employerKind"]) ?? "direct_hire",
      salaryMinUsd: typeof row.salary_min_usd === "number" ? row.salary_min_usd : null,
      salaryMaxUsd: typeof row.salary_max_usd === "number" ? row.salary_max_usd : null,
      compRawText: typeof row.comp_raw_text === "string" ? row.comp_raw_text : null,
      benefitsSummary: typeof row.benefits_summary === "string" ? row.benefits_summary : null,
      responsibilities: [],
      requirements: [],
      skills: [],
    };
    const gateInfo = evaluateEaGatePenalties(extractedLike, searchConfig);

    return {
      id: String(row.id),
      title: extractedLike.title,
      company: extractedLike.company,
      location: extractedLike.location,
      remoteVerification: extractedLike.remoteVerification,
      employmentType: extractedLike.employmentType,
      healthcareStatus: extractedLike.healthcareStatus,
      employerKind: extractedLike.employerKind,
      salaryMinUsd: extractedLike.salaryMinUsd,
      salaryMaxUsd: extractedLike.salaryMaxUsd,
      compRawText: extractedLike.compRawText,
      benefitsSummary: extractedLike.benefitsSummary,
      description: String(row.description ?? "").slice(0, 2000),
      conversionScore: Number(row.conversion_score ?? 45),
      connectionSummary:
        typeof row.connection_summary === "string" ? row.connection_summary : null,
      bestConnectionTier:
        (row.best_connection_tier as BatchScoreInputItem["bestConnectionTier"]) ?? "cold",
      eaGateFlags: eaGateFlags.length > 0 ? eaGateFlags : gateInfo.flags,
      capScore: gateInfo.capScore,
    };
  });

  const rowById = new Map(rows.map((r) => [String(r.id), r]));
  const BATCH_SIZE = 10;
  const PARALLEL_BATCHES = 4;
  let scoredCount = 0;

  for (let i = 0; i < items.length; i += BATCH_SIZE * PARALLEL_BATCHES) {
    if (Date.now() >= deadlineMs) break;

    const wave: Array<BatchScoreInputItem[]> = [];
    for (let b = 0; b < PARALLEL_BATCHES; b += 1) {
      const start = i + b * BATCH_SIZE;
      const chunk = items.slice(start, start + BATCH_SIZE);
      if (chunk.length > 0) wave.push(chunk);
    }

    const waveResults = await Promise.allSettled(
      wave.map((batch) =>
        batchScoreJobsWithLlm({
          userId,
          items: batch,
          searchConfig,
          memoryRules: ctx.memoryRules,
          dealbreakers: ctx.dealbreakers,
          resumeVariants: ctx.resumeVariants,
        })
      )
    );

    const dbUpdates: Array<Promise<void>> = [];
    for (const res of waveResults) {
      if (res.status !== "fulfilled") continue;
      for (const [jobId, scored] of res.value.entries()) {
        const orig = rowById.get(jobId);
        const prevExplanations =
          (orig?.score_explanations as Record<string, unknown> | null) ?? {};
        scoredCount += 1;

        dbUpdates.push(
          (async () => {
            await supabase
              .from("discovered_jobs")
              .update({
                fit_score: scored.fitScore,
                priority_score: scored.priorityScore,
                match_breakdown: scored.matchBreakdown,
                score_explanations: {
                  ...prevExplanations,
                  fitSummary: scored.agentSummary,
                  aiScoringPending: false,
                },
                remote_verification: scored.remoteVerification,
                employment_type: scored.employmentType,
                healthcare_status: scored.healthcareStatus,
                employer_kind: scored.employerKind,
                agent_summary: scored.agentSummary,
                agent_rationale: scored.agentRationale,
                match_strengths: scored.matchStrengths,
                match_gaps: scored.matchGaps,
                recommended_resume_variant_id: scored.recommendedResumeVariantId,
              })
              .eq("id", jobId)
              .eq("user_id", userId);
          })()
        );
      }
    }

    if (dbUpdates.length > 0) {
      await Promise.allSettled(dbUpdates);
    }
  }

  return {
    scoredCount,
    remainingCount: Math.max(0, rows.length - scoredCount),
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
      matched_count: scored.fitScore >= ctx.searchConfig.matchScoreThreshold ? 1 : 0,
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
