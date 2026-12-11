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
  computeInitials,
  extractLinkedInHandle,
  getLinkedInUrl,
  inferRoleCategoryFromTitle,
  mapDbContactToNetworkContact,
  normalizeDomain,
  type DbContactRow,
} from "@/lib/network/data";
import { findAndVerifyContactEmail } from "@/lib/network/hunter";
import {
  loadGraphSubgraph,
  queryDirectoryContacts,
} from "@/lib/network/queries";

const listQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  company: z.string().trim().max(120).optional(),
  tier: z
    .enum([
      "all",
      "direct_1st",
      "inferred_2nd_bridge",
      "shared_affinity",
      "cold",
    ])
    .optional(),
  role: z.string().trim().max(80).optional(),
  verificationStatus: z
    .enum(["all", "unverified", "valid", "accept_all", "invalid", "bounced"])
    .optional(),
  opportunityId: z.string().uuid().optional(),
  view: z.enum(["directory", "graph"]).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
  pageSize: z.coerce.number().int().min(10).max(100).optional(),
});

const createContactSchema = z.object({
  name: z.string().trim().min(2, "Contact name is required.").max(140),
  company: z.string().trim().min(1, "Company is required.").max(140),
  companyDomain: z.string().trim().max(140).optional().nullable(),
  title: z.string().trim().min(1, "Role / title is required.").max(160),
  roleCategory: z
    .enum([
      "Target Executive",
      "Chief of Staff",
      "Hiring Manager",
      "Head of People / Recruiter",
      "Warm Bridge",
      "Peer / Operator",
    ])
    .optional(),
  connectionTier: z
    .enum(["direct_1st", "inferred_2nd_bridge", "shared_affinity", "cold"])
    .default("direct_1st"),
  location: z.string().trim().max(120).optional().default(""),
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address.")
    .optional()
    .or(z.literal("")),
  linkedinHandle: z.string().trim().max(240).optional().default(""),
  bridgeId: z.string().uuid().optional().nullable(),
  opportunityId: z.string().uuid().optional().nullable(),
  targetRole: z.string().trim().max(140).optional().default(""),
  sharedAffinityNote: z.string().trim().max(240).optional().default(""),
  verifyEmail: z.boolean().optional().default(false),
});

/**
 * GET /api/network/contacts
 * Supports server-side paginated directory queries (`view=directory`) and
 * focused subgraph queries (`view=graph`).
 */
export async function GET(request: NextRequest) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  const sp = request.nextUrl.searchParams;
  const parsed = listQuerySchema.safeParse({
    q: sp.get("q") ?? undefined,
    company: sp.get("company") ?? undefined,
    tier: sp.get("tier") ?? undefined,
    role: sp.get("role") ?? undefined,
    verificationStatus: sp.get("verificationStatus") ?? undefined,
    opportunityId: sp.get("opportunityId") ?? undefined,
    view: sp.get("view") ?? undefined,
    page: sp.get("page") ?? undefined,
    pageSize: sp.get("pageSize") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid query parameters." },
      { status: 400 }
    );
  }

  if (parsed.data.view === "graph") {
    const graph = await loadGraphSubgraph(auth.supabase, auth.user.id, {
      company: parsed.data.company,
      tier: parsed.data.tier,
      role: parsed.data.role,
      q: parsed.data.q,
    });
    return NextResponse.json({ ok: true, view: "graph", ...graph });
  }

  const directory = await queryDirectoryContacts(
    auth.supabase,
    auth.user.id,
    parsed.data
  );

  return NextResponse.json({ ok: true, view: "directory", ...directory });
}

/**
 * POST /api/network/contacts
 * Creates a manual contact, runs 4-tier affinity evaluation, links optional bridge
 * and opportunity, and optionally runs Hunter.io (+ Composio fallback) email verification.
 */
