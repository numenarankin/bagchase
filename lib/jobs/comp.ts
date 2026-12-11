/**
 * Full-USD compensation normalization & formatting utilities for BagChase Jobs.
 *
 * All persisted and in-memory job salaries MUST be full USD annual integers
 * (e.g., `$45/hr` -> `93600`, `$110k` -> `110000`), matching `opportunities.salary_min_usd`.
 */

export const HOURS_PER_YEAR = 2080;

export function normalizeHourlyToAnnualUsd(hourlyRate: number): number {
  if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) return 0;
  return Math.round(hourlyRate * HOURS_PER_YEAR);
}

export function normalizeMonthlyToAnnualUsd(monthlyRate: number): number {
  if (!Number.isFinite(monthlyRate) || monthlyRate <= 0) return 0;
  return Math.round(monthlyRate * 12);
}

/**
 * Normalizes a raw numeric salary value + optional period hint into a full USD annual integer.
 * Safely guards against hourly rates (< 500), legacy `$k` integers (e.g., 85..500 without hourly hint),
 * monthly figures, and out-of-range noise.
 */
export function normalizeSalaryValueToAnnualUsd(
  value: number | null | undefined,
  periodHint?: string | null
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  const period = (periodHint ?? "").toLowerCase().trim();

  if (period.includes("hour") || period === "hr" || period === "hourly" || period === "h") {
    if (value >= 12 && value <= 400) {
      return normalizeHourlyToAnnualUsd(value);
    }
  }

  if (period.includes("month") || period === "mo" || period === "monthly") {
    if (value >= 1500 && value <= 60_000) {
      return normalizeMonthlyToAnnualUsd(value);
    }
  }

  if (period.includes("week") || period === "wk" || period === "weekly") {
    if (value >= 400 && value <= 15_000) {
      return Math.round(value * 52);
    }
  }

  if (period.includes("year") || period.includes("annual") || period === "yr") {
    if (value >= 15_000 && value <= 2_000_000) {
      return Math.round(value);
    }
    if (value >= 30 && value <= 600) {
      return Math.round(value * 1000);
    }
  }

  // Heuristic fallback when period is unspecified:
  if (value >= 15_000 && value <= 2_000_000) {
    return Math.round(value);
  }
  if (value >= 15 && value <= 250) {
    // Ambiguous small number without period hint: treat <= 150 with decimal or typical EA hourly range
    // If period explicitly blank, values <= 120 are most commonly hourly in EA postings; 121-400 could be $k.
    return value <= 120
      ? normalizeHourlyToAnnualUsd(value)
      : Math.round(value * 1000);
  }
  if (value > 250 && value <= 950) {
    return Math.round(value * 1000);
  }

  return null;
}

export interface ExtractedCompResult {
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
  compRawText: string | null;
}

const COMP_CONTEXT_WINDOW_CHARS = 80;
const NON_COMP_TIGHT_WINDOW_CHARS = 35;
const SINGLE_COMP_SANITY_CAP_USD = 400_000;

const COMP_CONTEXT_RE =
  /\b(?:salary|compensation|pay|base|ote|annual(?:ly)?|per\s+year|range|budget|starting\s+at|up\s+to)\b|\/\s*(?:yr|year)\b/i;

const EXPLICIT_SALARY_RE = /\b(?:salary|base\s+compensation)\b/i;

const NON_COMP_CONTEXT_RE =
  /\b(?:arr|mrr|aum|revenue|funding|raised|seed|series\s+[a-e]|valuation|gmv|sales|grants?|capital|assets\s+under\s+management|ad\s+spend|client\s+budget|marketing\s+budget)\b/i;

function getSentenceBoundedWindow(
  text: string,
  matchIndex: number,
  matchLength: number,
  radius: number
): { window: string; beforeInWindow: string } {
  const rawStart = Math.max(0, matchIndex - radius);
  const rawEnd = Math.min(text.length, matchIndex + matchLength + radius);

  const beforeRaw = text.slice(rawStart, matchIndex);
  const afterRaw = text.slice(matchIndex + matchLength, rawEnd);

  // Stop at sentence/line boundaries (e.g., ". ", "! ", "? ", "; ", or newline)
  // so funding/ARR sentences never bleed into adjacent salary sentences or vice versa.
  const boundaryBeforeMatch = [...beforeRaw.matchAll(/(?:[.!?;](?=\s|$)|\r?\n)/g)].pop();
  const boundedBefore = boundaryBeforeMatch
    ? beforeRaw.slice((boundaryBeforeMatch.index ?? 0) + boundaryBeforeMatch[0].length)
    : beforeRaw;

  const boundaryAfterMatch = afterRaw.match(/(?:[.!?;](?=\s|$)|\r?\n)/);
  const boundedAfter = boundaryAfterMatch
    ? afterRaw.slice(0, boundaryAfterMatch.index ?? afterRaw.length)
    : afterRaw;

  const matched = text.slice(matchIndex, matchIndex + matchLength);
  return {
    window: `${boundedBefore}${matched}${boundedAfter}`,
    beforeInWindow: boundedBefore,
  };
}

