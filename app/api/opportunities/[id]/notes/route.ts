import { NextResponse } from "next/server";
import { getUserTimezone, mapActivityRow } from "@/lib/pipeline/queries";
import {
  assertOpportunityOwnership,
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { createNoteSchema } from "@/lib/pipeline/schemas";

type RouteParams = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = createNoteSchema.safeParse(json.body);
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

  const { data: inserted, error } = await supabase
    .from("opportunity_activities")
    .insert({
      user_id: user.id,
      opportunity_id: oppCheck.value,
      kind: "note",
      actor: "You",
      message: parsed.data.message,
      metadata: {},
      editable: true,
    })
    .select("id, opportunity_id, kind, actor, message, metadata, editable, created_at")
    .single();

  if (error || !inserted) {
    return NextResponse.json(
      { error: "Failed to create note", detail: error?.message },
      { status: 500 }
    );
  }

  const [timezone] = await Promise.all([
    getUserTimezone(supabase, user.id),
    supabase
      .from("opportunities")
      .update({ last_activity_at: new Date().toISOString() })
      .eq("id", oppCheck.value)
      .eq("user_id", user.id),
  ]);

  return NextResponse.json(
    { activity: mapActivityRow(inserted, timezone) },
    { status: 201 }
  );
}
