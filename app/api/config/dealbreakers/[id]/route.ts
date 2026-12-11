import { NextResponse } from "next/server";
import { bumpSearchConfigVersion } from "@/lib/config/dream-job";
import { dealbreakerUpdateSchema } from "@/lib/config/schemas";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = dealbreakerUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.rule !== undefined) patch.title = parsed.data.rule;
  if (parsed.data.detail !== undefined) patch.detail = parsed.data.detail;
  if (parsed.data.severity !== undefined) {
    patch.severity = parsed.data.severity;
    patch.impact_weight = parsed.data.severity === "hard" ? 4 : 2;
  }
  if (parsed.data.active !== undefined) patch.active = parsed.data.active;

  const { data, error } = await supabase
    .from("candidate_context_notes")
    .update(patch)
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("category", "dealbreakers")
    .select("id, title, detail, severity, active")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json(
      { error: "Dealbreaker not found" },
      { status: 404 }
    );
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);

  return NextResponse.json({
    item: {
      id: data.id as string,
      rule: data.title as string,
      detail: (data.detail as string) ?? "",
      severity: data.severity === "soft" ? "soft" : "hard",
      active: Boolean(data.active),
    },
    configVersion,
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  const { error } = await supabase
    .from("candidate_context_notes")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("category", "dealbreakers");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);
  return NextResponse.json({ ok: true, id, configVersion });
}
