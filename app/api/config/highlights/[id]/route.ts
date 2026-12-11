import { NextResponse } from "next/server";
import { bumpSearchConfigVersion } from "@/lib/config/dream-job";
import { highlightUpdateSchema } from "@/lib/config/schemas";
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

  const parsed = highlightUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.title !== undefined) patch.title = parsed.data.title;
  if (parsed.data.detail !== undefined) patch.detail = parsed.data.detail;
  if (parsed.data.impactMetric !== undefined) {
    patch.impact_metric = parsed.data.impactMetric;
  }
  if (parsed.data.active !== undefined) patch.active = parsed.data.active;

  const { data, error } = await supabase
    .from("candidate_context_notes")
    .update(patch)
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("category", "highlights")
    .select("id, title, detail, impact_metric, active")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Highlight not found" }, { status: 404 });
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);

  return NextResponse.json({
    item: {
      id: data.id as string,
      title: data.title as string,
      detail: (data.detail as string) ?? "",
      impactMetric: (data.impact_metric as string) ?? "Verified highlight",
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
    .eq("category", "highlights");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);
  return NextResponse.json({ ok: true, id, configVersion });
}
