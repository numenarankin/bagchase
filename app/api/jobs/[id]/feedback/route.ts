import { NextResponse } from "next/server";
import { consolidateJobFeedback } from "@/lib/jobs/memory-consolidator";
import { jobFeedbackRequestSchema } from "@/lib/jobs/schemas";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(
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

  const parsed = jobFeedbackRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { id: jobId } = await context.params;
  const { data: job, error: jobErr } = await supabase
    .from("discovered_jobs")
    .select("id, title, company, fit_score, priority_score")
    .eq("id", jobId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (jobErr || !job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const jobTitle = String(job.title ?? "Role");
  const company = String(job.company ?? "Company");
  const agentScore =
    typeof job.fit_score === "number"
      ? job.fit_score
      : typeof job.priority_score === "number"
        ? job.priority_score
        : null;

  const { data: feedbackRow, error: fbErr } = await supabase
    .from("job_feedback")
    .insert({
      user_id: user.id,
      job_id: jobId,
      job_label: `${company} · ${jobTitle}`.slice(0, 140),
      signal_kind: "explicit",
      sentiment: parsed.data.sentiment,
      user_score: parsed.data.userScore ?? null,
      agent_score: agentScore,
      tags: parsed.data.tags,
      note: parsed.data.note,
    })
    .select("id, created_at")
    .single();

  if (fbErr || !feedbackRow) {
    return NextResponse.json(
      { error: "Failed to persist job feedback", detail: fbErr?.message },
      { status: 500 }
    );
  }

  const consolidated = await consolidateJobFeedback({
    supabase,
    userId: user.id,
    feedbackId: String(feedbackRow.id),
    jobId,
    jobTitle,
    company,
    sentiment: parsed.data.sentiment,
    userScore: parsed.data.userScore ?? null,
    agentScore,
    tags: parsed.data.tags,
    note: parsed.data.note,
  });

  return NextResponse.json({
    ok: true,
    feedbackId: String(feedbackRow.id),
    action: consolidated.action,
    memoryRule: consolidated.memoryRule,
    supersededRuleId: consolidated.supersededRuleId ?? null,
    suggestDealbreakerPromotion: consolidated.suggestDealbreakerPromotion,
  });
}
