import "server-only";

import { getEnv, isComposioConfigured, isFirecrawlConfigured } from "@/lib/env";
import {
  canonicalizeJobUrl,
  extractCompanyDomainFromCompanyName,
  parseAtsBoardUrl,
} from "@/lib/jobs/ats-feeds";
import { extractCompFromText } from "@/lib/jobs/comp";
import type { RawCandidateJob } from "@/lib/jobs/types";
import { assertSafeExternalUrlResolved } from "@/lib/security/encryption";
import { recordExternalApiUsage } from "@/lib/usage/ledger";

export interface FirecrawlDiscoveryResult {
  jobs: RawCandidateJob[];
  mode: "direct" | "composio" | "skipped";
  skipped?: boolean;
  reason?: string;
}

interface FirecrawlSearchItem {
  url?: string;
  title?: string;
  description?: string;
  markdown?: string;
}

/**
 * Optional 3rd discovery source using Firecrawl (`FIRECRAWL_API_KEY`) or
 * Composio's Firecrawl toolkit (`COMPOSIO_API_KEY`).
 * Gracefully skips when neither is configured.
 */
export async function searchFirecrawlJobs(params: {
  queries: string[];
  userId?: string | null;
  limitPerQuery?: number;
}): Promise<FirecrawlDiscoveryResult> {
  const env = getEnv();
  const queries = params.queries.map((q) => q.trim()).filter(Boolean).slice(0, 2);

  if (queries.length === 0) {
    return { jobs: [], mode: "skipped", skipped: true, reason: "No queries provided." };
  }

  // Path 1: Direct Firecrawl API (`FIRECRAWL_API_KEY`)
  if (isFirecrawlConfigured() && env.firecrawlApiKey) {
    const jobs: RawCandidateJob[] = [];

    for (const query of queries) {
      try {
        const res = await fetch("https://api.firecrawl.dev/v1/search", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${env.firecrawlApiKey}`,
          },
          body: JSON.stringify({
            query: `${query} remote job`,
            limit: params.limitPerQuery ?? 5,
            scrapeOptions: { formats: ["markdown"] },
          }),
          signal: AbortSignal.timeout(15_000),
        });

        if (!res.ok) continue;

        const payload = (await res.json()) as {
          data?: FirecrawlSearchItem[];
        };
        const items = Array.isArray(payload.data) ? payload.data : [];

        // Record in external_api_usage using allowed enum metadata if available
        void recordExternalApiUsage({
          userId: params.userId ?? null,
          provider: "composio",
          endpoint: "firecrawl/v1/search",
          requestUnits: 1,
          estimatedCostUsd: 0.004,
          metadata: {
            directFirecrawl: true,
            query,
            resultsCount: items.length,
          },
        });

        for (const item of items) {
          if (!item.url) continue;
          const ats = parseAtsBoardUrl(item.url);
          const text = (item.markdown || item.description || "").slice(0, 6000);
          const comp = extractCompFromText(text);
          const rawTitle = (item.title || "Executive Assistant").trim();
          const company = ats?.companyNameGuess || guessCompanyFromUrl(item.url);
          const companyDomain =
            ats?.companyDomainGuess || extractCompanyDomainFromCompanyName(company);

          jobs.push({
            canonicalUrl: canonicalizeJobUrl(item.url),
            applyUrl: item.url,
            externalJobId: ats?.externalJobId ?? null,
            sourceKind: "job_posting",
            discoveryChannel: ats ? "exa_ats" : "exa_general",
            source: ats?.sourceLabel ?? "Firecrawl",
            title: rawTitle.slice(0, 180),
            company,
            companyDomain,
            location: /\bremote\b/i.test(`${rawTitle} ${text.slice(0, 400)}`)
              ? "US Remote"
              : "United States",
            remoteHint: /\bremote\b/i.test(`${rawTitle} ${text.slice(0, 400)}`)
              ? "Remote"
              : null,
            salaryMinUsd: comp.salaryMinUsd,
            salaryMaxUsd: comp.salaryMaxUsd,
            compRawText: comp.compRawText,
            description: text,
          });
        }
      } catch {
        // Isolate Firecrawl failures
      }
    }

    return { jobs, mode: "direct" };
  }

  // Path 2: Composio Firecrawl toolkit fallback (`COMPOSIO_API_KEY`)
  if (isComposioConfigured() && env.composioApiKey) {
    return executeComposioFirecrawlSearch(
      env.composioApiKey,
      queries[0],
      params.userId ?? "bagchase-system",
      params.limitPerQuery ?? 5
    );
  }

  return {
    jobs: [],
    mode: "skipped",
    skipped: true,
    reason: "Neither FIRECRAWL_API_KEY nor COMPOSIO_API_KEY is configured.",
  };
}

/**
 * Optional single-URL scrape helper via Firecrawl (SSRF-validated before dispatch).
 */
export async function scrapeJobUrlWithFirecrawl(
  rawUrl: string,
  userId?: string | null
): Promise<{ title?: string; markdown?: string } | null> {
  if (!isFirecrawlConfigured()) return null;
  const apiKey = getEnv().firecrawlApiKey;
  if (!apiKey) return null;

  const validated = await assertSafeExternalUrlResolved(rawUrl);

  try {
    const res = await fetch("https://api.firecrawl.dev/v1/scrape", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        url: validated.toString(),
        formats: ["markdown"],
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) return null;
    const payload = (await res.json()) as {
      data?: { markdown?: string; metadata?: { title?: string } };
    };

    void recordExternalApiUsage({
      userId: userId ?? null,
      provider: "composio",
      endpoint: "firecrawl/v1/scrape",
      requestUnits: 1,
      estimatedCostUsd: 0.002,
      metadata: { directFirecrawl: true, host: validated.hostname },
    });

    return {
      title: payload.data?.metadata?.title,
      markdown: payload.data?.markdown,
    };
  } catch {
    return null;
  }
}

async function executeComposioFirecrawlSearch(
  apiKey: string,
  query: string,
  userId: string,
  limit: number
): Promise<FirecrawlDiscoveryResult> {
  try {
    // Runtime tool discovery per Composio skill rules (never invent tool slugs)
    const toolsRes = await fetch(
      "https://backend.composio.dev/api/v3/tools?toolkit_slug=firecrawl&limit=20",
      {
        headers: { "x-api-key": apiKey, accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!toolsRes.ok) {
      return {
        jobs: [],
        mode: "skipped",
        skipped: true,
        reason: "Composio Firecrawl toolkit unavailable.",
      };
    }

    const toolsPayload = (await toolsRes.json()) as {
      items?: Array<{ slug?: string; name?: string }>;
    };
    const searchTool = (toolsPayload.items ?? []).find(
      (t) => t.slug && /search/i.test(t.slug)
    );
    if (!searchTool?.slug) {
      return {
        jobs: [],
        mode: "skipped",
        skipped: true,
        reason: "No search tool discovered in Composio Firecrawl toolkit.",
      };
    }

    const execRes = await fetch(
      `https://backend.composio.dev/api/v3/tools/execute/${encodeURIComponent(searchTool.slug)}`,
      {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          user_id: userId,
          arguments: { query: `${query} remote job`, limit },
        }),
        signal: AbortSignal.timeout(15_000),
      }
    );

    if (!execRes.ok) {
      return {
        jobs: [],
        mode: "skipped",
        skipped: true,
        reason: `Composio Firecrawl execution skipped (HTTP ${execRes.status}).`,
      };
    }

    const execPayload = (await execRes.json()) as {
      data?: { data?: FirecrawlSearchItem[]; results?: FirecrawlSearchItem[] };
      successful?: boolean;
    };
    const items = execPayload.data?.data ?? execPayload.data?.results ?? [];

    void recordExternalApiUsage({
      userId,
      provider: "composio",
      endpoint: `composio/${searchTool.slug}`,
      requestUnits: 1,
      estimatedCostUsd: 0.004,
      metadata: { toolkit: "firecrawl", query, resultsCount: items.length },
    });

    const jobs: RawCandidateJob[] = [];
    for (const item of items) {
      if (!item.url) continue;
      const ats = parseAtsBoardUrl(item.url);
      const text = (item.markdown || item.description || "").slice(0, 6000);
      const comp = extractCompFromText(text);
      const company = ats?.companyNameGuess || guessCompanyFromUrl(item.url);

      jobs.push({
        canonicalUrl: canonicalizeJobUrl(item.url),
        applyUrl: item.url,
        externalJobId: ats?.externalJobId ?? null,
        sourceKind: "job_posting",
        discoveryChannel: ats ? "exa_ats" : "exa_general",
        source: ats?.sourceLabel ?? "Firecrawl",
        title: (item.title || "Executive Assistant").slice(0, 180),
        company,
        companyDomain:
          ats?.companyDomainGuess || extractCompanyDomainFromCompanyName(company),
        location: /\bremote\b/i.test(`${item.title ?? ""} ${text.slice(0, 400)}`)
          ? "US Remote"
          : "United States",
        remoteHint: /\bremote\b/i.test(`${item.title ?? ""} ${text.slice(0, 400)}`)
          ? "Remote"
          : null,
        salaryMinUsd: comp.salaryMinUsd,
        salaryMaxUsd: comp.salaryMaxUsd,
        compRawText: comp.compRawText,
        description: text,
      });
    }

    return { jobs, mode: "composio" };
  } catch {
    return {
      jobs: [],
      mode: "skipped",
      skipped: true,
      reason: "Composio Firecrawl fallback failed safely.",
    };
  }
}

function guessCompanyFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const first = host.split(".")[0] || "Company";
    return first.charAt(0).toUpperCase() + first.slice(1);
  } catch {
    return "Company";
  }
}
