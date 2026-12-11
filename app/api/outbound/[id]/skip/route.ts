import { NextResponse } from "next/server";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

/**
 * POST /api/outbound/[id]/skip
 *
 * Marks an outbound review item as `skipped` and cancels its `draft_ready` enrollment.
 */
export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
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

  const { data: outreach } = await supabase
    .from("outreach_messages")
    .select("id, enrollment_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!outreach) {
    return NextResponse.json(
      { error: "Outbound draft not found." },
      { status: 404 }
    );
  }

  const nowIso = new Date().toISOString();

  await Promise.all([
    supabase
      .from("outreach_messages")
      .update({ status: "skipped" })
      .eq("id", id)
      .eq("user_id", user.id),
    outreach.enrollment_id
      ? supabase
          .from("sequence_enrollments")
          .update({
            status: "canceled",
            stopped_reason: "skipped_in_queue",
            stopped_at: nowIso,
          })
          .eq("id", outreach.enrollment_id)
          .eq("user_id", user.id)
      : Promise.resolve(),
  ]);

  return NextResponse.json({ ok: true, id, status: "skipped" });
}
