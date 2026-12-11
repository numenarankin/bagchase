import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import Exa from "exa-js";
import { z } from "zod";
import { generateStructuredJson } from "@/lib/ai/openrouter";
import {
  getEnv,
  isComposioConfigured,
  isFirecrawlConfigured,
  isOpenRouterConfigured,
} from "@/lib/env";
import {
  evaluateContactAffinity,
  loadAllDirectContacts,
  loadUserAffiliations,
  refreshOpportunityConnectionTiers,
} from "@/lib/network/affinity";
import {
  computeInitials,
  extractLinkedInHandle,
  inferRoleCategoryFromTitle,
  mapDbContactToNetworkContact,
  normalizeDomain,
  type DbContactRow,
} from "@/lib/network/data";
import { findAndVerifyContactEmail } from "@/lib/network/hunter";
import type { ContactPersona, NetworkContact } from "@/lib/network/types";
import {
  assertSafeExternalUrlResolved,
  decryptSecret,
} from "@/lib/security/encryption";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { recordExternalApiUsage } from "@/lib/usage/ledger";

const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
const COMPOSIO_BASE_URL = "https://backend.composio.dev/api/v3";

export interface CompanyDossier {
  companyDomain: string;
  companyName: string;
  companyStage: string | null;
  summary: string;
  recentSignals: string[];
  outreachHooks: string[];
  cached: boolean;
}

export interface DiscoverDecisionMakersInput {
  company: string;
  companyDomain?: string | null;
  role?: string;
  opportunityId?: string | null;
  maxContacts?: number;
  verifyEmails?: boolean;
}

export interface DiscoverDecisionMakersResult {
  dossier: CompanyDossier;
  contacts: NetworkContact[];
  discoveredCount: number;
  verifiedCount: number;
  exaConfigured: boolean;
  warnings: string[];
}

const companyHooksSchema = z.object({
  companyStage: z.string().nullable().default(null),
  summary: z.string().default(""),
  recentSignals: z.array(z.string()).max(4).default([]),
  outreachHooks: z.array(z.string()).max(3).default([]),
});

const personExtractSchema = z.object({
  people: z
    .array(
      z.object({
        name: z.string(),
        title: z.string().max(120).default(""),
        location: z.string().default(""),
        linkedinUrl: z.string().default(""),
        pastEmployers: z.array(z.string()).max(8).default([]),
        schools: z.array(z.string()).max(5).default([]),
        communities: z.array(z.string()).max(5).default([]),
        persona: z
          .enum([
            "target_exec",
            "chief_of_staff",
            "hiring_manager",
            "recruiter",
            "warm_bridge",
            "peer",
          ])
          .default("target_exec"),
        signals: z.array(z.string()).max(3).default([]),
      })
    )
    .max(6),
});

async function resolveExaApiKey(userId?: string): Promise<string | null> {
  if (userId) {
    const admin = tryCreateAdminSupabaseClient();
    if (admin) {
      const { data: integ } = await admin
        .from("connected_integrations")
        .select("id")
        .eq("user_id", userId)
        .eq("provider", "exa_network")
        .maybeSingle();

      if (integ?.id) {
        const { data: secretRow } = await admin
          .from("integration_secrets")
          .select("encrypted_api_key")
          .eq("integration_id", integ.id)
          .maybeSingle();

        if (secretRow?.encrypted_api_key) {
          try {
            const decrypted = decryptSecret(secretRow.encrypted_api_key);
            if (decrypted.trim()) return decrypted.trim();
          } catch {
            // Fall through to env key
          }
        }
      }
    }
  }
  return getEnv().exaApiKey ?? null;
}

function guessDomainFromCompany(company: string): string {
  const slug = company
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|co|company|hq|labs)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
  return slug ? `${slug}.com` : "company.com";
}

/**
 * Optional Firecrawl / Composio Firecrawl fallback for scraping a company's
 * about/team page when Exa contents are thin.
 */
