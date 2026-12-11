import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  isComposioConfigured,
  isOpenRouterConfigured,
  isSupabaseConfigured,
} from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import { Skeleton } from "@/components/ui/skeleton";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import {
  DEFAULT_AFFILIATIONS,
  DEFAULT_APPLICATION_PROFILE,
  DEFAULT_EA_DREAM_JOB_PROMPT,
  DEFAULT_RUBRIC,
  dreamJobRubricSchema,
  extractResumeExperienceRows,
  normalizeCandidateAffiliations,
  normalizeOnboardingApplicationProfile,
  type OnboardingInitialState,
} from "@/components/onboarding/types";

export const metadata: Metadata = {
  title: "Onboarding",
  description:
    "Set up your Dream Job rubric, master resume, affiliations, application profile, connections, and Gmail sync.",
};

interface OnboardingPageProps {
  searchParams: Promise<{
    step?: string;
    gmail?: string;
    reason?: string;
  }>;
}

function buildDefaultState(initialStep: number): OnboardingInitialState {
  return {
    supabaseConfigured: isSupabaseConfigured(),
    openrouterConfigured: isOpenRouterConfigured(),
    composioConfigured: isComposioConfigured(),
    authenticated: false,
    userEmail: "",
    initialStep,
    onboardingCompletedAt: null,
    profile: {
      fullName: "",
      replyToEmail: "",
      headline: "Executive Assistant",
      location: "",
      timezone: "America/Chicago",
      affiliations: DEFAULT_AFFILIATIONS,
      applicationProfile: DEFAULT_APPLICATION_PROFILE,
    },
    dreamJob: {
      prompt: DEFAULT_EA_DREAM_JOB_PROMPT,
      rubric: DEFAULT_RUBRIC,
      workModes: ["Remote"],
      requiresHealthcare: true,
      employmentTypes: ["w2_full_time"],
      excludeAgencies: true,
      compFloorUsd: 90000,
      compTargetUsd: 115000,
      configVersion: 1,
    },
    resume: null,
    connections: {
      importedCount: 0,
      lastImportedAt: null,
    },
    gmail: {
      status: "disconnected",
      externalEmail: null,
      permissionScope: "draft-creation",
      dailySendLimit: 20,
    },
  };
}

function deriveResumeStep(state: OnboardingInitialState): number {
  const hasRubric =
    state.dreamJob.rubric.mustHaves.length > 0 ||
    state.dreamJob.rubric.searchQueries.length > 0;
  if (!hasRubric) return 1;
  if (!state.resume) return 2;
  const hasAffiliations =
    state.profile.affiliations.schools.length > 0 ||
    state.profile.affiliations.pastEmployers.length > 0 ||
    state.profile.affiliations.cities.length > 0 ||
    state.profile.affiliations.communities.length > 0;
  if (!hasAffiliations) return 3;
  if (!state.profile.fullName || !state.profile.applicationProfile.phone) {
    return 4;
  }
  if (state.connections.importedCount === 0) return 5;
  return 6;
}

