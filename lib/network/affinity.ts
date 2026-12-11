import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CandidateAffiliations } from "@/components/onboarding/types";
import { normalizeDomain, tierRank } from "@/lib/network/data";
import type { AffinityReason, ConnectionTier } from "@/lib/network/types";

export interface DirectContactSnapshot {
  id: string;
  name: string;
  title: string;
  company: string;
  companyDomain: string | null;
  email: string | null;
  linkedinUrl: string | null;
  strength: number;
  pastCompanies?: string[];
}

export interface TargetPersonProfile {
  name: string;
  title?: string;
  company: string;
  companyDomain?: string | null;
  location?: string;
  email?: string | null;
  linkedinUrl?: string | null;
  pastEmployers?: string[];
  schools?: string[];
  communities?: string[];
  bioText?: string;
  signals?: string[];
  isAlreadyDirect1st?: boolean;
}

export interface MatchedBridgeEdge {
  bridgeContactId: string;
  bridgeName: string;
  bridgeCompany: string;
  bridgeStrength: number;
  relationLabel: string;
  weight: number;
  confidence: number;
}

export interface AffinityEvaluationResult {
  connectionTier: ConnectionTier;
  affinityScore: number;
  affinityReasons: AffinityReason[];
  sharedContext: string;
  icebreakerHook: string;
  matchedBridges: MatchedBridgeEdge[];
  matchedDirectContactId: string | null;
}

const CORPORATE_SUFFIX_RE =
  /\b(inc\.?|llc\.?|ltd\.?|corp\.?|corporation|co\.?|company|group|holdings|technologies|labs|hq)\b/gi;

