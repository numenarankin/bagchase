import { NextResponse } from "next/server";
import { getUserTimezone, mapInterviewRow } from "@/lib/pipeline/queries";
import {
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { updateInterviewSchema } from "@/lib/pipeline/schemas";

type RouteParams = { params: Promise<{ id: string; eventId: string }> };

export async function PATCH(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id, eventId } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;
  const eventCheck = validateUuidParam(eventId, "interview event id");
  if (!eventCheck.ok) return eventCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = updateInterviewSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const patch = parsed.data;
  const dbUpdate: Record<string, unknown> = {};
  if (patch.title !== undefined) dbUpdate.title = patch.title;
  if (patch.roundType !== undefined) dbUpdate.round_type = patch.roundType;
  if (patch.scheduledAt !== undefined) dbUpdate.scheduled_at = patch.scheduledAt;
  if (patch.durationMinutes !== undefined) {
    dbUpdate.duration_minutes = patch.durationMinutes;
  }
  if (patch.interviewers !== undefined) dbUpdate.interviewers = patch.interviewers;
  if (patch.meetingUrl !== undefined) {
    dbUpdate.meeting_url = patch.meetingUrl || null;
  }
  if (patch.status !== undefined) dbUpdate.status = patch.status;
  if (patch.prepNotes !== undefined) dbUpdate.prep_notes = patch.prepNotes;

  if (Object.keys(dbUpdate).length === 0) {
    return NextResponse.json(
      { error: "At least one field must be provided" },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const { data: updated, error } = await supabase
    .from("interview_events")
    .update(dbUpdate)
    .eq("id", eventCheck.value)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id)
    .select(
      "id, opportunity_id, title, round_type, scheduled_at, duration_minutes, interviewers, meeting_url, status, prep_notes, orion_brief_markdown, created_at, updated_at"
    )
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Failed to update interview round", detail: error.message },
      { status: 500 }
    );
  }
  if (!updated) {
    return NextResponse.json(
      { error: "Interview round not found" },
      { status: 404 }
    );
  }

  const timezone = await getUserTimezone(supabase, user.id);
  return NextResponse.json({ interview: mapInterviewRow(updated, timezone) });
}

export async function DELETE(_request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id, eventId } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;
  const eventCheck = validateUuidParam(eventId, "interview event id");
  if (!eventCheck.ok) return eventCheck.response;

  const { supabase, user } = auth;
  const { data: deleted, error } = await supabase
    .from("interview_events")
    .delete()
    .eq("id", eventCheck.value)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Failed to delete interview round", detail: error.message },
      { status: 500 }
    );
  }
  if (!deleted) {
    return NextResponse.json(
      { error: "Interview round not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, id: deleted.id });
}
