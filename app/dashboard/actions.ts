"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import type { DashboardTask, TaskCategory } from "@/lib/dashboard/types";
import {
  formatDueLabelInTimezone,
  normalizeTimezone,
  resolveDuePresetToUtcIso,
} from "@/lib/goals/periods";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const JobIdSchema = z.string().uuid("Invalid job ID.");
const JobIdsSchema = z.array(z.string().uuid()).min(1).max(50);

const ToggleTaskSchema = z.object({
  taskId: z.string().uuid(),
  completed: z.boolean(),
});

const CreateTaskSchema = z.object({
  title: z.string().trim().min(1, "Task title is required.").max(240),
  company: z.string().trim().max(120).optional(),
  duePreset: z.enum(["Today", "Tomorrow", "Next Mon"]).default("Today"),
  category: z
    .enum(["Follow-up", "Outreach", "Application", "Prep", "Custom"])
    .default("Follow-up"),
});

const DeleteTaskSchema = z.string().uuid("Invalid task ID.");

export type DashboardActionResult<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

async function requireAuthedClient() {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      ok: false as const,
      error: "Supabase is not configured yet. Add keys in .env.local.",
    };
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { ok: false as const, error: "Please sign in to perform this action." };
  }
  return { ok: true as const, supabase, user };
}

