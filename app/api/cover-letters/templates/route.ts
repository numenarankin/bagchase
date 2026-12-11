import { NextResponse } from "next/server";
import { createTemplateSchema } from "@/lib/cover-letters/schemas";
import { mapTemplateRow } from "@/lib/cover-letters/server";
import { requireAuthedSupabase } from "@/lib/resumes/server";

export async function GET() {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const { data, error } = await supabase
    .from("cover_letter_templates")
    .select("*")
    .or(`user_id.is.null,user_id.eq.${user.id}`)
    .order("is_system_seed", { ascending: false })
    .order("updated_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    templates: (data ?? []).map((row) =>
      mapTemplateRow(row as Record<string, unknown>)
    ),
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createTemplateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const { data, error } = await supabase
    .from("cover_letter_templates")
    .insert({
      user_id: user.id,
      name: input.name,
      kind: input.kind,
      description: input.description,
      structure:
        input.structure.length > 0
          ? input.structure
          : ["Opening Hook", "Relevant Proof", "Why This Team", "Close"],
      tags: input.tags,
      outcome_badge: input.outcomeBadge ?? null,
      word_target: input.wordTarget,
      body: input.body,
      source_storage_path: input.sourceStoragePath ?? null,
      source_file_name: input.sourceFileName ?? null,
      is_system_seed: false,
    })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || "Failed to create template" },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { template: mapTemplateRow(data as Record<string, unknown>) },
    { status: 201 }
  );
}
