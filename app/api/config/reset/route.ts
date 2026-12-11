import { NextResponse } from "next/server";
import {
  DEFAULT_AUTONOMY_SETTINGS,
  DEFAULT_JOB_SOURCES,
  DEFAULT_SCORING_WEIGHTS,
  INITIAL_SEARCH_CONFIG,
  toDbDiscoveryCadence,
  toDbJobSources,
  toDbMirroringIntensity,
  toDbResumeExportFormat,
  toDbTailoringAggressiveness,
} from "@/lib/config/data";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: "Supabase is not configured yet.",
        setupRequired: true,
        config: INITIAL_SEARCH_CONFIG,
      },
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

  let resetDreamJob = false;
  try {
    const body = (await request.json()) as { resetDreamJob?: boolean };
    resetDreamJob = Boolean(body?.resetDreamJob);
  } catch {
    // Body is optional
  }

  const { data: existing } = await supabase
    .from("search_configs")
    .select("config_version, dream_job_prompt, dream_job_rubric")
    .eq("user_id", user.id)
    .maybeSingle();

  const nextVersion =
    (typeof existing?.config_version === "number"
      ? existing.config_version
      : 1) + 1;

  const payload: Record<string, unknown> = {
    user_id: user.id,
    target_titles: INITIAL_SEARCH_CONFIG.targetTitles,
    work_modes: INITIAL_SEARCH_CONFIG.workModes,
    preferred_locations: INITIAL_SEARCH_CONFIG.preferredLocations,
    timezone_window: INITIAL_SEARCH_CONFIG.timezoneWindow,
    work_authorization: INITIAL_SEARCH_CONFIG.workAuthorization,
    requires_healthcare: INITIAL_SEARCH_CONFIG.requiresHealthcare,
    employment_types: INITIAL_SEARCH_CONFIG.employmentTypes,
    exclude_agencies: INITIAL_SEARCH_CONFIG.excludeAgencies,
    comp_floor_usd: INITIAL_SEARCH_CONFIG.compFloorUsd,
    comp_target_usd: INITIAL_SEARCH_CONFIG.compTargetUsd,
    target_industries: INITIAL_SEARCH_CONFIG.targetIndustries,
    dream_companies: INITIAL_SEARCH_CONFIG.dreamCompanies,
    excluded_companies: INITIAL_SEARCH_CONFIG.excludedCompanies,
    primary_skills: INITIAL_SEARCH_CONFIG.primarySkills,
    secondary_skills: INITIAL_SEARCH_CONFIG.secondarySkills,
    career_goals: INITIAL_SEARCH_CONFIG.careerGoals,
    availability_note: INITIAL_SEARCH_CONFIG.availabilityNote,
    recruiter_notes: INITIAL_SEARCH_CONFIG.recruiterNotes,
    resume_export_format: toDbResumeExportFormat(
      INITIAL_SEARCH_CONFIG.resumeExportFormat
    ),
    tailoring_aggressiveness: toDbTailoringAggressiveness(
      INITIAL_SEARCH_CONFIG.tailoringAggressiveness
    ),
    prose_tone: INITIAL_SEARCH_CONFIG.proseTone,
    mirroring_intensity: toDbMirroringIntensity(
      INITIAL_SEARCH_CONFIG.mirroringIntensity
    ),
    avoid_phrases: INITIAL_SEARCH_CONFIG.avoidPhrases,
    elevator_pitch: INITIAL_SEARCH_CONFIG.elevatorPitch,
    discovery_cadence: toDbDiscoveryCadence(
      INITIAL_SEARCH_CONFIG.discoveryCadence
    ),
    match_score_threshold: INITIAL_SEARCH_CONFIG.matchScoreThreshold,
    job_sources: toDbJobSources(DEFAULT_JOB_SOURCES),
    custom_career_urls: INITIAL_SEARCH_CONFIG.customCareerUrls,
    enable_trigger_sourcing: INITIAL_SEARCH_CONFIG.enableTriggerSourcing,
    scoring_weights: DEFAULT_SCORING_WEIGHTS,
    autonomy_settings: DEFAULT_AUTONOMY_SETTINGS,
    follow_up_application_days: INITIAL_SEARCH_CONFIG.followUpApplicationDays,
    follow_up_recruiter_days: INITIAL_SEARCH_CONFIG.followUpRecruiterDays,
    follow_up_interview_days: INITIAL_SEARCH_CONFIG.followUpInterviewDays,
    config_version: nextVersion,
  };

  if (resetDreamJob) {
    payload.dream_job_prompt = INITIAL_SEARCH_CONFIG.dreamJobPrompt;
    payload.dream_job_rubric = INITIAL_SEARCH_CONFIG.dreamJobRubric;
    payload.dream_job_embedding = null;
  }

  const { error } = await supabase
    .from("search_configs")
    .upsert(payload, { onConflict: "user_id" });

  if (error) {
    return NextResponse.json(
      { error: "Failed to reset search config", detail: error.message },
      { status: 500 }
    );
  }

  await supabase
    .from("candidate_context_notes")
    .delete()
    .eq("user_id", user.id)
    .eq("category", "preferences")
    .eq("title", "__search_scope_preferences__");

  return NextResponse.json({
    ok: true,
    configVersion: nextVersion,
    preservedDreamJob: !resetDreamJob,
  });
}
