import "server-only";

import crypto from "node:crypto";
import { extractCompFromText, reconcileAnnualUsdComp } from "@/lib/jobs/comp";
import type { RawCandidateJob, RemoteStatus } from "@/lib/jobs/types";
import { assertSafeExternalUrlResolved } from "@/lib/security/encryption";

export type AtsProviderSlug =
  | "greenhouse"
  | "ashby"
  | "lever"
  | "workable"
  | "smartrecruiters"
  | "bamboohr"
  | "rippling"
  | "workday"
  | "custom";

export interface ParsedAtsUrl {
  provider: AtsProviderSlug;
  sourceLabel: string;
  boardSlug: string;
  externalJobId?: string;
  companyNameGuess: string;
  companyDomainGuess: string;
}

const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "ref",
  "ref_src",
  "gh_src",
  "lever-origin",
  "lever-source",
  "ashby_jid",
  "trk",
  "trackingid",
  "currentjobid",
  "eBP",
  "fbclid",
  "gclid",
]);

function titleCaseSlug(slug: string): string {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

/**
 * Strips tracking query params, fragments, trailing slashes, and mobile subdomains
 * to produce a stable canonical job URL.
 */
export function canonicalizeJobUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const u = new URL(normalized);
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^(?:www|m|mobile)\./, "");

    for (const key of Array.from(u.searchParams.keys())) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
      }
    }

    // Sort remaining query params for deterministic URL equality
    const entries = Array.from(u.searchParams.entries()).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    u.search = "";
    for (const [k, v] of entries) {
      u.searchParams.append(k, v);
    }

    const pathname = u.pathname.replace(/\/+$/, "") || "/";
    u.pathname = pathname;
    return u.toString();
  } catch {
    return normalized;
  }
}

export function normalizeTextToken(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Deterministic SHA-256 fingerprint for deduplicating the same job across
 * Greenhouse, Ashby, Lever, LinkedIn/JSearch, and Exa.
 */
export function computeJobDedupeHash(
  companyDomain: string,
  title: string,
  location: string
): string {
  const normDomain = companyDomain
    .toLowerCase()
    .replace(/^(?:www|boards|jobs|apply|careers)\./, "")
    .trim();
  const normTitle = normalizeTextToken(title);
  const normLoc = normalizeTextToken(
    /\bremote\b/i.test(location) ? "remote" : location
  );
  return crypto
    .createHash("sha256")
    .update(`${normDomain}|${normTitle}|${normLoc}`, "utf8")
    .digest("hex");
}

export function extractCompanyDomainFromCompanyName(company: string): string {
  const cleaned = company
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|co|company|holdings|technologies|labs|group)\b\.?/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
  return cleaned ? `${cleaned}.com` : "unknown.example";
}

/**
 * Parses a job or career board URL to detect ATS provider + board slug + optional job ID.
 */
