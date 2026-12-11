import { NextResponse } from "next/server";
import {
  loadGmailHealthForUser,
  loadHydratedThreadsForUser,
} from "@/lib/gmail/queries";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

/**
 * GET /api/inbox/threads
 *
 * Returns hydrated inbox threads (with linked opportunity, active enrollment pill,
 * messages, and attachments), folder counts, labels, and Gmail health.
 */
export async function GET(req: Request) {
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

  const url = new URL(req.url);
  const limitParam = Number(url.searchParams.get("limit") ?? 120);
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(limitParam, 1), 250)
    : 120;

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", user.id)
    .maybeSingle();

  const [threads, gmail, labelsRes] = await Promise.all([
    loadHydratedThreadsForUser(supabase, user.id, limit),
    loadGmailHealthForUser(supabase, user.id, profile?.timezone),
    supabase
      .from("email_labels")
      .select("name")
      .eq("user_id", user.id)
      .order("name", { ascending: true }),
  ]);

  return NextResponse.json({
    threads,
    gmail,
    labels: (labelsRes.data ?? []).map((l) => l.name),
  });
}
