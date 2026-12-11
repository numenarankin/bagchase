import { NextResponse } from "next/server";
import {
  getUserTimezone,
  loadSingleOpportunity,
  syncOpportunityEmailFields,
} from "@/lib/pipeline/queries";
import {
  assertOpportunityOwnership,
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { linkThreadSchema, unlinkThreadSchema } from "@/lib/pipeline/schemas";
import { formatTimestampInTimezone } from "@/lib/pipeline/types";

type RouteParams = { params: Promise<{ id: string }> };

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
    .from("email_threads")
    .select(
      "id, opportunity_id, subject, snippet, from_name, from_email, unread, needs_reply, last_message_at"
    )
    .eq("user_id", user.id)
    .eq("trashed", false)
    .order("last_message_at", { ascending: false })
    .limit(30);

  if (q) {
    const safeQ = q.replace(/[%_,()]/g, "");
    query = query.or(
      `subject.ilike.%${safeQ}%,from_name.ilike.%${safeQ}%,from_email.ilike.%${safeQ}%,snippet.ilike.%${safeQ}%`
    );
  }

  const [{ data: rows, error }, timezone] = await Promise.all([
    query,
    getUserTimezone(supabase, user.id),
  ]);

  if (error) {
    return NextResponse.json(
      { error: "Failed to search Gmail threads", detail: error.message },
      { status: 500 }
    );
  }

  const threads = (rows ?? []).map((r) => ({
    id: r.id,
    opportunityId: r.opportunity_id,
    subject: r.subject || "(no subject)",
    snippet: r.snippet || "",
    fromName: r.from_name || r.from_email || "Unknown",
    fromEmail: r.from_email || "",
    unread: Boolean(r.unread),
    needsReply: Boolean(r.needs_reply),
    lastMessageAt: r.last_message_at,
    lastMessageLabel: formatTimestampInTimezone(r.last_message_at, timezone),
  }));

  return NextResponse.json({ threads });
}

export async function POST(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = linkThreadSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const owns = await assertOpportunityOwnership(supabase, user.id, oppCheck.value);
  if (!owns) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const { data: updated, error } = await supabase
    .from("email_threads")
    .update({ opportunity_id: oppCheck.value })
    .eq("id", parsed.data.threadId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Failed to link Gmail thread", detail: error.message },
      { status: 500 }
    );
  }
  if (!updated) {
    return NextResponse.json({ error: "Email thread not found" }, { status: 404 });
  }

  await syncOpportunityEmailFields(supabase, user.id, oppCheck.value);
  const card = await loadSingleOpportunity(supabase, user.id, oppCheck.value);

  return NextResponse.json({ card }, { status: 201 });
}

export async function DELETE(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;

  const url = new URL(request.url);
  let threadId = url.searchParams.get("threadId");

  if (!threadId) {
    const json = await parseJsonBody(request);
    if (!json.ok) return json.response;
    const parsed = unlinkThreadSchema.safeParse(json.body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", issues: parsed.error.issues },
        { status: 400 }
      );
    }
    threadId = parsed.data.threadId;
  } else {
    const check = validateUuidParam(threadId, "threadId");
    if (!check.ok) return check.response;
    threadId = check.value;
  }

  const { supabase, user } = auth;
  const owns = await assertOpportunityOwnership(supabase, user.id, oppCheck.value);
  if (!owns) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const { error } = await supabase
    .from("email_threads")
    .update({ opportunity_id: null })
    .eq("id", threadId)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json(
      { error: "Failed to unlink Gmail thread", detail: error.message },
      { status: 500 }
    );
  }

  await syncOpportunityEmailFields(supabase, user.id, oppCheck.value);
  const card = await loadSingleOpportunity(supabase, user.id, oppCheck.value);

  return NextResponse.json({ card });
}
