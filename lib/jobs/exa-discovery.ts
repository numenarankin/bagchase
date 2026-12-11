import "server-only";

import Exa from "exa-js";
import { getEnv, isExaConfigured } from "@/lib/env";
import {
  canonicalizeJobUrl,
  extractCompanyDomainFromCompanyName,
  hydrateSingleAtsJobUrl,
  parseAtsBoardUrl,
  safeExternalFetch,
  stripHtmlToText,
} from "@/lib/jobs/ats-feeds";
import { extractCompFromText } from "@/lib/jobs/comp";
import type { RawCandidateJob } from "@/lib/jobs/types";
import { assertSafeExternalUrlResolved } from "@/lib/security/encryption";
import { recordExternalApiUsage } from "@/lib/usage/ledger";

export const EXA_ATS_DOMAINS = [
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
  "jobs.ashbyhq.com",
  "jobs.lever.co",
  "apply.workable.com",
  "bamboohr.com",
  "jobs.rippling.com",
  "ats.rippling.com",
  "jobs.smartrecruiters.com",
  "myworkdayjobs.com",
  "jobs.jobvite.com",
];

function getExaClient(): Exa | null {
  if (!isExaConfigured()) return null;
  const key = getEnv().exaApiKey;
  if (!key) return null;
  return new Exa(key);
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function guessTitleAndCompanyFromResult(
  rawTitle: string,
  url: string
): { title: string; company: string; companyDomain: string; source: string } {
  const ats = parseAtsBoardUrl(url);
  const cleanedTitle = rawTitle
    .replace(/\s*\|\s*(?:Greenhouse|Ashby|Lever|Workable|BambooHR|LinkedIn|SmartRecruiters|Workday|Careers|Jobs).*$/i, "")
    .trim();

  let title = cleanedTitle;
  let company = ats?.companyNameGuess ?? "";

  // Patterns: "Executive Assistant at Acme", "Acme - Executive Assistant", "Executive Assistant | Acme"
  const atMatch = cleanedTitle.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
  const dashMatch = cleanedTitle.match(/^(.+?)\s+[-–—|]\s+(.+)$/);

  if (atMatch) {
    title = atMatch[1].trim();
    if (!company) company = atMatch[2].trim();
  } else if (dashMatch) {
    const left = dashMatch[1].trim();
    const right = dashMatch[2].trim();
    if (
      /assistant|partner|chief of staff|coordinator|operations|manager|director/i.test(left)
    ) {
      title = left;
      if (!company) company = right;
    } else {
      if (!company) company = left;
      title = right;
    }
  }

  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    host = "";
  }

  if (!company) {
    const firstLabel = host.split(".")[0] || "Company";
    company = firstLabel.charAt(0).toUpperCase() + firstLabel.slice(1);
  }

  const companyDomain =
    ats?.companyDomainGuess ||
    (host &&
    !host.includes("linkedin.com") &&
    !host.includes("weworkremotely.com") &&
    !host.includes("builtin.com") &&
    !host.includes("wellfound.com")
      ? host
      : extractCompanyDomainFromCompanyName(company));

  return {
    title: title || "Executive Assistant",
    company,
    companyDomain,
    source: ats?.sourceLabel ?? "Exa",
  };
}

export interface ExaDiscoveryResult {
  jobs: RawCandidateJob[];
  queriesExecuted: string[];
  skipped?: boolean;
  reason?: string;
}

/**
 * Channel A (Part 2): Broad Exa search across Greenhouse, Ashby, Lever, Workable,
 * BambooHR, Rippling, SmartRecruiters, Workday, and Jobvite ATS domains.
 */
