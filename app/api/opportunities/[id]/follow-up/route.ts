import { NextResponse } from "next/server";
import { getUserTimezone, loadSingleOpportunity } from "@/lib/pipeline/queries";
import {
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import {
  followUpPatchSchema,
  resolveFollowUpDueAt,
} from "@/lib/pipeline/schemas";

type RouteParams = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const idCheck = validateUuidParam(id, "opportunity id");
  if (!idCheck.ok) return idCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = followUpPatchSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const { data: existing } = await supabase
    .from("opportunities")
    .select("id, company, role, track_key, follow_up_label, follow_up_due_at")
    .eq("id", idCheck.value)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const input = parsed.data;
  const timezone = await getUserTimezone(supabase, user.id);
  const nowIso = new Date().toISOString();

  if (input.action === "clear") {
    const { error } = await supabase
      .from("opportunities")
      .update({
        follow_up_label: null,
        follow_up_due_at: null,
        follow_up_state: null,
        last_activity_at: nowIso,
      })
      .eq("id", idCheck.value)
      .eq("user_id", user.id);

    if (error) {
      return NextResponse.json(
        { error: "Failed to clear follow-up", detail: error.message },
        { status: 500 }
      );
    }
  } else if (input.action === "done") {
    const label = existing.follow_up_label || "Follow-up";
    const { error } = await supabase
      .from("opportunities")
      .update({
        follow_up_state: "done",
        last_activity_at: nowIso,
      })
      .eq("id", idCheck.value)
      .eq("user_id", user.id);

    if (error) {
      return NextResponse.json(
        { error: "Failed to complete follow-up", detail: error.message },
        { status: 500 }
      );
    }

    await Promise.all([
      supabase.from("opportunity_activities").insert({
        user_id: user.id,
        opportunity_id: idCheck.value,
        kind: "note",
        actor: "You",
        message: `Completed follow-up: ${label}`,
        metadata: { followUpAction: "done" },
        editable: false,
      }),
      supabase.from("activity_events").insert({
        user_id: user.id,
        event_type: "followup_completed",
        track_key: existing.track_key,
        opportunity_id: idCheck.value,
        metadata: { label, company: existing.company },
      }),
    ]);
  } else {
    // set or reschedule
    const resolved = resolveFollowUpDueAt(
      {
        preset: input.preset,
        customDate: input.customDate,
        dueAt: input.dueAt,
      },
      timezone
    );

    const nextLabel =
      input.label?.trim() || existing.follow_up_label || "Follow up";

    const { error } = await supabase
      .from("opportunities")
      .update({
        follow_up_label: nextLabel,
        follow_up_due_at: resolved.dueAtIso,
        follow_up_state: resolved.state,
        last_activity_at: nowIso,
      })
      .eq("id", idCheck.value)
      .eq("user_id", user.id);

    if (error) {
      return NextResponse.json(
        { error: "Failed to save follow-up", detail: error.message },
        { status: 500 }
      );
    }
  }

  const card = await loadSingleOpportunity(supabase, user.id, idCheck.value);
  return NextResponse.json({ card });
}
