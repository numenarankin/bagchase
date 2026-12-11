import { NextResponse } from "next/server";
import { bumpSearchConfigVersion } from "@/lib/config/dream-job";
import { formatRelativeTime } from "@/lib/jobs/comp";
import { memoryRulePatchSchema } from "@/lib/jobs/schemas";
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = memoryRulePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { id } = await context.params;

  if (parsed.data.promoteToDealbreaker) {
    const { data: ruleRow, error: fetchErr } = await supabase
      .from("agent_memory_rules")
      .select("id, summary, evidence_count")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (fetchErr || !ruleRow) {
      return NextResponse.json(
        { error: "Memory rule not found" },
        { status: 404 }
      );
    }

    const { data: createdNote, error: noteErr } = await supabase
      .from("candidate_context_notes")
      .insert({
        user_id: user.id,
        category: "dealbreakers",
        title: String(ruleRow.summary),
        detail: `Promoted to hard dealbreaker after ${Number(ruleRow.evidence_count ?? 3)} recurring feedback signals.`,
        severity: "hard",
        impact_weight: 4,
        active: true,
      })
      .select("id, title, severity, active")
      .single();

    if (noteErr || !createdNote) {
      return NextResponse.json(
        { error: noteErr?.message ?? "Failed to promote dealbreaker" },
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
        id: String(createdNote.id),
        rule: String(createdNote.title),
        severity: "hard",
        active: true,
      },
      configVersion,
    });
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.summary !== undefined) patch.summary = parsed.data.summary;
  if (parsed.data.sentiment !== undefined) patch.sentiment = parsed.data.sentiment;
  if (parsed.data.active !== undefined) patch.active = parsed.data.active;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "No fields to update" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("agent_memory_rules")
    .update(patch)
    .eq("id", id)
    .eq("user_id", user.id)
    .select(
      "id, sentiment, summary, source_label, origin, evidence_count, active, created_at"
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
  const createdAt =
    typeof data.created_at === "string"
      ? data.created_at
      : new Date().toISOString();

  return NextResponse.json({
    ok: true,
    memoryRule: {
      id: String(data.id),
      jobId: null,
      jobLabel: String(data.source_label ?? "Agent Memory"),
      sentiment: data.sentiment === "negative" ? "negative" : "positive",
      tags: [],
      note: String(data.summary),
      memorySummary: String(data.summary),
      origin: String(data.origin ?? "manual"),
      evidenceCount: Number(data.evidence_count ?? 1),
      active: Boolean(data.active),
      createdAt,
      createdAtLabel: formatRelativeTime(createdAt),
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
