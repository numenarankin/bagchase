import { getLocalDateString } from "@/lib/goals/periods";
import type {
  ActivitySeriesPoint,
  BriefSegment,
  ConnectionTier,
  DashboardSnapshot,
  EmployerKind,
  EmploymentTypeKind,
  HealthcareCoverageStatus,
  MorningBriefMetrics,
  RemoteStatus,
  RemoteVerificationStatus,
} from "@/lib/dashboard/types";

export * from "@/lib/dashboard/types";

export const DEFAULT_EA_TRACK_FALLBACKS = [
  { key: "c-suite-ea", name: "C-Suite EA", shortName: "C-Suite EA", tone: "emerald" },
  { key: "founder-support", name: "Founder Support", shortName: "Founder", tone: "sky" },
  {
    key: "chief-of-staff-ops",
    name: "Chief of Staff / Ops",
    shortName: "CoS / Ops",
    tone: "violet",
  },
  {
    key: "remote-operations",
    name: "Remote Operations",
    shortName: "Remote Ops",
    tone: "amber",
  },
] as const;

export function formatCompRangeUsd(
  min: number | null | undefined,
  max: number | null | undefined
): string {
  const hasMin = typeof min === "number" && min > 0;
  const hasMax = typeof max === "number" && max > 0;
  if (!hasMin && !hasMax) return "Unlisted";
  if (hasMin && hasMax && min !== max) {
    return `$${Math.round(min / 1000)}k–$${Math.round(max / 1000)}k`;
  }
  const single = hasMax ? (max as number) : (min as number);
  return `$${Math.round(single / 1000)}k`;
}

export function formatWorkModeLabel(
  verification: RemoteVerificationStatus,
  fallback: RemoteStatus
): string {
  switch (verification) {
    case "true_remote":
      return "True Remote";
    case "state_restricted":
      return "State-Restricted";
    case "hybrid_disguised":
      return "Hybrid";
    case "onsite":
      return "On-site";
    default:
      return fallback;
  }
}

export function formatConnectionTierLabel(tier: ConnectionTier): string {
  switch (tier) {
    case "direct_1st":
      return "1st-Degree";
    case "inferred_2nd_bridge":
      return "2nd-Degree Bridge";
    case "shared_affinity":
      return "Shared Affinity";
    default:
      return "Cold";
  }
}

export function formatConnectionBadgeShort(tier: ConnectionTier): string | null {
  switch (tier) {
    case "direct_1st":
      return "1st";
    case "inferred_2nd_bridge":
      return "2nd bridge";
    case "shared_affinity":
      return "Affinity";
    default:
      return null;
  }
}

export function buildEaVerificationPills(job: {
  remoteVerification: RemoteVerificationStatus;
  employmentType: EmploymentTypeKind;
  healthcareStatus: HealthcareCoverageStatus;
  employerKind: EmployerKind;
}): Array<{ label: string; tone: "positive" | "warn" | "neutral" }> {
  const pills: Array<{ label: string; tone: "positive" | "warn" | "neutral" }> = [];

  if (job.remoteVerification === "true_remote") {
    pills.push({ label: "True Remote", tone: "positive" });
  } else if (job.remoteVerification === "state_restricted") {
    pills.push({ label: "State-Restricted", tone: "warn" });
  } else if (job.remoteVerification === "hybrid_disguised") {
    pills.push({ label: "Hybrid?", tone: "warn" });
  }

  if (
    job.employmentType === "w2_full_time" &&
    job.healthcareStatus === "confirmed"
  ) {
    pills.push({ label: "W-2 + Health", tone: "positive" });
  } else if (job.employmentType === "w2_full_time") {
    pills.push({ label: "W-2", tone: "neutral" });
  } else if (job.employmentType === "contract_1099") {
    pills.push({ label: "1099", tone: "warn" });
  }

  if (
    job.employerKind === "staffing_agency" ||
    job.employerKind === "va_agency"
  ) {
    pills.push({ label: "Agency", tone: "warn" });
  }

  return pills.slice(0, 3);
}

