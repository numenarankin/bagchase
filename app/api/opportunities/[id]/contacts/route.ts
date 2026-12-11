import { NextResponse } from "next/server";
import {
  loadSingleOpportunity,
  syncOpportunityConnectionSummary,
} from "@/lib/pipeline/queries";
import {
  assertOpportunityOwnership,
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { linkContactSchema, unlinkContactSchema } from "@/lib/pipeline/schemas";

type RouteParams = { params: Promise<{ id: string }> };

function buildInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export async function GET(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;

  const { supabase, user } = auth;
  const owns = await assertOpportunityOwnership(supabase, user.id, oppCheck.value);
  if (!owns) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";

  let query = supabase
    .from("contacts")
    .select(
      "id, name, title, company, email, linkedin_url, connection_tier, affinity_reasons, email_verification_status, outreach_status"
    )
    .eq("user_id", user.id)
    .order("strength", { ascending: false })
    .limit(40);

  if (q) {
    const safeQ = q.replace(/[%_,()]/g, "");
    query = query.or(
      `name.ilike.%${safeQ}%,company.ilike.%${safeQ}%,title.ilike.%${safeQ}%,email.ilike.%${safeQ}%`
    );
  }

  const { data: contacts, error } = await query;
  if (error) {
    return NextResponse.json(
      { error: "Failed to search contacts", detail: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ contacts: contacts ?? [] });
}

export async function POST(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = linkContactSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const { data: opp } = await supabase
    .from("opportunities")
    .select("id, company, company_domain, role")
    .eq("id", oppCheck.value)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!opp) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  let contactId = parsed.data.contactId;

  if (!contactId && parsed.data.newContact) {
    const nc = parsed.data.newContact;
    const { data: created, error: createErr } = await supabase
      .from("contacts")
      .insert({
        user_id: user.id,
        name: nc.name,
        initials: buildInitials(nc.name),
        title: nc.title || "",
        company: nc.company || opp.company,
        company_domain: opp.company_domain || null,
        target_company: opp.company,
        target_role: opp.role,
        opportunity_id: opp.id,
        email: nc.email || null,
        linkedin_url: nc.linkedinUrl || null,
        persona: parsed.data.persona,
        connection_tier: "cold",
        source: "manual",
        sources: ["manual"],
      })
      .select("id")
      .single();

    if (createErr || !created) {
      return NextResponse.json(
        { error: "Failed to create contact", detail: createErr?.message },
        { status: 500 }
      );
    }
    contactId = created.id;
  } else if (contactId) {
    const { data: existingContact } = await supabase
      .from("contacts")
      .select("id")
      .eq("id", contactId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!existingContact) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 });
    }
  }

  if (!contactId) {
    return NextResponse.json({ error: "Contact could not be resolved" }, { status: 400 });
  }

  if (parsed.data.isPrimary) {
    await supabase
      .from("opportunity_contacts")
      .update({ is_primary: false })
      .eq("user_id", user.id)
      .eq("opportunity_id", opp.id);
  }

  const { error: linkErr } = await supabase
    .from("opportunity_contacts")
    .upsert(
      {
        user_id: user.id,
        opportunity_id: opp.id,
        contact_id: contactId,
        persona: parsed.data.persona,
        is_primary: parsed.data.isPrimary,
      },
      { onConflict: "opportunity_id,contact_id" }
    );

  if (linkErr) {
    return NextResponse.json(
      { error: "Failed to link contact", detail: linkErr.message },
      { status: 500 }
    );
  }

  await syncOpportunityConnectionSummary(supabase, user.id, opp.id);
  const card = await loadSingleOpportunity(supabase, user.id, opp.id);

  return NextResponse.json({ card }, { status: 201 });
}

export async function DELETE(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;

  const url = new URL(request.url);
  let contactId = url.searchParams.get("contactId");

  if (!contactId) {
    const json = await parseJsonBody(request);
    if (!json.ok) return json.response;
    const parsed = unlinkContactSchema.safeParse(json.body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", issues: parsed.error.issues },
        { status: 400 }
      );
    }
    contactId = parsed.data.contactId;
  } else {
    const check = validateUuidParam(contactId, "contactId");
    if (!check.ok) return check.response;
    contactId = check.value;
  }

  const { supabase, user } = auth;
  const owns = await assertOpportunityOwnership(supabase, user.id, oppCheck.value);
  if (!owns) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const { error } = await supabase
    .from("opportunity_contacts")
    .delete()
    .eq("user_id", user.id)
    .eq("opportunity_id", oppCheck.value)
    .eq("contact_id", contactId);

  if (error) {
    return NextResponse.json(
      { error: "Failed to unlink contact", detail: error.message },
      { status: 500 }
    );
  }

  await syncOpportunityConnectionSummary(supabase, user.id, oppCheck.value);
  const card = await loadSingleOpportunity(supabase, user.id, oppCheck.value);

  return NextResponse.json({ card });
}