async function OnboardingLoader({ searchParams }: OnboardingPageProps) {
  const params = await searchParams;
  const requestedStep = Number(params.step);
  const hasExplicitStep =
    Number.isInteger(requestedStep) && requestedStep >= 1 && requestedStep <= 6;

  const gmailCallbackStatus =
    params.gmail === "connected" || params.gmail === "error"
      ? params.gmail
      : null;
  const gmailCallbackReason =
    typeof params.reason === "string" ? params.reason : null;

  const fallback = buildDefaultState(hasExplicitStep ? requestedStep : 1);
  if (!fallback.supabaseConfigured) {
    return (
      <OnboardingWizard
        initialState={fallback}
        gmailCallbackStatus={gmailCallbackStatus}
        gmailCallbackReason={gmailCallbackReason}
      />
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return (
      <OnboardingWizard
        initialState={fallback}
        gmailCallbackStatus={gmailCallbackStatus}
        gmailCallbackReason={gmailCallbackReason}
      />
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth?next=/onboarding");
  }

  const [profileRes, configRes, resumeRes, integrationsRes, contactsCountRes] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase
        .from("search_configs")
        .select(
          "dream_job_prompt, dream_job_rubric, work_modes, requires_healthcare, employment_types, exclude_agencies, comp_floor_usd, comp_target_usd, config_version"
        )
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("resume_variants")
        .select(
          "id, name, version, headline, skills, experience, source_file_name, raw_text"
        )
        .eq("user_id", user.id)
        .order("is_default", { ascending: false })
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("connected_integrations")
        .select(
          "provider, status, external_email, permission_scope, daily_send_limit, last_synced_at"
        )
        .eq("user_id", user.id)
        .in("provider", ["gmail", "linkedin_csv"]),
      supabase
        .from("contacts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("source", "linkedin_csv"),
    ]);

  const profile = profileRes.data;
  const config = configRes.data;
  const resume = resumeRes.data;
  const integrations = integrationsRes.data ?? [];
  const gmailRow = integrations.find((i) => i.provider === "gmail");
  const csvRow = integrations.find((i) => i.provider === "linkedin_csv");
  const rubricParsed = dreamJobRubricSchema.safeParse(config?.dream_job_rubric);

  const hydrated: OnboardingInitialState = {
    supabaseConfigured: true,
    openrouterConfigured: isOpenRouterConfigured(),
    composioConfigured: isComposioConfigured(),
    authenticated: true,
    userEmail: user.email ?? "",
    initialStep: hasExplicitStep ? requestedStep : 1,
    onboardingCompletedAt: profile?.onboarding_completed_at ?? null,
    profile: {
      fullName:
        profile?.full_name ||
        String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? ""),
      replyToEmail: profile?.reply_to_email || user.email || "",
      headline: profile?.headline || "Executive Assistant",
      location: profile?.location ?? "",
      timezone: profile?.timezone || "America/Chicago",
      affiliations: normalizeCandidateAffiliations(profile?.affiliations),
      applicationProfile: normalizeOnboardingApplicationProfile(
        profile?.application_profile
      ),
    },
    dreamJob: {
      prompt: config?.dream_job_prompt || DEFAULT_EA_DREAM_JOB_PROMPT,
      rubric: rubricParsed.success ? rubricParsed.data : DEFAULT_RUBRIC,
      workModes:
        Array.isArray(config?.work_modes) && config.work_modes.length > 0
          ? config.work_modes
          : ["Remote"],
      requiresHealthcare: config?.requires_healthcare ?? true,
      employmentTypes:
        Array.isArray(config?.employment_types) &&
        config.employment_types.length > 0
          ? config.employment_types
          : ["w2_full_time"],
      excludeAgencies: config?.exclude_agencies ?? true,
      compFloorUsd: config?.comp_floor_usd ?? 90000,
      compTargetUsd: config?.comp_target_usd ?? 115000,
      configVersion: config?.config_version ?? 1,
    },
    resume: resume
      ? (() => {
          const experienceRows = extractResumeExperienceRows(resume.experience);
          const skillsList = Array.isArray(resume.skills)
            ? resume.skills.filter((s): s is string => typeof s === "string")
            : [];
          return {
            id: resume.id,
            name: resume.name,
            version: resume.version,
            headline: resume.headline,
            experienceCount: experienceRows.length,
            skillCount: skillsList.length,
            sourceFileName: resume.source_file_name,
            hasRawText: Boolean(resume.raw_text),
            experience: experienceRows,
            skills: skillsList.slice(0, 12),
          };
        })()
      : null,
    connections: {
      importedCount: contactsCountRes.count ?? 0,
      lastImportedAt: csvRow?.last_synced_at ?? null,
    },
    gmail: {
      status:
        (gmailRow?.status as OnboardingInitialState["gmail"]["status"]) ??
        "disconnected",
      externalEmail: gmailRow?.external_email ?? null,
      permissionScope:
        (gmailRow?.permission_scope as OnboardingInitialState["gmail"]["permissionScope"]) ??
        "draft-creation",
      dailySendLimit: gmailRow?.daily_send_limit ?? 20,
    },
  };

  if (!hasExplicitStep) {
    hydrated.initialStep = deriveResumeStep(hydrated);
  }

  return (
    <OnboardingWizard
      initialState={hydrated}
      gmailCallbackStatus={gmailCallbackStatus}
      gmailCallbackReason={gmailCallbackReason}
    />
  );
}

function OnboardingSkeleton() {
  return (
    <div className="min-h-screen bg-background">
      <div className="h-14 border-b border-border/80 px-6" />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-10 md:px-6">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 rounded-lg" />
          ))}
        </div>
        <div className="space-y-4 rounded-xl border border-border/80 bg-card p-6">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-28 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}

export default function OnboardingPage({ searchParams }: OnboardingPageProps) {
  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <OnboardingLoader searchParams={searchParams} />
    </Suspense>
  );
}
