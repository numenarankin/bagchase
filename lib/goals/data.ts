import { bagchaseHref } from "@/lib/bagchase/canonical";
import type { WorkModeOption } from "@/lib/config/types";
import {
  computeAccountabilityStreak,
  getPeriodWindow,
  periodElapsedFraction,
  type PeriodWindow,
  type QuotaCadence,
} from "@/lib/goals/periods";

export type { PeriodWindow, QuotaCadence };
export { computeAccountabilityStreak, getPeriodWindow, periodElapsedFraction };

export type GoalMetricKey =
  | "outbound_emails_sent"
  | "replies_received"
  | "applications_submitted"
  | "interviews_completed"
  | "follow_ups_sent"
  | "companion_dms_sent"
  | "tailored_resumes"
  | "custom";

export type GoalTrackingMode = "auto" | "manual";

export const QUOTA_SOURCE_OPTIONS = [
  "Gmail",
  "Pipeline",
  "Network",
  "Resumes",
  "Custom",
] as const;

export type SelectableQuotaSource = (typeof QUOTA_SOURCE_OPTIONS)[number];

export interface AutoGoalPreset {
  metricKey: Exclude<GoalMetricKey, "custom">;
  label: string;
  sourceLabel: string;
  unit: string;
  weeklyDefaultTarget: number;
  monthlyDefaultTarget: number;
  description: string;
}

export const AUTO_GOAL_PRESETS: AutoGoalPreset[] = [
  {
    metricKey: "outbound_emails_sent",
    label: "Outbound emails sent",
    sourceLabel: "Gmail",
    unit: "emails",
    weeklyDefaultTarget: 15,
    monthlyDefaultTarget: 60,
    description: "Auto-counted from Gmail outbound emails sent in period",
  },
  {
    metricKey: "replies_received",
    label: "Replies received",
    sourceLabel: "Gmail",
    unit: "replies",
    weeklyDefaultTarget: 4,
    monthlyDefaultTarget: 15,
    description: "Auto-counted from inbound replies on outreach threads",
  },
  {
    metricKey: "applications_submitted",
    label: "Applications submitted",
    sourceLabel: "Pipeline",
    unit: "roles",
    weeklyDefaultTarget: 8,
    monthlyDefaultTarget: 30,
    description: "Auto-counted from opportunities marked Applied in period",
  },
  {
    metricKey: "interviews_completed",
    label: "Interviews",
    sourceLabel: "Pipeline",
    unit: "rounds",
    weeklyDefaultTarget: 3,
    monthlyDefaultTarget: 10,
    description: "Auto-counted from completed or passed interview rounds",
  },
  {
    metricKey: "follow_ups_sent",
    label: "Follow-ups sent",
    sourceLabel: "Gmail",
    unit: "threads",
    weeklyDefaultTarget: 6,
    monthlyDefaultTarget: 24,
    description: "Auto-counted from sent follow-up sequence steps",
  },
  {
    metricKey: "companion_dms_sent",
    label: "Companion LinkedIn DMs",
    sourceLabel: "Network",
    unit: "DMs",
    weeklyDefaultTarget: 10,
    monthlyDefaultTarget: 40,
    description: "Auto-counted from companion LinkedIn messages logged",
  },
  {
    metricKey: "tailored_resumes",
    label: "Tailored resumes",
    sourceLabel: "Resumes",
    unit: "drafts",
    weeklyDefaultTarget: 5,
    monthlyDefaultTarget: 20,
    description: "Auto-counted from tailored resume variants created in period",
  },
];

export const DEFAULT_SEED_METRIC_KEYS: Array<Exclude<GoalMetricKey, "custom">> = [
  "outbound_emails_sent",
  "replies_received",
  "applications_submitted",
  "interviews_completed",
  "follow_ups_sent",
];

export interface QuotaItem {
  id: string;
  label: string;
  metricKey: GoalMetricKey;
  trackingMode: GoalTrackingMode;
  /** Short source/context hint (e.g. "Gmail", "Pipeline", "Network", "Custom"). */
  source: string;
  cadence: QuotaCadence;
  /** Effective actual = autoActual + manualActual for auto goals, or manualActual for manual goals. */
  actual: number;
  autoActual: number;
  manualActual: number;
  target: number;
  unit: string;
  sortOrder: number;
}

export interface GoalBreakdownEntry {
  goalId: string;
  label: string;
  metricKey: string;
  actual: number;
  target: number;
  unit: string;
  ratio: number;
  met: boolean;
}