export async function searchExaAtsDomains(params: {
  queries: string[];
  userId?: string | null;
  numResultsPerQuery?: number;
  daysBack?: number;
}): Promise<ExaDiscoveryResult> {
  const exa = getExaClient();
  if (!exa) {
    return {
      jobs: [],
      queriesExecuted: [],
      skipped: true,
      reason: "EXA_API_KEY is not configured.",
    };
  }

  const queries = params.queries.map((q) => q.trim()).filter(Boolean).slice(0, 3);
  const jobs: RawCandidateJob[] = [];
  const queriesExecuted: string[] = [];

  for (const query of queries) {
    try {
      const response = await exa.searchAndContents(query, {
        type: "auto",
        numResults: params.numResultsPerQuery ?? 8,
        includeDomains: EXA_ATS_DOMAINS,
        startPublishedDate: isoDaysAgo(params.daysBack ?? 14),
        text: { maxCharacters: 4500 },
      });

      queriesExecuted.push(query);

      void recordExternalApiUsage({
        userId: params.userId ?? null,
        provider: "exa",
        endpoint: "/search/ats-domains",
        requestUnits: 1,
        estimatedCostUsd: 0.006,
        metadata: { query, resultsCount: response.results.length },
      });

      for (const item of response.results) {
        if (!item.url) continue;

        // If it's a direct Greenhouse/Ashby/Lever posting, hydrate structured JSON directly
        const ats = parseAtsBoardUrl(item.url);
        if (
          ats &&
          ats.externalJobId &&
          (ats.provider === "greenhouse" ||
            ats.provider === "ashby" ||
            ats.provider === "lever")
        ) {
          const hydrated = await hydrateSingleAtsJobUrl(item.url);
          if (hydrated) {
            jobs.push({
              ...hydrated,
              discoveryChannel: "exa_ats",
              exaDocumentId: item.id ?? null,
            });
            continue;
          }
        }

        const text = typeof item.text === "string" ? item.text : "";
        const guessed = guessTitleAndCompanyFromResult(item.title ?? "", item.url);
        const comp = extractCompFromText(text);

        jobs.push({
          canonicalUrl: canonicalizeJobUrl(item.url),
          applyUrl: item.url,
          externalJobId: ats?.externalJobId ?? null,
          sourceKind: "job_posting",
          discoveryChannel: "exa_ats",
          source: guessed.source,
          title: guessed.title,
          company: guessed.company,
          companyDomain: guessed.companyDomain,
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
          publishedAt: item.publishedDate ?? null,
          exaDocumentId: item.id ?? null,
        });
      }
    } catch {
      // Isolate individual Exa query failures
    }
  }

  return { jobs, queriesExecuted };
}

/**
 * Channel C: Pure Dream-Job semantic search across company career pages and remote boards.
 */
export async function searchExaDreamJobSemantic(params: {
  dreamJobPrompt: string;
  queries: string[];
  userId?: string | null;
  numResults?: number;
  daysBack?: number;
}): Promise<ExaDiscoveryResult> {
  const exa = getExaClient();
  if (!exa) {
    return {
      jobs: [],
      queriesExecuted: [],
      skipped: true,
      reason: "EXA_API_KEY is not configured.",
    };
  }

  const effectiveQueries =
    params.queries.length > 0
      ? params.queries.slice(0, 2)
      : [params.dreamJobPrompt.slice(0, 240)].filter(Boolean);

  const jobs: RawCandidateJob[] = [];
  const queriesExecuted: string[] = [];

  for (const query of effectiveQueries) {
    try {
      const response = await exa.searchAndContents(
        `${query} careers job posting remote`,
        {
          type: "neural",
          numResults: params.numResults ?? 8,
          startPublishedDate: isoDaysAgo(params.daysBack ?? 21),
          excludeDomains: [
            "glassdoor.com",
            "salary.com",
            "payscale.com",
            "reddit.com",
            "quora.com",
            "youtube.com",
          ],
          text: { maxCharacters: 4500 },
        }
      );

      queriesExecuted.push(query);

      void recordExternalApiUsage({
        userId: params.userId ?? null,
        provider: "exa",
        endpoint: "/search/dream-job-semantic",
        requestUnits: 1,
        estimatedCostUsd: 0.006,
        metadata: { query, resultsCount: response.results.length },
      });

      for (const item of response.results) {
        if (!item.url) continue;
        const text = typeof item.text === "string" ? item.text : "";
        const guessed = guessTitleAndCompanyFromResult(item.title ?? "", item.url);
        const comp = extractCompFromText(text);

        jobs.push({
          canonicalUrl: canonicalizeJobUrl(item.url),
          applyUrl: item.url,
          sourceKind: "job_posting",
          discoveryChannel: "exa_general",
          source: guessed.source === "Exa" ? "Exa" : guessed.source,
          title: guessed.title,
          company: guessed.company,
          companyDomain: guessed.companyDomain,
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
          publishedAt: item.publishedDate ?? null,
          exaDocumentId: item.id ?? null,
        });
      }
    } catch {
      // Isolate individual query failures
    }
  }

  return { jobs, queriesExecuted };
}

