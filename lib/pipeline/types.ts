export type RemoteStatus = "Remote" | "Hybrid" | "On-site";

export type KanbanStage =
  | "Saved"
  | "Applied"
  | "Outreach"
  | "Interviewing"
  | "Offer"
  | "Closed"
  | "Lost";

export type PipelineTrackKey = string;

export type PriorityLevel = "High" | "Medium" | "Low";

export type CoverLetterStatus = "None" | "Drafted" | "Ready";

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

export type EnrichmentStatus = "none" | "running" | "done" | "failed";

export type EmailVerificationStatus =
  | "unverified"
  | "valid"
  | "accept_all"
  | "invalid"
  | "bounced";

export type ContactPersona =
  | "target_exec"
  | "chief_of_staff"
  | "hiring_manager"
  | "recruiter"
  | "warm_bridge"
  | "peer";

export type ActivityKind =
  | "gmail"
  | "linkedin"
  | "agent"
  | "stage"
  | "note"
  | "enrichment"
  | "interview"
  | "sequence";

export type FollowUpState = "overdue" | "due-soon" | "scheduled" | "done";

export type InterviewRoundType =
  | "screen"
  | "hiring_manager"
  | "executive"
  | "panel"
  | "work_trial"
  | "final"
  | "debrief";

export type InterviewEventStatus =
  | "scheduled"
  | "completed"
  | "passed"
  | "declined"
  | "canceled";

export type TrackTone = "emerald" | "sky" | "violet" | "amber" | "rose";

export type PipelineResumeVariant = string;

export interface KanbanColumnDef {
  id: KanbanStage;
  title: string;
  description: string;
  wipLimit?: number;
}

export interface SearchTrack {
  id?: string;
  key: string;
  name: string;
  shortName: string;
  tone: TrackTone;
  sortOrder?: number;
  isDefault?: boolean;
  archived?: boolean;
}

export type TrackDef = SearchTrack;

export interface ResumeVariantOption {
  id: string;
  name: string;
  shortName: string;
  version: string;
  archetype: string;
  isDefault: boolean;
}

export interface PipelineSubtask {
  id: string;
  title: string;
  done: boolean;
  sortOrder?: number;
}

export interface AffinityReason {
  kind: string;
  label: string;
  detail?: string;
}

export interface PipelineContact {
  id: string;
  linkId?: string;
  name: string;
  role: string;
  company?: string;
  email?: string | null;
  linkedinUrl?: string | null;
  degree: "1st" | "2nd" | "Affinity" | "Recruiter" | "Cold";
  channel: "LinkedIn" | "Gmail";
  status:
    | "Replied"
    | "Warm intro"
    | "Pending"
    | "Not contacted"
    | "Draft Ready"
    | "Sequenced"
    | "Intro Requested"
    | "Bounced";
  persona?: ContactPersona;
  isPrimary?: boolean;
  connectionTier?: ConnectionTier;
  affinityScore?: number;
  affinityReasons?: AffinityReason[];
  emailVerificationStatus?: EmailVerificationStatus;
  hunterConfidence?: number | null;
  sequenceStatus?: string | null;
}

export interface PipelineThread {
  id: string;
  subject: string;
  snippet: string;
  fromName: string;
  fromEmail: string;
  unread: boolean;
  needsReply: boolean;
  lastMessageAt: string;
  lastMessageLabel: string;
}

export interface PipelineActivity {
  id: string;
  kind: ActivityKind;
  actor: string;
  message: string;
  timestamp: string;
  createdAt?: string;
  editable?: boolean;
  metadata?: Record<string, unknown>;
}

export interface PipelineFollowUp {
  label: string;
  dueDate: string;
  dueAt?: string | null;
  state: FollowUpState;
}

export interface InterviewInterviewer {
  name: string;
  title?: string;
  contactId?: string;
}

