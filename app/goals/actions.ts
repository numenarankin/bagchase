"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  AUTO_GOAL_PRESETS,
  DEFAULT_SEED_METRIC_KEYS,
  type GoalMetricKey,
} from "@/lib/goals/data";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const METRIC_KEY_ENUM = z.enum([
  "outbound_emails_sent",
  "replies_received",
  "applications_submitted",
  "interviews_completed",
  "follow_ups_sent",
  "companion_dms_sent",
  "tailored_resumes",
  "custom",
]);

const CreateGoalSchema = z.object({
  cadence: z.enum(["weekly", "monthly"]),
  metricKey: METRIC_KEY_ENUM.default("custom"),
  label: z.string().trim().min(1, "Label is required").max(120),
  sourceLabel: z.string().trim().min(1).max(40).default("Custom"),
  targetValue: z.coerce.number().int().min(1).max(999),
  unit: z.string().trim().min(1).max(24).default("items"),
});

const UpdateGoalTargetSchema = z.object({
  goalId: z.string().uuid(),
  targetValue: z.coerce.number().int().min(1).max(999),
});

const AdjustGoalManualSchema = z.object({
  goalId: z.string().uuid(),
  delta: z.coerce.number().int().min(-100).max(100),
});

const DeleteGoalSchema = z.object({
  goalId: z.string().uuid(),
});

const PatchGoalCriteriaSchema = z.object({
  targetTitles: z.array(z.string().trim().min(1).max(80)).max(25).optional(),
  dreamCompanies: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
  compFloorUsd: z.coerce.number().int().min(0).max(2_000_000).optional(),
  workModes: z
    .array(z.enum(["Remote", "Hybrid", "On-site"]))
    .min(1, "Select at least one work mode")
    .max(3)
    .optional(),
  requiresHealthcare: z.boolean().optional(),
});

export type GoalActionResult<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

async function requireAuthedClient() {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      ok: false as const,
      error: "Supabase is not configured yet. Add keys in .env.local to save changes.",
    };
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return {
      ok: false as const,
      error: "Please sign in to save goal changes.",
    };
  }
  return { ok: true as const, supabase, user };
}

export async function createGoalAction(
  input: z.input<typeof CreateGoalSchema>
): Promise<
  GoalActionResult<{
    goal: {
      id: string;
      cadence: "weekly" | "monthly";
      metricKey: GoalMetricKey;
      trackingMode: "auto" | "manual";
      label: string;
      source: string;
      target: number;
      unit: string;
    };
  }>
> {
  const parsed = CreateGoalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid goal input.",
    };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { cadence, metricKey, label, sourceLabel, targetValue, unit } =
    parsed.data;
  const trackingMode = metricKey === "custom" ? "manual" : "auto";

  const { count: existingCount } = await auth.supabase
    .from("goals")
    .select("id", { count: "exact", head: true })
    .eq("user_id", auth.user.id)
    .eq("cadence", cadence)
    .eq("active", true);

  const sortOrder = (existingCount ?? 0) + 1;

  const { data, error } = await auth.supabase
    .from("goals")
    .insert({
      user_id: auth.user.id,
      cadence,
      label,
      metric_key: metricKey,
      tracking_mode: trackingMode,
      source_label: sourceLabel,
      target_value: targetValue,
      manual_actual: 0,
      unit,
      sort_order: Math.min(32000, sortOrder),
      active: true,
    })
    .select(
      "id, cadence, label, metric_key, tracking_mode, source_label, target_value, unit"
    )
    .single();

  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        error: `That auto-tracked metric is already active for your ${cadence} goals.`,
      };
    }
    return { ok: false, error: error.message || "Failed to create goal." };
  }

  revalidatePath("/goals");
  revalidatePath("/");

  return {
    ok: true,
    goal: {
      id: data.id,
      cadence: data.cadence as "weekly" | "monthly",
      metricKey: data.metric_key as GoalMetricKey,
      trackingMode: data.tracking_mode as "auto" | "manual",
      label: data.label,
      source: data.source_label,
      target: data.target_value,
      unit: data.unit,
    },
  };
}

export async function updateGoalTargetAction(
  input: z.input<typeof UpdateGoalTargetSchema>
): Promise<GoalActionResult> {
  const parsed = UpdateGoalTargetSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid target value.",
    };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.supabase
    .from("goals")
    .update({ target_value: parsed.data.targetValue })
    .eq("id", parsed.data.goalId)
    .eq("user_id", auth.user.id);

  if (error) {
    return { ok: false, error: error.message || "Failed to update target." };
  }

  revalidatePath("/goals");
  revalidatePath("/");
  return { ok: true };
}

