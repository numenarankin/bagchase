import {
  CANDIDATE_PROFILE,
  CANONICAL_OPPORTUNITIES,
  bagchaseHref,
} from "@/lib/bagchase/canonical";

export type QuotaCadence = "weekly" | "monthly";

export type QuotaSource =
  | "Pipeline"
  | "Network"
  | "Warm paths"
  | "Calendar"
  | "Gmail"
  | "Resumes"
  | "Custom";

export const QUOTA_SOURCE_OPTIONS = [
  "Pipeline",
  "Network",
  "Gmail",
  "Resumes",
  "Custom",
] as const;

export type SelectableQuotaSource = (typeof QUOTA_SOURCE_OPTIONS)[number];

export type PreferredWorkMode = "Remote" | "Hybrid" | "Remote / Hybrid";

export const WORK_MODE_CYCLE: PreferredWorkMode[] = [
  "Remote",
  "Hybrid",
  "Remote / Hybrid",
];

export const INITIAL_TARGET_ROLES: string[] = [
  "Staff Product Engineer",
  "Staff Systems Engineer",
  "Founding Full-Stack",
];

export const INITIAL_DREAM_COMPANIES: string[] = [
  "Anthropic",
  "Stripe",
  "Linear",
  "Modal",
  "Vercel",
];

export const INITIAL_COMP_FLOOR_K = Math.round(
  CANDIDATE_PROFILE.compFloor / 1000
);

export const INITIAL_WORK_MODE: PreferredWorkMode =
  CANDIDATE_PROFILE.preferredWorkMode;

export interface QuotaItem {
  id: string;
  label: string;
  /** Short source/context hint (e.g. "Pipeline", "Network", "Gmail"). */
  source: string;
  cadence: QuotaCadence;
  actual: number;
  target: number;
  unit: string;
}

export interface AccountabilityHistoryEntry {
  id: string;
  periodLabel: string;
  attainmentPct: number;
  hitCount: number;
  totalCount: number;
  isCurrent?: boolean;
}

export type WeeklyHistoryEntry = AccountabilityHistoryEntry;

export const INITIAL_QUOTAS: QuotaItem[] = [
  // Weekly standards
  {
    id: "q-wk-apps",
    label: "Jobs applied",
    source: "Pipeline",
    cadence: "weekly",
    actual: 8,
    target: 10,
    unit: "roles",
  },
  {
    id: "q-wk-linkedin",
    label: "LinkedIn messages sent",
    source: "Network",
    cadence: "weekly",
    actual: 12,
    target: 15,
    unit: "msgs",
  },
  {
    id: "q-wk-people",
    label: "People reached out to",
    source: "Warm paths",
    cadence: "weekly",
    actual: 6,
    target: 6,
    unit: "people",
  },
  {
    id: "q-wk-interviews",
    label: "Interviews",
    source: "Calendar",
    cadence: "weekly",
    actual: 3,
    target: 3,
    unit: "rounds",
  },
  {
    id: "q-wk-followups",
    label: "Follow-ups sent",
    source: "Gmail",
    cadence: "weekly",
    actual: 5,
    target: 6,
    unit: "threads",
  },
  {
    id: "q-wk-resumes",
    label: "Tailored resumes",
    source: "Resumes",
    cadence: "weekly",
    actual: 4,
    target: 8,
    unit: "drafts",
  },

  // Monthly standards
  {
    id: "q-mo-apps",
    label: "Jobs applied",
    source: "Pipeline",
    cadence: "monthly",
    actual: 31,
    target: 40,
    unit: "roles",
  },
  {
    id: "q-mo-linkedin",
    label: "LinkedIn messages sent",
    source: "Network",
    cadence: "monthly",
    actual: 46,
    target: 60,
    unit: "msgs",
  },
  {
    id: "q-mo-people",
    label: "People reached out to",
    source: "Warm paths",
    cadence: "monthly",
    actual: 21,
    target: 24,
    unit: "people",
  },
  {
    id: "q-mo-interviews",
    label: "Interviews",
    source: "Calendar",
    cadence: "monthly",
    actual: 9,
    target: 12,
    unit: "rounds",
  },
  {
    id: "q-mo-offers",
    label: "Final rounds / offers",
    source: "Pipeline",
    cadence: "monthly",
    actual: 2,
    target: 3,
    unit: "loops",
  },
];