export interface InterviewEvent {
  id: string;
  opportunityId: string;
  title: string;
  roundType: InterviewRoundType;
  scheduledAt: string | null;
  scheduledLabel: string;
  durationMinutes: number;
  interviewers: InterviewInterviewer[];
  meetingUrl: string | null;
  status: InterviewEventStatus;
  prepNotes: string;
  orionBriefMarkdown: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PipelineCard {
  id: string;
  code: string;
  discoveredJobId?: string | null;
  trackKey: PipelineTrackKey;
  boardPosition: number;
  company: string;
  companyDomain: string;
  role: string;
  location: string;
  remoteStatus: RemoteStatus;
  remoteVerification: RemoteVerificationStatus;
  employmentType: EmploymentTypeKind;
  healthcareStatus: HealthcareCoverageStatus;
  employerKind: EmployerKind;
  stage: KanbanStage;
  priority: PriorityLevel;
  fitScore: number;
  conversionScore: number;
  priorityScore: number;
  /** Primary display score (priorityScore when available, else fitScore). */
  matchScore: number;
  bestConnectionTier: ConnectionTier;
  connectionSummary: string | null;
  enrichmentStatus: EnrichmentStatus;
  strengths: string[];
  gaps: string[];
  resumeVariantId: string | null;
  resumeVariant: PipelineResumeVariant;
  tailoredResumeId?: string | null;
  tailoredResumeReady: boolean;
  coverLetterDraftId?: string | null;
  coverLetterStatus: CoverLetterStatus;
  /** Standardized full USD integer salary fields. */
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
  targetCompUsd: number | null;
  /** Non-null full USD aliases retained for cross-route compatibility. */
  salaryMin: number;
  salaryMax: number;
  targetComp: number;
  warmPaths: number;
  topConnection: string;
  primaryContactId?: string | null;
  primaryThreadId?: string | null;
  contacts: PipelineContact[];
  linkedThreads: PipelineThread[];
  interviewEvents: InterviewEvent[];
  gmailSynced: boolean;
  responded: boolean;
  lastEmailSubject?: string;
  lastEmailPreview?: string;
  appliedAt?: string | null;
  stageChangedAt?: string;
  lastActivityAt?: string;
  lastActivityLabel: string;
  followUp: PipelineFollowUp | null;
  tags: string[];
  subtasks: PipelineSubtask[];
  activity: PipelineActivity[];
  jobUrl: string;
}

export interface PipelineBoardData {
  cards: PipelineCard[];
  tracks: SearchTrack[];
  resumeVariants: ResumeVariantOption[];
  timezone: string;
  configured: boolean;
  authenticated: boolean;
}

export const PIPELINE_COLUMNS: KanbanColumnDef[] = [
  {
    id: "Saved",
    title: "Saved",
    description: "Discovered roles queued for tailoring",
  },
  {
    id: "Applied",
    title: "Applied",
    description: "Submitted applications awaiting screen",
  },
  {
    id: "Outreach",
    title: "Outreach",
    description: "Active warm intros & outbound threads",
    wipLimit: 5,
  },
  {
    id: "Interviewing",
    title: "Interviewing",
    description: "Active loops, screens & executive rounds",
    wipLimit: 5,
  },
  {
    id: "Offer",
    title: "Offer",
    description: "Comp negotiation & final evaluation",
  },
  {
    id: "Closed",
    title: "Closed",
    description: "Withdrawn or archived roles",
  },
  {
    id: "Lost",
    title: "Lost",
    description: "Rejected, ghosted, or role filled",
  },
];

export const DEFAULT_EA_TRACKS: SearchTrack[] = [
  {
    key: "c-suite-ea",
    name: "C-Suite EA",
    shortName: "C-Suite EA",
    tone: "emerald",
    sortOrder: 1,
    isDefault: true,
    archived: false,
  },
  {
    key: "founder-support",
    name: "Founder Support",
    shortName: "Founder",
    tone: "sky",
    sortOrder: 2,
    isDefault: false,
    archived: false,
  },
  {
    key: "chief-of-staff-ops",
    name: "Chief of Staff / Ops",
    shortName: "CoS / Ops",
    tone: "violet",
    sortOrder: 3,
    isDefault: false,
    archived: false,
  },
  {
    key: "remote-operations",
    name: "Remote Operations",
    shortName: "Remote Ops",
    tone: "amber",
    sortOrder: 4,
    isDefault: false,
    archived: false,
  },
];

export const REMOTE_STATUSES: RemoteStatus[] = ["Remote", "Hybrid", "On-site"];

export const PRIORITY_LEVELS: PriorityLevel[] = ["High", "Medium", "Low"];

export const COVER_LETTER_STATUSES: CoverLetterStatus[] = [
  "None",
  "Drafted",
  "Ready",
];

export const REMOTE_VERIFICATION_OPTIONS: {
  value: RemoteVerificationStatus;
  label: string;
}[] = [
  { value: "true_remote", label: "True Remote" },
  { value: "state_restricted", label: "State Restricted" },
  { value: "hybrid_disguised", label: "Hybrid Disguised" },
  { value: "onsite", label: "On-site" },
  { value: "unclear", label: "Unclear" },
];

export const EMPLOYMENT_TYPE_OPTIONS: {
  value: EmploymentTypeKind;
  label: string;
}[] = [
  { value: "w2_full_time", label: "W-2 Full-Time" },
  { value: "w2_part_time", label: "W-2 Part-Time" },
  { value: "contract_1099", label: "1099 Contract" },
  { value: "fractional", label: "Fractional" },
  { value: "unclear", label: "Unclear" },
];

export const HEALTHCARE_STATUS_OPTIONS: {
  value: HealthcareCoverageStatus;
  label: string;
}[] = [
  { value: "confirmed", label: "Healthcare Confirmed" },
  { value: "unlisted", label: "Healthcare Unlisted" },
  { value: "none", label: "No Healthcare" },
];

export const EMPLOYER_KIND_OPTIONS: {
  value: EmployerKind;
  label: string;
}[] = [
  { value: "direct_hire", label: "Direct Hire" },
  { value: "staffing_agency", label: "Staffing Agency" },
  { value: "va_agency", label: "VA Agency" },
];

export const CONTACT_PERSONA_OPTIONS: {
  value: ContactPersona;
  label: string;
}[] = [
  { value: "target_exec", label: "Target Exec" },
  { value: "chief_of_staff", label: "Chief of Staff" },
  { value: "hiring_manager", label: "Hiring Manager" },
  { value: "recruiter", label: "Recruiter" },
  { value: "warm_bridge", label: "Warm Bridge" },
  { value: "peer", label: "Peer" },
];

export const INTERVIEW_ROUND_TYPE_OPTIONS: {
  value: InterviewRoundType;
  label: string;
}[] = [
  { value: "screen", label: "Recruiter Screen" },
  { value: "hiring_manager", label: "Hiring Manager" },
  { value: "executive", label: "Executive 1:1" },
  { value: "panel", label: "Team Panel" },
  { value: "work_trial", label: "Work Trial" },
  { value: "final", label: "Final Round" },
  { value: "debrief", label: "Debrief" },
];

export const INTERVIEW_STATUS_OPTIONS: {
  value: InterviewEventStatus;
  label: string;
}[] = [
  { value: "scheduled", label: "Scheduled" },
  { value: "completed", label: "Completed" },
  { value: "passed", label: "Passed" },
  { value: "declined", label: "Declined" },
  { value: "canceled", label: "Canceled" },
];

export function formatCompK(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0k";
  return `$${Math.round(amount / 1000)}k`;
}

export function formatCompRange(
  minUsd: number | null | undefined,
  maxUsd: number | null | undefined
): string {
  const min = typeof minUsd === "number" && minUsd > 0 ? minUsd : null;
  const max = typeof maxUsd === "number" && maxUsd > 0 ? maxUsd : null;
  if (min && max) {
    if (Math.round(min / 1000) === Math.round(max / 1000)) {
      return formatCompK(min);
    }
    return `${formatCompK(min)}–${formatCompK(max)}`;
  }
  if (min) return `${formatCompK(min)}+`;
  if (max) return `Up to ${formatCompK(max)}`;
  return "Comp unlisted";
}

export function hourlyToAnnualUsd(hourlyUsd: number): number {
  return Math.round(hourlyUsd * 2080);
}

export function formatTimestampInTimezone(
  iso: string | null | undefined,
  timezone = "America/Chicago"
): string {
  if (!iso) return "Just now";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  try {
    const now = new Date();
    const dayFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const timeFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      minute: "2-digit",
    });
    const shortDateFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      month: "short",
      day: "numeric",
    });

    const targetDay = dayFmt.format(date);
    const todayDay = dayFmt.format(now);
    const yesterdayDay = dayFmt.format(new Date(now.getTime() - 86_400_000));

    if (targetDay === todayDay) {
      return `Today, ${timeFmt.format(date)}`;
    }
    if (targetDay === yesterdayDay) {
      return `Yesterday, ${timeFmt.format(date)}`;
    }
    return `${shortDateFmt.format(date)}, ${timeFmt.format(date)}`;
  } catch {
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
}

export function formatShortDateInTimezone(
  iso: string | null | undefined,
  timezone = "America/Chicago"
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  try {
    const now = new Date();
    const dayFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const targetDay = dayFmt.format(date);
    const todayDay = dayFmt.format(now);
    const tomorrowDay = dayFmt.format(new Date(now.getTime() + 86_400_000));

    if (targetDay === todayDay) return "Today";
    if (targetDay === tomorrowDay) return "Tomorrow";

    return new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      month: "short",
      day: "numeric",
    }).format(date);
  } catch {
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
}