function isValidStandaloneCompMatch(
  text: string,
  matchIndex: number,
  matchLength: number,
  annualUsd: number
): boolean {
  if (annualUsd < 30_000 || annualUsd > 1_500_000) return false;

  const { window: contextWindow } = getSentenceBoundedWindow(
    text,
    matchIndex,
    matchLength,
    COMP_CONTEXT_WINDOW_CHARS
  );

  if (!COMP_CONTEXT_RE.test(contextWindow)) {
    return false;
  }

  const hasExplicitSalary = EXPLICIT_SALARY_RE.test(contextWindow);
  if (annualUsd > SINGLE_COMP_SANITY_CAP_USD && !hasExplicitSalary) {
    return false;
  }

  const { window: tightWindow, beforeInWindow } = getSentenceBoundedWindow(
    text,
    matchIndex,
    matchLength,
    NON_COMP_TIGHT_WINDOW_CHARS
  );
  if (NON_COMP_CONTEXT_RE.test(tightWindow)) {
    // Allow only when explicit salary/base compensation immediately precedes the number
    // without a non-comp keyword sitting between them.
    const immediatePrefix = beforeInWindow.slice(-28);
    const hasImmediateSalary =
      EXPLICIT_SALARY_RE.test(immediatePrefix) &&
      !NON_COMP_CONTEXT_RE.test(immediatePrefix);
    if (!hasImmediateSalary) {
      return false;
    }
  }

  return true;
}

/**
 * Extracts and normalizes compensation bands from raw job description or comp snippet text.
 * Handles:
 * - Hourly ranges: "$45 - $55/hr", "$45/hour", "$48.50 per hour"
 * - Annual full USD: "$95,000 - $120,000", "$110,000/yr"
 * - Annual $k shorthand: "$95k - $120k", "$100K+"
 * - Monthly rates: "$8,000 - $10,000/mo"
 */
