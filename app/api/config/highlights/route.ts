import { NextResponse } from "next/server";
import { bumpSearchConfigVersion } from "@/lib/config/dream-job";
import { highlightCreateSchema } from "@/lib/config/schemas";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("candidate_context_notes")
    .select("id, title, detail, impact_metric, active, created_at")
    .eq("user_id", user.id)
    .eq("category", "highlights")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const items = (data ?? []).map((row) => ({
    id: row.id as string,
    title: row.title as string,
    detail: (row.detail as string) ?? "",
    impactMetric: (row.impact_metric as string) ?? "Verified highlight",
    active: Boolean(row.active),
  }));

  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = highlightCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("candidate_context_notes")
    .insert({
      user_id: user.id,
      category: "highlights",
      title: parsed.data.title,
      detail: parsed.data.detail || parsed.data.title,
      impact_metric: parsed.data.impactMetric || "Verified highlight",
      tags: parsed.data.tags ?? [],
      impact_weight: 3,
      severity: "soft",
      active: true,
    })
    .select("id, title, detail, impact_metric, active")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to create highlight" },
      { status: 500 }
    );
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);

  return NextResponse.json(
    {
      item: {
        id: data.id as string,
        title: data.title as string,
        detail: (data.detail as string) ?? "",
        impactMetric: (data.impact_metric as string) ?? "Verified highlight",
        active: Boolean(data.active),
      },
      configVersion,
    },
    { status: 201 }
  );
}
