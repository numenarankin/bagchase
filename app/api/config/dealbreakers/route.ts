import { NextResponse } from "next/server";
import { bumpSearchConfigVersion } from "@/lib/config/dream-job";
import { dealbreakerCreateSchema } from "@/lib/config/schemas";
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
    .select("id, title, detail, severity, active, created_at")
    .eq("user_id", user.id)
    .eq("category", "dealbreakers")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const items = (data ?? []).map((row) => ({
    id: row.id as string,
    rule: row.title as string,
    detail: (row.detail as string) ?? "",
    severity: row.severity === "soft" ? "soft" : "hard",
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

  const parsed = dealbreakerCreateSchema.safeParse(body);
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
      category: "dealbreakers",
      title: parsed.data.rule,
      detail: parsed.data.detail ?? "",
      severity: parsed.data.severity,
      impact_weight: parsed.data.severity === "hard" ? 4 : 2,
      active: parsed.data.active,
    })
    .select("id, title, detail, severity, active")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to create dealbreaker" },
      { status: 500 }
    );
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);

  return NextResponse.json(
    {
      item: {
        id: data.id as string,
        rule: data.title as string,
        detail: (data.detail as string) ?? "",
        severity: data.severity === "soft" ? "soft" : "hard",
        active: Boolean(data.active),
      },
      configVersion,
    },
    { status: 201 }
  );
}
