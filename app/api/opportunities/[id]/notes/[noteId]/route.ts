import { NextResponse } from "next/server";
import { getUserTimezone, mapActivityRow } from "@/lib/pipeline/queries";
import {
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { updateNoteSchema } from "@/lib/pipeline/schemas";

type RouteParams = { params: Promise<{ id: string; noteId: string }> };

export async function PATCH(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id, noteId } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;
  const noteCheck = validateUuidParam(noteId, "note id");
  if (!noteCheck.ok) return noteCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = updateNoteSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const { data: existing } = await supabase
    .from("opportunity_activities")
    .select("id, kind, editable")
    .eq("id", noteCheck.value)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }
  if (!existing.editable || existing.kind !== "note") {
    return NextResponse.json(
      { error: "System and stage activity entries are immutable" },
      { status: 403 }
    );
  }

  const { data: updated, error } = await supabase
    .from("opportunity_activities")
    .update({ message: parsed.data.message })
    .eq("id", noteCheck.value)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id)
    .select("id, opportunity_id, kind, actor, message, metadata, editable, created_at")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Failed to update note", detail: error?.message },
      { status: 500 }
    );
  }

  const timezone = await getUserTimezone(supabase, user.id);
  return NextResponse.json({ activity: mapActivityRow(updated, timezone) });
}

export async function DELETE(_request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id, noteId } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;
  const noteCheck = validateUuidParam(noteId, "note id");
  if (!noteCheck.ok) return noteCheck.response;

  const { supabase, user } = auth;
  const { data: existing } = await supabase
    .from("opportunity_activities")
    .select("id, kind, editable")
    .eq("id", noteCheck.value)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }
  if (!existing.editable || existing.kind !== "note") {
    return NextResponse.json(
      { error: "System and stage activity entries cannot be deleted" },
      { status: 403 }
    );
  }

  const { error } = await supabase
    .from("opportunity_activities")
    .delete()
    .eq("id", noteCheck.value)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json(
      { error: "Failed to delete note", detail: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, id: noteCheck.value });
}
