import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkModeOption } from "@/lib/config/types";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import {
  buildDemoGoalsWorkspaceData,
  computeAccountabilityStreak,
  computeCadenceSummary,
  DEFAULT_EA_CRITERIA,
  EMPTY_GOAL_PERIOD_METRICS,
  readMetricValue,
  type AccountabilityHistoryEntry,
  type GoalBreakdownEntry,
  type GoalMetricKey,
  type GoalPeriodMetrics,
  type GoalTrackingMode,
  type GoalsWorkspaceData,
  type OpportunityLinkRef,
  type QuotaCadence,
  type QuotaItem,
  type SharedGoalCriteria,
} from "@/lib/goals/data";
import {
  getPeriodWindow,
  normalizeTimezone,
} from "@/lib/goals/periods";

interface DbGoalRow {
  id: string;
  cadence: string;
  label: string;
  metric_key: string;
  tracking_mode: string;
  source_label: string;
  target_value: number;
  manual_actual: number;
  unit: string;
  sort_order: number;
  active: boolean;
}

interface DbSnapshotRow {
  id: string;
  cadence: string;
  period_start: string;
  period_end: string;
  period_label: string;
  attainment_pct: number;
  hit_count: number;
  on_pace_count: number;
  total_count: number;
  per_goal_breakdown: unknown;
}

interface DbSearchConfigRow {
  dream_job_prompt: string | null;
  target_titles: string[] | null;
  dream_companies: string[] | null;
  comp_floor_usd: number | null;
  work_modes: string[] | null;
  requires_healthcare: boolean | null;
  exclude_agencies: boolean | null;
  employment_types: string[] | null;
}

const VALID_WORK_MODES = new Set<WorkModeOption>(["Remote", "Hybrid", "On-site"]);

const VALID_METRIC_KEYS = new Set<GoalMetricKey>([
  "outbound_emails_sent",
  "replies_received",
  "applications_submitted",
  "interviews_completed",
  "follow_ups_sent",
  "companion_dms_sent",
  "tailored_resumes",
  "custom",
]);

function normalizeMetricKey(raw: string): GoalMetricKey {
  if (VALID_METRIC_KEYS.has(raw as GoalMetricKey)) {
    return raw as GoalMetricKey;
  }
  return "custom";
}

function normalizeWorkModes(raw: string[] | null | undefined): WorkModeOption[] {
  if (!Array.isArray(raw) || raw.length === 0) return ["Remote"];
  const filtered = raw.filter((m): m is WorkModeOption =>
    VALID_WORK_MODES.has(m as WorkModeOption)
  );
  return filtered.length > 0 ? filtered : ["Remote"];
}

function parseBreakdown(raw: unknown): GoalBreakdownEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is Record<string, unknown> =>
      Boolean(entry && typeof entry === "object")
    )
    .map((entry) => ({
      goalId: String(entry.goalId ?? ""),
      label: String(entry.label ?? ""),
      metricKey: String(entry.metricKey ?? "custom"),
      actual: Number(entry.actual ?? 0),
      target: Number(entry.target ?? 0),
      unit: String(entry.unit ?? "items"),
      ratio: Number(entry.ratio ?? 0),
      met: Boolean(entry.met),
    }));
}

export function parseGoalPeriodMetrics(raw: unknown): GoalPeriodMetrics {
  if (!raw || typeof raw !== "object") return { ...EMPTY_GOAL_PERIOD_METRICS };
  const obj = raw as Record<string, unknown>;
  return {
    outbound_emails_sent: Number(obj.outbound_emails_sent ?? 0) || 0,
    replies_received: Number(obj.replies_received ?? 0) || 0,
    applications_submitted: Number(obj.applications_submitted ?? 0) || 0,
    interviews_completed: Number(obj.interviews_completed ?? 0) || 0,
    follow_ups_sent: Number(obj.follow_ups_sent ?? 0) || 0,
    companion_dms_sent: Number(obj.companion_dms_sent ?? 0) || 0,
    tailored_resumes: Number(obj.tailored_resumes ?? 0) || 0,
  };
}

