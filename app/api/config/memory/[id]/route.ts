import { NextResponse } from "next/server";
import { bumpSearchConfigVersion } from "@/lib/config/dream-job";
import { memoryRuleUpdateSchema } from "@/lib/config/schemas";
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

  const parsed = memoryRuleUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Optional: Promote a negative job-matching memory rule into a hard dealbreaker
  if (parsed.data.promoteToDealbreaker) {
    const { data: ruleRow, error: fetchErr } = await supabase
      .from("agent_memory_rules")
      .select("id, summary")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (fetchErr || !ruleRow) {
      return NextResponse.json(
        { error: "Memory rule not found" },
        { status: 404 }
      );
    }

    const { data: createdDb, error: dbErr } = await supabase
      .from("candidate_context_notes")
      .insert({
        user_id: user.id,
        category: "dealbreakers",
        title: ruleRow.summary as string,
        detail: "Promoted from recurring Job Matching Memory rule.",
        severity: "hard",
        impact_weight: 4,
        active: true,
      })
      .select("id, title, detail, severity, active")
      .single();

    if (dbErr || !createdDb) {
      return NextResponse.json(
        { error: dbErr?.message ?? "Failed to promote rule to dealbreaker" },
        { status: 500 }
      );
    }

    await supabase
      .from("agent_memory_rules")
      .update({ active: false })
      .eq("id", id)
      .eq("user_id", user.id);

    const configVersion = await bumpSearchConfigVersion(supabase, user.id);

    return NextResponse.json({
      ok: true,
      promotedDealbreaker: {
        id: createdDb.id as string,
        rule: createdDb.title as string,
        detail: (createdDb.detail as string) ?? "",
        severity: "hard" as const,
        active: true,
      },
      configVersion,
    });
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.summary !== undefined) patch.summary = parsed.data.summary;
  if (parsed.data.sentiment !== undefined) {
    patch.sentiment = parsed.data.sentiment;
  }
  if (parsed.data.active !== undefined) patch.active = parsed.data.active;

  const { data, error } = await supabase
    .from("agent_memory_rules")
    .update(patch)
    .eq("id", id)
    .eq("user_id", user.id)
    .select(
      "id, category, sentiment, summary, source_label, origin, evidence_count, active"
    )
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json(
      { error: "Memory rule not found" },
      { status: 404 }
    );
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);

  return NextResponse.json({
    item: {
      id: data.id as string,
      category:
        data.category === "outbound_voice" ? "outbound_voice" : "job_matching",
      sentiment: data.sentiment === "negative" ? "negative" : "positive",
      summary: data.summary as string,
      source: (data.source_label as string) || "Manual",
      origin: (data.origin as string) || "manual",
      evidenceCount:
        typeof data.evidence_count === "number" ? data.evidence_count : 1,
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
    .from("agent_memory_rules")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);
  return NextResponse.json({ ok: true, id, configVersion });
}
