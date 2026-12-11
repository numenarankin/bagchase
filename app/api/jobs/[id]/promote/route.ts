import { NextResponse } from "next/server";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(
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

  const { id: jobId } = await context.params;

  const { data: job, error: jobErr } = await supabase
    .from("discovered_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (jobErr || !job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  // 1. Check if an opportunity already exists for this discovered_job_id
  const { data: existingOpp } = await supabase
    .from("opportunities")
    .select("id, code")
    .eq("user_id", user.id)
    .eq("discovered_job_id", jobId)
    .maybeSingle();

  if (existingOpp?.id) {
    await supabase
      .from("discovered_jobs")
      .update({ status: "pipeline" })
      .eq("id", jobId)
      .eq("user_id", user.id);

    return NextResponse.json({
      ok: true,
      opportunityId: String(existingOpp.id),
      code: String(existingOpp.code),
      alreadyExisted: true,
    });
  }

  // 2. Atomically allocate next `BC-XXX` code via `allocate_opportunity_code` RPC
  const { data: codeData, error: codeErr } = await supabase.rpc(
    "allocate_opportunity_code",
    { p_user_id: user.id }
  );

  if (codeErr || typeof codeData !== "string" || !codeData) {
    return NextResponse.json(
      {
        error: "Failed to allocate opportunity code",
        detail: codeErr?.message ?? "RPC returned empty code",
      },
      { status: 500 }
    );
  }

  const opportunityCode = codeData;

  // 3. Determine default track & top board position in `Saved`
  const [trackRes, topOppRes] = await Promise.all([
    supabase
      .from("search_tracks")
      .select("track_key")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("opportunities")
      .select("board_position")
      .eq("user_id", user.id)
      .eq("stage", "Saved")
      .order("board_position", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const trackKey =
    typeof trackRes.data?.track_key === "string" && trackRes.data.track_key
      ? trackRes.data.track_key
      : "c-suite-ea";
  const minPos =
    typeof topOppRes.data?.board_position === "number"
      ? topOppRes.data.board_position
      : 2048;
  const boardPosition = minPos / 2;

  const priorityScore = Number(job.priority_score ?? 0);
  const priorityLabel =
    priorityScore >= 85 ? "High" : priorityScore >= 70 ? "Medium" : "Low";

  const salaryMinUsd =
    typeof job.salary_min_usd === "number" ? job.salary_min_usd : null;
  const salaryMaxUsd =
    typeof job.salary_max_usd === "number" ? job.salary_max_usd : null;
  const targetCompUsd =
    salaryMinUsd && salaryMaxUsd
      ? Math.round((salaryMinUsd + salaryMaxUsd) / 2)
      : salaryMaxUsd ?? salaryMinUsd ?? null;

  // 4. Insert `opportunities` row (full USD parity + EA verification + dual scores)
  const { data: createdOpp, error: oppErr } = await supabase
    .from("opportunities")
    .insert({
      user_id: user.id,
      code: opportunityCode,
      discovered_job_id: jobId,
      track_key: trackKey,
      stage: "Saved",
      board_position: boardPosition,
      priority: priorityLabel,
      company: String(job.company ?? "Unknown Company"),
      company_domain: String(job.company_domain ?? ""),
      role: String(job.title ?? "Untitled Role"),
      location: String(job.location ?? "US Remote"),
      remote_status: job.remote_status ?? "Remote",
      remote_verification: job.remote_verification ?? "unclear",
      employment_type: job.employment_type ?? "w2_full_time",
      healthcare_status: job.healthcare_status ?? "unlisted",
      employer_kind: job.employer_kind ?? "direct_hire",
      job_url: String(job.apply_url ?? job.canonical_url ?? ""),
      salary_min_usd: salaryMinUsd,
      salary_max_usd: salaryMaxUsd,
      target_comp_usd: targetCompUsd,
      fit_score: Number(job.fit_score ?? 0),
      conversion_score: Number(job.conversion_score ?? 0),
      priority_score: priorityScore,
      best_connection_tier: job.best_connection_tier ?? "cold",
      connection_summary: job.connection_summary ?? null,
      strengths: Array.isArray(job.match_strengths) ? job.match_strengths : [],
      gaps: Array.isArray(job.match_gaps) ? job.match_gaps : [],
      tags: Array.isArray(job.skills) ? job.skills.slice(0, 6) : [],
      enrichment_status: "none",
      resume_variant_id: job.recommended_resume_variant_id ?? null,
    })
    .select("id, code")
    .single();

  if (oppErr || !createdOpp) {
    return NextResponse.json(
      {
        error: "Failed to create opportunity",
        detail: oppErr?.message ?? "Unknown insert error",
      },
      { status: 500 }
    );
  }

  const opportunityId = String(createdOpp.id);

  // 5. Insert stage_transitions + opportunity_activities + implicit_promote job_feedback + update discovered_jobs.status
  await Promise.all([
    supabase.from("stage_transitions").insert({
      user_id: user.id,
      opportunity_id: opportunityId,
      from_stage: null,
      to_stage: "Saved",
      actor: "user",
    }),
    supabase.from("opportunity_activities").insert({
      user_id: user.id,
      opportunity_id: opportunityId,
      kind: "stage",
      actor: "user",
      message: `Promoted ${String(job.title ?? "")} at ${String(job.company ?? "")} from Jobs Inbox (${opportunityCode})`,
      metadata: {
        discoveredJobId: jobId,
        fitScore: job.fit_score,
        conversionScore: job.conversion_score,
        priorityScore,
      },
    }),
    supabase.from("job_feedback").insert({
      user_id: user.id,
      job_id: jobId,
      job_label: `${String(job.company ?? "")} · ${String(job.title ?? "")}`.slice(
        0,
        140
      ),
      signal_kind: "implicit_promote",
      sentiment: "positive",
      agent_score: priorityScore,
      tags: ["Promoted to Pipeline"],
      note: `Promoted to Pipeline as ${opportunityCode}`,
    }),
    supabase
      .from("discovered_jobs")
      .update({ status: "pipeline" })
      .eq("id", jobId)
      .eq("user_id", user.id),
  ]);

  return NextResponse.json({
    ok: true,
    opportunityId,
    code: opportunityCode,
    alreadyExisted: false,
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

  const { id: jobId } = await context.params;
  const { error } = await supabase
    .from("discovered_jobs")
    .update({ status: "inbox" })
    .eq("id", jobId)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, jobId, status: "inbox" });
}
