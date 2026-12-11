import "server-only";

import { getEnv, isComposioConfigured } from "@/lib/env";
import {
  canonicalizeJobUrl,
  extractCompanyDomainFromCompanyName,
  parseAtsBoardUrl,
} from "@/lib/jobs/ats-feeds";
import { extractCompFromText, reconcileAnnualUsdComp } from "@/lib/jobs/comp";
import type { RawCandidateJob } from "@/lib/jobs/types";
import { recordExternalApiUsage } from "@/lib/usage/ledger";

export interface ComposioJobSearchResult {
  jobs: RawCandidateJob[];
  skipped?: boolean;
  reason?: string;
  toolSlugUsed?: string;
}

interface ComposioToolDescriptor {
  slug?: string;
  name?: string;
  input_parameters?: {
    properties?: Record<string, unknown>;
  };
}

/**
 * Optional 4th discovery source using Composio Platform's `job_search` toolkit.
 *
 * Follows `.agents/skills/composio/SKILL.md`:
 * - Uses existing `COMPOSIO_API_KEY` from env lazily.
 * - Never invents tool slugs: discovers available tools in `job_search` at runtime.
 * - Preserves application `userId` identity.
 * - Gracefully skips if unconfigured, toolkit unavailable, or auth required.
 * - Logs calls to `external_api_usage` (`provider: "composio"`).
 */
