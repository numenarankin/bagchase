import type { KanbanStage } from "@/lib/pipeline/data";

export type MailFolder =
  | "outbound"
  | "inbox"
  | "starred"
  | "snoozed"
  | "scheduled"
  | "sent"
  | "drafts"
  | "archive"
  | "trash";

export type InboxVoiceStyle = "Crisp" | "Warm" | "Executive";

export type GmailPermissionScope = "read-only" | "draft-creation" | "full-send";

export type GmailConnectionStatus =
  | "connected"
  | "disconnected"
  | "reauth_required"
  | "error";

export type SequenceEnrollmentStatus =
  | "draft_ready"
  | "active"
  | "paused"
  | "replied"
  | "completed"
  | "bounced"
  | "canceled";

export type EmailVerificationStatus =
  | "unverified"
  | "valid"
  | "accept_all"
  | "invalid"
  | "bounced";

export type ConnectionTier =
  | "direct_1st"
  | "inferred_2nd_bridge"
  | "shared_affinity"
  | "cold";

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

export interface InboxAttachmentView {
  id: string;
  name: string;
  size: string;
  sizeBytes: number;
  mimeType: string;
  kind: "pdf" | "doc" | "md" | "file";
  storageBucket?: string | null;
  storagePath?: string | null;
  gmailAttachmentId?: string | null;
}

export interface InboxMessageView {
  id: string;
  gmailMessageId?: string | null;
  rfcMessageId?: string | null;
  senderName: string;
  senderEmail: string;
  senderRole?: string | null;
  to: string[];
  cc: string[];
  bcc: string[];
  direction: "inbound" | "outbound";
  sentAt: string; // ISO-8601 UTC
  body: string;
  isBounce?: boolean;
  isScheduled?: boolean;
  scheduledEmailId?: string | null;
  attachments: InboxAttachmentView[];
}

export interface DetectedEmailSignal {
  summary: string;
  suggestedStage?: KanbanStage;
  applied?: boolean;
  confidence?: number;
}

export interface SequenceEnrollmentSummary {
  id: string;
  status: SequenceEnrollmentStatus;
  currentStep: number;
  totalSteps: number;
  nextSendAt: string | null;
  stoppedReason: string | null;
  stoppedAt: string | null;
  sequenceName: string | null;
}

export interface InboxThreadView {
  id: string;
  gmailThreadId: string | null;
  gmailDraftId: string | null;
  opportunityId: string | null;
  opportunityCode: string | null;
  contactId: string | null;
  company: string;
  role: string;
  stage: KanbanStage | null;
  fitScore: number | null;
  conversionScore: number | null;
  compRange: string | null;
  subject: string;
  snippet: string;
  fromName: string;
  fromEmail: string;
  fromRole: string;
  toEmails: string[];
  cc: string[];
  bcc: string[];
  lastMessageAt: string; // ISO-8601 UTC
  unread: boolean;
  starred: boolean;
  archived: boolean;
  trashed: boolean;
  snoozedUntil: string | null; // ISO-8601 UTC
  scheduledFor: string | null; // ISO-8601 UTC
  scheduledEmailId: string | null;
  isDraft: boolean;
  draftBody: string | null;
  labels: string[];
  needsReply: boolean;
  followUpRemindAt: string | null;
  aiCategory: string | null;
  detectedSignal: DetectedEmailSignal | null;
  suggestedDraft: string;
  enrollment: SequenceEnrollmentSummary | null;
  messages: InboxMessageView[];
}

export interface GmailHealthView {
  status: GmailConnectionStatus;
  externalEmail: string | null;
  permissionScope: GmailPermissionScope;
  dailySendLimit: number;
  sentToday: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  composioConfigured: boolean;
  supabaseConfigured: boolean;
}

export interface OpportunitySummaryOption {
  id: string;
  code: string;
  company: string;
  role: string;
  stage: KanbanStage;
  fitScore: number;
  conversionScore: number;
  compRange: string;
  primaryEmail: string | null;
}

export interface QuickAttachmentOption {
  id: string;
  name: string;
  size: string;
  sizeBytes: number;
  mimeType: string;
  kind: "pdf" | "doc" | "md" | "file";
  storageBucket: string;
  storagePath: string;
  sourceLabel: string;
}

export interface FollowupDraft {
  stepIndex: number;
  delayDays: number;
  kind: "in_thread_bump" | "close_loop" | "follow_up";
  subject?: string;
  body: string;
}

export interface AffinityReason {
  kind: string;
  label: string;
  detail?: string;
}

export interface OutboundQueueItem {
  id: string; // outreach_messages.id
  enrollmentId: string | null;
  opportunityId: string | null;
  targetContactId: string;
  recipientContactId: string;
  mode: "direct" | "warm-intro" | "referral" | "shared-affinity" | "follow-up";
  status: "draft_ready" | "queued" | "sent" | "replied" | "bounced" | "skipped";
  originalAiSubject: string;
  originalAiBody: string;
  finalSubject: string | null;
  finalBody: string | null;
  companionLinkedinDm: string | null;
  linkedinDmCopiedAt: string | null;
  linkedinDmSentAt: string | null;
  followupDrafts: FollowupDraft[];
  createdAt: string;
  opportunity: {
    id: string;
    code: string;
    company: string;
    companyDomain: string;
    role: string;
    stage: KanbanStage;
    location: string;
    jobUrl: string;
    fitScore: number;
    conversionScore: number;
    priorityScore: number;
    compRange: string;
    remoteVerification: RemoteVerificationStatus;
    employmentType: EmploymentTypeKind;
    healthcareStatus: HealthcareCoverageStatus;
    employerKind: EmployerKind;
    bestConnectionTier: ConnectionTier;
    connectionSummary: string | null;
    strengths: string[];
    recommendedAttachment: QuickAttachmentOption | null;
  } | null;
  contact: {
    id: string;
    name: string;
    initials: string;
    title: string;
    company: string;
    persona: string | null;
    email: string | null;
    emailVerificationStatus: EmailVerificationStatus;
    hunterConfidence: number | null;
    linkedinUrl: string | null;
    connectionTier: ConnectionTier;
    affinityScore: number;
    affinityReasons: AffinityReason[];
    sharedContext: string;
    signals: string[];
  };
  bridgeContact: {
    id: string;
    name: string;
    title: string;
    company: string;
    email: string | null;
    relationLabel: string | null;
  } | null;
  companyHooks: string[];
  companySummary: string | null;
  companyStage: string | null;
}

export interface InboxWorkspaceInitialData {
  persistenceMode: "supabase" | "unconfigured";
  setupReason: string | null;
  authenticated: boolean;
  userEmail: string;
  userName: string;
  timezone: string;
  gmail: GmailHealthView;
  threads: InboxThreadView[];
  outboundQueue: OutboundQueueItem[];
  labels: string[];
  opportunities: OpportunitySummaryOption[];
  quickAttachments: QuickAttachmentOption[];
}