export function normalizeOrgName(raw?: string | null): string {
  return (raw ?? "")
    .toLowerCase()
    .replace(CORPORATE_SUFFIX_RE, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Word-boundary safe matching so short acronyms like "SMU" or "UT"
 * do not falsely match substrings inside unrelated words.
 */
function textContainsTerm(haystack: string, rawTerm: string): boolean {
  const term = rawTerm.trim();
  if (!term || !haystack) return false;
  const escaped = escapeRegExp(term);
  const re = new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, "i");
  return re.test(haystack);
}

function sameCompany(
  companyA?: string | null,
  domainA?: string | null,
  companyB?: string | null,
  domainB?: string | null
): boolean {
  const dA = normalizeDomain(domainA);
  const dB = normalizeDomain(domainB);
  if (dA && dB && dA === dB) return true;
  const nA = normalizeOrgName(companyA);
  const nB = normalizeOrgName(companyB);
  if (!nA || !nB || nA.length < 2 || nB.length < 2) return false;
  return nA === nB || (nA.length >= 4 && nB.includes(nA)) || (nB.length >= 4 && nA.includes(nB));
}

function parseCandidateAffiliations(raw: unknown): CandidateAffiliations {
  const empty: CandidateAffiliations = {
    schools: [],
    pastEmployers: [],
    cities: [],
    communities: [],
  };
  if (!raw || typeof raw !== "object") return empty;
  const obj = raw as Record<string, unknown>;

  const schools = Array.isArray(obj.schools)
    ? obj.schools
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
        .map((s) => ({
          name: String(s.name ?? "").trim(),
          aliases: Array.isArray(s.aliases)
            ? s.aliases.map((a) => String(a).trim()).filter(Boolean)
            : [],
          degree: typeof s.degree === "string" ? s.degree.trim() : undefined,
          years: typeof s.years === "string" ? s.years.trim() : undefined,
        }))
        .filter((s) => s.name.length > 0)
    : [];

  const pastEmployers = Array.isArray(obj.pastEmployers)
    ? obj.pastEmployers
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map((e) => ({
          name: String(e.name ?? "").trim(),
          aliases: Array.isArray(e.aliases)
            ? e.aliases.map((a) => String(a).trim()).filter(Boolean)
            : [],
          role: typeof e.role === "string" ? e.role.trim() : undefined,
          years: typeof e.years === "string" ? e.years.trim() : undefined,
        }))
        .filter((e) => e.name.length > 0)
    : [];

  const cities = Array.isArray(obj.cities)
    ? obj.cities.map((c) => String(c).trim()).filter(Boolean)
    : [];

  const communities = Array.isArray(obj.communities)
    ? obj.communities.map((c) => String(c).trim()).filter(Boolean)
    : [];

  return { schools, pastEmployers, cities, communities };
}

/**
 * Pure 4-tier Connection & Affinity evaluator.
 *
 * Hierarchy:
 * 1. `direct_1st`          — Target is a 1st-degree contact (Connections.csv / Gmail)
 * 2. `inferred_2nd_bridge` — A 1st-degree contact works at target's company or shares a past employer
 * 3. `shared_affinity`     — Target shares a school, past employer, city, or community with `profiles.affiliations` (e.g. SMU)
 * 4. `cold`                — No known connection or affiliation
 */
export function evaluateContactAffinity(
  target: TargetPersonProfile,
  directContacts: DirectContactSnapshot[],
  rawAffiliations: CandidateAffiliations | unknown
): AffinityEvaluationResult {
  const affiliations = parseCandidateAffiliations(rawAffiliations);
  const reasons: AffinityReason[] = [];
  const seenReasonKeys = new Set<string>();

  const pushReason = (reason: AffinityReason) => {
    const key = `${reason.kind}:${reason.label.toLowerCase()}`;
    if (!seenReasonKeys.has(key)) {
      seenReasonKeys.add(key);
      reasons.push(reason);
    }
  };

  // Build searchable corpus for target
  const targetCorpusParts = [
    target.title ?? "",
    target.company ?? "",
    target.location ?? "",
    ...(target.pastEmployers ?? []),
    ...(target.schools ?? []),
    ...(target.communities ?? []),
    target.bioText ?? "",
    ...(target.signals ?? []),
  ];
  const targetCorpus = targetCorpusParts.join(" | ");
  const targetSchoolsText = [
    ...(target.schools ?? []),
    target.bioText ?? "",
  ].join(" | ");
  const targetEmployersText = [
    target.company ?? "",
    ...(target.pastEmployers ?? []),
    target.bioText ?? "",
  ].join(" | ");

  const targetLinkedIn = target.linkedinUrl?.trim().toLowerCase() || null;
  const targetEmail = target.email?.trim().toLowerCase() || null;
  const targetNameLower = target.name.trim().toLowerCase();

  // 1. Check for direct 1st-degree match
  let matchedDirect: DirectContactSnapshot | null = null;
  for (const dc of directContacts) {
    if (
      (targetLinkedIn &&
        dc.linkedinUrl &&
        dc.linkedinUrl.toLowerCase() === targetLinkedIn) ||
      (targetEmail && dc.email && dc.email.toLowerCase() === targetEmail) ||
      (targetNameLower &&
        dc.name.trim().toLowerCase() === targetNameLower &&
        sameCompany(target.company, target.companyDomain, dc.company, dc.companyDomain))
    ) {
      matchedDirect = dc;
      break;
    }
  }

  // 2. Check for 1st-degree bridges (same current company OR shared past employer)
  const matchedBridges: MatchedBridgeEdge[] = [];
  const seenBridgeIds = new Set<string>();

  for (const dc of directContacts) {
    if (matchedDirect && dc.id === matchedDirect.id) continue;
    if (seenBridgeIds.has(dc.id)) continue;

    // 2a. 1st-degree contact currently works at target's company
    if (
      sameCompany(
        target.company,
        target.companyDomain,
        dc.company,
        dc.companyDomain
      )
    ) {
      seenBridgeIds.add(dc.id);
      const relationLabel = `${dc.name} currently works at ${target.company}${dc.title ? ` (${dc.title})` : ""}`;
      matchedBridges.push({
        bridgeContactId: dc.id,
        bridgeName: dc.name,
        bridgeCompany: dc.company,
        bridgeStrength: dc.strength,
        relationLabel,
        weight: Math.min(96, Math.max(68, Math.round(dc.strength * 0.95))),
        confidence: 88,
      });
      continue;
    }

    // 2b. 1st-degree contact's company appears in target's past employers / bio
    const dcCompanyNorm = normalizeOrgName(dc.company);
    if (
      dcCompanyNorm.length >= 3 &&
      (target.pastEmployers ?? []).some((pe) =>
        sameCompany(pe, null, dc.company, dc.companyDomain)
      )
    ) {
      seenBridgeIds.add(dc.id);
      const relationLabel = `Both worked at ${dc.company} (via ${dc.name})`;
      matchedBridges.push({
        bridgeContactId: dc.id,
        bridgeName: dc.name,
        bridgeCompany: dc.company,
        bridgeStrength: dc.strength,
        relationLabel,
        weight: Math.min(86, Math.max(58, Math.round(dc.strength * 0.85))),
        confidence: 74,
      });
    }
  }

  matchedBridges.sort((a, b) => b.weight - a.weight);
  const topBridges = matchedBridges.slice(0, 4);

  // 3. Always evaluate Shared Affiliations (SMU schools, past employers, cities, communities)
  //    Even direct/bridge contacts benefit from surfacing SMU affinity icebreakers!
  let sharedAffiliationPoints = 0;

  for (const school of affiliations.schools) {
    const terms = [school.name, ...school.aliases].filter((t) => t.length >= 2);
    const matchedTerm = terms.find((t) => textContainsTerm(targetSchoolsText, t));
    if (matchedTerm) {
      const displayShort =
        school.aliases.find((a) => a.length >= 2 && a.length <= 10) ||
        school.name;
      pushReason({
        kind: "school",
        label: `${displayShort} alum`,
        detail: `Shared alma mater: ${school.name}${school.years ? ` (${school.years})` : ""}`,
      });
      sharedAffiliationPoints += 48;
    }
  }

  for (const employer of affiliations.pastEmployers) {
    const terms = [employer.name, ...employer.aliases].filter(
      (t) => t.length >= 2
    );
    const matchedTerm = terms.find((t) =>
      textContainsTerm(targetEmployersText, t)
    );
    if (matchedTerm) {
      const displayShort =
        employer.aliases.find((a) => a.length >= 2 && a.length <= 16) ||
        employer.name;
      pushReason({
        kind: "past_employer",
        label: `Worked at ${displayShort}`,
        detail: `Shared past employer: ${employer.name}${employer.role ? ` (you: ${employer.role})` : ""}`,
      });
      sharedAffiliationPoints += 44;
    }
  }

  for (const community of affiliations.communities) {
    if (community.length >= 3 && textContainsTerm(targetCorpus, community)) {
      pushReason({
        kind: "community",
        label: community,
        detail: `Shared community / organization: ${community}`,
      });
      sharedAffiliationPoints += 36;
    }
  }

  for (const city of affiliations.cities) {
    const cityPrimary = city.split(",")[0]?.trim() ?? "";
    if (
      cityPrimary.length >= 3 &&
      textContainsTerm(target.location || targetCorpus, cityPrimary)
    ) {
      pushReason({
        kind: "city",
        label: cityPrimary,
        detail: `Shared metro area: ${city}`,
      });
      sharedAffiliationPoints += 24;
    }
  }

  // 4. Synthesize final tier, score, and opener
  if (target.isAlreadyDirect1st || matchedDirect) {
    pushReason({
      kind: "direct_colleague",
      label: "1st-Degree Connection",
      detail: matchedDirect
        ? `Direct 1st-degree contact at ${matchedDirect.company || target.company}`
        : `Direct 1st-degree connection at ${target.company}`,
    });

    const baseScore = Math.max(85, matchedDirect?.strength ?? 86);
    const affinityScore = Math.min(
      99,
      baseScore + (sharedAffiliationPoints > 0 ? 6 : 0)
    );
    const sharedContext = reasons.map((r) => r.detail).slice(0, 2).join(" · ");
    return {
      connectionTier: "direct_1st",
      affinityScore,
      affinityReasons: reasons,
      sharedContext: sharedContext || `1st-degree connection at ${target.company}`,
      icebreakerHook:
        reasons.find((r) => r.kind === "school" || r.kind === "past_employer")
          ?.detail ?? `Direct 1st-degree connection at ${target.company}`,
      matchedBridges: topBridges,
      matchedDirectContactId: matchedDirect?.id ?? null,
    };
  }

  if (topBridges.length > 0) {
    const best = topBridges[0];
    pushReason({
      kind: "bridge",
      label: `Via ${best.bridgeName}`,
      detail: best.relationLabel,
    });
    const affinityScore = Math.min(
      90,
      Math.max(
        65,
        Math.round(best.weight * 0.85) + (sharedAffiliationPoints > 0 ? 8 : 0)
      )
    );
    return {
      connectionTier: "inferred_2nd_bridge",
      affinityScore,
      affinityReasons: reasons,
      sharedContext: best.relationLabel,
      icebreakerHook: `Warm intro possible via ${best.bridgeName} (${best.relationLabel})`,
      matchedBridges: topBridges,
      matchedDirectContactId: null,
    };
  }

  if (sharedAffiliationPoints > 0 && reasons.length > 0) {
    // Nonzero shared-affinity score (45–85) so SMU-style matches surface strongly
    const affinityScore = Math.min(85, Math.max(45, 25 + sharedAffiliationPoints));
    const top = reasons[0];
    return {
      connectionTier: "shared_affinity",
      affinityScore,
      affinityReasons: reasons,
      sharedContext: reasons.map((r) => r.detail).join(" · "),
      icebreakerHook: `Open with your shared ${top.label} connection (${top.detail})`,
      matchedBridges: [],
      matchedDirectContactId: null,
    };
  }

  // Tier 4: Cold
  const hookScore =
    target.signals && target.signals.length > 0
      ? Math.min(25, 10 + target.signals.length * 5)
      : 5;

  return {
    connectionTier: "cold",
    affinityScore: hookScore,
    affinityReasons: [],
    sharedContext:
      target.signals?.[0] ??
      `Decision-maker at ${target.company}`,
    icebreakerHook:
      target.signals?.[0] ??
      `Lead with a crisp company hook for ${target.company}`,
    matchedBridges: [],
    matchedDirectContactId: null,
  };
}

/**
 * Loads ALL 1st-degree contacts for a user (paginated in chunks of 1,000 so
 * users with 2,000+ imported LinkedIn connections never get truncated).
 */
export async function loadAllDirectContacts(
  supabase: SupabaseClient,
  userId: string
): Promise<DirectContactSnapshot[]> {
  const PAGE_SIZE = 1000;
  const results: DirectContactSnapshot[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from("contacts")
      .select(
        "id, name, title, company, company_domain, email, linkedin_url, strength"
      )
      .eq("user_id", userId)
      .eq("connection_tier", "direct_1st")
      .order("strength", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error || !Array.isArray(data) || data.length === 0) {
      break;
    }

    for (const row of data) {
      results.push({
        id: String(row.id),
        name: String(row.name ?? ""),
        title: String(row.title ?? ""),
        company: String(row.company ?? ""),
        companyDomain:
          typeof row.company_domain === "string" ? row.company_domain : null,
        email: typeof row.email === "string" ? row.email : null,
        linkedinUrl:
          typeof row.linkedin_url === "string" ? row.linkedin_url : null,
        strength: typeof row.strength === "number" ? row.strength : 70,
      });
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return results;
}

/**
 * Loads a user's `profiles.affiliations` JSON safely.
 */
export async function loadUserAffiliations(
  supabase: SupabaseClient,
  userId: string
): Promise<CandidateAffiliations> {
  const { data } = await supabase
    .from("profiles")
    .select("affiliations")
    .eq("id", userId)
    .maybeSingle();

  return parseCandidateAffiliations(data?.affiliations);
}

function conversionScoreForTier(
  tier: ConnectionTier,
  hasVerifiedEmail: boolean,
  affinityScore: number
): number {
  let base: number;
  switch (tier) {
    case "direct_1st":
      base = 82;
      break;
    case "inferred_2nd_bridge":
      base = 68;
      break;
    case "shared_affinity":
      base = Math.min(64, Math.max(46, Math.round(affinityScore * 0.72)));
      break;
    case "cold":
    default:
      base = 28;
      break;
  }
  return Math.min(100, base + (hasVerifiedEmail ? 14 : 0));
}

/**
 * Cross-references a user's contacts against active `opportunities` and `discovered_jobs`
 * for a given company/domain (or all active opportunities when omitted), updating
 * `best_connection_tier`, `connection_summary`, `conversion_score`, and `priority_score`.
 */
export async function refreshOpportunityConnectionTiers(
  supabase: SupabaseClient,
  userId: string,
  filter?: { company?: string; companyDomain?: string | null; opportunityId?: string }
): Promise<{ updatedOpportunities: number; updatedJobs: number }> {
  // Fetch target opportunities
  let oppQuery = supabase
    .from("opportunities")
    .select("id, company, company_domain, fit_score, best_connection_tier")
    .eq("user_id", userId);

  if (filter?.opportunityId) {
    oppQuery = oppQuery.eq("id", filter.opportunityId);
  }

  const { data: opps } = await oppQuery;
  const oppList = (opps ?? []).filter((o) => {
    if (!filter?.company && !filter?.companyDomain) return true;
    if (filter?.opportunityId) return true;
    return sameCompany(
      o.company,
      o.company_domain,
      filter.company,
      filter.companyDomain
    );
  });

  if (oppList.length === 0) {
    return { updatedOpportunities: 0, updatedJobs: 0 };
  }

  // Load contacts (paginated) for matching
  const PAGE_SIZE = 1000;
  const allContacts: Array<{
    id: string;
    name: string;
    company: string;
    company_domain: string | null;
    target_company: string | null;
    opportunity_id: string | null;
    connection_tier: ConnectionTier;
    affinity_score: number;
    affinity_reasons: unknown;
    email_verification_status: string;
  }> = [];
  let offset = 0;
  while (true) {
    const { data, error } = await supabase
      .from("contacts")
      .select(
        "id, name, company, company_domain, target_company, opportunity_id, connection_tier, affinity_score, affinity_reasons, email_verification_status"
      )
      .eq("user_id", userId)
      .range(offset, offset + PAGE_SIZE - 1);
    if (error || !Array.isArray(data) || data.length === 0) break;
    for (const row of data) {
      allContacts.push({
        id: String(row.id),
        name: String(row.name ?? ""),
        company: String(row.company ?? ""),
        company_domain: row.company_domain ? String(row.company_domain) : null,
        target_company: row.target_company ? String(row.target_company) : null,
        opportunity_id: row.opportunity_id ? String(row.opportunity_id) : null,
        connection_tier: (row.connection_tier as ConnectionTier) ?? "cold",
        affinity_score: Number(row.affinity_score ?? 0),
        affinity_reasons: row.affinity_reasons,
        email_verification_status: String(
          row.email_verification_status ?? "unverified"
        ),
      });
    }
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  let updatedOpportunities = 0;

  for (const opp of oppList) {
    const matching = allContacts.filter(
      (c) =>
        c.opportunity_id === opp.id ||
        sameCompany(c.company, c.company_domain, opp.company, opp.company_domain) ||
        sameCompany(
          c.target_company,
          c.company_domain,
          opp.company,
          opp.company_domain
        )
    );

    if (matching.length === 0) continue;

    matching.sort((a, b) => {
      const rankDiff =
        tierRank(b.connection_tier) - tierRank(a.connection_tier);
      if (rankDiff !== 0) return rankDiff;
      return b.affinity_score - a.affinity_score;
    });

    const best = matching[0];
    const hasVerified = matching.some(
      (m) =>
        m.email_verification_status === "valid" ||
        m.email_verification_status === "accept_all"
    );
    const convScore = conversionScoreForTier(
      best.connection_tier,
      hasVerified,
      best.affinity_score
    );
    const fitScore = Number(opp.fit_score ?? 70);
    const priorityScore = Math.round(fitScore * 0.65 + convScore * 0.35);

    const reasons = Array.isArray(best.affinity_reasons)
      ? (best.affinity_reasons as Array<{ label?: string }>)
      : [];
    const summary =
      best.connection_tier === "direct_1st"
        ? `1st-degree: ${best.name}${matching.length > 1 ? ` + ${matching.length - 1} more` : ""}`
        : best.connection_tier === "inferred_2nd_bridge"
          ? `2nd-degree bridge to ${best.name}`
          : best.connection_tier === "shared_affinity"
            ? `Shared affinity (${reasons[0]?.label ?? "background"}): ${best.name}`
            : `${matching.length} decision-maker${matching.length === 1 ? "" : "s"} researched`;

    const { error } = await supabase
      .from("opportunities")
      .update({
        best_connection_tier: best.connection_tier,
        connection_summary: summary,
        conversion_score: convScore,
        priority_score: priorityScore,
      })
      .eq("id", opp.id)
      .eq("user_id", userId);

    if (!error) updatedOpportunities++;
  }

  // Also refresh discovered_jobs in inbox matching imported/mined companies
  let updatedJobs = 0;
  const { data: inboxJobs } = await supabase
    .from("discovered_jobs")
    .select("id, company, company_domain, fit_score")
    .eq("user_id", userId)
    .eq("status", "inbox")
    .eq("is_expired", false)
    .limit(200);

  for (const job of inboxJobs ?? []) {
    if (
      (filter?.company || filter?.companyDomain) &&
      !sameCompany(
        job.company,
        job.company_domain,
        filter?.company,
        filter?.companyDomain
      )
    ) {
      continue;
    }

    const matching = allContacts.filter(
      (c) =>
        sameCompany(c.company, c.company_domain, job.company, job.company_domain) ||
        sameCompany(
          c.target_company,
          c.company_domain,
          job.company,
          job.company_domain
        )
    );
    if (matching.length === 0) continue;

    matching.sort(
      (a, b) =>
        tierRank(b.connection_tier) - tierRank(a.connection_tier) ||
        b.affinity_score - a.affinity_score
    );
    const best = matching[0];
    const hasVerified = matching.some(
      (m) => m.email_verification_status === "valid"
    );
    const convScore = conversionScoreForTier(
      best.connection_tier,
      hasVerified,
      best.affinity_score
    );
    const fitScore = Number(job.fit_score ?? 70);
    const priorityScore = Math.round(fitScore * 0.65 + convScore * 0.35);

    const { error } = await supabase
      .from("discovered_jobs")
      .update({
        best_connection_tier: best.connection_tier,
        connection_summary:
          best.connection_tier === "direct_1st"
            ? `1st-degree: ${best.name}`
            : best.connection_tier === "inferred_2nd_bridge"
              ? `2nd-deg bridge: ${best.name}`
              : best.connection_tier === "shared_affinity"
                ? `Shared affinity: ${best.name}`
                : null,
        conversion_score: convScore,
        priority_score: priorityScore,
      })
      .eq("id", job.id)
      .eq("user_id", userId);

    if (!error) updatedJobs++;
  }

  return { updatedOpportunities, updatedJobs };
}