export function parseAtsBoardUrl(rawUrl: string): ParsedAtsUrl | null {
  let parsed: URL;
  try {
    const normalized = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const segments = parsed.pathname.split("/").filter(Boolean);

  // Greenhouse: boards.greenhouse.io/{slug}/jobs/{id} or job-boards.greenhouse.io/{slug}/jobs/{id}
  if (
    host === "boards.greenhouse.io" ||
    host === "job-boards.greenhouse.io" ||
    host === "boards-api.greenhouse.io"
  ) {
    let boardSlug = segments[0] ?? "";
    let externalJobId: string | undefined;
    if (segments[0] === "v1" && segments[1] === "boards" && segments[2]) {
      boardSlug = segments[2];
      if (segments[3] === "jobs" && segments[4]) externalJobId = segments[4];
    } else {
      const jobsIdx = segments.indexOf("jobs");
      if (jobsIdx >= 0 && segments[jobsIdx + 1]) {
        externalJobId = segments[jobsIdx + 1];
      }
      if (!externalJobId) {
        const ghJid = parsed.searchParams.get("gh_jid");
        if (ghJid) externalJobId = ghJid;
      }
    }
    if (boardSlug) {
      return {
        provider: "greenhouse",
        sourceLabel: "Greenhouse",
        boardSlug,
        externalJobId,
        companyNameGuess: titleCaseSlug(boardSlug),
        companyDomainGuess: `${boardSlug.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
      };
    }
  }

  // Ashby: jobs.ashbyhq.com/{slug}/{jobId}
  if (host === "jobs.ashbyhq.com" || host === "api.ashbyhq.com") {
    const boardSlug =
      host === "api.ashbyhq.com" ? segments[2] ?? "" : segments[0] ?? "";
    const externalJobId =
      host === "jobs.ashbyhq.com" && segments[1] ? segments[1] : undefined;
    if (boardSlug) {
      return {
        provider: "ashby",
        sourceLabel: "Ashby",
        boardSlug,
        externalJobId,
        companyNameGuess: titleCaseSlug(boardSlug),
        companyDomainGuess: `${boardSlug.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
      };
    }
  }

  // Lever: jobs.lever.co/{slug}/{jobId}
  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    const boardSlug = segments[0] ?? "";
    const externalJobId = segments[1] ?? undefined;
    if (boardSlug) {
      return {
        provider: "lever",
        sourceLabel: "Lever",
        boardSlug,
        externalJobId,
        companyNameGuess: titleCaseSlug(boardSlug),
        companyDomainGuess: `${boardSlug.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
      };
    }
  }

  if (host === "apply.workable.com" && segments[0]) {
    return {
      provider: "workable",
      sourceLabel: "Workable",
      boardSlug: segments[0],
      externalJobId: segments[2],
      companyNameGuess: titleCaseSlug(segments[0]),
      companyDomainGuess: `${segments[0].toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
    };
  }

  if (host.endsWith(".bamboohr.com")) {
    const slug = host.replace(/\.bamboohr\.com$/, "");
    return {
      provider: "bamboohr",
      sourceLabel: "BambooHR",
      boardSlug: slug,
      externalJobId: segments[segments.length - 1],
      companyNameGuess: titleCaseSlug(slug),
      companyDomainGuess: `${slug.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
    };
  }

  if (host === "ats.rippling.com" || host === "jobs.rippling.com") {
    const slug = segments[0] ?? "rippling";
    return {
      provider: "rippling",
      sourceLabel: "Rippling",
      boardSlug: slug,
      externalJobId: segments[2],
      companyNameGuess: titleCaseSlug(slug),
      companyDomainGuess: `${slug.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
    };
  }

  if (host === "jobs.smartrecruiters.com" && segments[0]) {
    return {
      provider: "smartrecruiters",
      sourceLabel: "SmartRecruiters",
      boardSlug: segments[0],
      externalJobId: segments[1],
      companyNameGuess: titleCaseSlug(segments[0]),
      companyDomainGuess: `${segments[0].toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
    };
  }

  if (host.includes("myworkdayjobs.com")) {
    const slug = host.split(".")[0] || "workday";
    return {
      provider: "workday",
      sourceLabel: "Workday",
      boardSlug: slug,
      companyNameGuess: titleCaseSlug(slug),
      companyDomainGuess: `${slug.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
    };
  }

  return null;
}

/**
 * Strips HTML tags and decodes common HTML entities cleanly for ATS job descriptions.
 */
export function stripHtmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/?(?:p|div|li|br|h[1-6]|tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * SSRF-safe external HTTP fetch with DNS IP validation and manual redirect hopping.
 * Validates EVERY target URL (initial + up to 3 redirects) via `assertSafeExternalUrlResolved()`.
 */
export async function safeExternalFetch(
  rawUrl: string,
  init: Omit<RequestInit, "redirect"> = {},
  timeoutMs = 12_000
): Promise<Response> {
  let currentUrl = rawUrl;
  const maxRedirects = 3;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validatedUrl = await assertSafeExternalUrlResolved(currentUrl);

    const response = await fetch(validatedUrl.toString(), {
      ...init,
      redirect: "manual",
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      headers: {
        "user-agent": "BagChaseBot/1.0 (+https://bagchase.app)",
        accept: "application/json, text/html;q=0.9, */*;q=0.8",
        ...(init.headers ?? {}),
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || hop === maxRedirects) {
        return response;
      }
      currentUrl = new URL(location, validatedUrl).toString();
      continue;
    }

    return response;
  }

  throw new Error("Exceeded maximum safe redirect hops.");
}

function inferRemoteHint(location: string, title: string, isRemoteFlag?: boolean): RemoteStatus {
  const combined = `${location} ${title}`.toLowerCase();
  if (isRemoteFlag === true || /\bremote\b|\banywhere\b|\bwfh\b/.test(combined)) {
    return "Remote";
  }
  if (/\bhybrid\b/.test(combined)) {
    return "Hybrid";
  }
  return "On-site";
}

function matchesTitleKeywords(title: string, keywords: string[]): boolean {
  if (keywords.length === 0) return true;
  const lower = title.toLowerCase();

  // Always match core EA / Executive Partner / Chief of Staff titles if keywords include EA-like roles
  for (const kw of keywords) {
    const norm = kw.toLowerCase().trim();
    if (!norm) continue;
    if (lower.includes(norm)) return true;
    const words = norm.split(/\s+/).filter((w) => w.length > 2);
    if (words.length >= 2 && words.every((w) => lower.includes(w))) {
      return true;
    }
  }
  return false;
}

/**
 * Public JSON hydrator for Greenhouse (`boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`).
 */
export async function fetchGreenhouseBoard(
  boardSlug: string,
  options: {
    companyName?: string;
    companyDomain?: string;
    titleKeywords?: string[];
    externalJobId?: string;
  } = {}
): Promise<RawCandidateJob[]> {
  const safeSlug = encodeURIComponent(boardSlug.trim());
  const url = options.externalJobId
    ? `https://boards-api.greenhouse.io/v1/boards/${safeSlug}/jobs/${encodeURIComponent(options.externalJobId)}`
    : `https://boards-api.greenhouse.io/v1/boards/${safeSlug}/jobs?content=true`;

  const res = await safeExternalFetch(url);
  if (!res.ok) return [];

  const payload = (await res.json()) as Record<string, unknown>;
  const rawJobs: Array<Record<string, unknown>> = options.externalJobId
    ? [payload]
    : Array.isArray(payload.jobs)
      ? (payload.jobs as Array<Record<string, unknown>>)
      : [];

  const companyName = options.companyName || titleCaseSlug(boardSlug);
  const companyDomain =
    options.companyDomain || extractCompanyDomainFromCompanyName(companyName);
  const out: RawCandidateJob[] = [];

  for (const item of rawJobs) {
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;
    if (!options.externalJobId && options.titleKeywords && !matchesTitleKeywords(title, options.titleKeywords)) {
      continue;
    }

    const absoluteUrl =
      typeof item.absolute_url === "string" && item.absolute_url
        ? item.absolute_url
        : `https://boards.greenhouse.io/${safeSlug}/jobs/${String(item.id ?? "")}`;
    const locationObj = item.location as { name?: string } | undefined;
    const location = (locationObj?.name ?? "US Remote").trim();
    const contentHtml = typeof item.content === "string" ? item.content : "";
    const description = stripHtmlToText(contentHtml);
    const comp = extractCompFromText(description);

    out.push({
      canonicalUrl: canonicalizeJobUrl(absoluteUrl),
      applyUrl: absoluteUrl,
      externalJobId: item.id !== undefined ? String(item.id) : null,
      sourceKind: "job_posting",
      discoveryChannel: "ats_feed",
      source: "Greenhouse",
      title,
      company: companyName,
      companyDomain,
      location,
      remoteHint: inferRemoteHint(location, title),
      salaryMinUsd: comp.salaryMinUsd,
      salaryMaxUsd: comp.salaryMaxUsd,
      compRawText: comp.compRawText,
      description,
      publishedAt:
        typeof item.updated_at === "string" ? item.updated_at : null,
    });
  }

  return out;
}

/**
 * Public JSON hydrator for Ashby (`api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true`).
 */
export async function fetchAshbyBoard(
  boardSlug: string,
  options: {
    companyName?: string;
    companyDomain?: string;
    titleKeywords?: string[];
    externalJobId?: string;
  } = {}
): Promise<RawCandidateJob[]> {
  const safeSlug = encodeURIComponent(boardSlug.trim());
  const url = `https://api.ashbyhq.com/posting-api/job-board/${safeSlug}?includeCompensation=true`;

  const res = await safeExternalFetch(url);
  if (!res.ok) return [];

  const payload = (await res.json()) as {
    jobs?: Array<Record<string, unknown>>;
  };
  const rawJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
  const companyName = options.companyName || titleCaseSlug(boardSlug);
  const companyDomain =
    options.companyDomain || extractCompanyDomainFromCompanyName(companyName);
  const out: RawCandidateJob[] = [];

  for (const item of rawJobs) {
    const jobId = typeof item.id === "string" ? item.id : null;
    if (options.externalJobId && jobId !== options.externalJobId) continue;

    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;
    if (!options.externalJobId && options.titleKeywords && !matchesTitleKeywords(title, options.titleKeywords)) {
      continue;
    }

    const jobUrl =
      typeof item.jobUrl === "string" && item.jobUrl
        ? item.jobUrl
        : `https://jobs.ashbyhq.com/${safeSlug}/${jobId ?? ""}`;
    const applyUrl =
      typeof item.applyUrl === "string" && item.applyUrl ? item.applyUrl : jobUrl;
    const location =
      typeof item.location === "string" && item.location.trim()
        ? item.location.trim()
        : item.isRemote === true
          ? "US Remote"
          : "";
    const descPlain =
      typeof item.descriptionPlain === "string"
        ? item.descriptionPlain
        : typeof item.descriptionHtml === "string"
          ? stripHtmlToText(item.descriptionHtml)
          : "";

    const compObj = item.compensation as
      | {
          compensationTierSummary?: string;
          summaryComponents?: Array<{
            minValue?: number;
            maxValue?: number;
            interval?: string;
          }>;
        }
      | undefined;
    const firstComp = compObj?.summaryComponents?.[0];
    const compSummary = compObj?.compensationTierSummary ?? null;
    const reconciled = reconcileAnnualUsdComp({
      salaryMinUsd: firstComp?.minValue ?? null,
      salaryMaxUsd: firstComp?.maxValue ?? null,
      compRawText: compSummary,
      periodHint: firstComp?.interval ?? null,
    });
    const fallbackComp =
      reconciled.salaryMinUsd === null ? extractCompFromText(descPlain) : reconciled;

    out.push({
      canonicalUrl: canonicalizeJobUrl(jobUrl),
      applyUrl,
      externalJobId: jobId,
      sourceKind: "job_posting",
      discoveryChannel: "ats_feed",
      source: "Ashby",
      title,
      company: companyName,
      companyDomain,
      location: location || "US Remote",
      remoteHint: inferRemoteHint(location, title, item.isRemote === true),
      salaryMinUsd: fallbackComp.salaryMinUsd,
      salaryMaxUsd: fallbackComp.salaryMaxUsd,
      compRawText: compSummary ?? fallbackComp.compRawText,
      description: descPlain,
      publishedAt:
        typeof item.publishedAt === "string" ? item.publishedAt : null,
    });
  }

  return out;
}

/**
 * Public JSON hydrator for Lever (`api.lever.co/v0/postings/{slug}?mode=json`).
 */
export async function fetchLeverBoard(
  boardSlug: string,
  options: {
    companyName?: string;
    companyDomain?: string;
    titleKeywords?: string[];
    externalJobId?: string;
  } = {}
): Promise<RawCandidateJob[]> {
  const safeSlug = encodeURIComponent(boardSlug.trim());
  const url = options.externalJobId
    ? `https://api.lever.co/v0/postings/${safeSlug}/${encodeURIComponent(options.externalJobId)}`
    : `https://api.lever.co/v0/postings/${safeSlug}?mode=json`;

  const res = await safeExternalFetch(url);
  if (!res.ok) return [];

  const payload = await res.json();
  const rawJobs: Array<Record<string, unknown>> = options.externalJobId
    ? payload && typeof payload === "object"
      ? [payload as Record<string, unknown>]
      : []
    : Array.isArray(payload)
      ? (payload as Array<Record<string, unknown>>)
      : [];

  const companyName = options.companyName || titleCaseSlug(boardSlug);
  const companyDomain =
    options.companyDomain || extractCompanyDomainFromCompanyName(companyName);
  const out: RawCandidateJob[] = [];

  for (const item of rawJobs) {
    const title = typeof item.text === "string" ? item.text.trim() : "";
    if (!title) continue;
    if (!options.externalJobId && options.titleKeywords && !matchesTitleKeywords(title, options.titleKeywords)) {
      continue;
    }

    const hostedUrl =
      typeof item.hostedUrl === "string" && item.hostedUrl
        ? item.hostedUrl
        : `https://jobs.lever.co/${safeSlug}/${String(item.id ?? "")}`;
    const applyUrl =
      typeof item.applyUrl === "string" && item.applyUrl
        ? item.applyUrl
        : hostedUrl;
    const categories = item.categories as
      | { location?: string; commitment?: string }
      | undefined;
    const location = (categories?.location ?? "US Remote").trim();
    const workplaceType =
      typeof item.workplaceType === "string" ? item.workplaceType.toLowerCase() : "";

    const descPlain =
      typeof item.descriptionPlain === "string"
        ? item.descriptionPlain
        : typeof item.description === "string"
          ? stripHtmlToText(item.description)
          : "";

    const lists = Array.isArray(item.lists)
      ? (item.lists as Array<{ text?: string; content?: string }>)
          .map((l) => `${l.text ?? ""}\n${stripHtmlToText(l.content ?? "")}`)
          .join("\n\n")
      : "";
    const additionalPlain =
      typeof item.additionalPlain === "string" ? item.additionalPlain : "";
    const fullDesc = [descPlain, lists, additionalPlain].filter(Boolean).join("\n\n");

    const salaryRange = item.salaryRange as
      | { min?: number; max?: number; interval?: string }
      | undefined;
    const salaryDesc =
      typeof item.salaryDescriptionPlain === "string"
        ? item.salaryDescriptionPlain
        : null;
    const reconciled = reconcileAnnualUsdComp({
      salaryMinUsd: salaryRange?.min ?? null,
      salaryMaxUsd: salaryRange?.max ?? null,
      compRawText: salaryDesc,
      periodHint: salaryRange?.interval ?? null,
    });
    const fallbackComp =
      reconciled.salaryMinUsd === null ? extractCompFromText(fullDesc) : reconciled;

    const createdAtMs =
      typeof item.createdAt === "number" ? new Date(item.createdAt).toISOString() : null;

    out.push({
      canonicalUrl: canonicalizeJobUrl(hostedUrl),
      applyUrl,
      externalJobId: typeof item.id === "string" ? item.id : null,
      sourceKind: "job_posting",
      discoveryChannel: "ats_feed",
      source: "Lever",
      title,
      company: companyName,
      companyDomain,
      location,
      remoteHint: inferRemoteHint(
        location,
        title,
        workplaceType === "remote"
      ),
      salaryMinUsd: fallbackComp.salaryMinUsd,
      salaryMaxUsd: fallbackComp.salaryMaxUsd,
      compRawText: salaryDesc ?? fallbackComp.compRawText,
      description: fullDesc,
      publishedAt: createdAtMs,
    });
  }

  return out;
}

/**
 * Hydrates a single Greenhouse, Ashby, or Lever posting directly from its official JSON API.
 * Returns `null` if the URL is not a supported direct-JSON ATS posting or fetch fails.
 */
export async function hydrateSingleAtsJobUrl(
  rawUrl: string
): Promise<RawCandidateJob | null> {
  const parsed = parseAtsBoardUrl(rawUrl);
  if (!parsed || !parsed.externalJobId) return null;

  try {
    if (parsed.provider === "greenhouse") {
      const jobs = await fetchGreenhouseBoard(parsed.boardSlug, {
        companyName: parsed.companyNameGuess,
        companyDomain: parsed.companyDomainGuess,
        externalJobId: parsed.externalJobId,
      });
      return jobs[0] ?? null;
    }
    if (parsed.provider === "ashby") {
      const jobs = await fetchAshbyBoard(parsed.boardSlug, {
        companyName: parsed.companyNameGuess,
        companyDomain: parsed.companyDomainGuess,
        externalJobId: parsed.externalJobId,
      });
      return jobs[0] ?? null;
    }
    if (parsed.provider === "lever") {
      const jobs = await fetchLeverBoard(parsed.boardSlug, {
        companyName: parsed.companyNameGuess,
        companyDomain: parsed.companyDomainGuess,
        externalJobId: parsed.externalJobId,
      });
      return jobs[0] ?? null;
    }
  } catch {
    return null;
  }

  return null;
}

export interface AtsBoardTarget {
  companyDomain: string;
  companyName: string;
  atsProvider: AtsProviderSlug;
  boardSlug: string;
}

/**
 * Hydrates matching open roles across a list of known ATS boards (Greenhouse, Ashby, Lever).
 * Isolates per-board failures so one dead board never breaks the discovery run.
 */
export async function discoverAtsFeedsForBoards(
  boards: AtsBoardTarget[],
  titleKeywords: string[],
  maxBoards = 12
): Promise<{ jobs: RawCandidateJob[]; errors: string[] }> {
  const supported = boards
    .filter((b) =>
      b.atsProvider === "greenhouse" ||
      b.atsProvider === "ashby" ||
      b.atsProvider === "lever"
    )
    .slice(0, maxBoards);

  const jobs: RawCandidateJob[] = [];
  const errors: string[] = [];

  const results = await Promise.allSettled(
    supported.map(async (board) => {
      if (board.atsProvider === "greenhouse") {
        return fetchGreenhouseBoard(board.boardSlug, {
          companyName: board.companyName,
          companyDomain: board.companyDomain,
          titleKeywords,
        });
      }
      if (board.atsProvider === "ashby") {
        return fetchAshbyBoard(board.boardSlug, {
          companyName: board.companyName,
          companyDomain: board.companyDomain,
          titleKeywords,
        });
      }
      return fetchLeverBoard(board.boardSlug, {
        companyName: board.companyName,
        companyDomain: board.companyDomain,
        titleKeywords,
      });
    })
  );

  for (let i = 0; i < results.length; i += 1) {
    const res = results[i];
    if (res.status === "fulfilled") {
      jobs.push(...res.value);
    } else {
      const target = supported[i];
      errors.push(
        `ATS ${target.atsProvider}/${target.boardSlug}: ${
          res.reason instanceof Error ? res.reason.message : "fetch failed"
        }`
      );
    }
  }

  return { jobs, errors };
}
