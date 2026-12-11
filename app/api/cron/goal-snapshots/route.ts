import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import {
  readMetricValue,
  type GoalBreakdownEntry,
  type GoalMetricKey,
  type QuotaCadence,
} from "@/lib/goals/data";
import {
  getPeriodWindow,
  getPreviousClosedPeriodWindow,
  normalizeTimezone,
} from "@/lib/goals/periods";
import { fetchGoalPeriodMetrics } from "@/lib/goals/queries";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

interface DbActiveGoal {
  id: string;
  user_id: string;
  cadence: string;
  label: string;
  metric_key: string;
  tracking_mode: string;
  target_value: number;
  manual_actual: number;
  last_reset_period_start: string | null;
  unit: string;
}

const VALID_METRICS = new Set<GoalMetricKey>([
  "outbound_emails_sent",
  "replies_received",
  "applications_submitted",
  "interviews_completed",
  "follow_ups_sent",
  "companion_dms_sent",
  "tailored_resumes",
  "custom",
]);

function asMetricKey(raw: string): GoalMetricKey {
  return VALID_METRICS.has(raw as GoalMetricKey)
    ? (raw as GoalMetricKey)
    : "custom";
}

async function runGoalSnapshotsCron(req: Request) {
  const auth = verifyCronRequest(req);
  if (!auth.ok) {
    return cronAuthErrorResponse(auth);
  }

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Supabase admin client is not configured (SUPABASE_SERVICE_ROLE_KEY missing).",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  const now = new Date();

  const { data: goalRows, error: goalsErr } = await admin
    .from("goals")
    .select(
      "id, user_id, cadence, label, metric_key, tracking_mode, target_value, manual_actual, last_reset_period_start, unit"
    )
    .eq("active", true)
    .limit(2000);

  if (goalsErr) {
    return NextResponse.json(
      { error: goalsErr.message || "Failed to query active goals." },
      { status: 500 }
    );
  }

  const goalsByUser = new Map<string, DbActiveGoal[]>();
  for (const row of (goalRows ?? []) as DbActiveGoal[]) {
    const uid = String(row.user_id);
    const list = goalsByUser.get(uid) ?? [];
    list.push(row);
    goalsByUser.set(uid, list);
  }

  const userIds = [...goalsByUser.keys()];
  const tzByUser = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, timezone")
      .in("id", userIds);

    for (const p of profiles ?? []) {
      tzByUser.set(String(p.id), normalizeTimezone(p.timezone));
    }
  }

  let usersChecked = 0;
  let snapshotsCreated = 0;
  let snapshotsSkipped = 0;
  let manualGoalsReset = 0;
  let errors = 0;

  for (const userId of userIds) {
    usersChecked++;
    const timezone = tzByUser.get(userId) ?? "America/Chicago";
    const userGoals = goalsByUser.get(userId) ?? [];

    for (const cadence of ["weekly", "monthly"] as QuotaCadence[]) {
      const cadenceGoals = userGoals.filter((g) => g.cadence === cadence);
      if (cadenceGoals.length === 0) continue;

      const currentWindow = getPeriodWindow(cadence, timezone, now);
      const prevWindow = getPreviousClosedPeriodWindow(cadence, timezone, now);

      // Verify previous period has definitively ended
      if (new Date(prevWindow.endUtcIso).getTime() > now.getTime()) {
        continue;
      }

      try {
        const { data: existing } = await admin
          .from("goal_period_snapshots")
          .select("id")
          .eq("user_id", userId)
          .eq("cadence", cadence)
          .eq("period_start", prevWindow.periodStartDate)
          .maybeSingle();

        if (!existing) {
          const metrics = await fetchGoalPeriodMetrics(
            admin,
            userId,
            prevWindow.startUtcIso,
            prevWindow.endUtcIso
          );

          const breakdown: GoalBreakdownEntry[] = [];
          let cappedSum = 0;
          let hitCount = 0;
          let onPaceCount = 0;

          for (const g of cadenceGoals) {
            const metricKey = asMetricKey(g.metric_key);
            const isAuto =
              g.tracking_mode !== "manual" && metricKey !== "custom";
            const autoVal = isAuto ? readMetricValue(metrics, metricKey) : 0;
            const manualVal = Math.max(0, Number(g.manual_actual ?? 0));
            const actual = isAuto ? autoVal + manualVal : manualVal;
            const target = Math.max(1, Number(g.target_value ?? 1));
            const ratio = Math.round((actual / target) * 1000) / 1000;
            const met = actual >= target;

            cappedSum += Math.min(1, actual / target);
            if (met) hitCount++;
            if (ratio >= 0.85) onPaceCount++;

            breakdown.push({
              goalId: g.id,
              label: g.label,
              metricKey,
              actual,
              target,
              unit: g.unit || "items",
              ratio,
              met,
            });
          }

          const attainmentPct = Math.round(
            (cappedSum / cadenceGoals.length) * 100
          );

          const { error: insertErr } = await admin
            .from("goal_period_snapshots")
            .upsert(
              {
                user_id: userId,
                cadence,
                period_start: prevWindow.periodStartDate,
                period_end: prevWindow.periodEndDate,
                period_label: prevWindow.periodLabel,
                timezone,
                attainment_pct: Math.max(0, Math.min(100, attainmentPct)),
                hit_count: hitCount,
                on_pace_count: onPaceCount,
                total_count: cadenceGoals.length,
                per_goal_breakdown: breakdown,
                locked_at: now.toISOString(),
              },
              {
                onConflict: "user_id,cadence,period_start",
                ignoreDuplicates: true,
              }
            );

          if (insertErr) {
            errors++;
          } else {
            snapshotsCreated++;
          }
        } else {
          snapshotsSkipped++;
        }

        // Reset manual counters once per new period boundary
        const manualGoalsToReset = cadenceGoals.filter(
          (g) =>
            g.tracking_mode === "manual" &&
            g.last_reset_period_start !== currentWindow.periodStartDate
        );

        if (manualGoalsToReset.length > 0) {
          const idsToReset = manualGoalsToReset.map((g) => g.id);
          const { error: resetErr } = await admin
            .from("goals")
            .update({
              manual_actual: 0,
              last_reset_period_start: currentWindow.periodStartDate,
            })
            .eq("user_id", userId)
            .in("id", idsToReset);

          if (resetErr) {
            errors++;
          } else {
            manualGoalsReset += idsToReset.length;
          }
        }
      } catch {
        errors++;
      }
    }
  }

  return NextResponse.json({
    ok: true,
    ranAt: now.toISOString(),
    usersChecked,
    snapshotsCreated,
    snapshotsSkipped,
    manualGoalsReset,
    errors,
  });
}

export async function GET(req: Request) {
  return runGoalSnapshotsCron(req);
}

export async function POST(req: Request) {
  return runGoalSnapshotsCron(req);
}