async function scrapeWithFirecrawlFallback(
  targetUrl: string,
  userId?: string
): Promise<string> {
  try {
    await assertSafeExternalUrlResolved(targetUrl);
  } catch {
    return "";
  }

  const env = getEnv();

  if (isFirecrawlConfigured() && env.firecrawlApiKey) {
    try {
      const res = await fetch("https://api.firecrawl.dev/v1/scrape", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.firecrawlApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url: targetUrl,
          formats: ["markdown"],
          onlyMainContent: true,
        }),
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: { markdown?: string } };
        return (json.data?.markdown ?? "").slice(0, 6000);
      }
    } catch {
      // Non-fatal fallback
    }
  }

  if (isComposioConfigured() && env.composioApiKey) {
    try {
      const res = await fetch(
        `${COMPOSIO_BASE_URL}/tools/execute/FIRECRAWL_SCRAPE`,
        {
          method: "POST",
          headers: {
            "x-api-key": env.composioApiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            connected_account_id: "instant_account",
            user_id: userId ?? "bagchase",
            arguments: {
              url: targetUrl,
              formats: ["markdown"],
              onlyMainContent: true,
            },
          }),
          cache: "no-store",
        }
      );

      await recordExternalApiUsage({
        userId: userId ?? null,
        provider: "composio",
        endpoint: "/v3/tools/execute/FIRECRAWL_SCRAPE",
        requestUnits: 1,
        estimatedCostUsd: 0.005,
        metadata: { targetUrl, status: res.status },
      });

      if (res.ok) {
        const json = (await res.json()) as {
          data?: { markdown?: string; data?: { markdown?: string } };
        };
        return (
          json.data?.markdown ??
          json.data?.data?.markdown ??
          ""
        ).slice(0, 6000);
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return "";
}

/**
 * Fetches or refreshes a 10-day cached Exa company dossier in `company_profiles`.
 */
export async function enrichCompanyDossier(
  company: string,
  companyDomain?: string | null,
  userId?: string
): Promise<CompanyDossier> {
  const domain = normalizeDomain(companyDomain) ?? guessDomainFromCompany(company);
  const admin = tryCreateAdminSupabaseClient();

  // 1. Check 10-day cache in company_profiles
  if (admin) {
    const { data: cached } = await admin
      .from("company_profiles")
      .select("*")
      .eq("company_domain", domain)
      .maybeSingle();

    if (cached?.refreshed_at) {
      const age = Date.now() - Date.parse(String(cached.refreshed_at));
      if (!Number.isNaN(age) && age < TEN_DAYS_MS) {
        return {
          companyDomain: domain,
          companyName: String(cached.company_name || company),
          companyStage: cached.company_stage ? String(cached.company_stage) : null,
          summary: String(cached.summary ?? ""),
          recentSignals: Array.isArray(cached.recent_signals)
            ? (cached.recent_signals as string[])
            : [],
          outreachHooks: Array.isArray(cached.outreach_hooks)
            ? (cached.outreach_hooks as string[])
            : [],
          cached: true,
        };
      }
    }
  }

  const exaKey = await resolveExaApiKey(userId);
  let rawSnippets: Array<{ title: string; url: string; text: string }> = [];

  if (exaKey) {
    try {
      const exa = new Exa(exaKey);
      const searchRes = await exa.searchAndContents(
        `${company} (${domain}) recent news funding leadership executive team`,
        {
          type: "auto",
          numResults: 5,
          text: { maxCharacters: 1800 },
        }
      );

      await recordExternalApiUsage({
        userId: userId ?? null,
        provider: "exa",
        endpoint: "/search/company-dossier",
        requestUnits: 1,
        estimatedCostUsd: 0.005,
        metadata: { company, domain, results: searchRes.results.length },
      });

      rawSnippets = searchRes.results.map((r) => ({
        title: r.title ?? "",
        url: r.url ?? "",
        text: (r.text ?? "").slice(0, 1600),
      }));
    } catch {
      // Fall through cleanly
    }
  }

  // Optional Firecrawl fallback if Exa returned thin context
  if (rawSnippets.length === 0 && domain) {
    const candidateUrl = `https://${domain}`;
    try {
      await assertSafeExternalUrlResolved(candidateUrl);
      const scraped = await scrapeWithFirecrawlFallback(candidateUrl, userId);
      if (scraped) {
        rawSnippets.push({
          title: `${company} Website`,
          url: candidateUrl,
          text: scraped.slice(0, 2000),
        });
      }
    } catch {
      // Blocked internal/unsafe or unresolvable domain — skip Firecrawl fallback
    }
  }

  let dossier: CompanyDossier = {
    companyDomain: domain,
    companyName: company,
    companyStage: null,
    summary:
      rawSnippets[0]?.text.slice(0, 260) ||
      `${company} (${domain})`,
    recentSignals: rawSnippets
      .slice(0, 3)
      .map((s) => s.title)
      .filter(Boolean),
    outreachHooks: rawSnippets
      .slice(0, 2)
      .map((s) => `Referenced ${company} update: ${s.title}`)
      .filter((h) => h.length > 25),
    cached: false,
  };

  if (rawSnippets.length > 0 && isOpenRouterConfigured()) {
    try {
      const corpus = rawSnippets
        .map((s, idx) => `[${idx + 1}] ${s.title} (${s.url})\n${s.text}`)
        .join("\n\n");

      const { object } = await generateStructuredJson({
        tier: "fast",
        zdr: true,
        userId: userId ?? null,
        feature: "network_company_dossier",
        schema: companyHooksSchema,
        schemaName: "CompanyDossier",
        system:
          "You extract truthful, concise executive outreach hooks and recent company signals from web snippets for a candidate targeting an Executive Assistant or operations role. Never invent funding rounds or news not present in the snippets.",
        prompt: `Company: ${company} (${domain})\n\nSnippets:\n${corpus.slice(0, 9000)}`,
        temperature: 0.1,
        maxOutputTokens: 4096,
      });

      dossier = {
        companyDomain: domain,
        companyName: company,
        companyStage: object.companyStage,
        summary: object.summary || dossier.summary,
        recentSignals:
          object.recentSignals.length > 0
            ? object.recentSignals
            : dossier.recentSignals,
        outreachHooks:
          object.outreachHooks.length > 0
            ? object.outreachHooks
            : dossier.outreachHooks,
        cached: false,
      };
    } catch {
      // Retain deterministic snippet dossier
    }
  }

  // Persist to shared company_profiles cache via service_role
  if (admin && rawSnippets.length > 0) {
    await admin.from("company_profiles").upsert(
      {
        company_domain: domain,
        company_name: company,
        company_stage: dossier.companyStage,
        summary: dossier.summary,
        recent_signals: dossier.recentSignals,
        outreach_hooks: dossier.outreachHooks,
        exa_raw: rawSnippets,
        refreshed_at: new Date().toISOString(),
      },
      { onConflict: "company_domain" }
    );
  }

  return dossier;
}

function parseNameAndTitleFromLinkedInTitle(rawTitle: string): {
  name: string;
  title: string;
} {
  // Common format: "Jane Doe - Chief of Staff at Acme | LinkedIn"
  const withoutSuffix = rawTitle
    .replace(/\s*\|\s*LinkedIn.*$/i, "")
    .trim();
  const parts = withoutSuffix.split(/\s+[-–—]\s+/);
  const name = (parts[0] ?? "").trim();
  const title = parts.slice(1).join(" · ").trim();
  return { name, title };
}

/**
 * Full Clay-style Decision-Maker Discovery & Enrichment Waterfall:
 * 1. Cached Exa company dossier (10d TTL)
 * 2. Check existing 1st-degree contacts at company (free)
 * 3. Exa people/LinkedIn search for Target Exec, Chief of Staff / Hiring Manager, Head of People / Recruiter
 * 4. Structured profile parsing (OpenRouter `fast` w/ ZDR + deterministic fallback)
 * 5. 4-Tier Affinity Engine against BOTH 1st-degree contacts AND `profiles.affiliations` (SMU test case!)
 * 6. Idempotent upsert into `contacts`, `opportunity_contacts`, and `contact_relationships`
 * 7. Optional Hunter.io (+ Composio fallback) email resolution & verification
 */
export async function discoverDecisionMakers(
  supabase: SupabaseClient,
  userId: string,
  input: DiscoverDecisionMakersInput
): Promise<DiscoverDecisionMakersResult> {
  const company = input.company.trim();
  const maxContacts = Math.min(6, Math.max(1, input.maxContacts ?? 3));
  const verifyEmails = input.verifyEmails ?? true;
  const warnings: string[] = [];

  if (input.opportunityId) {
    await supabase
      .from("opportunities")
      .update({ enrichment_status: "running" })
      .eq("id", input.opportunityId)
      .eq("user_id", userId);
  }

  const [dossier, directContacts, affiliations] = await Promise.all([
    enrichCompanyDossier(company, input.companyDomain, userId),
    loadAllDirectContacts(supabase, userId),
    loadUserAffiliations(supabase, userId),
  ]);

  const domain = dossier.companyDomain;
  const exaKey = await resolveExaApiKey(userId);
  const exaConfigured = Boolean(exaKey);

  // Build candidate profiles from Exa LinkedIn people search
  interface RawCandidate {
    name: string;
    title: string;
    location: string;
    linkedinUrl: string;
    pastEmployers: string[];
    schools: string[];
    communities: string[];
    persona: ContactPersona;
    bioText: string;
    signals: string[];
  }

  const discoveredRaw: RawCandidate[] = [];

  if (exaKey) {
    try {
      const exa = new Exa(exaKey);
      const roleHint = input.role?.trim() || "Executive Assistant";
      const query = `"${company}" ("CEO" OR "Founder" OR "COO" OR "Chief of Staff" OR "Head of People" OR "VP Operations" OR "Recruiting") ${roleHint.includes("Executive") ? "" : roleHint}`.trim();

      const searchRes = await exa.searchAndContents(query, {
        type: "auto",
        numResults: Math.min(8, maxContacts * 3),
        includeDomains: ["linkedin.com/in"],
        text: { maxCharacters: 1600 },
      });

      await recordExternalApiUsage({
        userId,
        provider: "exa",
        endpoint: "/search/decision-makers",
        requestUnits: 1,
        estimatedCostUsd: 0.008,
        metadata: { company, domain, results: searchRes.results.length },
      });

      const snippets = searchRes.results
        .filter((r) => Boolean(r.url && r.url.includes("linkedin.com/in")))
        .map((r) => ({
          title: r.title ?? "",
          url: r.url ?? "",
          text: (r.text ?? "").slice(0, 1500),
        }));

      if (snippets.length > 0 && isOpenRouterConfigured()) {
        try {
          const promptBody = snippets
            .map(
              (s, idx) =>
                `[${idx + 1}] URL: ${s.url}\nTitle: ${s.title}\nSnippet: ${s.text}`
            )
            .join("\n\n");

          const { object } = await generateStructuredJson({
            tier: "fast",
            zdr: true,
            userId,
            feature: "network_decision_maker_extract",
            schema: personExtractSchema,
            schemaName: "DecisionMakers",
            system: `You extract real decision-makers currently at ${company} from LinkedIn profile search snippets. Prioritize: 1) Target Executive (CEO/Founder/COO), 2) Chief of Staff / VP Operations / Hiring Manager, 3) Head of People / Talent / Recruiter. Extract ALL mentioned schools (including university acronyms like SMU), past employers, and location accurately so shared-affinity matching works. Never invent people or facts. title must be a concise job title only (max 120 chars, e.g. 'Founder & Managing Partner' or 'Chief of Staff'), never commentary or notes.`,
            prompt: `Target company: ${company}\nTarget role: ${roleHint}\nMax people: ${maxContacts}\n\nSnippets:\n${promptBody.slice(0, 12000)}`,
            temperature: 0.1,
            maxOutputTokens: 4096,
          });

          for (const p of object.people.slice(0, maxContacts)) {
            const matchingSnippet = snippets.find((s) =>
              p.linkedinUrl
                ? s.url.toLowerCase().includes(p.linkedinUrl.toLowerCase())
                : s.title.toLowerCase().includes(p.name.toLowerCase())
            );
            discoveredRaw.push({
              name: p.name.trim(),
              title: p.title.trim().slice(0, 120),
              location: p.location.trim(),
              linkedinUrl: p.linkedinUrl || matchingSnippet?.url || "",
              pastEmployers: p.pastEmployers,
              schools: p.schools,
              communities: p.communities,
              persona: p.persona,
              bioText: matchingSnippet?.text ?? "",
              signals: [...p.signals, ...dossier.outreachHooks.slice(0, 1)].slice(
                0,
                3
              ),
            });
          }
        } catch {
          // Fall back to deterministic extraction below
        }
      }

      if (discoveredRaw.length === 0 && snippets.length > 0) {
        for (const s of snippets.slice(0, maxContacts)) {
          const parsed = parseNameAndTitleFromLinkedInTitle(s.title);
          if (!parsed.name || parsed.name.length < 3) continue;
          const inferred = inferRoleCategoryFromTitle(parsed.title);
          discoveredRaw.push({
            name: parsed.name,
            title: (parsed.title || `Leadership at ${company}`).trim().slice(0, 120),
            location: "",
            linkedinUrl: s.url,
            pastEmployers: [],
            schools: [],
            communities: [],
            persona: inferred.persona,
            bioText: s.text,
            signals: dossier.outreachHooks.slice(0, 2),
          });
        }
      }
    } catch (err) {
      warnings.push(
        err instanceof Error
          ? `Exa search failed: ${err.message}`
          : "Exa search encountered an error."
      );
    }
  } else {
    warnings.push(
      "EXA_API_KEY is not configured yet — checked your existing 1st-degree network & affiliations only."
    );
  }

  // Upsert discovered contacts, run 4-tier affinity engine, wire relationships & Hunter emails
  const resultingContacts: NetworkContact[] = [];
  let verifiedCount = 0;

  for (const person of discoveredRaw) {
    if (!person.name) continue;
    const affinity = evaluateContactAffinity(
      {
        name: person.name,
        title: person.title,
        company,
        companyDomain: domain,
        location: person.location,
        linkedinUrl: person.linkedinUrl || null,
        pastEmployers: person.pastEmployers,
        schools: person.schools,
        communities: person.communities,
        bioText: person.bioText,
        signals: person.signals,
      },
      directContacts,
      affiliations
    );

    const roleMeta = inferRoleCategoryFromTitle(person.title);
    const persona = person.persona || roleMeta.persona;
    const linkedinUrl = person.linkedinUrl?.trim() || null;
    const linkedinHandle = extractLinkedInHandle(linkedinUrl);
    const strength =
      affinity.connectionTier === "direct_1st"
        ? Math.max(85, affinity.affinityScore)
        : affinity.connectionTier === "inferred_2nd_bridge"
          ? Math.max(70, affinity.affinityScore)
          : affinity.connectionTier === "shared_affinity"
            ? Math.max(55, affinity.affinityScore)
            : 45;

    // Idempotent check by linkedin_url or name+company
    let existingId: string | null = affinity.matchedDirectContactId;
    if (!existingId && linkedinUrl) {
      const { data: byUrl } = await supabase
        .from("contacts")
        .select("id")
        .eq("user_id", userId)
        .ilike("linkedin_url", linkedinUrl)
        .maybeSingle();
      if (byUrl?.id) existingId = String(byUrl.id);
    }

    let savedRow: DbContactRow | null = null;

    if (existingId) {
      const { data: existingRow } = await supabase
        .from("contacts")
        .select("sources, signals")
        .eq("id", existingId)
        .eq("user_id", userId)
        .maybeSingle();

      const mergedSources = Array.from(
        new Set([
          ...(Array.isArray(existingRow?.sources)
            ? (existingRow.sources as string[])
            : []),
          "exa",
        ])
      );

      const { data: updated } = await supabase
        .from("contacts")
        .update({
          title: person.title || undefined,
          company,
          company_domain: domain,
          target_company: company,
          location: person.location || undefined,
          connection_tier: affinity.connectionTier,
          affinity_score: affinity.affinityScore,
          affinity_reasons: affinity.affinityReasons,
          role_category: roleMeta.roleCategory,
          persona,
          strength,
          shared_context: affinity.sharedContext,
          target_role: input.role ?? "",
          opportunity_id: input.opportunityId ?? undefined,
          linkedin_url: linkedinUrl ?? undefined,
          linkedin_handle: linkedinHandle || undefined,
          sources: mergedSources,
          signals: person.signals,
          exa_enrichment: {
            pastEmployers: person.pastEmployers,
            schools: person.schools,
            communities: person.communities,
            dossierHooks: dossier.outreachHooks,
            enrichedAt: new Date().toISOString(),
          },
          preferred_bridge_id:
            affinity.matchedBridges[0]?.bridgeContactId ?? undefined,
        })
        .eq("id", existingId)
        .eq("user_id", userId)
        .select("*")
        .single();

      savedRow = (updated as DbContactRow | null) ?? null;
    } else {
      const { data: inserted } = await supabase
        .from("contacts")
        .insert({
          user_id: userId,
          name: person.name,
          initials: computeInitials(person.name),
          title: person.title,
          company,
          company_domain: domain,
          target_company: company,
          location: person.location,
          connection_tier: affinity.connectionTier,
          affinity_score: affinity.affinityScore,
          affinity_reasons: affinity.affinityReasons,
          role_category: roleMeta.roleCategory,
          persona,
          strength,
          shared_context: affinity.sharedContext,
          target_role: input.role ?? "",
          opportunity_id: input.opportunityId ?? null,
          outreach_status: "Not Contacted",
          linkedin_url: linkedinUrl,
          linkedin_handle: linkedinHandle || null,
          source: "exa",
          sources: ["exa"],
          signals: person.signals,
          exa_enrichment: {
            pastEmployers: person.pastEmployers,
            schools: person.schools,
            communities: person.communities,
            dossierHooks: dossier.outreachHooks,
            enrichedAt: new Date().toISOString(),
          },
          preferred_bridge_id:
            affinity.matchedBridges[0]?.bridgeContactId ?? null,
        })
        .select("*")
        .single();

      savedRow = (inserted as DbContactRow | null) ?? null;
    }

    if (!savedRow) continue;

    // Upsert inferred 2nd-degree bridge edges
    for (const bridge of affinity.matchedBridges) {
      await supabase.from("contact_relationships").upsert(
        {
          user_id: userId,
          bridge_contact_id: bridge.bridgeContactId,
          target_contact_id: savedRow.id,
          weight: bridge.weight,
          relation_label: bridge.relationLabel,
          source: "exa_overlap",
          confidence: bridge.confidence,
        },
        { onConflict: "user_id,bridge_contact_id,target_contact_id" }
      );
    }

    // Link to opportunity_contacts if an opportunityId was supplied
    if (input.opportunityId) {
      await supabase.from("opportunity_contacts").upsert(
        {
          user_id: userId,
          opportunity_id: input.opportunityId,
          contact_id: savedRow.id,
          persona,
          is_primary: resultingContacts.length === 0,
        },
        { onConflict: "opportunity_id,contact_id" }
      );
    }

    // Optional Hunter.io (+ Composio fallback) email resolution & verification
    if (verifyEmails) {
      const hunterRes = await findAndVerifyContactEmail(supabase, userId, {
        contactId: savedRow.id,
        name: savedRow.name,
        companyDomain: domain,
        existingEmail: savedRow.email,
        existingStatus: savedRow.email_verification_status ?? "unverified",
        existingConfidence: savedRow.hunter_confidence,
        existingVerifiedAt: savedRow.hunter_verified_at,
      });

      if (hunterRes.email) {
        savedRow = {
          ...savedRow,
          email: hunterRes.email,
          email_verification_status: hunterRes.emailVerificationStatus,
          hunter_confidence: hunterRes.hunterConfidence,
          hunter_verified_at: hunterRes.hunterVerifiedAt,
        };
        if (
          hunterRes.emailVerificationStatus === "valid" ||
          hunterRes.emailVerificationStatus === "accept_all"
        ) {
          verifiedCount++;
        }
      }
    }

    const bridgeMap = new Map<
      string,
      { bridgeIds: string[]; topRelationLabel?: string }
    >();
    if (affinity.matchedBridges.length > 0) {
      bridgeMap.set(savedRow.id, {
        bridgeIds: affinity.matchedBridges.map((b) => b.bridgeContactId),
        topRelationLabel: affinity.matchedBridges[0]?.relationLabel,
      });
    }

    resultingContacts.push(mapDbContactToNetworkContact(savedRow, bridgeMap));
  }

  // Recompute existing 1st-degree contacts at this company if none were discovered via Exa
  if (resultingContacts.length === 0) {
    const escapedCompany = company.replace(/[%_\\]/g, "\\$&");
    const [byDomainRes, byNameRes] = await Promise.all([
      domain
        ? supabase
            .from("contacts")
            .select("*")
            .eq("user_id", userId)
            .eq("company_domain", domain)
            .order("strength", { ascending: false })
            .limit(maxContacts)
        : Promise.resolve({ data: [] as DbContactRow[] }),
      company
        ? supabase
            .from("contacts")
            .select("*")
            .eq("user_id", userId)
            .ilike("company", `%${escapedCompany}%`)
            .order("strength", { ascending: false })
            .limit(maxContacts)
        : Promise.resolve({ data: [] as DbContactRow[] }),
    ]);

    const mergedById = new Map<string, DbContactRow>();
    for (const row of [
      ...((byDomainRes.data ?? []) as DbContactRow[]),
      ...((byNameRes.data ?? []) as DbContactRow[]),
    ]) {
      if (!mergedById.has(row.id)) {
        mergedById.set(row.id, row);
      }
    }

    const existingAtCo = Array.from(mergedById.values())
      .sort((a, b) => Number(b.strength ?? 0) - Number(a.strength ?? 0))
      .slice(0, maxContacts);

    for (const row of existingAtCo) {
      resultingContacts.push(mapDbContactToNetworkContact(row));
    }
  }

  // Refresh opportunity connection tier + status + activity log
  await refreshOpportunityConnectionTiers(supabase, userId, {
    company,
    companyDomain: domain,
    opportunityId: input.opportunityId ?? undefined,
  });

  if (input.opportunityId) {
    const primaryContact = resultingContacts[0] ?? null;
    await supabase
      .from("opportunities")
      .update({
        enrichment_status: "done",
        company_domain: domain,
        ...(primaryContact ? { primary_contact_id: primaryContact.id } : {}),
      })
      .eq("id", input.opportunityId)
      .eq("user_id", userId);

    await supabase.from("opportunity_activities").insert({
      user_id: userId,
      opportunity_id: input.opportunityId,
      kind: "enrichment",
      actor: "BagChase Network Engine",
      message: `Enriched ${company}: ${resultingContacts.length} decision-maker${resultingContacts.length === 1 ? "" : "s"} mapped (${verifiedCount} verified email${verifiedCount === 1 ? "" : "s"}).`,
      metadata: {
        companyDomain: domain,
        discoveredCount: resultingContacts.length,
        verifiedCount,
        outreachHooks: dossier.outreachHooks,
      },
    });
  }

  return {
    dossier,
    contacts: resultingContacts,
    discoveredCount: resultingContacts.length,
    verifiedCount,
    exaConfigured,
    warnings,
  };
}