export async function searchComposioJobSearch(params: {
  queries: string[];
  userId?: string | null;
  remoteOnly?: boolean;
  limit?: number;
}): Promise<ComposioJobSearchResult> {
  if (!isComposioConfigured()) {
    return {
      jobs: [],
      skipped: true,
      reason: "COMPOSIO_API_KEY is not configured.",
    };
  }

  const apiKey = getEnv().composioApiKey;
  if (!apiKey) {
    return {
      jobs: [],
      skipped: true,
      reason: "COMPOSIO_API_KEY is empty.",
    };
  }

  const primaryQuery = params.queries.map((q) => q.trim()).find(Boolean);
  if (!primaryQuery) {
    return { jobs: [], skipped: true, reason: "No search query provided." };
  }

  try {
    // Step 1: Runtime tool discovery for the `job_search` toolkit (never hardcode/invent slugs)
    const discoverRes = await fetch(
      "https://backend.composio.dev/api/v3/tools?toolkit_slug=job_search&limit=20",
      {
        headers: {
          "x-api-key": apiKey,
          accept: "application/json",
        },
        signal: AbortSignal.timeout(8_000),
      }
    );

    if (!discoverRes.ok) {
      return {
        jobs: [],
        skipped: true,
        reason: `Composio job_search discovery returned HTTP ${discoverRes.status}.`,
      };
    }

    const discoverData = (await discoverRes.json()) as {
      items?: ComposioToolDescriptor[];
    };
    const tools = Array.isArray(discoverData.items) ? discoverData.items : [];
    const nonCountTools = tools.filter(
      (t) => Boolean(t.slug) && !/_COUNT_/i.test(t.slug!)
    );
    const searchTool =
      nonCountTools.find(
        (t) =>
          t.slug?.toUpperCase() ===
          "JOB_SEARCH_ACTIVE_JOBS_DB_LIST_ACTIVE_ATS_JOBS"
      ) ??
      nonCountTools.find((t) => t.slug && /_LIST_|_GET_|_FIND_/i.test(t.slug)) ??
      nonCountTools.find((t) => t.slug && /search/i.test(t.slug)) ??
      nonCountTools[0];

    if (!searchTool?.slug) {
      return {
        jobs: [],
        skipped: true,
        reason: "No non-count job listing tools discovered under Composio job_search toolkit.",
      };
    }

    // Build arguments matching discovered schema property names when available
    const props = searchTool.input_parameters?.properties ?? {};
    const args: Record<string, unknown> = {};
    if ("query" in props) {
      args.query = primaryQuery;
    } else if ("search_term" in props) {
      args.search_term = primaryQuery;
    } else if ("keywords" in props) {
      args.keywords = primaryQuery;
    } else if ("title_filter" in props) {
      args.title_filter = primaryQuery;
    } else {
      args.query = primaryQuery;
    }

    if ("location" in props) {
      args.location = params.remoteOnly !== false ? "Remote" : "United States";
    }
    if ("remote" in props && params.remoteOnly !== false) {
      args.remote = true;
    }
    if ("limit" in props) {
      args.limit = params.limit ?? 8;
    } else if ("num_results" in props) {
      args.num_results = params.limit ?? 8;
    }

    // Step 2: Execute discovered tool scoped to the authenticated userId
    const executeRes = await fetch(
      `https://backend.composio.dev/api/v3/tools/execute/${encodeURIComponent(searchTool.slug)}`,
      {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          user_id: params.userId ?? "bagchase-cron",
          arguments: args,
        }),
        signal: AbortSignal.timeout(15_000),
      }
    );

    if (!executeRes.ok) {
      return {
        jobs: [],
        skipped: true,
        toolSlugUsed: searchTool.slug,
        reason: `Composio ${searchTool.slug} skipped (HTTP ${executeRes.status}).`,
      };
    }

    const execPayload = (await executeRes.json()) as {
      successful?: boolean;
      data?: Record<string, unknown>;
      log_id?: string;
    };

    const rawList = extractJobArray(execPayload.data);

    void recordExternalApiUsage({
      userId: params.userId ?? null,
      provider: "composio",
      endpoint: `job_search/${searchTool.slug}`,
      requestUnits: 1,
      estimatedCostUsd: 0.002,
      metadata: {
        toolkit: "job_search",
        toolSlug: searchTool.slug,
        logId: execPayload.log_id ?? null,
        resultsCount: rawList.length,
      },
    });

    const jobs: RawCandidateJob[] = [];
    for (const row of rawList) {
      const url = pickString(row, ["url", "job_url", "apply_url", "link", "job_apply_link"]);
      const title = pickString(row, ["title", "job_title", "position"]);
      const company = pickString(row, ["company", "company_name", "employer_name", "organization"]);
      if (!url || !title || !company) continue;

      const ats = parseAtsBoardUrl(url);
      const description = pickString(row, ["description", "job_description", "snippet", "summary"]) ?? "";
      const location = pickString(row, ["location", "job_location"]) ?? "US Remote";

      const minVal = typeof row.salary_min === "number" ? row.salary_min : typeof row.min_salary === "number" ? row.min_salary : null;
      const maxVal = typeof row.salary_max === "number" ? row.salary_max : typeof row.max_salary === "number" ? row.max_salary : null;
      const reconciled = reconcileAnnualUsdComp({
        salaryMinUsd: minVal,
        salaryMaxUsd: maxVal,
        compRawText: pickString(row, ["salary", "compensation"]),
      });
      const comp =
        reconciled.salaryMinUsd === null ? extractCompFromText(description) : reconciled;

      jobs.push({
        canonicalUrl: canonicalizeJobUrl(url),
        applyUrl: url,
        externalJobId: pickString(row, ["id", "job_id"]) ?? ats?.externalJobId ?? null,
        sourceKind: "job_posting",
        discoveryChannel: ats ? "exa_ats" : "linkedin_jobs",
        source: ats?.sourceLabel ?? "Composio Jobs",
        title,
        company,
        companyDomain:
          ats?.companyDomainGuess || extractCompanyDomainFromCompanyName(company),
        location,
        remoteHint: /\bremote\b/i.test(`${location} ${title}`) ? "Remote" : null,
        salaryMinUsd: comp.salaryMinUsd,
        salaryMaxUsd: comp.salaryMaxUsd,
        compRawText: comp.compRawText,
        description,
        publishedAt: pickString(row, ["posted_at", "date_posted", "published_at"]) ?? null,
      });
    }

    return { jobs, toolSlugUsed: searchTool.slug };
  } catch {
    return {
      jobs: [],
      skipped: true,
      reason: "Composio job_search request failed safely.",
    };
  }
}

function extractJobArray(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) {
    return data.filter((v): v is Record<string, unknown> => Boolean(v && typeof v === "object"));
  }
  if (data && typeof data === "object") {
    const rec = data as Record<string, unknown>;
    for (const key of ["jobs", "results", "data", "items", "postings"]) {
      const candidate = rec[key];
      if (Array.isArray(candidate)) {
        return candidate.filter(
          (v): v is Record<string, unknown> => Boolean(v && typeof v === "object")
        );
      }
    }
  }
  return [];
}

function pickString(
  obj: Record<string, unknown>,
  keys: string[]
): string | null {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}
