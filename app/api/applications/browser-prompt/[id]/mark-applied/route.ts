import { NextResponse } from "next/server";
import { mapApplicationPromptRow } from "@/lib/applications/browser-prompt";
import { requireAuthedSupabase } from "@/lib/resumes/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { data: promptRow, error: fetchError } = await supabase
    .from("application_prompts")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!promptRow) {
    return NextResponse.json(
      { error: "Application prompt not found" },
      { status: 404 }
    );
  }

  const nowIso = new Date().toISOString();
  let opportunityId = (promptRow.opportunity_id as string | null) ?? null;
  const discoveredJobId = (promptRow.discovered_job_id as string | null) ?? null;
  const company = String(promptRow.company ?? "Target Company");
  const role = String(promptRow.role ?? "Executive Assistant");
  let trackKey: string | null = null;
  let stageUpdated = false;

  // 1. If linked opportunity exists, update stage -> 'Applied' (if still 'Saved') + applied_at
  if (opportunityId) {
    const { data: opp } = await supabase
      .from("opportunities")
      .select("id, stage, applied_at, track_key")
      .eq("id", opportunityId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (opp) {
      trackKey = (opp.track_key as string | null) ?? null;
      const shouldAdvanceStage = opp.stage === "Saved";
      const oppUpdate: Record<string, unknown> = {
        applied_at: opp.applied_at ?? nowIso,
        last_activity_at: nowIso,
      };
      if (shouldAdvanceStage) {
        oppUpdate.stage = "Applied";
        oppUpdate.stage_changed_at = nowIso;
        stageUpdated = true;
      }

      await supabase
        .from("opportunities")
        .update(oppUpdate)
        .eq("id", opportunityId)
        .eq("user_id", user.id);

      if (shouldAdvanceStage) {
        await supabase.from("stage_transitions").insert({
          user_id: user.id,
          opportunity_id: opportunityId,
          from_stage: "Saved",
          to_stage: "Applied",
          actor: "user",
        });
      }

      await supabase.from("opportunity_activities").insert({
        user_id: user.id,
        opportunity_id: opportunityId,
        kind: "stage",
        actor: "AI Browser Prompt",
        message: `Marked portal application submitted (Touch 0) for ${company} — ${role}.`,
        metadata: {
          applicationPromptId: id,
          sourceUrl: promptRow.source_url ?? "",
        },
      });
    }
  } else {
    // Create a linked Pipeline Opportunity in 'Applied' stage so Touch 0 is always tracked in CRM
    const { data: codeData } = await supabase.rpc("allocate_opportunity_code", {
      p_user_id: user.id,
    });
    const code =
      typeof codeData === "string" && codeData
        ? codeData
        : `BC-${Math.floor(100 + Math.random() * 900)}`;

    const { data: createdOpp } = await supabase
      .from("opportunities")
      .insert({
        user_id: user.id,
        code,
        discovered_job_id: discoveredJobId,
        stage: "Applied",
        company,
        role,
        job_url: String(promptRow.source_url ?? ""),
        resume_variant_id: (promptRow.resume_variant_id as string | null) ?? null,
        applied_at: nowIso,
        stage_changed_at: nowIso,
        last_activity_at: nowIso,
      })
      .select("id, track_key")
      .maybeSingle();

    if (createdOpp?.id) {
      opportunityId = String(createdOpp.id);
      trackKey = (createdOpp.track_key as string | null) ?? null;
      stageUpdated = true;

      await Promise.all([
        supabase.from("stage_transitions").insert({
          user_id: user.id,
          opportunity_id: opportunityId,
          from_stage: null,
          to_stage: "Applied",
          actor: "user",
        }),
        supabase.from("opportunity_activities").insert({
          user_id: user.id,
          opportunity_id: opportunityId,
          kind: "stage",
          actor: "AI Browser Prompt",
          message: `Submitted portal application via AI Browser Prompt (Touch 0) for ${company} — ${role}.`,
          metadata: { applicationPromptId: id },
        }),
      ]);
    }
  }

  // 2. Mark application_prompts.marked_applied_at = now() and link opportunity_id
  const { data: updatedPrompt, error: updateError } = await supabase
    .from("application_prompts")
    .update({
      marked_applied_at: nowIso,
      ...(opportunityId ? { opportunity_id: opportunityId } : {}),
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updatedPrompt) {
    return NextResponse.json(
      { error: updateError?.message || "Failed to mark prompt as applied" },
      { status: 500 }
    );
  }

  // 3. Log activity_events (application_submitted)
  await supabase.from("activity_events").insert({
    user_id: user.id,
    event_type: "application_submitted",
    track_key: trackKey,
    opportunity_id: opportunityId,
    metadata: {
      applicationPromptId: id,
      company,
      role,
      via: "ai_browser_prompt",
    },
    occurred_at: nowIso,
  });

  // 4. Log implicit_apply feedback on discovered_job if linked (job_feedback.job_id is NOT NULL FK)
  if (discoveredJobId) {
    await Promise.all([
      supabase.from("job_feedback").insert({
        user_id: user.id,
        job_id: discoveredJobId,
        job_label: `${company} — ${role}`,
        signal_kind: "implicit_apply",
        sentiment: "positive",
        tags: ["applied", "browser-prompt"],
        note: "Applied via AI Browser Application Prompt (Touch 0).",
      }),
      supabase
        .from("discovered_jobs")
        .update({ status: "pipeline" })
        .eq("id", discoveredJobId)
        .eq("user_id", user.id)
        .eq("status", "inbox"),
    ]);
  }

  return NextResponse.json({
    prompt: mapApplicationPromptRow(updatedPrompt as Record<string, unknown>),
    opportunityId,
    stageUpdated,
  });
}