export const WEEKLY_HISTORY: AccountabilityHistoryEntry[] = [
  {
    id: "w-1",
    periodLabel: "Oct 26",
    attainmentPct: 68,
    hitCount: 3,
    totalCount: 6,
  },
  {
    id: "w-2",
    periodLabel: "Nov 2",
    attainmentPct: 74,
    hitCount: 4,
    totalCount: 6,
  },
  {
    id: "w-3",
    periodLabel: "Nov 9",
    attainmentPct: 83,
    hitCount: 5,
    totalCount: 6,
  },
  {
    id: "w-4",
    periodLabel: "Nov 16",
    attainmentPct: 91,
    hitCount: 5,
    totalCount: 6,
  },
  {
    id: "w-5",
    periodLabel: "Nov 23",
    attainmentPct: 87,
    hitCount: 5,
    totalCount: 6,
  },
  {
    id: "w-current",
    periodLabel: "This week",
    attainmentPct: 82,
    hitCount: 4,
    totalCount: 6,
    isCurrent: true,
  },
];

export const MONTHLY_HISTORY: AccountabilityHistoryEntry[] = [
  {
    id: "m-1",
    periodLabel: "Jul",
    attainmentPct: 72,
    hitCount: 3,
    totalCount: 5,
  },
  {
    id: "m-2",
    periodLabel: "Aug",
    attainmentPct: 76,
    hitCount: 3,
    totalCount: 5,
  },
  {
    id: "m-3",
    periodLabel: "Sep",
    attainmentPct: 82,
    hitCount: 4,
    totalCount: 5,
  },
  {
    id: "m-4",
    periodLabel: "Oct",
    attainmentPct: 88,
    hitCount: 4,
    totalCount: 5,
  },
  {
    id: "m-5",
    periodLabel: "Nov",
    attainmentPct: 91,
    hitCount: 5,
    totalCount: 5,
  },
  {
    id: "m-current",
    periodLabel: "This month",
    attainmentPct: 77,
    hitCount: 5,
    totalCount: 5,
    isCurrent: true,
  },
];

/** Canonical route for each quota source tag (null for custom). */
export function quotaSourceHref(source: string): string | null {
  switch (source) {
    case "Pipeline":
    case "Calendar":
      return bagchaseHref.pipeline();
    case "Network":
    case "Warm paths":
      return bagchaseHref.network();
    case "Gmail":
      return bagchaseHref.inbox();
    case "Resumes":
      return bagchaseHref.resumes();
    default:
      return null;
  }
}

/** Route a dream company to its active Pipeline card if tracked, or Network otherwise. */
export function dreamCompanyHref(company: string): string {
  const match = CANONICAL_OPPORTUNITIES.find(
    (opp) => opp.company.toLowerCase() === company.trim().toLowerCase()
  );
  if (match) return bagchaseHref.pipeline(match.id);
  return bagchaseHref.network({ company: company.trim() });
}

/** Share of the current period elapsed (Thu of a 7-day week ≈ 57%, mid-month ≈ 55%). */
export function periodElapsedFraction(cadence: QuotaCadence): number {
  return cadence === "weekly" ? 4 / 7 : 0.6;
}

export type PaceStatus = "Hit" | "On pace" | "Behind";

export function quotaRatio(item: QuotaItem): number {
  if (item.target <= 0) return 1;
  return item.actual / item.target;
}

export function quotaPace(item: QuotaItem): PaceStatus {
  const ratio = quotaRatio(item);
  if (ratio >= 1) return "Hit";
  const expected = periodElapsedFraction(item.cadence);
  return ratio >= expected * 0.9 ? "On pace" : "Behind";
}
