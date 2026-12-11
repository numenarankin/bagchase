import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireNetworkUser } from "@/lib/network/auth-helper";
import {
  extractLinkedInHandle,
  getLinkedInUrl,
  mapDbContactToNetworkContact,
  normalizeDomain,
  type DbContactRow,
} from "@/lib/network/data";

const uuidParamSchema = z.string().uuid("Invalid contact ID.");

const patchContactSchema = z.object({
  outreachStatus: z
    .enum([
      "Not Contacted",
      "Draft Ready",
      "Sequenced",
      "Intro Requested",
      "Replied",
      "Bounced",
    ])
    .optional(),
  preferredBridgeId: z.string().uuid().nullable().optional(),
  opportunityId: z.string().uuid().nullable().optional(),
  sharedContext: z.string().trim().max(500).optional(),
  connectionTier: z
    .enum(["direct_1st", "inferred_2nd_bridge", "shared_affinity", "cold"])
    .optional(),
  affinityReasons: z
    .array(
      z.object({
        kind: z.enum([
          "school",
          "past_employer",
          "city",
          "community",
          "direct_colleague",
          "bridge",
        ]),
        label: z.string().trim().min(1).max(80),
        detail: z.string().trim().min(1).max(240),
      })
    )
    .max(8)
    .optional(),
  email: z.string().trim().email().nullable().optional(),
  linkedinHandle: z.string().trim().max(240).optional(),
  title: z.string().trim().max(160).optional(),
  company: z.string().trim().max(140).optional(),
  location: z.string().trim().max(120).optional(),
  targetRole: z.string().trim().max(140).optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidParamSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid contact ID." }, { status: 400 });
  }

  const [{ data: row, error }, { data: rels }] = await Promise.all([
    auth.supabase
      .from("contacts")
      .select("*")
      .eq("id", id)
      .eq("user_id", auth.user.id)
      .maybeSingle(),
    auth.supabase
      .from("contact_relationships")
      .select("bridge_contact_id, relation_label")
      .eq("user_id", auth.user.id)
      .eq("target_contact_id", id),
  ]);

  if (error || !row) {
    return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  }

  const bridgeMap = new Map<
    string,
    { bridgeIds: string[]; topRelationLabel?: string }
  >();
  if (rels && rels.length > 0) {
    bridgeMap.set(id, {
      bridgeIds: rels.map((r) => String(r.bridge_contact_id)),
      topRelationLabel: String(rels[0]?.relation_label ?? ""),
    });
  }

  return NextResponse.json({
    ok: true,
    contact: mapDbContactToNetworkContact(row as DbContactRow, bridgeMap),
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidParamSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid contact ID." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = patchContactSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid contact update." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const patch: Record<string, unknown> = {};

  if (input.outreachStatus !== undefined) {
    patch.outreach_status = input.outreachStatus;
    patch.last_touchpoint_at = new Date().toISOString();
    patch.last_touchpoint_label =
      input.outreachStatus === "Replied"
        ? "Marked replied"
        : input.outreachStatus === "Intro Requested"
          ? "Intro requested"
          : input.outreachStatus === "Draft Ready"
            ? "Draft queued in Outbound"
            : input.outreachStatus === "Sequenced"
              ? "Enrolled in sequence"
              : input.outreachStatus === "Bounced"
                ? "Email bounced"
                : "Status reset";
  }
  if (input.preferredBridgeId !== undefined) {
    patch.preferred_bridge_id = input.preferredBridgeId;
  }
  if (input.opportunityId !== undefined) {
    patch.opportunity_id = input.opportunityId;
  }
  if (input.sharedContext !== undefined) {
    patch.shared_context = input.sharedContext;
  }
  if (input.connectionTier !== undefined) {
    patch.connection_tier = input.connectionTier;
  }
  if (input.affinityReasons !== undefined) {
    patch.affinity_reasons = input.affinityReasons;
  }
  if (input.email !== undefined) {
    const cleanEmail = input.email ? input.email.toLowerCase() : null;
    patch.email = cleanEmail;
    if (cleanEmail) {
      patch.company_domain = normalizeDomain(cleanEmail) ?? undefined;
      patch.email_verification_status = "unverified";
    }
  }
  if (input.linkedinHandle !== undefined) {
    patch.linkedin_url = getLinkedInUrl(input.linkedinHandle);
    patch.linkedin_handle = extractLinkedInHandle(input.linkedinHandle) || null;
  }
  if (input.title !== undefined) patch.title = input.title;
  if (input.company !== undefined) {
    patch.company = input.company;
    patch.target_company = input.company;
  }
  if (input.location !== undefined) patch.location = input.location;
  if (input.targetRole !== undefined) patch.target_role = input.targetRole;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      { error: "No update fields provided." },
      { status: 400 }
    );
  }

  const { data: updated, error } = await auth.supabase
    .from("contacts")
    .update(patch)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message ?? "Contact not found." },
      { status: error ? 500 : 404 }
    );
  }

  const { data: rels } = await auth.supabase
    .from("contact_relationships")
    .select("bridge_contact_id, relation_label")
    .eq("user_id", auth.user.id)
    .eq("target_contact_id", id);

  const bridgeMap = new Map<
    string,
    { bridgeIds: string[]; topRelationLabel?: string }
  >();
  if (rels && rels.length > 0) {
    bridgeMap.set(id, {
      bridgeIds: rels.map((r) => String(r.bridge_contact_id)),
      topRelationLabel: String(rels[0]?.relation_label ?? ""),
    });
  }

  return NextResponse.json({
    ok: true,
    contact: mapDbContactToNetworkContact(updated as DbContactRow, bridgeMap),
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidParamSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid contact ID." }, { status: 400 });
  }

  const { error } = await auth.supabase
    .from("contacts")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, deletedId: id });
}