export async function adjustGoalManualAction(
  input: z.input<typeof AdjustGoalManualSchema>
): Promise<GoalActionResult<{ manualActual: number }>> {
  const parsed = AdjustGoalManualSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid adjustment.",
    };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { data: row, error: fetchErr } = await auth.supabase
    .from("goals")
    .select("id, manual_actual, tracking_mode")
    .eq("id", parsed.data.goalId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (fetchErr || !row) {
    return { ok: false, error: "Goal not found." };
  }

  const currentManual = Number(row.manual_actual ?? 0);
  const nextManual = Math.max(0, currentManual + parsed.data.delta);

  const { error: updateErr } = await auth.supabase
    .from("goals")
    .update({ manual_actual: nextManual })
    .eq("id", parsed.data.goalId)
    .eq("user_id", auth.user.id);

  if (updateErr) {
    return { ok: false, error: updateErr.message || "Failed to update count." };
  }

  revalidatePath("/goals");
  revalidatePath("/");
  return { ok: true, manualActual: nextManual };
}

export async function deleteGoalAction(
  input: z.input<typeof DeleteGoalSchema>
): Promise<GoalActionResult> {
  const parsed = DeleteGoalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid goal id.",
    };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { error } = await auth.supabase
    .from("goals")
    .update({ active: false })
    .eq("id", parsed.data.goalId)
    .eq("user_id", auth.user.id);

  if (error) {
    return { ok: false, error: error.message || "Failed to delete goal." };
  }

  revalidatePath("/goals");
  revalidatePath("/");
  return { ok: true };
}

export async function seedDefaultGoalsAction(): Promise<
  GoalActionResult<{ inserted: number }>
> {
  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const { data: existing } = await auth.supabase
    .from("goals")
    .select("cadence, metric_key")
    .eq("user_id", auth.user.id)
    .eq("active", true);

  const existingSet = new Set(
    (existing ?? []).map((row) => `${row.cadence}:${row.metric_key}`)
  );

  const rowsToInsert: Array<Record<string, unknown>> = [];
  for (const cadence of ["weekly", "monthly"] as const) {
    DEFAULT_SEED_METRIC_KEYS.forEach((metricKey, idx) => {
      if (existingSet.has(`${cadence}:${metricKey}`)) return;
      const preset = AUTO_GOAL_PRESETS.find((p) => p.metricKey === metricKey);
      if (!preset) return;
      rowsToInsert.push({
        user_id: auth.user.id,
        cadence,
        label: preset.label,
        metric_key: preset.metricKey,
        tracking_mode: "auto",
        source_label: preset.sourceLabel,
        target_value:
          cadence === "weekly"
            ? preset.weeklyDefaultTarget
            : preset.monthlyDefaultTarget,
        manual_actual: 0,
        unit: preset.unit,
        sort_order: idx + 1,
        active: true,
      });
    });
  }

  if (rowsToInsert.length === 0) {
    return { ok: true, inserted: 0 };
  }

  const { error } = await auth.supabase.from("goals").insert(rowsToInsert);
  if (error) {
    return { ok: false, error: error.message || "Failed to seed default goals." };
  }

  revalidatePath("/goals");
  revalidatePath("/");
  return { ok: true, inserted: rowsToInsert.length };
}

export async function patchGoalCriteriaAction(
  input: z.input<typeof PatchGoalCriteriaSchema>
): Promise<GoalActionResult> {
  const parsed = PatchGoalCriteriaSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid search criteria.",
    };
  }

  const auth = await requireAuthedClient();
  if (!auth.ok) return auth;

  const updatePayload: Record<string, unknown> = {};
  if (parsed.data.targetTitles !== undefined) {
    updatePayload.target_titles = parsed.data.targetTitles;
  }
  if (parsed.data.dreamCompanies !== undefined) {
    updatePayload.dream_companies = parsed.data.dreamCompanies;
  }
  if (parsed.data.compFloorUsd !== undefined) {
    updatePayload.comp_floor_usd = parsed.data.compFloorUsd;
  }
  if (parsed.data.workModes !== undefined) {
    updatePayload.work_modes = parsed.data.workModes;
  }
  if (parsed.data.requiresHealthcare !== undefined) {
    updatePayload.requires_healthcare = parsed.data.requiresHealthcare;
  }

  if (Object.keys(updatePayload).length === 0) {
    return { ok: true };
  }

  // Ensure row exists and bump config_version
  const { data: existing } = await auth.supabase
    .from("search_configs")
    .select("config_version")
    .eq("user_id", auth.user.id)
    .maybeSingle();

  const nextVersion = Number(existing?.config_version ?? 0) + 1;

  const { error } = await auth.supabase.from("search_configs").upsert(
    {
      user_id: auth.user.id,
      ...updatePayload,
      config_version: nextVersion,
    },
    { onConflict: "user_id" }
  );

  if (error) {
    return {
      ok: false,
      error: error.message || "Failed to update shared search criteria.",
    };
  }

  revalidatePath("/goals");
  revalidatePath("/config");
  revalidatePath("/settings");
  revalidatePath("/jobs");
  return { ok: true };
}