/**
 * Fetches live auto-tracked metrics via `public.get_goal_period_metrics` RPC.
 * Fails gracefully to zero counts if RPC is not yet available.
 */
export async function fetchGoalPeriodMetrics(
  supabase: SupabaseClient,
  userId: string,
  startUtcIso: string,
  endUtcIso: string
): Promise<GoalPeriodMetrics> {
  const { data, error } = await supabase.rpc("get_goal_period_metrics", {
    p_user_id: userId,
    p_start: startUtcIso,
    p_end: endUtcIso,
  });

  if (error || !data) {
    return { ...EMPTY_GOAL_PERIOD_METRICS };
  }

  return parseGoalPeriodMetrics(data);
}

function buildHistorySeries(
  cadence: QuotaCadence,
  snapshots: DbSnapshotRow[],
  currentSummary: {
    attainmentPct: number;
    onPaceCount: number;
    hitCount: number;
    total: number;
  }
): AccountabilityHistoryEntry[] {
  const filtered = snapshots
    .filter((s) => s.cadence === cadence)
    .slice(0, 5)
    .reverse();

  const placeholderCount = Math.max(0, 5 - filtered.length);
  const placeholders: AccountabilityHistoryEntry[] = Array.from(
    { length: placeholderCount },
    (_, idx) => ({
      id: `placeholder-${cadence}-${idx}`,
      periodLabel: cadence === "weekly" ? "No prior week" : "No prior month",
      attainmentPct: 0,
      hitCount: 0,
      onPaceCount: 0,
      totalCount: 0,
      isPlaceholder: true,
    })
  );

  const realHistory: AccountabilityHistoryEntry[] = filtered.map((s) => ({
    id: s.id,
    periodStart: s.period_start,
    periodEnd: s.period_end,
    periodLabel: s.period_label,
    attainmentPct: Number(s.attainment_pct ?? 0),
    hitCount: Number(s.hit_count ?? 0),
    onPaceCount: Number(s.on_pace_count ?? s.hit_count ?? 0),
    totalCount: Number(s.total_count ?? 0),
    breakdown: parseBreakdown(s.per_goal_breakdown),
  }));

  const currentCard: AccountabilityHistoryEntry = {
    id: `current-${cadence}`,
    periodLabel: cadence === "weekly" ? "This week" : "This month",
    attainmentPct: currentSummary.attainmentPct,
    hitCount: currentSummary.hitCount,
    onPaceCount: currentSummary.onPaceCount,
    totalCount: currentSummary.total,
    isCurrent: true,
  };

  return [...placeholders, ...realHistory, currentCard];
}