export function extractCompFromText(text: string): ExtractedCompResult {
  if (!text || !text.trim()) {
    return { salaryMinUsd: null, salaryMaxUsd: null, compRawText: null };
  }

  // 1. Hourly range or single hourly rate: "$45 - $55/hr", "$45/hour", "$45.50 - $60.00 per hour"
  const hourlyRangeRe =
    /\$\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:[-–—]|to)\s*\$?\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per\s+hour|\bhourly\b)/i;
  const hourlyRangeMatch = text.match(hourlyRangeRe);
  if (hourlyRangeMatch) {
    const lo = Number.parseFloat(hourlyRangeMatch[1]);
    const hi = Number.parseFloat(hourlyRangeMatch[2]);
    if (lo >= 15 && hi >= lo && hi <= 300) {
      return {
        salaryMinUsd: normalizeHourlyToAnnualUsd(lo),
        salaryMaxUsd: normalizeHourlyToAnnualUsd(hi),
        compRawText: hourlyRangeMatch[0].trim(),
      };
    }
  }

  const hourlySingleRe =
    /\$\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:\/\s*(?:hr|hour)|per\s+hour|\bhourly\b)/i;
  const hourlySingleMatch = text.match(hourlySingleRe);
  if (hourlySingleMatch) {
    const rate = Number.parseFloat(hourlySingleMatch[1]);
    if (rate >= 15 && rate <= 300) {
      const annual = normalizeHourlyToAnnualUsd(rate);
      return {
        salaryMinUsd: annual,
        salaryMaxUsd: annual,
        compRawText: hourlySingleMatch[0].trim(),
      };
    }
  }

  // 2. Annual full USD range: "$95,000 - $125,000" or "$95,000 to $125,000"
  const annualFullRangeRe =
    /\$\s?(\d{2,3},\d{3})\s*(?:[-–—]|to)\s*\$?\s?(\d{2,3},\d{3})/i;
  const annualFullRangeMatch = text.match(annualFullRangeRe);
  if (annualFullRangeMatch) {
    const lo = Number.parseInt(annualFullRangeMatch[1].replace(/,/g, ""), 10);
    const hi = Number.parseInt(annualFullRangeMatch[2].replace(/,/g, ""), 10);
    if (lo >= 25_000 && hi >= lo && hi <= 1_500_000) {
      return {
        salaryMinUsd: lo,
        salaryMaxUsd: hi,
        compRawText: annualFullRangeMatch[0].trim(),
      };
    }
  }

  // 3. Annual $k range: "$95k - $120k", "$95K–$120K"
  const annualKRangeRe =
    /\$\s?(\d{2,3})\s?k\s*(?:[-–—]|to)\s*\$?\s?(\d{2,3})\s?k\b/i;
  const annualKRangeMatch = text.match(annualKRangeRe);
  if (annualKRangeMatch) {
    const lo = Number.parseInt(annualKRangeMatch[1], 10) * 1000;
    const hi = Number.parseInt(annualKRangeMatch[2], 10) * 1000;
    if (lo >= 25_000 && hi >= lo && hi <= 1_500_000) {
      return {
        salaryMinUsd: lo,
        salaryMaxUsd: hi,
        compRawText: annualKRangeMatch[0].trim(),
      };
    }
  }

  // 4. Monthly range: "$7,500 - $9,500/mo"
  const monthlyRangeRe =
    /\$\s?(\d{1,2},?\d{3})\s*(?:[-–—]|to)\s*\$?\s?(\d{1,2},?\d{3})\s*(?:\/\s*(?:mo|month)|per\s+month|\bmonthly\b)/i;
  const monthlyRangeMatch = text.match(monthlyRangeRe);
  if (monthlyRangeMatch) {
    const lo = Number.parseInt(monthlyRangeMatch[1].replace(/,/g, ""), 10);
    const hi = Number.parseInt(monthlyRangeMatch[2].replace(/,/g, ""), 10);
    if (lo >= 2000 && hi >= lo && hi <= 50_000) {
      return {
        salaryMinUsd: normalizeMonthlyToAnnualUsd(lo),
        salaryMaxUsd: normalizeMonthlyToAnnualUsd(hi),
        compRawText: monthlyRangeMatch[0].trim(),
      };
    }
  }

  // 5. Single annual full USD or $k value: "$110,000/yr", "$105k+"
  // Require nearby compensation context words (±80 chars) and cap single-number
  // role extraction at $400k unless explicitly paired with salary/base compensation
  // so funding/revenue/AUM figures (e.g., "raised $500K", "$500K ARR") never leak.
  const annualSingleFullRe =
    /\$\s?(\d{2,3},\d{3})(?:\s*(?:\+|\/\s*(?:yr|year)|per\s+year|annually))?/gi;
  for (const match of text.matchAll(annualSingleFullRe)) {
    const val = Number.parseInt(match[1].replace(/,/g, ""), 10);
    const idx = match.index ?? 0;
    if (isValidStandaloneCompMatch(text, idx, match[0].length, val)) {
      return {
        salaryMinUsd: val,
        salaryMaxUsd: val,
        compRawText: match[0].trim(),
      };
    }
  }

  const annualSingleKRe = /\$\s?(\d{2,3})\s?k\b\+?/gi;
  for (const match of text.matchAll(annualSingleKRe)) {
    const val = Number.parseInt(match[1], 10) * 1000;
    const idx = match.index ?? 0;
    if (isValidStandaloneCompMatch(text, idx, match[0].length, val)) {
      return {
        salaryMinUsd: val,
        salaryMaxUsd: val,
        compRawText: match[0].trim(),
      };
    }
  }

  return { salaryMinUsd: null, salaryMaxUsd: null, compRawText: null };
}

/**
 * Reconciles min/max USD integers and raw text so `salaryMinUsd <= salaryMaxUsd`
 * and hourly / `$k` numbers are always converted into full annual USD integers.
 */
