import "server-only";

import { getEnv, isJSearchConfigured } from "@/lib/env";
import {
  canonicalizeJobUrl,
  extractCompanyDomainFromCompanyName,
  hydrateSingleAtsJobUrl,
  parseAtsBoardUrl,
} from "@/lib/jobs/ats-feeds";
import { extractCompFromText, reconcileAnnualUsdComp } from "@/lib/jobs/comp";
import type { EmploymentType, RawCandidateJob } from "@/lib/jobs/types";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { checkAndRecordJSearchSpend } from "@/lib/usage/ledger";

interface JSearchRawJob {
  job_id?: string;
  job_title?: string;
  employer_name?: string;
  employer_website?: string | null;
  job_publisher?: string | null;
  job_employment_type?: string | null;
  job_apply_link?: string | null;
  job_description?: string | null;
  job_is_remote?: boolean | null;
  job_posted_at_datetime_utc?: string | null;
  job_city?: string | null;
  job_state?: string | null;
  job_country?: string | null;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_period?: string | null;
}

export interface JSearchDiscoveryResult {
  jobs: RawCandidateJob[];
  providerVariant: "openwebninja" | "rapidapi" | "unconfigured";
  skipped?: boolean;
  spendCapHit?: boolean;
  reason?: string;
  queriesExecuted: string[];
}

function resolveJSearchEndpoint(apiKey: string, apiHost: string): {
  variant: "openwebninja" | "rapidapi";
  baseUrl: string;
  headers: Record<string, string>;
} {
  const isOpenWebNinja =
    apiKey.startsWith("ak_") ||
    apiHost.toLowerCase().includes("openwebninja");

  if (isOpenWebNinja) {
    return {
      variant: "openwebninja",
      baseUrl: "https://api.openwebninja.com/jsearch/search",
      headers: {
        "x-api-key": apiKey,
        accept: "application/json",
      },
    };
  }

  const cleanHost = apiHost.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return {
    variant: "rapidapi",
    baseUrl: `https://${cleanHost}/search`,
    headers: {
      "x-rapidapi-key": apiKey,
      "x-rapidapi-host": cleanHost,
      accept: "application/json",
    },
  };
}

function mapJSearchEmploymentType(raw: string | null | undefined): EmploymentType | null {
  const lower = (raw ?? "").toLowerCase();
  if (lower.includes("fulltime") || lower.includes("full_time") || lower.includes("full-time")) {
    return "w2_full_time";
  }
  if (lower.includes("parttime") || lower.includes("part_time") || lower.includes("part-time")) {
    return "w2_part_time";
  }
  if (lower.includes("contractor") || lower.includes("contract")) {
    return "contract_1099";
  }
  return null;
}

function extractDomainFromWebsite(website: string | null | undefined, company: string): string {
  if (website) {
    try {
      const normalized = /^https?:\/\//i.test(website) ? website : `https://${website}`;
      const host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, "");
      if (host && host.includes(".")) return host;
    } catch {
      // fall through
    }
  }
  return extractCompanyDomainFromCompanyName(company);
}

export function isStrictlyFullTime(
  employmentTypes?: readonly string[] | null
): boolean {
  if (!Array.isArray(employmentTypes) || employmentTypes.length === 0) {
    return false;
  }
  const normalized = employmentTypes
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  return (
    normalized.length > 0 &&
    normalized.every(
      (t) => t === "w2_full_time" || t === "fulltime" || t === "full_time"
    )
  );
}

/**
 * Searches LinkedIn / Indeed / employer job listings via JSearch (OpenWebNinja OR RapidAPI).
 *
 * MANDATORY GUARDRAIL: Calls `checkAndRecordJSearchSpend()` BEFORE every HTTP request
 * and fails closed whenever the rolling 7-day spend limit (`JSEARCH_WEEKLY_SPEND_LIMIT_USD`,
 * default $50/wk) is reached or the spend ledger is unavailable.
 */
