import { NextResponse } from "next/server";
import { bumpSearchConfigVersion } from "@/lib/config/dream-job";
import { memoryRuleCreateSchema } from "@/lib/config/schemas";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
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

  const url = new URL(request.url);
  const category = url.searchParams.get("category");

  let query = supabase
    .from("agent_memory_rules")
    .select(
      "id, category, sentiment, summary, source_label, origin, evidence_count, active, created_at"
    )
    .eq("user_id", user.id)
    .is("superseded_by", null)
    .order("created_at", { ascending: false });

  if (category === "job_matching" || category === "outbound_voice") {
    query = query.eq("category", category);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const items = (data ?? []).map((row) => ({
    id: row.id as string,
    category:
      row.category === "outbound_voice" ? "outbound_voice" : "job_matching",
    sentiment: row.sentiment === "negative" ? "negative" : "positive",
    summary: row.summary as string,
    source: (row.source_label as string) || "Manual",
    origin: (row.origin as string) || "manual",
    evidenceCount:
      typeof row.evidence_count === "number" ? row.evidence_count : 1,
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

  const parsed = memoryRuleCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const sourceLabel =
    parsed.data.sourceLabel ||
    (parsed.data.category === "outbound_voice"
      ? "Manual voice rule"
      : "Manual config");

  const { data, error } = await supabase
    .from("agent_memory_rules")
    .insert({
      user_id: user.id,
      category: parsed.data.category,
      sentiment: parsed.data.sentiment,
      summary: parsed.data.summary,
      source_label: sourceLabel,
      origin: parsed.data.origin,
      evidence_count: 1,
      active: parsed.data.active,
    })
    .select(
      "id, category, sentiment, summary, source_label, origin, evidence_count, active"
    )
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to create memory rule" },
      { status: 500 }
    );
  }

  const configVersion = await bumpSearchConfigVersion(supabase, user.id);

  return NextResponse.json(
    {
      item: {
        id: data.id as string,
        category:
          data.category === "outbound_voice"
            ? "outbound_voice"
            : "job_matching",
        sentiment: data.sentiment === "negative" ? "negative" : "positive",
        summary: data.summary as string,
        source: (data.source_label as string) || sourceLabel,
        origin: (data.origin as string) || "manual",
        evidenceCount:
          typeof data.evidence_count === "number" ? data.evidence_count : 1,
        active: Boolean(data.active),
      },
      configVersion,
    },
    { status: 201 }
  );
}
