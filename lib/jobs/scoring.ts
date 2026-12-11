import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  generateEmbedding,
  generateStructuredJson,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import type { ProfileAffiliations } from "@/lib/config/types";
import { isOpenRouterConfigured } from "@/lib/env";
import { extractCompFromText, reconcileAnnualUsdComp } from "@/lib/jobs/comp";
import {
  batchDualAxisScoringSchema,
  dualAxisScoringSchema,
  eaExtractionSchema,
  type EaExtractionOutput,
} from "@/lib/jobs/schemas";
import type {
  ConnectionTier,
  EmployerKind,
  EmploymentType,
  HealthcareStatus,
  JobsSearchConfigSnapshot,
  MatchBreakdown,
  RawCandidateJob,
  RemoteStatus,
  RemoteVerification,
  ScoreExplanations,
} from "@/lib/jobs/types";

const KNOWN_VA_AGENCIES = [
  "belay",
  "boldly",
  "athena",
  "time etc",
  "wing assistant",
  "magic assistant",
  "getmagic",
  "virtual latinos",
  "doublehq",
  "withdouble",
  "basehq",
  "equivity",
  "prialto",
  "zirtual",
  "viva executive",
  "myoutdesk",
  "fancy hands",
  "woodbows",
  "donedeal",
  "uassist.me",
  "freedup",
  "freed up",
];

const KNOWN_STAFFING_AGENCIES = [
  "robert half",
  "randstad",
  "adecco",
  "kelly services",
  "insight global",
  "beacon hill",
  "kforce",
  "tek systems",
  "teksystems",
  "aerotek",
  "manpower",
  "express employment",
  "aston carter",
  "spherion",
  "lhh recruitment",
  "the mom project",
  "career group",
  "maven recruiting",
  "premier talent partners",
  "execassist",
  "lucas james",
];

export interface AffinityMatchResult {
  bestConnectionTier: ConnectionTier;
  connectionSummary: string | null;
  warmPathsCount: number;
  conversionTierBoost: number;
  matchedDetails: string[];
}

export interface PrecedentJobMatch {
  jobId: string;
  title: string;
  company: string;
  fitScore: number;
  status: string;
  feedbackSentiment: string | null;
  feedbackUserScore: number | null;
  feedbackTags: string[];
  feedbackNote: string;
  similarity: number;
}

export interface ScoredJobPayload {
  extracted: EaExtractionOutput;
  affinity: AffinityMatchResult;
  fitScore: number;
  conversionScore: number;
  priorityScore: number;
  matchBreakdown: MatchBreakdown;
  scoreExplanations: ScoreExplanations;
  agentSummary: string;
  agentRationale: string;
  matchStrengths: string[];
  matchGaps: string[];
  recommendedResumeVariantId: string | null;
  embeddingLiteral: string | null;
}

/**
 * Deterministic EA verification baseline (always runs as a guardrail and fallback).
 */