export async function loadGoalsWorkspaceData(): Promise<GoalsWorkspaceData> {
  const now = new Date();
  const supabase = await tryCreateServerSupabaseClient();

  if (!supabase) {
    return buildDemoGoalsWorkspaceData(now);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const tz = "America/Chicago";
    const weeklyPeriod = getPeriodWindow("weekly", tz, now);
    const monthlyPeriod = getPeriodWindow("monthly", tz, now);
    return {
      mode: "unauthenticated",
      timezone: tz,
      serverNowIso: now.toISOString(),
      quotas: [],
      weeklyPeriod,
      monthlyPeriod,
      weeklyHistory: buildHistorySeries("weekly", [], {
        attainmentPct: 0,
        onPaceCount: 0,
        hitCount: 0,
        total: 0,
      }),
      monthlyHistory: buildHistorySeries("monthly", [], {
        attainmentPct: 0,
        onPaceCount: 0,
        hitCount: 0,
        total: 0,
      }),
      weeklyStreak: 0,
      monthlyStreak: 0,
      criteria: DEFAULT_EA_CRITERIA,
      opportunityLinks: [],
    };
  }

  const [profileRes, goalsRes, snapshotsRes, configRes, oppsRes] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("timezone")
        .eq("id", user.id)
        .maybeSingle(),
      supabase
        .from("goals")
        .select(
          "id, cadence, label, metric_key, tracking_mode, source_label, target_value, manual_actual, unit, sort_order, active"
        )
        .eq("user_id", user.id)
        .eq("active", true)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("goal_period_snapshots")
        .select(
          "id, cadence, period_start, period_end, period_label, attainment_pct, hit_count, on_pace_count, total_count, per_goal_breakdown"
        )
        .eq("user_id", user.id)
        .order("period_start", { ascending: false })
        .limit(20),
      supabase
        .from("search_configs")
        .select(
          "dream_job_prompt, target_titles, dream_companies, comp_floor_usd, work_modes, requires_healthcare, exclude_agencies, employment_types"
        )
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("opportunities")
        .select("id, company")
        .eq("user_id", user.id)
        .not("stage", "in", '("Closed","Lost")')
        .order("last_activity_at", { ascending: false })
        .limit(100),
    ]);

  const timezone = normalizeTimezone(
    (profileRes.data as { timezone?: string | null } | null)?.timezone
  );
  const weeklyPeriod = getPeriodWindow("weekly", timezone, now);
  const monthlyPeriod = getPeriodWindow("monthly", timezone, now);

  const [weeklyMetrics, monthlyMetrics] = await Promise.all([
    fetchGoalPeriodMetrics(
      supabase,
      user.id,
      weeklyPeriod.startUtcIso,
      weeklyPeriod.endUtcIso
    ),
    fetchGoalPeriodMetrics(
      supabase,
      user.id,
      monthlyPeriod.startUtcIso,
      monthlyPeriod.endUtcIso
    ),
  ]);

  const dbGoals = (goalsRes.data ?? []) as DbGoalRow[];
  const quotas: QuotaItem[] = dbGoals.map((row) => {
    const cadence: QuotaCadence =
      row.cadence === "monthly" ? "monthly" : "weekly";
    const metricKey = normalizeMetricKey(row.metric_key);
    const trackingMode: GoalTrackingMode =
      row.tracking_mode === "manual" || metricKey === "custom"
        ? "manual"
        : "auto";
    const metrics = cadence === "weekly" ? weeklyMetrics : monthlyMetrics;
    const autoActual =
      trackingMode === "auto" ? readMetricValue(metrics, metricKey) : 0;
    const manualActual = Math.max(0, Number(row.manual_actual ?? 0));
    const actual =
      trackingMode === "auto" ? autoActual + manualActual : manualActual;

    return {
      id: row.id,
      label: row.label,
      metricKey,
      trackingMode,
      source: row.source_label || "Custom",
      cadence,
      actual,
      autoActual,
      manualActual,
      target: Math.max(1, Number(row.target_value ?? 1)),
      unit: row.unit || "items",
      sortOrder: Number(row.sort_order ?? 0),
    };
  });

  const weeklyQuotas = quotas.filter((q) => q.cadence === "weekly");
  const monthlyQuotas = quotas.filter((q) => q.cadence === "monthly");

  const weeklySummary = computeCadenceSummary(
    weeklyQuotas,
    weeklyPeriod.elapsedFraction
  );
  const monthlySummary = computeCadenceSummary(
    monthlyQuotas,
    monthlyPeriod.elapsedFraction
  );

  const dbSnapshots = (snapshotsRes.data ?? []) as DbSnapshotRow[];
  const weeklyHistory = buildHistorySeries("weekly", dbSnapshots, weeklySummary);
  const monthlyHistory = buildHistorySeries(
    "monthly",
    dbSnapshots,
    monthlySummary
  );

  const weeklyStreak = computeAccountabilityStreak(weeklyHistory);
  const monthlyStreak = computeAccountabilityStreak(monthlyHistory);

  const cfg = (configRes.data ?? null) as DbSearchConfigRow | null;
  const criteria: SharedGoalCriteria = cfg
    ? {
        dreamJobPrompt: cfg.dream_job_prompt ?? "",
        targetTitles: Array.isArray(cfg.target_titles) ? cfg.target_titles : [],
        dreamCompanies: Array.isArray(cfg.dream_companies)
          ? cfg.dream_companies
          : [],
        compFloorUsd:
          typeof cfg.comp_floor_usd === "number" && cfg.comp_floor_usd >= 0
            ? cfg.comp_floor_usd
            : DEFAULT_EA_CRITERIA.compFloorUsd,
        workModes: normalizeWorkModes(cfg.work_modes),
        requiresHealthcare:
          typeof cfg.requires_healthcare === "boolean"
            ? cfg.requires_healthcare
            : true,
        excludeAgencies:
          typeof cfg.exclude_agencies === "boolean"
            ? cfg.exclude_agencies
            : true,
        employmentTypes: Array.isArray(cfg.employment_types)
          ? cfg.employment_types
          : ["w2_full_time"],
      }
    : DEFAULT_EA_CRITERIA;

  const opportunityLinks: OpportunityLinkRef[] = (
    (oppsRes.data ?? []) as Array<{ id: string; company: string }>
  ).map((o) => ({
    id: o.id,
    company: o.company,
  }));

  return {
    mode: "live",
    timezone,
    serverNowIso: now.toISOString(),
    quotas,
    weeklyPeriod,
    monthlyPeriod,
    weeklyHistory,
    monthlyHistory,
    weeklyStreak,
    monthlyStreak,
    criteria,
    opportunityLinks,
  };
}