export async function searchJSearchJobs(params: {
  queries: string[];
  userId?: string | null;
  remoteOnly?: boolean;
  employmentTypes?: EmploymentType[];
  fullTimeOnly?: boolean;
  datePosted?: "all" | "today" | "3days" | "week" | "month";
  maxQueries?: number;
  numPages?: number;
  hydrateAtsLinks?: boolean;
}): Promise<JSearchDiscoveryResult> {
  if (!isJSearchConfigured()) {
    return {
      jobs: [],
      providerVariant: "unconfigured",
      skipped: true,
      reason: "JSEARCH_API_KEY is not configured.",
      queriesExecuted: [],
    };
  }

  const env = getEnv();
  const apiKey = env.jsearchApiKey!;
  const endpoint = resolveJSearchEndpoint(apiKey, env.jsearchApiHost);
  const queries = params.queries
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, params.maxQueries ?? 5);
  const numPages = Math.max(1, Math.min(10, Math.round(params.numPages ?? 5)));

  if (queries.length === 0) {
    return {
      jobs: [],
      providerVariant: endpoint.variant,
      skipped: true,
      reason: "No search queries provided.",
      queriesExecuted: [],
    };
  }

  let strictFullTime = false;
  if (typeof params.fullTimeOnly === "boolean") {
    strictFullTime = params.fullTimeOnly;
  } else if (params.employmentTypes !== undefined) {
    strictFullTime = isStrictlyFullTime(params.employmentTypes);
  } else if (params.userId) {
    try {
      const admin = tryCreateAdminSupabaseClient();
      if (admin) {
        const { data } = await admin
          .from("search_configs")
          .select("employment_types")
          .eq("user_id", params.userId)
          .maybeSingle();
        if (Array.isArray(data?.employment_types)) {
          strictFullTime = isStrictlyFullTime(data.employment_types as string[]);
        }
      }
    } catch {
      // Non-fatal: continue without employment_types filter if config lookup fails
    }
  }

  const jobs: RawCandidateJob[] = [];
  const queriesExecuted: string[] = [];
  let spendCapHit = false;
  let spendCapReason: string | undefined;

  const queryResults = await Promise.allSettled(
    queries.map(async (query) => {
      // MANDATORY spend circuit breaker BEFORE every single JSearch HTTP request
      const spendCheck = await checkAndRecordJSearchSpend({
        userId: params.userId ?? null,
        endpoint: "/search",
        requestUnits: numPages,
        metadata: {
          query,
          variant: endpoint.variant,
          datePosted: params.datePosted ?? "month",
          numPages,
        },
      });

      if (!spendCheck.allowed) {
        return {
          query,
          spendCapHit: true,
          reason: spendCheck.reason ?? "JSearch weekly spend limit reached.",
          executed: false,
          jobs: [] as RawCandidateJob[],
        };
      }

      const url = new URL(endpoint.baseUrl);
      url.searchParams.set("query", query);
      url.searchParams.set("page", "1");
      url.searchParams.set("num_pages", String(numPages));
      url.searchParams.set("date_posted", params.datePosted ?? "month");
      if (params.remoteOnly !== false) {
        url.searchParams.set("remote_jobs_only", "true");
      }
      if (strictFullTime) {
        url.searchParams.set("employment_types", "FULLTIME");
      }

      const response = await fetch(url.toString(), {
        method: "GET",
        headers: endpoint.headers,
        signal: AbortSignal.timeout(15_000),
      });

      if (!response.ok) {
        return {
          query,
          spendCapHit: false,
          reason: undefined,
          executed: true,
          jobs: [] as RawCandidateJob[],
        };
      }

      const payload = (await response.json()) as { data?: JSearchRawJob[] };
      const items = Array.isArray(payload.data) ? payload.data : [];
      const queryJobs: RawCandidateJob[] = [];
      const shouldHydrate = params.hydrateAtsLinks === true && items.length <= 15;

      for (const item of items) {
        const title = item.job_title?.trim();
        const company = item.employer_name?.trim();
        const applyLink = item.job_apply_link?.trim();
        if (!title || !company || !applyLink) continue;

        // Only hydrate individual ATS JSON links when explicitly requested on small batches
        if (shouldHydrate) {
          const atsParsed = parseAtsBoardUrl(applyLink);
          if (
            atsParsed &&
            atsParsed.externalJobId &&
            (atsParsed.provider === "greenhouse" ||
              atsParsed.provider === "ashby" ||
              atsParsed.provider === "lever")
          ) {
            const hydrated = await hydrateSingleAtsJobUrl(applyLink);
            if (hydrated) {
              queryJobs.push({
                ...hydrated,
                company: hydrated.company || company,
                companyDomain: extractDomainFromWebsite(item.employer_website, company),
              });
              continue;
            }
          }
        }

        const locationParts = [item.job_city, item.job_state, item.job_country]
          .filter((p): p is string => Boolean(p && p.trim()))
          .join(", ");
        const location = item.job_is_remote
          ? locationParts
            ? `US Remote (${locationParts})`
            : "US Remote"
          : locationParts || "United States";

        const description = (item.job_description ?? "").trim();
        const reconciledComp = reconcileAnnualUsdComp({
          salaryMinUsd: item.job_min_salary ?? null,
          salaryMaxUsd: item.job_max_salary ?? null,
          periodHint: item.job_salary_period ?? null,
        });
        const comp =
          reconciledComp.salaryMinUsd === null
            ? extractCompFromText(description)
            : reconciledComp;

        const publisher = (item.job_publisher ?? "").trim();
        const sourceLabel = /linkedin/i.test(publisher)
          ? "LinkedIn"
          : publisher || "LinkedIn";

        queryJobs.push({
          canonicalUrl: canonicalizeJobUrl(applyLink),
          applyUrl: applyLink,
          externalJobId: item.job_id ?? null,
          sourceKind: "job_posting",
          discoveryChannel: "linkedin_jobs",
          source: sourceLabel,
          title,
          company,
          companyDomain: extractDomainFromWebsite(item.employer_website, company),
          location,
          remoteHint: item.job_is_remote ? "Remote" : null,
          salaryMinUsd: comp.salaryMinUsd,
          salaryMaxUsd: comp.salaryMaxUsd,
          compRawText: comp.compRawText,
          employmentHint: mapJSearchEmploymentType(item.job_employment_type),
          description,
          publishedAt: item.job_posted_at_datetime_utc ?? null,
        });
      }

      return {
        query,
        spendCapHit: false,
        reason: undefined,
        executed: true,
        jobs: queryJobs,
      };
    })
  );

  for (const res of queryResults) {
    if (res.status !== "fulfilled") continue;
    const val = res.value;
    if (val.spendCapHit) {
      spendCapHit = true;
      spendCapReason = val.reason;
    }
    if (val.executed) {
      queriesExecuted.push(val.query);
    }
    if (val.jobs.length > 0) {
      jobs.push(...val.jobs);
    }
  }

  if (spendCapHit) {
    return {
      jobs,
      providerVariant: endpoint.variant,
      spendCapHit: true,
      skipped: jobs.length === 0,
      reason: spendCapReason ?? "JSearch weekly spend limit reached.",
      queriesExecuted,
    };
  }

  return {
    jobs,
    providerVariant: endpoint.variant,
    queriesExecuted,
  };
}
