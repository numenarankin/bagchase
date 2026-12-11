import { NextResponse } from "next/server";
import {
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { updateSubtaskSchema } from "@/lib/pipeline/schemas";

type RouteParams = { params: Promise<{ id: string; subtaskId: string }> };

export async function PATCH(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id, subtaskId } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;
  const subCheck = validateUuidParam(subtaskId, "subtask id");
  if (!subCheck.ok) return subCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = updateSubtaskSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const dbUpdate: Record<string, unknown> = {};
  if (parsed.data.title !== undefined) dbUpdate.title = parsed.data.title;
  if (parsed.data.done !== undefined) dbUpdate.done = parsed.data.done;
  if (parsed.data.sortOrder !== undefined) dbUpdate.sort_order = parsed.data.sortOrder;

  const { supabase, user } = auth;
  const { data: updated, error } = await supabase
    .from("opportunity_subtasks")
    .update(dbUpdate)
    .eq("id", subCheck.value)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id)
    .select("id, title, done, sort_order")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Failed to update subtask", detail: error.message },
      { status: 500 }
    );
  }
  if (!updated) {
    return NextResponse.json({ error: "Subtask not found" }, { status: 404 });
  }

  return NextResponse.json({
    subtask: {
      id: updated.id,
      title: updated.title,
      done: Boolean(updated.done),
      sortOrder: Number(updated.sort_order),
    },
  });
}

export async function DELETE(_request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id, subtaskId } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;
  const subCheck = validateUuidParam(subtaskId, "subtask id");
  if (!subCheck.ok) return subCheck.response;

  const { supabase, user } = auth;
  const { data: deleted, error } = await supabase
    .from("opportunity_subtasks")
    .delete()
    .eq("id", subCheck.value)
    .eq("opportunity_id", oppCheck.value)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Failed to delete subtask", detail: error.message },
      { status: 500 }
    );
  }
  if (!deleted) {
    return NextResponse.json({ error: "Subtask not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, id: deleted.id });
}