export async function promoteDiscoveredJobAction(
  jobId: string
): Promise<DashboardActionResult<{ opportunityId: string; code: string }>> {
  const parsed = JobIdSchema.safeParse(jobId);
  if (!parsed.success) {
    return { ok: false, error: "Invalid job ID." };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { supabase, user } = auth;

  const { data: job, error: jobErr } = await supabase
    .from("discovered_jobs")
    .select(
      "id, company, company_domain, title, location, remote_status, remote_verification, employment_type, healthcare_status, employer_kind, apply_url, canonical_url, salary_min_usd, salary_max_usd, fit_score, conversion_score, priority_score, best_connection_tier, connection_summary, match_strengths, match_gaps, recommended_resume_variant_id"
    )
    .eq("id", parsed.data)
    .eq("user_id", user.id)
    .maybeSingle();

  if (jobErr || !job) {
    return { ok: false, error: "Job not found." };
  }

  // Idempotency: check if opportunity already exists for this discovered job
  const { data: existingOpp } = await supabase
    .from("opportunities")
    .select("id, code")
    .eq("user_id", user.id)
    .eq("discovered_job_id", job.id)
    .maybeSingle();

  if (existingOpp) {
    await supabase
      .from("discovered_jobs")
      .update({ status: "pipeline" })
      .eq("id", job.id)
      .eq("user_id", user.id);

    revalidatePath("/");
    revalidatePath("/jobs");
    revalidatePath("/pipeline");
    return {
      ok: true,
      opportunityId: existingOpp.id,
      code: existingOpp.code,
    };
  }

  // Resolve user's default track + allocate atomic BC-XXX code
  const [defaultTrackRes, codeRes] = await Promise.all([
    supabase
      .from("search_tracks")
      .select("track_key")
      .eq("user_id", user.id)
      .eq("archived", false)
      .order("is_default", { ascending: false })
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase.rpc("allocate_opportunity_code", { p_user_id: user.id }),
  ]);

  if (codeRes.error || !codeRes.data) {
    return {
      ok: false,
      error:
        codeRes.error?.message || "Could not allocate opportunity code.",
    };
  }

  const code = String(codeRes.data);
  const trackKey =
    (defaultTrackRes.data as { track_key?: string } | null)?.track_key ||
    "c-suite-ea";

  const targetCompUsd =
    typeof job.salary_min_usd === "number" &&
    typeof job.salary_max_usd === "number"
      ? Math.round((job.salary_min_usd + job.salary_max_usd) / 2)
      : job.salary_max_usd ?? job.salary_min_usd ?? null;

  const priority =
    Number(job.priority_score ?? 0) >= 85
      ? "High"
      : Number(job.priority_score ?? 0) >= 70
        ? "Medium"
        : "Low";

  const { data: insertedOpp, error: insertErr } = await supabase
    .from("opportunities")
    .insert({
      user_id: user.id,
      code,
      discovered_job_id: job.id,
      track_key: trackKey,
      stage: "Saved",
      priority,
      company: job.company,
      company_domain: job.company_domain || "",
      role: job.title,
      location: job.location || "Remote",
      remote_status: job.remote_status || "Remote",
      remote_verification: job.remote_verification || "unclear",
      employment_type: job.employment_type || "w2_full_time",
      healthcare_status: job.healthcare_status || "unlisted",
      employer_kind: job.employer_kind || "direct_hire",
      job_url: job.apply_url || job.canonical_url || "",
      salary_min_usd: job.salary_min_usd,
      salary_max_usd: job.salary_max_usd,
      target_comp_usd: targetCompUsd,
      fit_score: Number(job.fit_score ?? 0),
      conversion_score: Number(job.conversion_score ?? 0),
      priority_score: Number(job.priority_score ?? 0),
      best_connection_tier: job.best_connection_tier || "cold",
      connection_summary: job.connection_summary,
      strengths: Array.isArray(job.match_strengths) ? job.match_strengths : [],
      gaps: Array.isArray(job.match_gaps) ? job.match_gaps : [],
      resume_variant_id: job.recommended_resume_variant_id ?? null,
    })
    .select("id, code")
    .single();

  if (insertErr || !insertedOpp) {
    return {
      ok: false,
      error: insertErr?.message || "Failed to promote job to pipeline.",
    };
  }

  await Promise.all([
    supabase
      .from("discovered_jobs")
      .update({ status: "pipeline" })
      .eq("id", job.id)
      .eq("user_id", user.id),
    supabase.from("stage_transitions").insert({
      user_id: user.id,
      opportunity_id: insertedOpp.id,
      from_stage: null,
      to_stage: "Saved",
      actor: "user",
    }),
    supabase.from("opportunity_activities").insert({
      user_id: user.id,
      opportunity_id: insertedOpp.id,
      kind: "stage",
      actor: "You",
      message: `Promoted ${job.title} at ${job.company} from Dashboard job triage (${code}).`,
      metadata: { source: "dashboard_triage", discoveredJobId: job.id },
      editable: false,
    }),
    supabase.from("job_feedback").insert({
      user_id: user.id,
      job_id: job.id,
      job_label: `${job.company} — ${job.title}`,
      signal_kind: "implicit_promote",
      sentiment: "positive",
      agent_score: Number(job.priority_score ?? 0),
      tags: ["promoted_from_dashboard"],
      note: "",
    }),
    supabase.from("activity_events").insert({
      user_id: user.id,
      event_type: "job_promoted",
      track_key: trackKey,
      opportunity_id: insertedOpp.id,
      metadata: { discoveredJobId: job.id, code },
    }),
  ]);

  revalidatePath("/");
  revalidatePath("/jobs");
  revalidatePath("/pipeline");

  return {
    ok: true,
    opportunityId: insertedOpp.id,
    code: insertedOpp.code,
  };
}

export async function dismissDiscoveredJobAction(
  jobId: string
): Promise<DashboardActionResult> {
  const parsed = JobIdSchema.safeParse(jobId);
  if (!parsed.success) {
    return { ok: false, error: "Invalid job ID." };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { supabase, user } = auth;

  const { data: job } = await supabase
    .from("discovered_jobs")
    .select("id, company, title, priority_score")
    .eq("id", parsed.data)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!job) {
    return { ok: false, error: "Job not found." };
  }

  const { error } = await supabase
    .from("discovered_jobs")
    .update({ status: "dismissed" })
    .eq("id", job.id)
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: error.message || "Failed to dismiss job." };
  }

  await Promise.all([
    supabase.from("job_feedback").insert({
      user_id: user.id,
      job_id: job.id,
      job_label: `${job.company} — ${job.title}`,
      signal_kind: "implicit_dismiss",
      sentiment: "negative",
      agent_score: Number(job.priority_score ?? 0),
      tags: ["dismissed_from_dashboard"],
      note: "",
    }),
    supabase.from("activity_events").insert({
      user_id: user.id,
      event_type: "job_dismissed",
      metadata: { discoveredJobId: job.id },
    }),
  ]);

  revalidatePath("/");
  revalidatePath("/jobs");
  return { ok: true };
}

