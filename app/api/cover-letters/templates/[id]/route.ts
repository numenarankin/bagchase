import { NextResponse } from "next/server";
import { updateTemplateSchema } from "@/lib/cover-letters/schemas";
import { mapTemplateRow } from "@/lib/cover-letters/server";
import { requireAuthedSupabase } from "@/lib/resumes/server";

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

  const parsed = updateTemplateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const patch = parsed.data;
  const dbPatch: Record<string, unknown> = {};
  if (patch.name !== undefined) dbPatch.name = patch.name;
  if (patch.kind !== undefined) dbPatch.kind = patch.kind;
  if (patch.description !== undefined) dbPatch.description = patch.description;
  if (patch.structure !== undefined) dbPatch.structure = patch.structure;
  if (patch.tags !== undefined) dbPatch.tags = patch.tags;
  if (patch.outcomeBadge !== undefined)
    dbPatch.outcome_badge = patch.outcomeBadge;
  if (patch.wordTarget !== undefined) dbPatch.word_target = patch.wordTarget;
  if (patch.body !== undefined) dbPatch.body = patch.body;

  const { data, error } = await supabase
    .from("cover_letter_templates")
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
      { error: "Template not found or is a read-only system seed" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    template: mapTemplateRow(data as Record<string, unknown>),
  });
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { error } = await supabase
    .from("cover_letter_templates")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id });
}
