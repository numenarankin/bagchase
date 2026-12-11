import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  evaluateContactAffinity,
  loadAllDirectContacts,
  loadUserAffiliations,
  refreshOpportunityConnectionTiers,
} from "@/lib/network/affinity";
import { requireNetworkUser } from "@/lib/network/auth-helper";
import {
  mapDbContactToNetworkContact,
  normalizeDomain,
  type DbContactRow,
} from "@/lib/network/data";
import { findAndVerifyContactEmail } from "@/lib/network/hunter";

const uuidParamSchema = z.string().uuid("Invalid contact ID.");

const enrichContactBodySchema = z
  .object({
    force: z.boolean().optional().default(false),
    companyDomain: z.string().trim().max(140).optional(),
    recomputeAffinity: z.boolean().optional().default(true),
  })
  .optional()
  .default({ force: false, recomputeAffinity: true });

/**
 * POST /api/network/contacts/[id]/enrich
 * On-demand single-contact Find & Verify Email (Hunter.io + Composio fallback,
 * 30-day verification cache, internal Gmail/contacts free check first) +
 * optional 4-tier affinity recomputation.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidParamSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid contact ID." }, { status: 400 });
  }

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) rawBody = JSON.parse(text);
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = enrichContactBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid enrich parameters." },
      { status: 400 }
    );
  }

  const { data: contactRow, error: fetchError } = await auth.supabase
    .from("contacts")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (fetchError || !contactRow) {
    return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  }

  let row = contactRow as DbContactRow;

  // Resolve company domain from body, contact, email, or linked opportunity
  let resolvedDomain =
    normalizeDomain(parsed.data.companyDomain) ??
    normalizeDomain(row.company_domain) ??
    normalizeDomain(row.email);

  if (!resolvedDomain && row.opportunity_id) {
    const { data: opp } = await auth.supabase
      .from("opportunities")
      .select("company_domain")
      .eq("id", row.opportunity_id)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (opp?.company_domain) {
      resolvedDomain = normalizeDomain(String(opp.company_domain));
    }
  }

  if (!resolvedDomain && row.company) {
    const slug = row.company
      .toLowerCase()
      .replace(/\b(inc|llc|ltd|corp|co|company|hq|labs)\b/g, "")
      .replace(/[^a-z0-9]/g, "");
    if (slug.length >= 2) {
      resolvedDomain = `${slug}.com`;
    }
  }

  // 1. Hunter.io (+ Composio fallback) email find & verify
  const hunterRes = await findAndVerifyContactEmail(
    auth.supabase,
    auth.user.id,
    {
      contactId: row.id,
      name: row.name,
      companyDomain: resolvedDomain,
      existingEmail: row.email,
      existingStatus: row.email_verification_status ?? "unverified",
      existingConfidence: row.hunter_confidence,
      existingVerifiedAt: row.hunter_verified_at,
      force: parsed.data.force,
    }
  );

  // 2. Optional 4-tier affinity recomputation against 1st-degree graph & profiles.affiliations
  if (parsed.data.recomputeAffinity) {
    const [directContacts, affiliations] = await Promise.all([
      loadAllDirectContacts(auth.supabase, auth.user.id),
      loadUserAffiliations(auth.supabase, auth.user.id),
    ]);

    const exaData =
      ((contactRow as Record<string, unknown>).exa_enrichment as Record<
        string,
        unknown
      > | null) ?? {};

    const affinity = evaluateContactAffinity(
      {
        name: row.name,
        title: row.title ?? "",
        company: row.company ?? "",
        companyDomain: resolvedDomain,
        location: row.location ?? "",
        email: hunterRes.email ?? row.email,
        linkedinUrl: row.linkedin_url,
        pastEmployers: Array.isArray(exaData.pastEmployers)
          ? (exaData.pastEmployers as string[])
          : [],
        schools: Array.isArray(exaData.schools)
          ? (exaData.schools as string[])
          : [],
        communities: Array.isArray(exaData.communities)
          ? (exaData.communities as string[])
          : [],
        bioText: row.shared_context ?? "",
        isAlreadyDirect1st: row.connection_tier === "direct_1st",
      },
      directContacts,
      affiliations
    );

    await auth.supabase
      .from("contacts")
      .update({
        company_domain: resolvedDomain ?? row.company_domain,
        connection_tier: affinity.connectionTier,
        affinity_score: affinity.affinityScore,
        affinity_reasons: affinity.affinityReasons,
        shared_context:
          affinity.sharedContext || row.shared_context || "",
        preferred_bridge_id:
          affinity.matchedBridges[0]?.bridgeContactId ??
          row.preferred_bridge_id,
      })
      .eq("id", row.id)
      .eq("user_id", auth.user.id);

    for (const bridge of affinity.matchedBridges) {
      if (bridge.bridgeContactId !== row.id) {
        await auth.supabase.from("contact_relationships").upsert(
          {
            user_id: auth.user.id,
            bridge_contact_id: bridge.bridgeContactId,
            target_contact_id: row.id,
            weight: bridge.weight,
            relation_label: bridge.relationLabel,
            source: "exa_overlap",
            confidence: bridge.confidence,
          },
          { onConflict: "user_id,bridge_contact_id,target_contact_id" }
        );
      }
    }
  }

  // Reload fresh contact row + relationships
  const [{ data: freshRow }, { data: rels }] = await Promise.all([
    auth.supabase
      .from("contacts")
      .select("*")
      .eq("id", row.id)
      .eq("user_id", auth.user.id)
      .single(),
    auth.supabase
      .from("contact_relationships")
      .select("bridge_contact_id, relation_label")
      .eq("user_id", auth.user.id)
      .eq("target_contact_id", row.id),
  ]);

  if (freshRow) row = freshRow as DbContactRow;

  await refreshOpportunityConnectionTiers(auth.supabase, auth.user.id, {
    company: row.company ?? undefined,
    companyDomain: resolvedDomain,
    opportunityId: row.opportunity_id ?? undefined,
  });

  const bridgeMap = new Map<
    string,
    { bridgeIds: string[]; topRelationLabel?: string }
  >();
  if (rels && rels.length > 0) {
    bridgeMap.set(row.id, {
      bridgeIds: rels.map((r) => String(r.bridge_contact_id)),
      topRelationLabel: String(rels[0]?.relation_label ?? ""),
    });
  }

  return NextResponse.json({
    ok: true,
    contact: mapDbContactToNetworkContact(row, bridgeMap),
    verification: hunterRes,
  });
}