export interface AccountabilityHistoryEntry {
  id: string;
  periodStart?: string;
  periodEnd?: string;
  periodLabel: string;
  attainmentPct: number;
  hitCount: number;
  onPaceCount?: number;
  totalCount: number;
  isCurrent?: boolean;
  isPlaceholder?: boolean;
  breakdown?: GoalBreakdownEntry[];
}

export type WeeklyHistoryEntry = AccountabilityHistoryEntry;

export interface SharedGoalCriteria {
  dreamJobPrompt: string;
  targetTitles: string[];
  dreamCompanies: string[];
  compFloorUsd: number;
  workModes: WorkModeOption[];
  requiresHealthcare: boolean;
  excludeAgencies: boolean;
  employmentTypes: string[];
}

export interface OpportunityLinkRef {
  id: string;
  company: string;
}

export interface GoalsWorkspaceData {
  mode: "live" | "unauthenticated" | "demo";
  timezone: string;
  serverNowIso: string;
  quotas: QuotaItem[];
  weeklyPeriod: PeriodWindow;
  monthlyPeriod: PeriodWindow;
  weeklyHistory: AccountabilityHistoryEntry[];
  monthlyHistory: AccountabilityHistoryEntry[];
  weeklyStreak: number;
  monthlyStreak: number;
  criteria: SharedGoalCriteria;
  opportunityLinks: OpportunityLinkRef[];
}

export interface GoalPeriodMetrics {
  outbound_emails_sent: number;
  replies_received: number;
  applications_submitted: number;
  interviews_completed: number;
  follow_ups_sent: number;
  companion_dms_sent: number;
  tailored_resumes: number;
}

export const EMPTY_GOAL_PERIOD_METRICS: GoalPeriodMetrics = {
  outbound_emails_sent: 0,
  replies_received: 0,
  applications_submitted: 0,
  interviews_completed: 0,
  follow_ups_sent: 0,
  companion_dms_sent: 0,
  tailored_resumes: 0,
};

export function readMetricValue(
  metrics: GoalPeriodMetrics,
  metricKey: GoalMetricKey
): number {
  if (metricKey === "custom") return 0;
  return Number(metrics[metricKey] ?? 0);
}

/** Canonical route for each quota source tag (null for custom). */
export function quotaSourceHref(
  source: string,
  metricKey?: GoalMetricKey
): string | null {
  if (metricKey === "outbound_emails_sent") {
    return "/inbox?view=outbound-queue";
  }
  if (metricKey === "replies_received" || metricKey === "follow_ups_sent") {
    return bagchaseHref.inbox();
  }
  if (
    metricKey === "applications_submitted" ||
    metricKey === "interviews_completed"
  ) {
    return bagchaseHref.pipeline();
  }
  if (metricKey === "companion_dms_sent") {
    return bagchaseHref.network();
  }
  if (metricKey === "tailored_resumes") {
    return bagchaseHref.resumes();
  }

  switch (source) {
    case "Pipeline":
    case "Calendar":
      return bagchaseHref.pipeline();
    case "Network":
    case "Warm paths":
      return bagchaseHref.network();
    case "Gmail":
    case "Outbound":
      return bagchaseHref.inbox();
    case "Resumes":
      return bagchaseHref.resumes();
    default:
      return null;
  }
}

/** Route a dream company to its active live Pipeline card if tracked, or Network otherwise. */
export function dreamCompanyHref(
  company: string,
  opportunityLinks: OpportunityLinkRef[] = []
): string {
  const normalized = company.trim().toLowerCase();
  if (!normalized) return bagchaseHref.network();
  const match = opportunityLinks.find(
    (opp) => opp.company.trim().toLowerCase() === normalized
  );
  if (match) return bagchaseHref.pipeline(match.id);
  return bagchaseHref.network({ company: company.trim() });
}

export type PaceStatus = "Hit" | "On pace" | "Behind";

export function quotaRatio(item: Pick<QuotaItem, "actual" | "target">): number {
  if (item.target <= 0) return 1;
  return item.actual / item.target;
}

export function quotaPace(
  item: Pick<QuotaItem, "actual" | "target">,
  elapsedFraction: number
): PaceStatus {
  const ratio = quotaRatio(item);
  if (ratio >= 1) return "Hit";
  // Early in the period (e.g. Monday morning), don't falsely mark 0/target as Behind
  if (elapsedFraction <= 0.12 && item.actual === 0) return "On pace";
  return ratio >= elapsedFraction * 0.85 ? "On pace" : "Behind";
}

export function formatUsdFloor(usd: number): string {
  const safe = Math.max(0, Math.round(usd));
  return `$${safe.toLocaleString("en-US")}+`;
}

