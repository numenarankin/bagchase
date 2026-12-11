export type PipelineStage =
  | "Saved"
  | "Applied"
  | "Outreach"
  | "Interviewing"
  | "Offer";

export type RemoteStatus = "Remote" | "Hybrid" | "On-site";

export type RemoteVerificationStatus =
  | "true_remote"
  | "state_restricted"
  | "hybrid_disguised"
  | "onsite"
  | "unclear";

export type EmploymentTypeKind =
  | "w2_full_time"
  | "w2_part_time"
  | "contract_1099"
  | "fractional"
  | "unclear";

export type HealthcareCoverageStatus = "confirmed" | "unlisted" | "none";

export type EmployerKind = "direct_hire" | "staffing_agency" | "va_agency";

export type ConnectionTier =
  | "direct_1st"
  | "inferred_2nd_bridge"
  | "shared_affinity"
  | "cold";

export type TaskCategory =
  | "Follow-up"
  | "Outreach"
  | "Application"
  | "Prep"
  | "Custom";

export interface BriefSegment {
  text: string;
  strong?: boolean;
  href?: string;
}

export interface MorningBriefMetrics {
  activeCount: number;
  interviewCount: number;
  followUpsDue: number;
  repliesWaitingCount: number;
  repliedCompanies: string[];
  draftsReadyCount: number;
  draftCompanies: string[];
  overnightMatchesCount: number;
  overnightAffinityCount: number;
  topOvernightCompany: string | null;
  topOvernightTitle: string | null;
  topOvernightScore: number | null;
  weeklyOutboundDone: number;
  weeklyOutboundTarget: number;
  weeklyAppsDone: number;
  weeklyAppsTarget: number;
}

export interface MorningBriefPayload {
  source: "cached" | "live_sql" | "demo";
  briefDate: string;
  generatedAt: string | null;
  modelUsed: string | null;
  segments: BriefSegment[];
  summaryText: string;
  gmailStatus: "connected" | "disconnected" | "reauth_required" | "error" | null;
  metrics: MorningBriefMetrics;
}

export interface DashboardKpis {
  applications7d: number;
  applications30d: number;
  applicationsChange7d: number | null;
  applicationsChange30d: number | null;
  outboundSent7d: number;
  outboundSent30d: number;
  outboundChange7d: number | null;
  outboundChange30d: number | null;
  responseRate: number;
  responseChange7d: number | null;
  responseChange30d: number | null;
  interviewConversion: number;
  interviewChange7d: number | null;
  interviewChange30d: number | null;
  followUpAdherencePct: number | null;
  draftsReadyCount: number;
  repliesWaitingCount: number;
  followUpsDueCount: number;
}

export interface OpportunityRow {
  id: string;
  code: string;
  trackKey: string;
  company: string;
  role: string;
  location: string;
  remoteStatus: RemoteStatus;
  remoteVerification: RemoteVerificationStatus;
  stage: PipelineStage;
  fitScore: number;
  conversionScore: number;
  priorityScore: number;
  bestConnectionTier: ConnectionTier;
  connectionSummary: string | null;
  targetComp: number | null;
  responded: boolean;
  lastActivityAt: string;
}

export interface TrackSummaryRow {
  key: string;
  name: string;
  shortName: string;
  tone: string;
  activeRoles: number;
}

export interface ActivitySeriesPoint {
  /** ISO date ("YYYY-MM-DD") for daily/weekly buckets, or "YYYY-MM" for monthly. */
  date: string;
  applications: number;
  responses: number;
  interviews: number;
  outreach: number;
  avgMatch: number;
  followUpAdherence: number;
}

export interface TrackActivitySeries {
  trackKey: string;
  trackName: string;
  daily: ActivitySeriesPoint[];
  monthly: ActivitySeriesPoint[];
}

export interface DashboardTask {
  id: string;
  title: string;
  company: string;
  category: TaskCategory;
  sourceTag: string;
  origin: string;
  dueAtIso: string | null;
  dueLabel: string;
  dueToday: boolean;
  isOverdue: boolean;
  completed: boolean;
  targetHref: string;
  opportunityId: string | null;
}

export interface DiscoveredJob {
  id: string;
  company: string;
  role: string;
  location: string;
  remoteStatus: RemoteStatus;
  remoteVerification: RemoteVerificationStatus;
  employmentType: EmploymentTypeKind;
  healthcareStatus: HealthcareCoverageStatus;
  employerKind: EmployerKind;
  salaryMin: number | null;
  salaryMax: number | null;
  fitScore: number;
  conversionScore: number;
  priorityScore: number;
  bestConnectionTier: ConnectionTier;
  connectionSummary: string | null;
  foundLabel: string;
  source: string;
  applyUrl: string;
}

export interface GoalSnapshot {
  hasGoals: boolean;
  overallPct: number;
  weeklyApps: { done: number; target: number };
  weeklyOutbound: { done: number; target: number };
  followUpAdherencePct: number | null;
}

export interface DashboardSetupHints {
  hasContacts: boolean;
  hasGmailConnected: boolean;
  hasJobs: boolean;
  hasOpportunities: boolean;
}

export interface DashboardSnapshot {
  mode: "live" | "unauthenticated" | "demo";
  timezone: string;
  serverNowIso: string;
  kpis: DashboardKpis;
  goals: GoalSnapshot;
  brief: MorningBriefPayload;
  tracks: TrackSummaryRow[];
  opportunities: OpportunityRow[];
  tasks: DashboardTask[];
  discoveredJobs: DiscoveredJob[];
  dailyByTrack: TrackActivitySeries[];
  monthlyAll: ActivitySeriesPoint[];
  hasActivityData: boolean;
  setupHints: DashboardSetupHints;
}