export function extractDeterministicEaDetails(
  candidate: RawCandidateJob
): EaExtractionOutput {
  const fullText = `${candidate.title}\n${candidate.company}\n${candidate.location}\n${candidate.description}`;
  const lower = fullText.toLowerCase();
  const companyLower = candidate.company.toLowerCase();

  // 1. Employer kind (VA agency vs staffing agency vs direct hire)
  let employerKind: EmployerKind = "direct_hire";
  if (
    KNOWN_VA_AGENCIES.some((a) => companyLower.includes(a)) ||
    /\b(virtual assistant agency|matched with (?:a |our )?client|placement with our clients|va agency|pool of executives)\b/i.test(
      fullText
    )
  ) {
    employerKind = "va_agency";
  } else if (
    KNOWN_STAFFING_AGENCIES.some((a) => companyLower.includes(a)) ||
    /\b(our client is seeking|on behalf of our client|staffing firm|recruiting agency|contract-to-hire placement)\b/i.test(
      fullText
    )
  ) {
    employerKind = "staffing_agency";
  }

  // 2. Remote verification
  let remoteStatus: RemoteStatus = candidate.remoteHint ?? "Remote";
  let remoteVerification: RemoteVerification = "unclear";

  const hasDisguisedHybrid =
    /\b(remote[^.\n]{0,60}(?:\d\s*days?\s*(?:in|per|a)\s*(?:office|week)|in-office|on-?site|local to|commutable)|hybrid|in-office\s*\d+\s*days?)\b/i.test(
      fullText
    );
  const hasOnsite =
    /\b(100%\s*on-?site|in-person only|5 days in office|on-?site in)\b/i.test(
      fullText
    ) && !/\bremote\b/i.test(candidate.location);
  const hasStateRestriction =
    /\b(must reside in|open to residents of|only in (?:the following )?states|remote\s*\((?:CA|NY|TX|FL|WA|CO|IL|MA|VA|NC|GA)[^)]*\))\b/i.test(
      fullText
    );
  const hasExplicitRemote =
    /\b(100%\s*remote|fully remote|remote-first|us remote|remote\s*-\s*us|remote anywhere in the us|work from home)\b/i.test(
      fullText
    );

  if (hasOnsite) {
    remoteStatus = "On-site";
    remoteVerification = "onsite";
  } else if (hasDisguisedHybrid) {
    remoteStatus = "Hybrid";
    remoteVerification = "hybrid_disguised";
  } else if (hasStateRestriction) {
    remoteStatus = "Remote";
    remoteVerification = "state_restricted";
  } else if (hasExplicitRemote || candidate.remoteHint === "Remote") {
    remoteStatus = "Remote";
    remoteVerification = "true_remote";
  } else if (/\bhybrid\b/i.test(candidate.location)) {
    remoteStatus = "Hybrid";
    remoteVerification = "hybrid_disguised";
  }

  // 3. Employment type
  let employmentType: EmploymentType = candidate.employmentHint ?? "unclear";
  if (/\b(1099|independent contractor|corp-to-corp|c2c)\b/i.test(fullText)) {
    employmentType = "contract_1099";
  } else if (/\b(fractional|part-time|part time|15-20 hours|20 hours\/week)\b/i.test(fullText)) {
    employmentType = /\bfractional\b/i.test(fullText) ? "fractional" : "w2_part_time";
  } else if (/\b(w-?2|full[- ]?time|salaried|exempt employee)\b/i.test(fullText)) {
    employmentType = "w2_full_time";
  }

  // 4. Healthcare status
  let healthcareStatus: HealthcareStatus = "unlisted";
  let benefitsSummary: string | null = null;
  if (
    /\b(no (?:health|medical) benefits|without benefits|benefits not (?:included|offered)|1099 no benefits)\b/i.test(
      fullText
    ) ||
    employmentType === "contract_1099"
  ) {
    healthcareStatus = "none";
    benefitsSummary = "No employer healthcare benefits detected (1099 / contract).";
  } else if (
    /\b(medical,?\s*dental|health insurance|healthcare coverage|comprehensive benefits|medical\/dental\/vision|health,?\s*dental,?\s*(?:and|&)\s*vision|100% employer[- ]paid health)\b/i.test(
      fullText
    )
  ) {
    healthcareStatus = "confirmed";
    const benefitsMatch = fullText.match(
      /[^.\n]*(?:medical|dental|vision|health insurance|401\(k\)|benefits)[^.\n]*\.?/i
    );
    benefitsSummary = benefitsMatch
      ? benefitsMatch[0].trim().slice(0, 320)
      : "Medical, dental, and/or vision coverage listed in posting.";
  }

  // 5. Full-USD compensation normalization
  const textComp = extractCompFromText(candidate.description);
  const comp = reconcileAnnualUsdComp({
    salaryMinUsd: candidate.salaryMinUsd ?? textComp.salaryMinUsd,
    salaryMaxUsd: candidate.salaryMaxUsd ?? textComp.salaryMaxUsd,
    compRawText: candidate.compRawText ?? textComp.compRawText,
  });

  // Extract concise skills
  const skillCandidates = [
    "C-Suite Support",
    "Calendar Management",
    "Executive Travel",
    "Board Prep",
    "Google Workspace",
    "Microsoft 365",
    "Slack",
    "Notion",
    "Expense Management",
    "Offsite Planning",
    "Chief of Staff",
    "Project Management",
    "Salesforce",
    "Concur",
    "Navan",
  ];
  const skills = skillCandidates
    .filter((s) => lower.includes(s.toLowerCase().split(" ")[0]))
    .slice(0, 8);

  return {
    title: candidate.title.trim(),
    company: candidate.company.trim(),
    companyStage: candidate.companyStage ?? null,
    location: candidate.location.trim() || "US Remote",
    remoteStatus,
    remoteVerification,
    employmentType,
    healthcareStatus,
    employerKind,
    salaryMinUsd: comp.salaryMinUsd,
    salaryMaxUsd: comp.salaryMaxUsd,
    compRawText: comp.compRawText,
    benefitsSummary,
    responsibilities: extractBulletLines(candidate.description, /responsibilit|what you['’]?ll do|key duties/i),
    requirements: extractBulletLines(candidate.description, /requirement|qualification|what we['’]?re looking for|about you/i),
    skills: skills.length > 0 ? skills : ["Executive Support", "Calendar Management", "Operations"],
  };
}

function extractBulletLines(description: string, sectionPattern: RegExp): string[] {
  if (!description) return [];
  const lines = description.split(/\r?\n/).map((l) => l.trim());
  const out: string[] = [];
  let inSection = false;

  for (const line of lines) {
    if (!line) continue;
    if (sectionPattern.test(line) && line.length < 90) {
      inSection = true;
      continue;
    }
    if (inSection) {
      if (/^[•\-*–—]\s+/.test(line)) {
        out.push(line.replace(/^[•\-*–—]\s+/, "").trim().slice(0, 240));
        if (out.length >= 5) break;
      } else if (out.length > 0 && line.length < 60 && /:$/.test(line)) {
        break;
      }
    }
  }

  return out;
}

/**
 * Extracts structured EA verification fields & full-USD normalized salary via
 * OpenRouter `fast` (`zdr: true`), reconciled with deterministic guardrails.
 */
export async function extractEaJobDetails(
  candidate: RawCandidateJob,
  userId?: string | null
): Promise<EaExtractionOutput> {
  const baseline = extractDeterministicEaDetails(candidate);

  if (!isOpenRouterConfigured() || candidate.description.trim().length < 60) {
    return baseline;
  }

  try {
    const { object } = await generateStructuredJson({
      tier: "fast",
      feature: "job_ea_extraction",
      userId: userId ?? null,
      zdr: true,
      schema: eaExtractionSchema,
      schemaName: "EaJobExtraction",
      temperature: 0.1,
      maxOutputTokens: 4096,
      system: [
        "You are an expert Executive Assistant (EA) job-posting verifier for BagChase.",
        "Extract structured verification flags from the job posting strictly from the text — never hallucinate benefits or pay.",
        "CRITICAL RULES:",
        "- Convert ALL salaries to full annual USD integers (e.g., $45/hr -> 93600 using rate * 2080; $95k -> 95000; $8,000/mo -> 96000). Never output '$k' numbers like 95.",
        "- remoteVerification: 'true_remote' only if genuinely remote across the US with no weekly office days; 'state_restricted' if limited to specific states; 'hybrid_disguised' if labeled remote but mentions in-office days or commuting; 'onsite' if in-office; 'unclear' if not stated.",
        "- employmentType: 'w2_full_time', 'w2_part_time', 'contract_1099', 'fractional', or 'unclear'.",
        "- healthcareStatus: 'confirmed' only if medical/health/dental/vision insurance is explicitly mentioned; 'none' if 1099 or explicitly no benefits; otherwise 'unlisted'.",
        "- employerKind: 'va_agency' for virtual assistant placement firms (Belay, Boldly, Athena, Time Etc, etc.); 'staffing_agency' for recruiting/temp firms hiring on behalf of unnamed clients; 'direct_hire' for direct employers.",
      ].join("\n"),
      prompt: [
        `Title: ${candidate.title}`,
        `Company: ${candidate.company}`,
        `Location: ${candidate.location}`,
        `Source: ${candidate.source}`,
        `Raw Comp Hint: ${candidate.compRawText ?? "None"}`,
        "",
        "Job Description:",
        candidate.description.slice(0, 7000),
      ].join("\n"),
    });

    const reconciledComp = reconcileAnnualUsdComp({
      salaryMinUsd: object.salaryMinUsd ?? baseline.salaryMinUsd,
      salaryMaxUsd: object.salaryMaxUsd ?? baseline.salaryMaxUsd,
      compRawText: object.compRawText ?? baseline.compRawText,
    });

    // Preserve hard agency/VA detection if deterministic regex caught a known agency
    const employerKind: EmployerKind =
      baseline.employerKind !== "direct_hire"
        ? baseline.employerKind
        : object.employerKind;

    return {
      ...object,
      employerKind,
      salaryMinUsd: reconciledComp.salaryMinUsd,
      salaryMaxUsd: reconciledComp.salaryMaxUsd,
      compRawText: reconciledComp.compRawText,
      responsibilities:
        object.responsibilities.length > 0
          ? object.responsibilities
          : baseline.responsibilities,
      requirements:
        object.requirements.length > 0 ? object.requirements : baseline.requirements,
      skills: object.skills.length > 0 ? object.skills : baseline.skills,
    };
  } catch {
    return baseline;
  }
}

/**
 * 4-Tier Connections-First & Background Affiliation Cross-Reference:
 * - Tier 1 (`direct_1st`): Contact in `contacts` (`direct_1st` / `linkedin_csv` / `gmail`) at company.
 * - Tier 2 (`inferred_2nd_bridge`): Contact bridging `company` via `bridged_companies` or `contact_relationships`.
 * - Tier 3 (`shared_affinity`): Shared school (e.g., SMU), past employer, city, or community from `profiles.affiliations`.
 * - Tier 4 (`cold`): Fallback.
 */
export async function computeFourTierAffinity(params: {
  supabase: SupabaseClient;
  userId: string;
  company: string;
  companyDomain: string;
  description: string;
  profileAffiliations: ProfileAffiliations | null;
}): Promise<AffinityMatchResult> {
  const cleanDomain = params.companyDomain
    .toLowerCase()
    .replace(/^www\./, "")
    .trim();
  const cleanCompany = params.company.toLowerCase().trim();

  try {
    const { data: contacts } = await params.supabase
      .from("contacts")
      .select(
        "id, name, title, company, company_domain, target_company, bridged_companies, connection_tier, affinity_score, affinity_reasons, shared_context, source, strength"
      )
      .eq("user_id", params.userId)
      .limit(500);

    const rows = (contacts ?? []) as Array<{
      id: string;
      name: string;
      title: string;
      company: string;
      company_domain: string | null;
      target_company: string | null;
      bridged_companies: string[] | null;
      connection_tier: ConnectionTier;
      affinity_score: number;
      affinity_reasons: Array<{ kind?: string; label?: string; detail?: string }> | null;
      shared_context: string;
      source: string;
      strength: number;
    }>;

    const matchesCompany = (c: (typeof rows)[number]) => {
      const cDom = (c.company_domain ?? "").toLowerCase().replace(/^www\./, "");
      const cName = (c.company ?? "").toLowerCase().trim();
      const tComp = (c.target_company ?? "").toLowerCase().trim();
      if (cleanDomain && cDom && cDom === cleanDomain) return true;
      if (cleanCompany.length >= 3 && cName && (cName.includes(cleanCompany) || cleanCompany.includes(cName))) {
        return true;
      }
      if (cleanCompany.length >= 3 && tComp && (tComp.includes(cleanCompany) || cleanCompany.includes(tComp))) {
        return true;
      }
      return false;
    };

    // Tier 1: Direct 1st-degree contacts currently at the company
    const directMatches = rows
      .filter(
        (c) =>
          matchesCompany(c) &&
          (c.connection_tier === "direct_1st" ||
            c.source === "linkedin_csv" ||
            c.source === "gmail")
      )
      .sort((a, b) => (b.strength ?? 0) - (a.strength ?? 0));

    if (directMatches.length > 0) {
      const top = directMatches[0];
      const suffix = top.title ? ` (${top.title})` : "";
      const more = directMatches.length > 1 ? ` +${directMatches.length - 1} more` : "";
      return {
        bestConnectionTier: "direct_1st",
        connectionSummary: `1st · ${top.name}${suffix}${more}`,
        warmPathsCount: directMatches.length,
        conversionTierBoost: 35,
        matchedDetails: directMatches
          .slice(0, 3)
          .map((c) => `1st-degree: ${c.name} (${c.title || c.company})`),
      };
    }

    // Tier 2: Inferred 2nd-degree bridges via `bridged_companies` or `inferred_2nd_bridge`
    const bridgeMatches = rows.filter((c) => {
      const bridged = Array.isArray(c.bridged_companies) ? c.bridged_companies : [];
      const bridgesThisCompany = bridged.some((b) => {
        const bl = b.toLowerCase().trim();
        return (
          (cleanCompany.length >= 3 && (bl.includes(cleanCompany) || cleanCompany.includes(bl))) ||
          (cleanDomain && bl.includes(cleanDomain))
        );
      });
      return (
        bridgesThisCompany ||
        (matchesCompany(c) && c.connection_tier === "inferred_2nd_bridge")
      );
    });

    if (bridgeMatches.length > 0) {
      const top = bridgeMatches[0];
      return {
        bestConnectionTier: "inferred_2nd_bridge",
        connectionSummary: `2nd Bridge · via ${top.name}`,
        warmPathsCount: bridgeMatches.length,
        conversionTierBoost: 25,
        matchedDetails: bridgeMatches
          .slice(0, 3)
          .map((c) => `2nd-degree bridge via ${c.name} (${c.company})`),
      };
    }

    // Tier 3: Shared affinity via contacts' `affinity_reasons` OR `profiles.affiliations` (e.g., SMU)
    const contactAffinityMatches = rows.filter(
      (c) =>
        matchesCompany(c) &&
        (c.connection_tier === "shared_affinity" ||
          (Array.isArray(c.affinity_reasons) && c.affinity_reasons.length > 0))
    );

    if (contactAffinityMatches.length > 0) {
      const top = contactAffinityMatches[0];
      const firstReason = top.affinity_reasons?.[0];
      const label = firstReason?.label || top.shared_context || "Shared background";
      return {
        bestConnectionTier: "shared_affinity",
        connectionSummary: `${label} · ${top.name}`,
        warmPathsCount: contactAffinityMatches.length,
        conversionTierBoost: 15,
        matchedDetails: contactAffinityMatches
          .slice(0, 3)
          .map((c) => `Shared affinity with ${c.name}: ${c.affinity_reasons?.[0]?.label || c.shared_context}`),
      };
    }

    // Check `profiles.affiliations` (schools + aliases like SMU, past employers, cities, communities) against job text
    if (params.profileAffiliations) {
      const haystack = `${params.company} ${params.description}`.toLowerCase();
      const tokensToCheck: Array<{ label: string; patterns: string[] }> = [];

      for (const school of params.profileAffiliations.schools ?? []) {
        const patterns = [school.name, ...(school.aliases ?? [])]
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s.length >= 3);
        if (patterns.length > 0) {
          tokensToCheck.push({ label: `${school.name} affiliation`, patterns });
        }
      }

      for (const emp of params.profileAffiliations.pastEmployers ?? []) {
        const patterns = [emp.name, ...(emp.aliases ?? [])]
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s.length >= 3);
        if (patterns.length > 0) {
          tokensToCheck.push({ label: `Shared employer (${emp.name})`, patterns });
        }
      }

      for (const community of params.profileAffiliations.communities ?? []) {
        if (community.trim().length >= 3) {
          tokensToCheck.push({
            label: community.trim(),
            patterns: [community.trim().toLowerCase()],
          });
        }
      }

      for (const check of tokensToCheck) {
        const hit = check.patterns.some((p) => {
          const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          return new RegExp(`\\b${escaped}\\b`, "i").test(haystack);
        });
        if (hit) {
          return {
            bestConnectionTier: "shared_affinity",
            connectionSummary: check.label,
            warmPathsCount: 1,
            conversionTierBoost: 15,
            matchedDetails: [`Matched profile affiliation: ${check.label}`],
          };
        }
      }
    }
  } catch {
    // Non-fatal fallback to cold
  }

  return {
    bestConnectionTier: "cold",
    connectionSummary: null,
    warmPathsCount: 0,
    conversionTierBoost: 0,
    matchedDetails: [],
  };
}

/**
 * Fetches top-3 positive (liked/promoted) and top-3 negative (dismissed/penalized)
 * nearest-neighbor precedents from `match_discovered_jobs` pgvector RPC.
 */
async function fetchJobPrecedents(
  supabase: SupabaseClient,
  userId: string,
  embeddingLiteral: string
): Promise<{ positive: PrecedentJobMatch[]; negative: PrecedentJobMatch[] }> {
  try {
    const [posRes, negRes] = await Promise.all([
      supabase.rpc("match_discovered_jobs", {
        p_user_id: userId,
        p_query_embedding: embeddingLiteral,
        p_match_count: 3,
        p_sentiment: "positive",
      }),
      supabase.rpc("match_discovered_jobs", {
        p_user_id: userId,
        p_query_embedding: embeddingLiteral,
        p_match_count: 3,
        p_sentiment: "negative",
      }),
    ]);

    const mapRows = (rows: unknown): PrecedentJobMatch[] => {
      if (!Array.isArray(rows)) return [];
      return rows.map((r: Record<string, unknown>) => ({
        jobId: String(r.job_id ?? ""),
        title: String(r.title ?? ""),
        company: String(r.company ?? ""),
        fitScore: Number(r.fit_score ?? 0),
        status: String(r.status ?? ""),
        feedbackSentiment:
          typeof r.feedback_sentiment === "string" ? r.feedback_sentiment : null,
        feedbackUserScore:
          typeof r.feedback_user_score === "number" ? r.feedback_user_score : null,
        feedbackTags: Array.isArray(r.feedback_tags)
          ? (r.feedback_tags as string[])
          : [],
        feedbackNote: typeof r.feedback_note === "string" ? r.feedback_note : "",
        similarity: Number(r.similarity ?? 0),
      }));
    };

    return {
      positive: mapRows(posRes.data),
      negative: mapRows(negRes.data),
    };
  } catch {
    return { positive: [], negative: [] };
  }
}

export function computeDeterministicConversionScore(params: {
  extracted: EaExtractionOutput;
  affinity: AffinityMatchResult;
  publishedAt?: string | null;
  sourceKind: "job_posting" | "buying_trigger";
}): { conversionScore: number; conversionSummary: string } {
  let score = 34; // baseline cold conversion
  const reasons: string[] = [];

  score += params.affinity.conversionTierBoost;
  if (params.affinity.bestConnectionTier === "direct_1st") {
    reasons.push("1st-degree warm contact (+35)");
  } else if (params.affinity.bestConnectionTier === "inferred_2nd_bridge") {
    reasons.push("2nd-degree bridge path (+25)");
  } else if (params.affinity.bestConnectionTier === "shared_affinity") {
    reasons.push("Shared affinity angle (+15)");
  } else {
    reasons.push("Cold outreach — ready for decision-maker enrichment");
  }

  if (params.extracted.employerKind === "direct_hire") {
    score += 12;
    reasons.push("Direct hire employer (+12)");
  } else {
    score -= 10;
    reasons.push("Agency intermediary (-10)");
  }

  if (params.publishedAt) {
    const ageHours = (Date.now() - Date.parse(params.publishedAt)) / 3_600_000;
    if (Number.isFinite(ageHours) && ageHours <= 72) {
      score += 10;
      reasons.push("Fresh listing <72h (+10)");
    } else if (Number.isFinite(ageHours) && ageHours <= 168) {
      score += 6;
      reasons.push("Posted within 7d (+6)");
    }
  } else {
    score += 4;
  }

  if (params.extracted.salaryMinUsd !== null) {
    score += 5;
  }
  if (params.sourceKind === "buying_trigger") {
    score += 6;
    reasons.push("Early buying trigger before mass applications (+6)");
  }

  return {
    conversionScore: Math.max(0, Math.min(100, Math.round(score))),
    conversionSummary: reasons.join(" · "),
  };
}

export function evaluateEaGatePenalties(
  extracted: EaExtractionOutput,
  config: JobsSearchConfigSnapshot
): { capScore: number | null; flags: string[]; penalty: number } {
  const flags: string[] = [];
  let penalty = 0;
  let capScore: number | null = null;

  if (config.excludeAgencies && extracted.employerKind !== "direct_hire") {
    flags.push(
      extracted.employerKind === "va_agency"
        ? "VA agency placement (excluded by Direct Hire preference)"
        : "Staffing agency listing (excluded by Direct Hire preference)"
    );
    penalty += 30;
    capScore = Math.min(capScore ?? 100, 48);
  }

  if (extracted.remoteVerification === "hybrid_disguised") {
    flags.push("Hybrid / in-office requirement detected inside listing");
    penalty += 22;
    capScore = Math.min(capScore ?? 100, 58);
  } else if (extracted.remoteVerification === "onsite") {
    flags.push("On-site role (conflicts with remote preference)");
    penalty += 30;
    capScore = Math.min(capScore ?? 100, 45);
  }

  if (
    config.employmentTypes.includes("w2_full_time") &&
    !config.employmentTypes.includes("contract_1099") &&
    extracted.employmentType === "contract_1099"
  ) {
    flags.push("1099 contractor engagement (non-W-2)");
    penalty += 25;
    capScore = Math.min(capScore ?? 100, 50);
  }

  if (config.requiresHealthcare && extracted.healthcareStatus === "none") {
    flags.push("No healthcare benefits offered");
    penalty += 22;
    capScore = Math.min(capScore ?? 100, 52);
  }

  const maxKnown = extracted.salaryMaxUsd ?? extracted.salaryMinUsd;
  if (maxKnown !== null && maxKnown !== undefined && config.compFloorUsd > 0 && maxKnown < config.compFloorUsd) {
    flags.push(
      `Listed pay ($${Math.round(maxKnown / 1000)}k) sits below $${Math.round(config.compFloorUsd / 1000)}k floor`
    );
    penalty += 18;
  }

  return { capScore, flags, penalty };
}

export function computeDeterministicFitScore(
  extracted: EaExtractionOutput,
  config: JobsSearchConfigSnapshot,
  gateInfo: { capScore: number | null; flags: string[]; penalty: number }
): {
  fitScore: number;
  matchBreakdown: MatchBreakdown;
  agentSummary: string;
  agentRationale: string;
  matchStrengths: string[];
  matchGaps: string[];
} {
  const titleLower = extracted.title.toLowerCase();
  const titleMatch = config.targetTitles.some((t) =>
    titleLower.includes(t.toLowerCase())
  ) || /\b(executive assistant|executive partner|chief of staff|ea to)\b/i.test(extracted.title);

  const roleFit = titleMatch ? 88 : 66;

  let compensationFit = 72;
  const highComp = extracted.salaryMaxUsd ?? extracted.salaryMinUsd;
  if (highComp !== null && highComp !== undefined) {
    if (highComp >= config.compTargetUsd) compensationFit = 95;
    else if (highComp >= config.compFloorUsd) compensationFit = 84;
    else compensationFit = Math.max(20, Math.round((highComp / Math.max(1, config.compFloorUsd)) * 75));
  }

  const benefitsAndHealthcare =
    extracted.healthcareStatus === "confirmed"
      ? 96
      : extracted.healthcareStatus === "none"
        ? 10
        : 65;

  const remoteAndLocation =
    extracted.remoteVerification === "true_remote"
      ? 96
      : extracted.remoteVerification === "state_restricted"
        ? 78
        : extracted.remoteVerification === "unclear"
          ? 68
          : extracted.remoteVerification === "hybrid_disguised"
            ? 30
            : 15;

  const cultureAndRedFlags =
    extracted.employerKind === "direct_hire"
      ? extracted.employmentType === "contract_1099"
        ? 45
        : 86
      : 20;

  let rawFit = Math.round(
    roleFit * 0.3 +
      compensationFit * 0.22 +
      benefitsAndHealthcare * 0.18 +
      remoteAndLocation * 0.18 +
      cultureAndRedFlags * 0.12
  );
  rawFit = Math.max(0, Math.min(100, rawFit - Math.round(gateInfo.penalty * 0.35)));
  if (gateInfo.capScore !== null) {
    rawFit = Math.min(rawFit, gateInfo.capScore);
  }

  const strengths: string[] = [];
  const gaps: string[] = [...gateInfo.flags];

  if (titleMatch) strengths.push(`Strong title & scope match for ${extracted.title}`);
  if (extracted.remoteVerification === "true_remote") {
    strengths.push("Verified true remote policy with no hidden in-office days");
  }
  if (extracted.employmentType === "w2_full_time") {
    strengths.push("W-2 full-time employment structure");
  }
  if (extracted.healthcareStatus === "confirmed") {
    strengths.push("Medical / healthcare coverage explicitly confirmed");
  } else if (extracted.healthcareStatus === "unlisted") {
    gaps.push("Healthcare benefits not explicitly detailed in posting — verify on call");
  }
  if (extracted.employerKind === "direct_hire") {
    strengths.push("Direct-hire employer (not a staffing or VA agency)");
  }
  if (highComp && highComp >= config.compFloorUsd) {
    strengths.push(`Annualized compensation meets your $${Math.round(config.compFloorUsd / 1000)}k+ floor`);
  } else if (!highComp) {
    gaps.push("Salary band unlisted in job description");
  }

  if (strengths.length === 0) {
    strengths.push("Matches search channel criteria");
  }

  const summaryBits = [
    extracted.remoteVerification === "true_remote"
      ? "True remote"
      : extracted.remoteStatus,
    extracted.employerKind === "direct_hire" ? "Direct hire" : "Agency flagged",
    extracted.healthcareStatus === "confirmed"
      ? "W-2 + healthcare"
      : extracted.employmentType === "contract_1099"
        ? "1099 contract"
        : "Benefits unlisted",
  ];

  return {
    fitScore: rawFit,
    matchBreakdown: {
      roleFit,
      compensationFit,
      benefitsAndHealthcare,
      remoteAndLocation,
      cultureAndRedFlags,
    },
    agentSummary: `${summaryBits.join(" · ")} at ${extracted.company}.`,
    agentRationale:
      gateInfo.flags.length > 0
        ? `Scored ${rawFit} Fit after EA verification gates flagged: ${gateInfo.flags.join("; ")}.`
        : `Scored ${rawFit} Fit against your Dream Job rubric (${summaryBits.join(", ")}).`,
    matchStrengths: strengths.slice(0, 5),
    matchGaps: gaps.slice(0, 5),
  };
}

/**
 * Full Dual-Axis Scoring Engine (`Fit × Conversion -> Priority`):
 * 1. Generates 1536-dim embedding & calls `match_discovered_jobs` RPC for top 3 liked + top 3 dismissed precedents.
 * 2. Scores `fit_score` via OpenRouter `balanced` (`zdr: true`) grounded in `dream_job_prompt`, active `agent_memory_rules`, dealbreakers, and precedents (deterministic fallback if unconfigured).
 * 3. Computes `conversion_score` from 4-tier affinity, employer kind, freshness, and transparency.
 * 4. Computes `priority_score = round(fitWeight * fitScore + conversionWeight * conversionScore)`.
 */
export async function scoreAndEmbedJob(params: {
  supabase: SupabaseClient;
  userId: string;
  candidate: RawCandidateJob;
  extracted: EaExtractionOutput;
  affinity: AffinityMatchResult;
  searchConfig: JobsSearchConfigSnapshot;
  memoryRules: Array<{ sentiment: string; summary: string; evidenceCount: number }>;
  dealbreakers: Array<{ rule: string; severity: string }>;
  resumeVariants: Array<{ id: string; name: string; isDefault: boolean }>;
}): Promise<ScoredJobPayload> {
  const {
    supabase,
    userId,
    candidate,
    extracted,
    affinity,
    searchConfig,
    memoryRules,
    dealbreakers,
    resumeVariants,
  } = params;

  const gateInfo = evaluateEaGatePenalties(extracted, searchConfig);
  const conv = computeDeterministicConversionScore({
    extracted,
    affinity,
    publishedAt: candidate.publishedAt,
    sourceKind: candidate.sourceKind,
  });

  // 1. Embedding + pgvector precedent lookup
  let embeddingLiteral: string | null = null;
  let precedents: { positive: PrecedentJobMatch[]; negative: PrecedentJobMatch[] } = {
    positive: [],
    negative: [],
  };

  if (isOpenRouterConfigured()) {
    const embeddingText = [
      extracted.title,
      extracted.company,
      extracted.location,
      `Remote: ${extracted.remoteVerification}`,
      `Employment: ${extracted.employmentType}`,
      `Healthcare: ${extracted.healthcareStatus}`,
      `Employer: ${extracted.employerKind}`,
      extracted.compRawText ? `Comp: ${extracted.compRawText}` : "",
      extracted.requirements.slice(0, 5).join("; "),
      candidate.description.slice(0, 2200),
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const vec = await generateEmbedding(embeddingText, {
        userId,
        feature: "discovered_job_embedding",
        zdr: true,
      });
      if (Array.isArray(vec) && vec.length > 0) {
        embeddingLiteral = toPgVectorLiteral(vec);
        precedents = await fetchJobPrecedents(supabase, userId, embeddingLiteral);
      }
    } catch {
      // Non-fatal: continue scoring without embedding
    }
  }

  // 2. Fit Scoring via OpenRouter `balanced` (or deterministic fallback)
  let fitScore: number;
  let matchBreakdown: MatchBreakdown;
  let agentSummary: string;
  let agentRationale: string;
  let matchStrengths: string[];
  let matchGaps: string[];
  let fitSummary: string;
  let recommendedResumeVariantId: string | null =
    resumeVariants.find((r) => r.isDefault)?.id ?? resumeVariants[0]?.id ?? null;

  if (isOpenRouterConfigured()) {
    try {
      const memorySection =
        memoryRules.length > 0
          ? memoryRules
              .slice(0, 12)
              .map(
                (r) =>
                  `- [${r.sentiment.toUpperCase()} ×${r.evidenceCount}] ${r.summary}`
              )
              .join("\n")
          : "None yet.";

      const dealbreakerSection =
        dealbreakers.length > 0
          ? dealbreakers
              .slice(0, 10)
              .map((d) => `- [${d.severity.toUpperCase()}] ${d.rule}`)
              .join("\n")
          : "None.";

      const formatPrecedents = (list: PrecedentJobMatch[]) =>
        list.length === 0
          ? "None."
          : list
              .map(
                (p) =>
                  `- ${p.title} at ${p.company} (sim ${p.similarity.toFixed(2)}, status=${p.status}, userScore=${p.feedbackUserScore ?? "n/a"}, tags=[${p.feedbackTags.join(", ")}], note="${p.feedbackNote}")`
              )
              .join("\n");

      const { object } = await generateStructuredJson({
        tier: "balanced",
        feature: "job_dual_axis_score",
        userId,
        zdr: true,
        schema: dualAxisScoringSchema,
        schemaName: "JobFitEvaluation",
        temperature: 0.2,
        maxOutputTokens: 4096,
        system: [
          "You are BagChase's Dual-Axis Job Fit Evaluator.",
          "Score how well this job matches the candidate's Dream Job Prompt, EA verification gates, active Agent Memory rules, Dealbreakers, and pgvector past-rating precedents.",
          "Be honest and strict about red flags (VA/staffing agencies, 1099 without healthcare, hybrid disguised as remote, pay below floor).",
          "Keep `agentSummary` punchy (1 sentence, <= 180 chars) and `agentRationale` concrete (2-3 sentences).",
        ].join("\n"),
        prompt: [
          `DREAM JOB PROMPT:\n${searchConfig.dreamJobPrompt || "Remote W-2 full-time Executive Assistant with healthcare benefits and direct-hire employer."}`,
          `\nMUST-HAVES: ${searchConfig.dreamJobRubric.mustHaves.join(" | ") || "Remote, W-2, Healthcare, Direct Hire"}`,
          `RED FLAGS: ${searchConfig.dreamJobRubric.redFlags.join(" | ") || "VA agency, 1099, hybrid trap"}`,
          `COMP FLOOR: $${searchConfig.compFloorUsd.toLocaleString("en-US")}/yr · TARGET: $${searchConfig.compTargetUsd.toLocaleString("en-US")}/yr`,
          `\nACTIVE AGENT MEMORY RULES:\n${memorySection}`,
          `\nDEALBREAKERS:\n${dealbreakerSection}`,
          `\nTOP SIMILAR LIKED/PROMOTED PRECEDENTS:\n${formatPrecedents(precedents.positive)}`,
          `\nTOP SIMILAR DISMISSED/PENALIZED PRECEDENTS:\n${formatPrecedents(precedents.negative)}`,
          `\nCANDIDATE RESUME VARIANTS:\n${resumeVariants.map((r) => `- ${r.name}`).join("\n") || "Default Resume"}`,
          `\nJOB TO EVALUATE:`,
          `Title: ${extracted.title}`,
          `Company: ${extracted.company} (${extracted.companyStage ?? "Unknown stage"})`,
          `Location: ${extracted.location} | Remote Verification: ${extracted.remoteVerification}`,
          `Employment: ${extracted.employmentType} | Healthcare: ${extracted.healthcareStatus} | Employer Kind: ${extracted.employerKind}`,
          `Annualized Comp: ${extracted.salaryMinUsd ?? "unlisted"} - ${extracted.salaryMaxUsd ?? "unlisted"} USD (raw: ${extracted.compRawText ?? "none"})`,
          `Benefits: ${extracted.benefitsSummary ?? "unlisted"}`,
          `Connection/Affinity Tier: ${affinity.bestConnectionTier} (${affinity.connectionSummary ?? "Cold"})`,
          `EA Gate Flags: ${gateInfo.flags.join("; ") || "None"}`,
          `\nDescription excerpt:\n${candidate.description.slice(0, 3500)}`,
        ].join("\n"),
      });

      fitScore = object.fitScore;
      if (gateInfo.capScore !== null) {
        fitScore = Math.min(fitScore, gateInfo.capScore);
      }
      fitScore = Math.max(0, Math.min(100, Math.round(fitScore)));

      matchBreakdown = {
        ...object.matchBreakdown,
        connectionAndAffinity: conv.conversionScore,
      };
      agentSummary = object.agentSummary;
      agentRationale = object.agentRationale;
      matchStrengths = object.matchStrengths;
      matchGaps = Array.from(
        new Set([...gateInfo.flags, ...object.matchGaps])
      ).slice(0, 6);
      fitSummary = object.fitSummary ?? object.agentSummary;

      if (object.recommendedResumeName) {
        const matchedRv = resumeVariants.find(
          (r) =>
            r.name.toLowerCase() ===
            object.recommendedResumeName?.trim().toLowerCase()
        );
        if (matchedRv) {
          recommendedResumeVariantId = matchedRv.id;
        }
      }
    } catch {
      const fallback = computeDeterministicFitScore(extracted, searchConfig, gateInfo);
      fitScore = fallback.fitScore;
      matchBreakdown = {
        ...fallback.matchBreakdown,
        connectionAndAffinity: conv.conversionScore,
      };
      agentSummary = fallback.agentSummary;
      agentRationale = fallback.agentRationale;
      matchStrengths = fallback.matchStrengths;
      matchGaps = fallback.matchGaps;
      fitSummary = fallback.agentSummary;
    }
  } else {
    const fallback = computeDeterministicFitScore(extracted, searchConfig, gateInfo);
    fitScore = fallback.fitScore;
    matchBreakdown = {
      ...fallback.matchBreakdown,
      connectionAndAffinity: conv.conversionScore,
    };
    agentSummary = fallback.agentSummary;
    agentRationale = fallback.agentRationale;
    matchStrengths = fallback.matchStrengths;
    matchGaps = fallback.matchGaps;
    fitSummary = fallback.agentSummary;
  }

  // 3. Combined Priority Score (`fitWeight * fit + conversionWeight * conversion`)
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

  const priorityScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (fitWeight / weightSum) * fitScore +
          (conversionWeight / weightSum) * conv.conversionScore
      )
    )
  );

  return {
    extracted,
    affinity,
    fitScore,
    conversionScore: conv.conversionScore,
    priorityScore,
    matchBreakdown,
    scoreExplanations: {
      fitSummary,
      conversionSummary: conv.conversionSummary,
      eaGateFlags: gateInfo.flags,
      precedentsUsed: precedents.positive.length + precedents.negative.length,
    },
    agentSummary,
    agentRationale,
    matchStrengths,
    matchGaps,
    recommendedResumeVariantId,
    embeddingLiteral,
  };
}