export async function POST(request: NextRequest) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = createContactSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid contact input." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const cleanEmail = input.email ? input.email.toLowerCase() : null;
  const domain =
    normalizeDomain(input.companyDomain) ?? normalizeDomain(cleanEmail);
  const linkedinUrl = getLinkedInUrl(input.linkedinHandle);
  const linkedinHandle = extractLinkedInHandle(
    linkedinUrl || input.linkedinHandle
  );
  const roleMeta = inferRoleCategoryFromTitle(input.title);
  const roleCategory = input.roleCategory ?? roleMeta.roleCategory;

  // Evaluate against user's affiliations + 1st-degree contacts
  const [directContacts, affiliations] = await Promise.all([
    loadAllDirectContacts(auth.supabase, auth.user.id),
    loadUserAffiliations(auth.supabase, auth.user.id),
  ]);

  const evalRes = evaluateContactAffinity(
    {
      name: input.name,
      title: input.title,
      company: input.company,
      companyDomain: domain,
      location: input.location,
      email: cleanEmail,
      linkedinUrl,
      bioText: input.sharedAffinityNote,
      isAlreadyDirect1st: input.connectionTier === "direct_1st",
    },
    directContacts,
    affiliations
  );

  const finalReasons = [...evalRes.affinityReasons];
  if (input.sharedAffinityNote.trim()) {
    finalReasons.unshift({
      kind: input.connectionTier === "shared_affinity" ? "community" : "bridge",
      label: input.sharedAffinityNote.trim().slice(0, 48),
      detail: input.sharedAffinityNote.trim(),
    });
  }

  const finalTier = input.connectionTier;
  const affinityScore =
    finalTier === "direct_1st"
      ? Math.max(85, evalRes.affinityScore)
      : finalTier === "inferred_2nd_bridge"
        ? Math.max(72, evalRes.affinityScore)
        : finalTier === "shared_affinity"
          ? Math.max(62, evalRes.affinityScore)
          : evalRes.affinityScore;

  const strength =
    finalTier === "direct_1st"
      ? 84
      : finalTier === "inferred_2nd_bridge"
        ? 76
        : finalTier === "shared_affinity"
          ? 68
          : 50;

  let resolvedTargetRole = input.targetRole;
  if (!resolvedTargetRole && input.opportunityId) {
    const { data: opp } = await auth.supabase
      .from("opportunities")
      .select("role")
      .eq("id", input.opportunityId)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (opp?.role) resolvedTargetRole = String(opp.role);
  }

  const { data: inserted, error: insertError } = await auth.supabase
    .from("contacts")
    .insert({
      user_id: auth.user.id,
      name: input.name,
      initials: computeInitials(input.name),
      title: input.title,
      company: input.company,
      company_domain: domain,
      target_company: input.company,
      bridged_companies: finalTier === "direct_1st" ? [input.company] : [],
      location: input.location,
      connection_tier: finalTier,
      affinity_score: affinityScore,
      affinity_reasons: finalReasons,
      role_category: roleCategory,
      persona: roleMeta.persona,
      strength,
      shared_context:
        input.sharedAffinityNote.trim() ||
        evalRes.sharedContext ||
        "Added manually to BagChase",
      target_role: resolvedTargetRole,
      opportunity_id: input.opportunityId ?? null,
      outreach_status: "Not Contacted",
      last_touchpoint_label: "Added manually · Just now",
      last_touchpoint_at: new Date().toISOString(),
      linkedin_url: linkedinUrl,
      linkedin_handle: linkedinHandle || null,
      email: cleanEmail,
      email_verification_status: "unverified",
      source: "manual",
      sources: ["manual"],
      signals: [
        input.sharedAffinityNote.trim()
          ? `Shared affinity note: ${input.sharedAffinityNote.trim()}`
          : "Added manually to BagChase network graph",
      ],
      preferred_bridge_id: input.bridgeId ?? null,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    const isDuplicate =
      insertError?.code === "23505" ||
      insertError?.message.toLowerCase().includes("duplicate");
    return NextResponse.json(
      {
        error: isDuplicate
          ? "A contact with that email or LinkedIn URL already exists."
          : insertError?.message ?? "Failed to create contact.",
      },
      { status: isDuplicate ? 409 : 500 }
    );
  }

  let savedRow = inserted as DbContactRow;
  const bridgeIds: string[] = [];

  // Optional explicit bridge edge
  if (input.bridgeId && input.bridgeId !== savedRow.id) {
    const { error: relErr } = await auth.supabase
      .from("contact_relationships")
      .upsert(
        {
          user_id: auth.user.id,
          bridge_contact_id: input.bridgeId,
          target_contact_id: savedRow.id,
          weight: 80,
          relation_label:
            input.sharedAffinityNote.trim() ||
            `Warm bridge into ${input.company}`,
          source: "manual",
          confidence: 90,
        },
        { onConflict: "user_id,bridge_contact_id,target_contact_id" }
      );
    if (!relErr) bridgeIds.push(input.bridgeId);
  }

  if (input.opportunityId) {
    await auth.supabase.from("opportunity_contacts").upsert(
      {
        user_id: auth.user.id,
        opportunity_id: input.opportunityId,
        contact_id: savedRow.id,
        persona: roleMeta.persona,
        is_primary: false,
      },
      { onConflict: "opportunity_id,contact_id" }
    );
  }

  // Optional Hunter.io (+ Composio fallback) email find & verify on save
  let verificationResult = null;
  if (input.verifyEmail && (cleanEmail || domain)) {
    verificationResult = await findAndVerifyContactEmail(
      auth.supabase,
      auth.user.id,
      {
        contactId: savedRow.id,
        name: savedRow.name,
        companyDomain: domain,
        existingEmail: cleanEmail,
      }
    );
    if (verificationResult.email) {
      savedRow = {
        ...savedRow,
        email: verificationResult.email,
        email_verification_status: verificationResult.emailVerificationStatus,
        hunter_confidence: verificationResult.hunterConfidence,
        hunter_verified_at: verificationResult.hunterVerifiedAt,
      };
    }
  }

  await refreshOpportunityConnectionTiers(auth.supabase, auth.user.id, {
    company: input.company,
    companyDomain: domain,
    opportunityId: input.opportunityId ?? undefined,
  });

  const bridgeMap = new Map<
    string,
    { bridgeIds: string[]; topRelationLabel?: string }
  >();
  if (bridgeIds.length > 0) {
    bridgeMap.set(savedRow.id, {
      bridgeIds,
      topRelationLabel:
        input.sharedAffinityNote.trim() || `Warm bridge into ${input.company}`,
    });
  }

  return NextResponse.json(
    {
      ok: true,
      contact: mapDbContactToNetworkContact(savedRow, bridgeMap),
      verification: verificationResult,
    },
    { status: 201 }
  );
}