/**
 * Optional Buying-Trigger Scan: recent Series A–C fundraises or newly appointed
 * C-suite executives who may need an Executive Assistant before a public posting floods.
 */
export async function searchExaBuyingTriggers(params: {
  targetTitles: string[];
  userId?: string | null;
  numResults?: number;
}): Promise<ExaDiscoveryResult> {
  const exa = getExaClient();
  if (!exa) {
    return {
      jobs: [],
      queriesExecuted: [],
      skipped: true,
      reason: "EXA_API_KEY is not configured.",
    };
  }

  const query =
    "Series A Series B Series C startup raises funding announces new CEO COO remote US company";
  const jobs: RawCandidateJob[] = [];

  try {
    const response = await exa.searchAndContents(query, {
      type: "auto",
      numResults: params.numResults ?? 5,
      startPublishedDate: isoDaysAgo(14),
      text: { maxCharacters: 2800 },
    });

    void recordExternalApiUsage({
      userId: params.userId ?? null,
      provider: "exa",
      endpoint: "/search/buying-triggers",
      requestUnits: 1,
      estimatedCostUsd: 0.006,
      metadata: { resultsCount: response.results.length },
    });

    const primaryTitle = params.targetTitles[0] || "Executive Assistant";

    for (const item of response.results) {
      if (!item.url) continue;
      const text = typeof item.text === "string" ? item.text : "";
      const guessed = guessTitleAndCompanyFromResult(item.title ?? "", item.url);

      jobs.push({
        canonicalUrl: canonicalizeJobUrl(item.url),
        applyUrl: item.url,
        sourceKind: "buying_trigger",
        discoveryChannel: "exa_general",
        source: "Exa Trigger",
        title: `${primaryTitle} (Buying Trigger · ${guessed.company})`,
        company: guessed.company,
        companyDomain: guessed.companyDomain,
        companyStage: /series c/i.test(text)
          ? "Series C · Fresh Funding"
          : /series b/i.test(text)
            ? "Series B · Fresh Funding"
            : "Growth · Trigger Signal",
        location: "US Remote",
        remoteHint: "Remote",
        description: `Buying Trigger Signal: ${item.title ?? ""}\n\n${text}`,
        publishedAt: item.publishedDate ?? null,
        exaDocumentId: item.id ?? null,
      });
    }
  } catch {
    // Non-fatal
  }

  return { jobs, queriesExecuted: [query] };
}

/**
 * Extracts a single job posting from a user-provided URL.
 * SSRF-gated via `assertSafeExternalUrlResolved(rawUrl)` BEFORE any outbound request.
 * Priority: Official ATS JSON (Greenhouse/Ashby/Lever) -> Exa `/contents` (`livecrawl: "preferred"`) -> safe HTML fetch fallback.
 */