export interface DashboardWeeklyGoalSummary {
  overallPct: number;
  weeklyApps: { done: number; target: number };
  weeklyOutbound: { done: number; target: number };
  metrics: GoalPeriodMetrics;
  hasGoals: boolean;
}

/**
 * Shared server helper so Dashboard KPIs and Morning Brief always match `/goals`.
 */
export async function loadWeeklyGoalSummaryForDashboard(
  supabase: SupabaseClient,
  userId: string,
  timezone: string,
  now: Date = new Date()
): Promise<DashboardWeeklyGoalSummary> {
  const weeklyPeriod = getPeriodWindow("weekly", timezone, now);

  const [goalsRes, metrics] = await Promise.all([
    supabase
      .from("goals")
      .select("id, metric_key, tracking_mode, target_value, manual_actual")
      .eq("user_id", userId)
      .eq("cadence", "weekly")
      .eq("active", true),
    fetchGoalPeriodMetrics(
      supabase,
      userId,
      weeklyPeriod.startUtcIso,
      weeklyPeriod.endUtcIso
    ),
  ]);

  const rows = (goalsRes.data ?? []) as Array<{
    id: string;
    metric_key: string;
    tracking_mode: string;
    target_value: number;
    manual_actual: number;
  }>;

  if (rows.length === 0) {
    return {
      overallPct: 0,
      weeklyApps: { done: metrics.applications_submitted, target: 8 },
      weeklyOutbound: { done: metrics.outbound_emails_sent, target: 15 },
      metrics,
      hasGoals: false,
    };
  }

  let cappedRatioSum = 0;
  let appsDone = metrics.applications_submitted;
  let appsTarget = 8;
  let outboundDone = metrics.outbound_emails_sent;
  let outboundTarget = 15;

  for (const r of rows) {
    const key = normalizeMetricKey(r.metric_key);
    const isAuto = r.tracking_mode !== "manual" && key !== "custom";
    const autoVal = isAuto ? readMetricValue(metrics, key) : 0;
    const manualVal = Math.max(0, Number(r.manual_actual ?? 0));
    const actual = isAuto ? autoVal + manualVal : manualVal;
    const target = Math.max(1, Number(r.target_value ?? 1));
    cappedRatioSum += Math.min(1, actual / target);

    if (key === "applications_submitted") {
      appsDone = actual;
      appsTarget = target;
    } else if (key === "outbound_emails_sent") {
      outboundDone = actual;
      outboundTarget = target;
    }
  }

  return {
    overallPct: Math.round((cappedRatioSum / rows.length) * 100),
    weeklyApps: { done: appsDone, target: appsTarget },
    weeklyOutbound: { done: outboundDone, target: outboundTarget },
    metrics,
    hasGoals: true,
  };
}
