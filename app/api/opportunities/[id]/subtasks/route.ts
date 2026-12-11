import { NextResponse } from "next/server";
import { BOARD_POSITION_STEP } from "@/lib/pipeline/fractional";
import {
  assertOpportunityOwnership,
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { createSubtaskSchema } from "@/lib/pipeline/schemas";

type RouteParams = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const idCheck = validateUuidParam(id, "opportunity id");
  if (!idCheck.ok) return idCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = createSubtaskSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const owns = await assertOpportunityOwnership(supabase, user.id, idCheck.value);
  if (!owns) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const { data: lastRow } = await supabase
    .from("opportunity_subtasks")
    .select("sort_order")
    .eq("user_id", user.id)
    .eq("opportunity_id", idCheck.value)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const sortOrder =
    typeof lastRow?.sort_order === "number"
      ? lastRow.sort_order + BOARD_POSITION_STEP
      : BOARD_POSITION_STEP;

  const { data: inserted, error } = await supabase
    .from("opportunity_subtasks")
    .insert({
      user_id: user.id,
      opportunity_id: idCheck.value,
      title: parsed.data.title,
      done: false,
      sort_order: sortOrder,
    })
    .select("id, title, done, sort_order")
    .single();

  if (error || !inserted) {
    return NextResponse.json(
      { error: "Failed to create subtask", detail: error?.message },
      { status: 500 }
    );
  }

  await supabase
    .from("opportunities")
    .update({ last_activity_at: new Date().toISOString() })
    .eq("id", idCheck.value)
    .eq("user_id", user.id);

  return NextResponse.json(
    {
      subtask: {
        id: inserted.id,
        title: inserted.title,
        done: Boolean(inserted.done),
        sortOrder: Number(inserted.sort_order),
      },
    },
    { status: 201 }
  );
}
