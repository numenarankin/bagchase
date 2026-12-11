import { NextResponse } from "next/server";
import {
  normalizeScoringWeights,
  toDbDiscoveryCadence,
  toDbJobSources,
  toDbMirroringIntensity,
  toDbResumeExportFormat,
  toDbTailoringAggressiveness,
} from "@/lib/config/data";
import {
  bumpSearchConfigVersion,
  loadConfigWorkspaceData,
} from "@/lib/config/dream-job";
import { configPatchSchema } from "@/lib/config/schemas";
import { isSafeExternalUrl } from "@/lib/security/encryption";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const SCOPE_PREFS_NOTE_TITLE = "__search_scope_preferences__";

export async function GET(request: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const data = await loadConfigWorkspaceData();
  const url = new URL(request.url);
  if (url.searchParams.get("export") === "1") {
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="bagchase-config.json"',
      },
    });
  }
  return NextResponse.json(data);
}

export async function PATCH(request: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: "Supabase is not configured yet. Add env vars to .env.local.",
        setupRequired: true,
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = configPatchSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const pathLabel = firstIssue?.path?.length
      ? `${firstIssue.path.join(".")}: `
      : "";
    return NextResponse.json(
      {
        error: firstIssue
          ? `${pathLabel}${firstIssue.message}`
          : "Validation failed",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const patch = parsed.data;
  const searchPatch: Record<string, unknown> = {};

  if (patch.dreamJobPrompt !== undefined) {
    searchPatch.dream_job_prompt = patch.dreamJobPrompt;
  }
  if (patch.dreamJobRubric !== undefined) {
    searchPatch.dream_job_rubric = patch.dreamJobRubric;
  }
  if (patch.targetTitles !== undefined) {
    searchPatch.target_titles = patch.targetTitles;
  }
  if (patch.workModes !== undefined) {
    searchPatch.work_modes = patch.workModes;
  }
  if (patch.preferredLocations !== undefined) {
    searchPatch.preferred_locations = patch.preferredLocations;
  }
  if (patch.timezoneWindow !== undefined) {
    searchPatch.timezone_window = patch.timezoneWindow;
  }
  if (patch.workAuthorization !== undefined) {
    searchPatch.work_authorization = patch.workAuthorization;
  }
  if (patch.requiresHealthcare !== undefined) {
    searchPatch.requires_healthcare = patch.requiresHealthcare;
  }
  if (patch.employmentTypes !== undefined) {
    searchPatch.employment_types = patch.employmentTypes;
  }
  if (patch.excludeAgencies !== undefined) {
    searchPatch.exclude_agencies = patch.excludeAgencies;
  }
  if (patch.compFloorUsd !== undefined) {
    searchPatch.comp_floor_usd = patch.compFloorUsd;
  }
  if (patch.compTargetUsd !== undefined) {
    searchPatch.comp_target_usd = patch.compTargetUsd;
  }
  if (patch.targetIndustries !== undefined) {
    searchPatch.target_industries = patch.targetIndustries;
  }
  if (patch.dreamCompanies !== undefined) {
    searchPatch.dream_companies = patch.dreamCompanies;
  }
  if (patch.excludedCompanies !== undefined) {
    searchPatch.excluded_companies = patch.excludedCompanies;
  }
  if (patch.primarySkills !== undefined) {
    searchPatch.primary_skills = patch.primarySkills;
  }
  if (patch.secondarySkills !== undefined) {
    searchPatch.secondary_skills = patch.secondarySkills;
  }
  if (patch.careerGoals !== undefined) {
    searchPatch.career_goals = patch.careerGoals;
  }
  if (patch.availabilityNote !== undefined) {
    searchPatch.availability_note = patch.availabilityNote;
  }
  if (patch.recruiterNotes !== undefined) {
    searchPatch.recruiter_notes = patch.recruiterNotes;
  }
  if (patch.resumeExportFormat !== undefined) {
    searchPatch.resume_export_format = toDbResumeExportFormat(
      patch.resumeExportFormat
    );
  }
  if (patch.tailoringAggressiveness !== undefined) {
    searchPatch.tailoring_aggressiveness = toDbTailoringAggressiveness(
      patch.tailoringAggressiveness
    );
  }
  if (patch.proseTone !== undefined) {
    searchPatch.prose_tone = patch.proseTone;
  }
  if (patch.mirroringIntensity !== undefined) {
    searchPatch.mirroring_intensity = toDbMirroringIntensity(
      patch.mirroringIntensity
    );
  }
  if (patch.avoidPhrases !== undefined) {
    searchPatch.avoid_phrases = patch.avoidPhrases;
  }
  if (patch.elevatorPitch !== undefined) {
    searchPatch.elevator_pitch = patch.elevatorPitch;
  }
  if (patch.discoveryCadence !== undefined) {
    searchPatch.discovery_cadence = toDbDiscoveryCadence(patch.discoveryCadence);
  }
  if (patch.matchScoreThreshold !== undefined) {
    searchPatch.match_score_threshold = patch.matchScoreThreshold;
  }
  if (patch.jobSources !== undefined) {
    searchPatch.job_sources = toDbJobSources(patch.jobSources);
  }
  if (patch.customCareerUrls !== undefined) {
    const invalidUrl = patch.customCareerUrls.find(
      (url) => !isSafeExternalUrl(url)
    );
    if (invalidUrl) {
      return NextResponse.json(
        {
          error:
            "Custom career URLs must be safe public http:// or https:// addresses.",
        },
        { status: 400 }
      );
    }
    searchPatch.custom_career_urls = patch.customCareerUrls;
  }
  if (patch.enableTriggerSourcing !== undefined) {
    searchPatch.enable_trigger_sourcing = patch.enableTriggerSourcing;
  }
  if (patch.scoringWeights !== undefined) {
    searchPatch.scoring_weights = normalizeScoringWeights(patch.scoringWeights);
  }
  if (patch.autonomySettings !== undefined) {
    searchPatch.autonomy_settings = patch.autonomySettings;
  }
  if (patch.followUpApplicationDays !== undefined) {
    searchPatch.follow_up_application_days = patch.followUpApplicationDays;
  }
  if (patch.followUpRecruiterDays !== undefined) {
    searchPatch.follow_up_recruiter_days = patch.followUpRecruiterDays;
  }
  if (patch.followUpInterviewDays !== undefined) {
    searchPatch.follow_up_interview_days = patch.followUpInterviewDays;
  }

  let nextVersion: number | undefined;

  if (Object.keys(searchPatch).length > 0) {
    const { data: existing } = await supabase
      .from("search_configs")
      .select("config_version")
      .eq("user_id", user.id)
      .maybeSingle();

    nextVersion =
      (typeof existing?.config_version === "number"
        ? existing.config_version
        : 1) + 1;

    const { error: upsertErr } = await supabase
      .from("search_configs")
      .upsert(
        {
          user_id: user.id,
          ...searchPatch,
          config_version: nextVersion,
        },
        { onConflict: "user_id" }
      );

    if (upsertErr) {
      return NextResponse.json(
        { error: "Failed to save search config", detail: upsertErr.message },
        { status: 500 }
      );
    }
  }

  const profilePatch: Record<string, unknown> = {};
  if (patch.affiliations !== undefined) {
    profilePatch.affiliations = patch.affiliations;
  }
  if (patch.applicationProfile !== undefined) {
    profilePatch.application_profile = patch.applicationProfile;
  }
  if (patch.defaultResumeVariantId !== undefined) {
    profilePatch.default_resume_variant_id = patch.defaultResumeVariantId;
  }

  if (Object.keys(profilePatch).length > 0) {
    const { error: profErr } = await supabase
      .from("profiles")
      .upsert(
        {
          id: user.id,
          ...profilePatch,
        },
        { onConflict: "id" }
      );

    if (profErr) {
      return NextResponse.json(
        { error: "Failed to save profile fields", detail: profErr.message },
        { status: 500 }
      );
    }
  }

  if (patch.dailySendLimit !== undefined) {
    const { error: limitErr } = await supabase
      .from("connected_integrations")
      .upsert(
        {
          user_id: user.id,
          provider: "gmail",
          daily_send_limit: patch.dailySendLimit,
        },
        { onConflict: "user_id,provider" }
      );
    if (limitErr) {
      return NextResponse.json(
        {
          error: "Failed to save daily outbound send cap",
          detail: limitErr.message,
        },
        { status: 500 }
      );
    }
  }

  const hasScopePrefsPatch =
    patch.roleLevels !== undefined ||
    patch.companyStages !== undefined ||
    patch.teamSizePreference !== undefined;

  if (hasScopePrefsPatch) {
    const { data: existingPref } = await supabase
      .from("candidate_context_notes")
      .select("id, detail")
      .eq("user_id", user.id)
      .eq("category", "preferences")
      .eq("title", SCOPE_PREFS_NOTE_TITLE)
      .maybeSingle();

    let mergedPrefs: Record<string, unknown> = {};
    if (typeof existingPref?.detail === "string" && existingPref.detail.trim()) {
      try {
        const parsedDetail = JSON.parse(existingPref.detail) as unknown;
        if (parsedDetail && typeof parsedDetail === "object") {
          mergedPrefs = parsedDetail as Record<string, unknown>;
        }
      } catch {
        mergedPrefs = {};
      }
    }

    if (patch.roleLevels !== undefined) {
      mergedPrefs.roleLevels = patch.roleLevels;
    }
    if (patch.companyStages !== undefined) {
      mergedPrefs.companyStages = patch.companyStages;
    }
    if (patch.teamSizePreference !== undefined) {
      mergedPrefs.teamSizePreference = patch.teamSizePreference;
    }

    const detailJson = JSON.stringify(mergedPrefs);
    const prefErr = existingPref?.id
      ? (
          await supabase
            .from("candidate_context_notes")
            .update({ detail: detailJson, active: true })
            .eq("id", existingPref.id)
            .eq("user_id", user.id)
        ).error
      : (
          await supabase.from("candidate_context_notes").insert({
            user_id: user.id,
            category: "preferences",
            title: SCOPE_PREFS_NOTE_TITLE,
            detail: detailJson,
            tags: ["search-scope"],
            severity: "soft",
            active: true,
          })
        ).error;

    if (prefErr) {
      return NextResponse.json(
        {
          error: "Failed to save role scope preferences",
          detail: prefErr.message,
        },
        { status: 500 }
      );
    }
  }

  if (
    nextVersion === undefined &&
    (Object.keys(profilePatch).length > 0 || hasScopePrefsPatch)
  ) {
    nextVersion = await bumpSearchConfigVersion(supabase, user.id);
  }

  return NextResponse.json({
    ok: true,
    configVersion: nextVersion ?? 1,
    updatedAt: new Date().toISOString(),
  });
}