export interface BatchScoreInputItem {
  id: string;
  title: string;
  company: string;
  location: string;
  remoteVerification: RemoteVerification;
  employmentType: EmploymentType;
  healthcareStatus: HealthcareStatus;
  employerKind: EmployerKind;
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
  compRawText: string | null;
  benefitsSummary: string | null;
  description: string;
  conversionScore: number;
  connectionSummary: string | null;
  bestConnectionTier: ConnectionTier;
  eaGateFlags: string[];
  capScore: number | null;
}

export interface BatchScoreResultItem {
  id: string;
  fitScore: number;
  priorityScore: number;
  matchBreakdown: MatchBreakdown;
  agentSummary: string;
  agentRationale: string;
  matchStrengths: string[];
  matchGaps: string[];
  remoteVerification: RemoteVerification;
  employmentType: EmploymentType;
  healthcareStatus: HealthcareStatus;
  employerKind: EmployerKind;
  recommendedResumeVariantId: string | null;
}

/**
 * High-throughput Batched Dual-Axis Scorer:
 * Evaluates up to 10–12 jobs in a SINGLE OpenRouter `balanced` (`google/gemini-4-hydrogen`)
 * structured JSON call — ~10x faster and ~6x cheaper than 2 individual LLM calls per job.
 */
export async function batchScoreJobsWithLlm(params: {
  userId: string;
  items: BatchScoreInputItem[];
  searchConfig: JobsSearchConfigSnapshot;
  memoryRules: Array<{ sentiment: string; summary: string; evidenceCount: number }>;
  dealbreakers: Array<{ rule: string; severity: string }>;
  resumeVariants: Array<{ id: string; name: string; isDefault: boolean }>;
}): Promise<Map<string, BatchScoreResultItem>> {
  const results = new Map<string, BatchScoreResultItem>();
  if (params.items.length === 0 || !isOpenRouterConfigured()) {
    return results;
  }

  const { userId, items, searchConfig, memoryRules, dealbreakers, resumeVariants } = params;
  const defaultResumeId =
    resumeVariants.find((r) => r.isDefault)?.id ?? resumeVariants[0]?.id ?? null;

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

  const memorySection =
    memoryRules.length > 0
      ? memoryRules
          .slice(0, 10)
          .map((r) => `- [${r.sentiment.toUpperCase()} x${r.evidenceCount}] ${r.summary}`)
          .join("\n")
      : "None yet.";

  const dealbreakerSection =
    dealbreakers.length > 0
      ? dealbreakers
          .slice(0, 8)
          .map((d) => `- [${d.severity.toUpperCase()}] ${d.rule}`)
          .join("\n")
      : "None.";

  const jobsBlock = items
    .map((item, idx) =>
      [
        `[JOB ${idx}]`,
        `Title: ${item.title} | Company: ${item.company}`,
        `Location: ${item.location} | Remote: ${item.remoteVerification} | Employment: ${item.employmentType} | Healthcare: ${item.healthcareStatus} | Employer: ${item.employerKind}`,
        `Comp: ${item.salaryMinUsd ?? "?"}-${item.salaryMaxUsd ?? "?"} USD (${item.compRawText ?? "unlisted"}) | Benefits: ${item.benefitsSummary ?? "unlisted"}`,
        `Affinity: ${item.bestConnectionTier} (${item.connectionSummary ?? "Cold"}) | Flags: ${item.eaGateFlags.join("; ") || "None"}`,
        `Excerpt: ${item.description.replace(/\s+/g, " ").slice(0, 850)}`,
      ].join("\n")
    )
    .join("\n\n");

  try {
    const { object } = await generateStructuredJson({
      tier: "balanced",
      feature: "job_batch_dual_axis_score",
      userId,
      zdr: true,
      schema: batchDualAxisScoringSchema,
      schemaName: "BatchJobFitEvaluation",
      temperature: 0.2,
      maxOutputTokens: 8192,
      system: [
        "You are BagChase's Dual-Axis Job Fit Evaluator.",
        "Evaluate EVERY job [JOB 0..N-1] against the candidate's Dream Job Prompt, rubric, dealbreakers, and active memory rules.",
        "Return one entry in `evaluations` for every input index.",
        "Be honest and strict about red flags (VA/staffing agencies, 1099 without healthcare, disguised hybrid/onsite, pay below floor, non-matching roles).",
        "Score across ALL industries fairly — do NOT favor tech startups over healthcare, finance, enterprise, insurance, consumer, or nonprofits unless the candidate asked for tech.",
        "Keep `agentSummary` crisp (1 sentence <= 180 chars) and `agentRationale` concise (1–2 sentences).",
      ].join("\n"),
      prompt: [
        `DREAM JOB PROMPT:\n${searchConfig.dreamJobPrompt || "Remote W-2 full-time Executive Assistant with healthcare benefits and direct-hire employer."}`,
        `MUST-HAVES: ${searchConfig.dreamJobRubric.mustHaves.join(" | ") || "Remote, W-2, Healthcare, Direct Hire"}`,
        `RED FLAGS: ${searchConfig.dreamJobRubric.redFlags.join(" | ") || "VA agency, 1099, hybrid trap"}`,
        `COMP FLOOR: $${searchConfig.compFloorUsd.toLocaleString("en-US")}/yr · TARGET: $${searchConfig.compTargetUsd.toLocaleString("en-US")}/yr`,
        `ACTIVE MEMORY RULES:\n${memorySection}`,
        `DEALBREAKERS:\n${dealbreakerSection}`,
        `RESUME VARIANTS: ${resumeVariants.map((r) => r.name).join(", ") || "Default Resume"}`,
        `\nJOBS TO EVALUATE:\n${jobsBlock}`,
      ].join("\n"),
    });

    for (const ev of object.evaluations) {
      const item = items[ev.index];
      if (!item) continue;

      let fitScore = ev.fitScore;
      if (item.capScore !== null) {
        fitScore = Math.min(fitScore, item.capScore);
      }
      fitScore = Math.max(0, Math.min(100, Math.round(fitScore)));

      const priorityScore = Math.max(
        0,
        Math.min(
          100,
          Math.round(
            (fitWeight / weightSum) * fitScore +
              (conversionWeight / weightSum) * item.conversionScore
          )
        )
      );

      let recommendedResumeVariantId = defaultResumeId;
      if (ev.recommendedResumeName) {
        const matchedRv = resumeVariants.find(
          (r) =>
            r.name.toLowerCase() === ev.recommendedResumeName?.trim().toLowerCase()
        );
        if (matchedRv) recommendedResumeVariantId = matchedRv.id;
      }

      results.set(item.id, {
        id: item.id,
        fitScore,
        priorityScore,
        matchBreakdown: {
          roleFit: ev.roleFit,
          compensationFit: ev.compensationFit,
          benefitsAndHealthcare: ev.benefitsAndHealthcare,
          remoteAndLocation: ev.remoteAndLocation,
          cultureAndRedFlags: ev.cultureAndRedFlags,
          connectionAndAffinity: item.conversionScore,
        },
        agentSummary: ev.agentSummary,
        agentRationale: ev.agentRationale,
        matchStrengths: ev.matchStrengths.slice(0, 4),
        matchGaps: Array.from(new Set([...item.eaGateFlags, ...ev.matchGaps])).slice(0, 5),
        remoteVerification: ev.remoteVerification ?? item.remoteVerification,
        employmentType: ev.employmentType ?? item.employmentType,
        healthcareStatus: ev.healthcareStatus ?? item.healthcareStatus,
        employerKind: ev.employerKind ?? item.employerKind,
        recommendedResumeVariantId,
      });
    }
  } catch {
    // Non-fatal: deterministic baseline scores remain intact on the DB rows
  }

  return results;
}
