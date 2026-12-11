import { NextResponse } from "next/server";
import { updateContextNoteSchema } from "@/lib/resumes/schemas";
import { mapContextNoteRow, requireAuthedSupabase } from "@/lib/resumes/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = updateContextNoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const patch = parsed.data;
  const dbPatch: Record<string, unknown> = {};
  if (patch.category !== undefined) dbPatch.category = patch.category;
  if (patch.title !== undefined) dbPatch.title = patch.title;
  if (patch.detail !== undefined) dbPatch.detail = patch.detail;
  if (patch.tags !== undefined) dbPatch.tags = patch.tags;
  if (patch.matchKeywords !== undefined)
    dbPatch.match_keywords = patch.matchKeywords;
  if (patch.impactWeight !== undefined)
    dbPatch.impact_weight = patch.impactWeight;
  if (patch.severity !== undefined) dbPatch.severity = patch.severity;
  if (patch.impactMetric !== undefined)
    dbPatch.impact_metric = patch.impactMetric;
  if (patch.active !== undefined) dbPatch.active = patch.active;

  const { data, error } = await supabase
    .from("candidate_context_notes")
    .update(dbPatch)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json(
      { error: "Context note not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    item: mapContextNoteRow(data as Record<string, unknown>),
  });
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { error } = await supabase
    .from("candidate_context_notes")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id });
}