export async function extractJobFromExternalUrl(
  rawUrl: string,
  userId?: string | null
): Promise<RawCandidateJob> {
  // MANDATORY SSRF check (validates scheme, host, and resolved IP addresses)
  const validatedUrl = await assertSafeExternalUrlResolved(rawUrl);
  const safeUrlString = validatedUrl.toString();

  // 1. Official ATS JSON hydration if Greenhouse/Ashby/Lever
  const atsHydrated = await hydrateSingleAtsJobUrl(safeUrlString);
  if (atsHydrated) {
    return {
      ...atsHydrated,
      discoveryChannel: "manual_url",
    };
  }

  const guessed = guessTitleAndCompanyFromResult("", safeUrlString);

  // 2. Exa `/contents` with `livecrawl: "preferred"` when configured
  const exa = getExaClient();
  if (exa) {
    try {
      const contentRes = await exa.getContents([safeUrlString], {
        livecrawl: "preferred",
        text: { maxCharacters: 9000 },
      });

      void recordExternalApiUsage({
        userId: userId ?? null,
        provider: "exa",
        endpoint: "/contents/import-url",
        requestUnits: 1,
        estimatedCostUsd: 0.003,
        metadata: { host: validatedUrl.hostname },
      });

      const doc = contentRes.results?.[0];
      if (doc && (doc.text || doc.title)) {
        const text = typeof doc.text === "string" ? doc.text : "";
        const parsedMeta = guessTitleAndCompanyFromResult(
          doc.title ?? "",
          safeUrlString
        );
        const comp = extractCompFromText(text);

        return {
          canonicalUrl: canonicalizeJobUrl(safeUrlString),
          applyUrl: safeUrlString,
          sourceKind: "job_posting",
          discoveryChannel: "manual_url",
          source: parsedMeta.source === "Exa" ? "Direct" : parsedMeta.source,
          title: parsedMeta.title,
          company: parsedMeta.company,
          companyDomain: parsedMeta.companyDomain,
          location: /\bremote\b/i.test(`${doc.title ?? ""} ${text.slice(0, 600)}`)
            ? "US Remote"
            : "United States",
          remoteHint: /\bremote\b/i.test(`${doc.title ?? ""} ${text.slice(0, 600)}`)
            ? "Remote"
            : null,
          salaryMinUsd: comp.salaryMinUsd,
          salaryMaxUsd: comp.salaryMaxUsd,
          compRawText: comp.compRawText,
          description: text,
          publishedAt: doc.publishedDate ?? null,
          exaDocumentId: doc.id ?? null,
        };
      }
    } catch {
      // Fall through to direct safe HTML fetch
    }
  }

  // 3. Safe direct HTML fetch fallback (`redirect: "manual"`, SSRF validated)
  try {
    const res = await safeExternalFetch(safeUrlString, {}, 10_000);
    if (res.ok) {
      const html = await res.text();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const rawTitle = titleMatch ? stripHtmlToText(titleMatch[1]) : "";
      const text = stripHtmlToText(html).slice(0, 9000);
      const parsedMeta = guessTitleAndCompanyFromResult(rawTitle, safeUrlString);
      const comp = extractCompFromText(text);

      return {
        canonicalUrl: canonicalizeJobUrl(safeUrlString),
        applyUrl: safeUrlString,
        sourceKind: "job_posting",
        discoveryChannel: "manual_url",
        source: parsedMeta.source === "Exa" ? "Direct" : parsedMeta.source,
        title: parsedMeta.title,
        company: parsedMeta.company,
        companyDomain: parsedMeta.companyDomain,
        location: /\bremote\b/i.test(`${rawTitle} ${text.slice(0, 600)}`)
          ? "US Remote"
          : "United States",
        remoteHint: /\bremote\b/i.test(`${rawTitle} ${text.slice(0, 600)}`)
          ? "Remote"
          : null,
        salaryMinUsd: comp.salaryMinUsd,
        salaryMaxUsd: comp.salaryMaxUsd,
        compRawText: comp.compRawText,
        description: text,
      };
    }
  } catch {
    // Return metadata-only fallback
  }

  return {
    canonicalUrl: canonicalizeJobUrl(safeUrlString),
    applyUrl: safeUrlString,
    sourceKind: "job_posting",
    discoveryChannel: "manual_url",
    source: guessed.source === "Exa" ? "Direct" : guessed.source,
    title: guessed.title,
    company: guessed.company,
    companyDomain: guessed.companyDomain,
    location: "US Remote",
    remoteHint: "Remote",
    description: `Imported from ${safeUrlString}. Paste the full job description if this portal requires login.`,
  };
}
