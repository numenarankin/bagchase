import { NextResponse } from "next/server";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ runId: string }> }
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

  const { runId } = await context.params;
  const { data, error } = await supabase
    .from("discovery_runs")
    .select(
      "id, trigger_kind, channels_used, status, evaluated_count, matched_count, deduped_count, error_message, started_at, completed_at"
    )
    .eq("id", runId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json(
      { error: "Discovery run not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    run: {
      id: String(data.id),
      triggerKind: String(data.trigger_kind),
      channelsUsed: Array.isArray(data.channels_used) ? data.channels_used : [],
      status: String(data.status),
      evaluatedCount: Number(data.evaluated_count ?? 0),
      matchedCount: Number(data.matched_count ?? 0),
      dedupedCount: Number(data.deduped_count ?? 0),
      errorMessage:
        typeof data.error_message === "string" ? data.error_message : null,
      startedAt: String(data.started_at),
      completedAt:
        typeof data.completed_at === "string" ? data.completed_at : null,
    },
  });
}