export async function restoreDiscoveredJobsAction(
  jobIds: string[]
): Promise<DashboardActionResult<{ restoredCount: number }>> {
  const parsed = JobIdsSchema.safeParse(jobIds);
  if (!parsed.success) {
    return { ok: false, error: "Invalid job IDs." };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { data, error } = await auth.supabase
    .from("discovered_jobs")
    .update({ status: "inbox" })
    .eq("user_id", auth.user.id)
    .in("id", parsed.data)
    .select("id");

  if (error) {
    return { ok: false, error: error.message || "Failed to restore jobs." };
  }

  revalidatePath("/");
  revalidatePath("/jobs");
  return { ok: true, restoredCount: (data ?? []).length };
}

export async function toggleTaskAction(
  input: z.input<typeof ToggleTaskSchema>
): Promise<DashboardActionResult> {
  const parsed = ToggleTaskSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid task update." };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { supabase, user } = auth;

  const { data: task, error: fetchErr } = await supabase
    .from("tasks")
    .select("id, category, opportunity_id")
    .eq("id", parsed.data.taskId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchErr || !task) {
    return { ok: false, error: "Task not found." };
  }

  const completedAt = parsed.data.completed ? new Date().toISOString() : null;
  const { error } = await supabase
    .from("tasks")
    .update({ completed_at: completedAt })
    .eq("id", task.id)
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: error.message || "Failed to update task." };
  }

  if (parsed.data.completed && task.category === "Follow-up") {
    await supabase.from("activity_events").insert({
      user_id: user.id,
      event_type: "followup_completed",
      opportunity_id: task.opportunity_id ?? null,
      metadata: { taskId: task.id },
    });
  }

  revalidatePath("/");
  return { ok: true };
}

export async function createTaskAction(
  input: z.input<typeof CreateTaskSchema>
): Promise<DashboardActionResult<{ task: DashboardTask }>> {
  const parsed = CreateTaskSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid task.",
    };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { supabase, user } = auth;
  const { title, duePreset, category } = parsed.data;
  const cleanCompany = (parsed.data.company ?? "").trim();

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", user.id)
    .maybeSingle();

  const timezone = normalizeTimezone(
    (profile as { timezone?: string | null } | null)?.timezone
  );
  const now = new Date();
  const dueAtIso = resolveDuePresetToUtcIso(duePreset, timezone, now);

  // Fuzzy match company against user's live opportunities
  let opportunityId: string | null = null;
  let targetHref = bagchaseHref.pipeline();

  if (cleanCompany) {
    const escaped = cleanCompany.replace(/[%_]/g, "\\$&");
    const { data: matchedOpp } = await supabase
      .from("opportunities")
      .select("id, company")
      .eq("user_id", user.id)
      .ilike("company", `%${escaped}%`)
      .order("last_activity_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (matchedOpp) {
      opportunityId = matchedOpp.id;
      targetHref = bagchaseHref.pipeline(matchedOpp.id);
    } else {
      targetHref = bagchaseHref.network({ company: cleanCompany });
    }
  }

  const { data: inserted, error } = await supabase
    .from("tasks")
    .insert({
      user_id: user.id,
      opportunity_id: opportunityId,
      title,
      company: cleanCompany || null,
      category,
      source_tag: "Manual",
      origin: "manual",
      due_at: dueAtIso,
      target_href: targetHref,
    })
    .select(
      "id, opportunity_id, title, company, category, source_tag, origin, due_at, completed_at, target_href"
    )
    .single();

  if (error || !inserted) {
    return { ok: false, error: error?.message || "Failed to create task." };
  }

  revalidatePath("/");

  const dueInfo = formatDueLabelInTimezone(inserted.due_at, timezone, now);
  return {
    ok: true,
    task: {
      id: inserted.id,
      title: inserted.title,
      company: inserted.company?.trim() || "—",
      category: (inserted.category as TaskCategory) || "Follow-up",
      sourceTag: inserted.source_tag || "Manual",
      origin: inserted.origin || "manual",
      dueAtIso: inserted.due_at,
      dueLabel: dueInfo.dueLabel,
      dueToday: dueInfo.dueToday,
      isOverdue: dueInfo.isOverdue,
      completed: Boolean(inserted.completed_at),
      targetHref: inserted.target_href || "/pipeline",
      opportunityId: inserted.opportunity_id,
    },
  };
}

export async function deleteTaskAction(
  taskId: string
): Promise<DashboardActionResult> {
  const parsed = DeleteTaskSchema.safeParse(taskId);
  if (!parsed.success) {
    return { ok: false, error: "Invalid task ID." };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.supabase
    .from("tasks")
    .delete()
    .eq("id", parsed.data)
    .eq("user_id", auth.user.id);

  if (error) {
    return { ok: false, error: error.message || "Failed to delete task." };
  }

  revalidatePath("/");
  return { ok: true };
}