export function computeCadenceSummary(
  quotas: QuotaItem[],
  elapsedFraction: number
): {
  attainmentPct: number;
  onPaceCount: number;
  hitCount: number;
  total: number;
} {
  if (quotas.length === 0) {
    return { attainmentPct: 0, onPaceCount: 0, hitCount: 0, total: 0 };
  }
  const cappedSum = quotas.reduce(
    (acc, q) => acc + Math.min(1, quotaRatio(q)),
    0
  );
  const attainmentPct = Math.round((cappedSum / quotas.length) * 100);
  const onPaceCount = quotas.filter(
    (q) => quotaPace(q, elapsedFraction) !== "Behind"
  ).length;
  const hitCount = quotas.filter(
    (q) => quotaPace(q, elapsedFraction) === "Hit"
  ).length;

  return {
    attainmentPct,
    onPaceCount,
    hitCount,
    total: quotas.length,
  };
}

export const DEFAULT_EA_CRITERIA: SharedGoalCriteria = {
  dreamJobPrompt: "",
  targetTitles: [
    "Executive Assistant",
    "Senior Executive Assistant",
    "Executive Partner",
  ],
  dreamCompanies: [],
  compFloorUsd: 85_000,
  workModes: ["Remote"],
  requiresHealthcare: true,
  excludeAgencies: true,
  employmentTypes: ["w2_full_time"],
};

/**
 * Preview-only dataset used ONLY when Supabase env vars are unconfigured.
 * Never rendered when a user is signed into Supabase.
 */
export function buildDemoGoalsWorkspaceData(now: Date = new Date()): GoalsWorkspaceData {
  const timezone = "America/Chicago";
  const weeklyPeriod = getPeriodWindow("weekly", timezone, now);
  const monthlyPeriod = getPeriodWindow("monthly", timezone, now);

  const demoQuotas: QuotaItem[] = [
    ...DEFAULT_SEED_METRIC_KEYS.map((key, idx) => {
      const preset = AUTO_GOAL_PRESETS.find((p) => p.metricKey === key)!;
      return {
        id: `demo-wk-${key}`,
        label: preset.label,
        metricKey: preset.metricKey,
        trackingMode: "auto" as const,
        source: preset.sourceLabel,
        cadence: "weekly" as const,
        actual: 0,
        autoActual: 0,
        manualActual: 0,
        target: preset.weeklyDefaultTarget,
        unit: preset.unit,
        sortOrder: idx + 1,
      };
    }),
    ...DEFAULT_SEED_METRIC_KEYS.map((key, idx) => {
      const preset = AUTO_GOAL_PRESETS.find((p) => p.metricKey === key)!;
      return {
        id: `demo-mo-${key}`,
        label: preset.label,
        metricKey: preset.metricKey,
        trackingMode: "auto" as const,
        source: preset.sourceLabel,
        cadence: "monthly" as const,
        actual: 0,
        autoActual: 0,
        manualActual: 0,
        target: preset.monthlyDefaultTarget,
        unit: preset.unit,
        sortOrder: idx + 1,
      };
    }),
  ];

  const emptyWeeklyHistory: AccountabilityHistoryEntry[] = [
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `placeholder-w-${i}`,
      periodLabel: "No prior week",
      attainmentPct: 0,
      hitCount: 0,
      totalCount: 0,
      isPlaceholder: true,
    })),
    {
      id: "current-weekly",
      periodLabel: "This week",
      attainmentPct: 0,
      hitCount: 0,
      onPaceCount: 0,
      totalCount: DEFAULT_SEED_METRIC_KEYS.length,
      isCurrent: true,
    },
  ];

  const emptyMonthlyHistory: AccountabilityHistoryEntry[] = [
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `placeholder-m-${i}`,
      periodLabel: "No prior month",
      attainmentPct: 0,
      hitCount: 0,
      totalCount: 0,
      isPlaceholder: true,
    })),
    {
      id: "current-monthly",
      periodLabel: "This month",
      attainmentPct: 0,
      hitCount: 0,
      onPaceCount: 0,
      totalCount: DEFAULT_SEED_METRIC_KEYS.length,
      isCurrent: true,
    },
  ];

  return {
    mode: "demo",
    timezone,
    serverNowIso: now.toISOString(),
    quotas: demoQuotas,
    weeklyPeriod,
    monthlyPeriod,
    weeklyHistory: emptyWeeklyHistory,
    monthlyHistory: emptyMonthlyHistory,
    weeklyStreak: 0,
    monthlyStreak: 0,
    criteria: DEFAULT_EA_CRITERIA,
    opportunityLinks: [],
  };
}