export function reconcileAnnualUsdComp(input: {
  salaryMinUsd?: number | null;
  salaryMaxUsd?: number | null;
  compRawText?: string | null;
  periodHint?: string | null;
}): ExtractedCompResult {
  const trimmedRaw = input.compRawText?.trim() ?? "";
  let fromRaw = trimmedRaw ? extractCompFromText(trimmedRaw) : null;
  if (
    trimmedRaw &&
    fromRaw?.salaryMinUsd === null &&
    /^\$\s?\d{2,3}(?:,\d{3}|\s?k)\+?$/i.test(trimmedRaw)
  ) {
    fromRaw = extractCompFromText(`Compensation: ${trimmedRaw}`);
  }

  let minUsd = normalizeSalaryValueToAnnualUsd(input.salaryMinUsd, input.periodHint);
  let maxUsd = normalizeSalaryValueToAnnualUsd(input.salaryMaxUsd, input.periodHint);

  if (minUsd === null && fromRaw?.salaryMinUsd) {
    minUsd = fromRaw.salaryMinUsd;
  }
  if (maxUsd === null && fromRaw?.salaryMaxUsd) {
    maxUsd = fromRaw.salaryMaxUsd;
  }

  // If raw text explicitly stated hourly (e.g. "$45/hr") and an LLM returned raw 45 or wrong scale, trust raw extraction
  if (
    input.compRawText &&
    /\/\s*(?:hr|hour)|per\s+hour|\bhourly\b/i.test(input.compRawText) &&
    fromRaw?.salaryMinUsd
  ) {
    minUsd = fromRaw.salaryMinUsd;
    maxUsd = fromRaw.salaryMaxUsd ?? fromRaw.salaryMinUsd;
  }

  if (minUsd !== null && maxUsd !== null && minUsd > maxUsd) {
    const tmp = minUsd;
    minUsd = maxUsd;
    maxUsd = tmp;
  }

  return {
    salaryMinUsd: minUsd,
    salaryMaxUsd: maxUsd,
    compRawText: input.compRawText?.trim() || fromRaw?.compRawText || null,
  };
}

/**
 * Formats a full USD integer as compact `$k` (e.g. `93600` -> `"$94k"`, `120000` -> `"$120k"`).
 */
export function formatUsdK(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0";
  if (usd < 1000) return `$${Math.round(usd)}`;
  const k = Math.round(usd / 1000);
  return `$${k}k`;
}

/**
 * Formats a full-USD compensation range (e.g., `"$95k–$120k/yr"`, `"$105k/yr"`, `"Comp unlisted"`).
 */
export function formatUsdRange(
  minUsd: number | null | undefined,
  maxUsd: number | null | undefined,
  options?: { includeSuffix?: boolean }
): string {
  const suffix = options?.includeSuffix === false ? "" : "/yr";
  const hasMin = typeof minUsd === "number" && Number.isFinite(minUsd) && minUsd > 0;
  const hasMax = typeof maxUsd === "number" && Number.isFinite(maxUsd) && maxUsd > 0;

  if (hasMin && hasMax) {
    if (Math.round(minUsd / 1000) === Math.round(maxUsd / 1000)) {
      return `${formatUsdK(minUsd)}${suffix}`;
    }
    return `${formatUsdK(minUsd)}–${formatUsdK(maxUsd)}${suffix}`;
  }
  if (hasMin) {
    return `${formatUsdK(minUsd)}+${suffix}`;
  }
  if (hasMax) {
    return `Up to ${formatUsdK(maxUsd)}${suffix}`;
  }
  return "Comp unlisted";
}

/**
 * Formats an ISO timestamp as a concise relative age string (e.g., "12m ago", "3h ago", "2d ago").
 */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "Recently";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "Recently";

  const diffMs = Math.max(0, Date.now() - ts);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 2) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

/**
 * Formats an original job posting ISO timestamp into a clean human date (e.g. "Dec 6, 2026").
 */
export function formatPostedDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ts));
}

/**
 * Formats how long a job posting has been open since its original publish timestamp
 * (e.g., "Open <1d", "Open 3d", "Open 2w", "Open 45d").
 */
export function formatOpenDuration(iso: string | null | undefined): {
  label: string | null;
  daysOpen: number | null;
} {
  if (!iso) return { label: null, daysOpen: null };
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return { label: null, daysOpen: null };

  const diffMs = Math.max(0, Date.now() - ts);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(hours / 24);
  if (hours < 24) {
    return {
      label: hours <= 1 ? "Open <1h" : `Open ${hours}h`,
      daysOpen: 0,
    };
  }
  if (days === 1) return { label: "Open 1 day", daysOpen: 1 };
  if (days < 60) return { label: `Open ${days} days`, daysOpen: days };
  const months = Math.floor(days / 30);
  return { label: `Open ${months}mo+`, daysOpen: days };
}