export function formatRelativeFoundLabel(
  iso: string | null | undefined,
  now: Date
): string {
  if (!iso) return "Recent";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "Recent";
  const diffMin = Math.max(0, Math.floor((now.getTime() - ts) / 60_000));
  if (diffMin < 60) return `${Math.max(1, diffMin)}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "1d ago";
  return `${diffDays}d ago`;
}

export function buildEmptyMorningBriefMetrics(): MorningBriefMetrics {
  return {
    activeCount: 0,
    interviewCount: 0,
    followUpsDue: 0,
    repliesWaitingCount: 0,
    repliedCompanies: [],
    draftsReadyCount: 0,
    draftCompanies: [],
    overnightMatchesCount: 0,
    overnightAffinityCount: 0,
    topOvernightCompany: null,
    topOvernightTitle: null,
    topOvernightScore: null,
    weeklyOutboundDone: 0,
    weeklyOutboundTarget: 15,
    weeklyAppsDone: 0,
    weeklyAppsTarget: 8,
  };
}

export function buildDeterministicBriefSegments(
  metrics: MorningBriefMetrics
): { segments: BriefSegment[]; summaryText: string } {
  const hasAnySignal =
    metrics.activeCount > 0 ||
    metrics.overnightMatchesCount > 0 ||
    metrics.draftsReadyCount > 0 ||
    metrics.repliesWaitingCount > 0 ||
    metrics.followUpsDue > 0 ||
    metrics.weeklyOutboundDone > 0 ||
    metrics.weeklyAppsDone > 0;

  if (!hasAnySignal) {
    const segments: BriefSegment[] = [
      { text: "Your Agentic GTM workspace is ready. Start by defining your " },
      { text: "Dream Job Prompt", strong: true, href: "/config?section=roles" },
      { text: ", running your first " },
      { text: "job discovery scan", strong: true, href: "/jobs" },
      { text: ", importing " },
      {
        text: "LinkedIn Connections.csv",
        strong: true,
        href: "/network",
      },
      { text: ", and connecting " },
      { text: "Gmail", strong: true, href: "/settings?tab=gmail" },
      { text: " so overnight Fit × Conversion matches and outbound drafts populate automatically." },
    ];
    return {
      segments,
      summaryText: segments.map((s) => s.text).join(""),
    };
  }

  const segments: BriefSegment[] = [];

  if (metrics.activeCount > 0) {
    segments.push({ text: "You have " });
    segments.push({
      text: `${metrics.activeCount} active ${metrics.activeCount === 1 ? "opportunity" : "opportunities"}`,
      strong: true,
      href: "/pipeline",
    });
    if (metrics.interviewCount > 0) {
      segments.push({ text: " in pipeline, including " });
      segments.push({
        text: `${metrics.interviewCount} ${metrics.interviewCount === 1 ? "interview" : "interviews"}`,
        strong: true,
        href: "/pipeline?stage=Interviewing",
      });
    } else {
      segments.push({ text: " moving through your pipeline" });
    }
    if (metrics.followUpsDue > 0) {
      segments.push({ text: " and " });
      segments.push({
        text: `${metrics.followUpsDue} ${metrics.followUpsDue === 1 ? "follow-up" : "follow-ups"} due`,
        strong: true,
        href: "/pipeline",
      });
    }
    segments.push({ text: ". " });
  } else if (metrics.followUpsDue > 0) {
    segments.push({ text: "You have " });
    segments.push({
      text: `${metrics.followUpsDue} ${metrics.followUpsDue === 1 ? "follow-up" : "follow-ups"} due`,
      strong: true,
      href: "/pipeline",
    });
    segments.push({ text: ". " });
  }

  if (metrics.repliesWaitingCount > 0) {
    const companiesText =
      metrics.repliedCompanies.length >= 2
        ? `${metrics.repliedCompanies[0]} and ${metrics.repliedCompanies[1]}`
        : metrics.repliedCompanies[0] ?? null;
    segments.push({
      text: `${metrics.repliesWaitingCount} ${metrics.repliesWaitingCount === 1 ? "reply is" : "replies are"} waiting`,
      strong: true,
      href: "/inbox",
    });
    if (companiesText) {
      segments.push({ text: ` (${companiesText})` });
    }
    segments.push({ text: " in your inbox" });
    if (metrics.draftsReadyCount > 0) {
      segments.push({ text: ", and " });
      segments.push({
        text: `${metrics.draftsReadyCount} outbound ${metrics.draftsReadyCount === 1 ? "draft is" : "drafts are"} ready to review`,
        strong: true,
        href: "/inbox?view=outbound-queue",
      });
    }
    segments.push({ text: ". " });
  } else if (metrics.draftsReadyCount > 0) {
    segments.push({
      text: `${metrics.draftsReadyCount} outbound ${metrics.draftsReadyCount === 1 ? "draft is" : "drafts are"} ready`,
      strong: true,
      href: "/inbox?view=outbound-queue",
    });
    segments.push({ text: " for 1-click review and send. " });
  }

  if (metrics.overnightMatchesCount > 0) {
    segments.push({ text: "Overnight discovery surfaced " });
    segments.push({
      text: `${metrics.overnightMatchesCount} new ${metrics.overnightMatchesCount === 1 ? "match" : "matches"}`,
      strong: true,
      href: "/jobs",
    });
    if (metrics.overnightAffinityCount > 0) {
      segments.push({
        text: ` (${metrics.overnightAffinityCount} with warm connection or shared affinity)`,
      });
    }
    segments.push({ text: ". " });
  }

  segments.push({ text: "This week: " });
  segments.push({
    text: `${metrics.weeklyOutboundDone}/${metrics.weeklyOutboundTarget} outbound`,
    strong: true,
    href: "/goals",
  });
  segments.push({ text: " and " });
  segments.push({
    text: `${metrics.weeklyAppsDone}/${metrics.weeklyAppsTarget} applications`,
    strong: true,
    href: "/goals",
  });
  segments.push({ text: "." });

  return {
    segments,
    summaryText: segments.map((s) => s.text).join(""),
  };
}

/**
 * Empty zero-state snapshot for authenticated/unauthenticated users with no DB rows yet.
 */
export function buildEmptyDashboardSnapshot(
  mode: "live" | "unauthenticated",
  timezone: string,
  now: Date = new Date()
): DashboardSnapshot {
  const briefDate = getLocalDateString(now, timezone);
  const metrics = buildEmptyMorningBriefMetrics();
  const { segments, summaryText } = buildDeterministicBriefSegments(metrics);

  return {
    mode,
    timezone,
    serverNowIso: now.toISOString(),
    kpis: {
      applications7d: 0,
      applications30d: 0,
      applicationsChange7d: null,
      applicationsChange30d: null,
      outboundSent7d: 0,
      outboundSent30d: 0,
      outboundChange7d: null,
      outboundChange30d: null,
      responseRate: 0,
      responseChange7d: null,
      responseChange30d: null,
      interviewConversion: 0,
      interviewChange7d: null,
      interviewChange30d: null,
      followUpAdherencePct: null,
      draftsReadyCount: 0,
      repliesWaitingCount: 0,
      followUpsDueCount: 0,
    },
    goals: {
      hasGoals: false,
      overallPct: 0,
      weeklyApps: { done: 0, target: 8 },
      weeklyOutbound: { done: 0, target: 15 },
      followUpAdherencePct: null,
    },
    brief: {
      source: "live_sql",
      briefDate,
      generatedAt: null,
      modelUsed: null,
      segments,
      summaryText,
      gmailStatus: null,
      metrics,
    },
    tracks: [],
    opportunities: [],
    tasks: [],
    discoveredJobs: [],
    dailyByTrack: [],
    monthlyAll: [],
    hasActivityData: false,
    setupHints: {
      hasContacts: false,
      hasGmailConnected: false,
      hasJobs: false,
      hasOpportunities: false,
    },
  };
}

/**
 * Preview-only snapshot rendered ONLY when Supabase env vars are completely unconfigured.
 * Never shown when a user is signed into Supabase.
 */
export function buildDemoDashboardSnapshot(
  now: Date = new Date()
): DashboardSnapshot {
  const timezone = "America/Chicago";
  const briefDate = getLocalDateString(now, timezone);
  const metrics = buildEmptyMorningBriefMetrics();
  const { segments, summaryText } = buildDeterministicBriefSegments(metrics);

  const emptyDaily: ActivitySeriesPoint[] = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(now.getTime() - (29 - i) * 86_400_000);
    return {
      date: getLocalDateString(d, timezone),
      applications: 0,
      responses: 0,
      interviews: 0,
      outreach: 0,
      avgMatch: 0,
      followUpAdherence: 0,
    };
  });

  return {
    mode: "demo",
    timezone,
    serverNowIso: now.toISOString(),
    kpis: {
      applications7d: 0,
      applications30d: 0,
      applicationsChange7d: null,
      applicationsChange30d: null,
      outboundSent7d: 0,
      outboundSent30d: 0,
      outboundChange7d: null,
      outboundChange30d: null,
      responseRate: 0,
      responseChange7d: null,
      responseChange30d: null,
      interviewConversion: 0,
      interviewChange7d: null,
      interviewChange30d: null,
      followUpAdherencePct: null,
      draftsReadyCount: 0,
      repliesWaitingCount: 0,
      followUpsDueCount: 0,
    },
    goals: {
      hasGoals: false,
      overallPct: 0,
      weeklyApps: { done: 0, target: 8 },
      weeklyOutbound: { done: 0, target: 15 },
      followUpAdherencePct: null,
    },
    brief: {
      source: "demo",
      briefDate,
      generatedAt: null,
      modelUsed: null,
      segments,
      summaryText,
      gmailStatus: null,
      metrics,
    },
    tracks: DEFAULT_EA_TRACK_FALLBACKS.map((t) => ({
      ...t,
      activeRoles: 0,
    })),
    opportunities: [],
    tasks: [],
    discoveredJobs: [],
    dailyByTrack: [
      {
        trackKey: "__all__",
        trackName: "All tracks",
        daily: emptyDaily,
        monthly: [],
      },
    ],
    monthlyAll: [],
    hasActivityData: false,
    setupHints: {
      hasContacts: false,
      hasGmailConnected: false,
      hasJobs: false,
      hasOpportunities: false,
    },
  };
}
