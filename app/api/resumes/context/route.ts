import { NextResponse } from "next/server";
import { createContextNoteSchema } from "@/lib/resumes/schemas";
import { mapContextNoteRow, requireAuthedSupabase } from "@/lib/resumes/server";

export async function GET() {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const { data, error } = await supabase
    .from("candidate_context_notes")
    .select("*")
    .eq("user_id", user.id)
    .neq("title", "__search_scope_preferences__")
    .order("active", { ascending: false })
    .order("updated_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    items: (data ?? []).map((row) =>
      mapContextNoteRow(row as Record<string, unknown>)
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

  const parsed = createContextNoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const derivedKeywords =
    input.matchKeywords.length > 0
      ? input.matchKeywords
      : Array.from(
          new Set(
            [
              ...input.tags,
              ...input.title
                .toLowerCase()
                .split(/\s+/)
                .filter((w) => w.length > 3),
            ].map((k) => k.toLowerCase())
          )
        ).slice(0, 16);

  const { data, error } = await supabase
    .from("candidate_context_notes")
    .insert({
      user_id: user.id,
      category: input.category,
      title: input.title,
      detail: input.detail,
      tags: input.tags,
      match_keywords: derivedKeywords,
      impact_weight: input.impactWeight,
      severity: input.severity,
      impact_metric: input.impactMetric ?? null,
      active: input.active,
    })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || "Failed to create context note" },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { item: mapContextNoteRow(data as Record<string, unknown>) },
    { status: 201 }
  );
}
