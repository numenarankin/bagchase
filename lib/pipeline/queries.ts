import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import {
  DEFAULT_EA_TRACKS,
  formatShortDateInTimezone,
  formatTimestampInTimezone,
  type ActivityKind,
  type AffinityReason,
  type ConnectionTier,
  type ContactPersona,
  type CoverLetterStatus,
  type EmailVerificationStatus,
  type EmployerKind,
  type EmploymentTypeKind,
  type EnrichmentStatus,
  type FollowUpState,
  type HealthcareCoverageStatus,
  type InterviewEvent,
  type InterviewEventStatus,
  type InterviewInterviewer,
  type InterviewRoundType,
  type KanbanStage,
  type PipelineActivity,
  type PipelineBoardData,
  type PipelineCard,
  type PipelineContact,
  type PipelineSubtask,
  type PipelineThread,
  type PriorityLevel,
  type RemoteStatus,
  type RemoteVerificationStatus,
  type ResumeVariantOption,
  type SearchTrack,
  type TrackTone,
} from "@/lib/pipeline/types";

interface DbTrackRow {
  id: string;
  track_key: string;
  name: string;
  short_name: string;
  tone: string;
  sort_order: number;
  is_default: boolean;
  archived: boolean;
}

interface DbResumeVariantRow {
  id: string;
  name: string;
  short_name: string;
  version: string;
  archetype: string;
  is_default: boolean;
}

interface DbOpportunityRow {
  id: string;
  user_id: string;
  code: string;
  discovered_job_id: string | null;
  track_key: string;
  stage: string;
  board_position: number;
  priority: string;
  company: string;
  company_domain: string;
  role: string;
  location: string;
  remote_status: string;
  remote_verification: string;
  employment_type: string;
  healthcare_status: string;
  employer_kind: string;
  job_url: string;
  salary_min_usd: number | null;
  salary_max_usd: number | null;
  target_comp_usd: number | null;
  fit_score: number;
  conversion_score: number;
  priority_score: number;
  best_connection_tier: string;
  connection_summary: string | null;
  strengths: string[] | null;
  gaps: string[] | null;
  tags: string[] | null;
  enrichment_status: string;
  resume_variant_id: string | null;
  tailored_resume_id: string | null;
  cover_letter_draft_id: string | null;
  cover_letter_status: string;
  primary_contact_id: string | null;
  primary_thread_id: string | null;
  gmail_synced: boolean;
  responded: boolean;
  last_email_subject: string | null;
  last_email_preview: string | null;
  applied_at: string | null;
  stage_changed_at: string;
  last_activity_at: string;
  follow_up_label: string | null;
  follow_up_due_at: string | null;
  follow_up_state: string | null;
  created_at: string;
  updated_at: string;
}

interface DbSubtaskRow {
  id: string;
  opportunity_id: string;
  title: string;
  done: boolean;
  sort_order: number;
}

interface DbContactJoinedRow {
  id: string;
  opportunity_id: string;
  contact_id: string;
  persona: string;
  is_primary: boolean;
  contacts: {
    id: string;
    name: string;
    title: string;
    company: string;
    email: string | null;
    linkedin_url: string | null;
    connection_tier: string;
    affinity_score: number;
    affinity_reasons: unknown;
    outreach_status: string;
    email_verification_status: string;
    hunter_confidence: number | null;
    source: string;
  } | null;
}

interface DbActivityRow {
  id: string;
  opportunity_id: string;
  kind: string;
  actor: string;
  message: string;
  metadata: Record<string, unknown> | null;
  editable: boolean;
  created_at: string;
}

interface DbInterviewRow {
  id: string;
  opportunity_id: string;
  title: string;
  round_type: string;
  scheduled_at: string | null;
  duration_minutes: number;
  interviewers: unknown;
  meeting_url: string | null;
  status: string;
  prep_notes: string;
  orion_brief_markdown: string | null;
  created_at: string;
  updated_at: string;
}

interface DbThreadRow {
  id: string;
  opportunity_id: string | null;
  subject: string;
  snippet: string;
  from_name: string;
  from_email: string;
  unread: boolean;
  needs_reply: boolean;
  last_message_at: string;
}

interface DbEnrollmentRow {
  opportunity_id: string | null;
  contact_id: string;
  status: string;
  current_step: number;
}

const VALID_TONES = new Set<TrackTone>(["emerald", "sky", "violet", "amber", "rose"]);

const TIER_RANK: Record<ConnectionTier, number> = {
  direct_1st: 3,
  inferred_2nd_bridge: 2,
  shared_affinity: 1,
  cold: 0,
};

export function mapTrackRow(row: DbTrackRow): SearchTrack {
  const tone = VALID_TONES.has(row.tone as TrackTone)
    ? (row.tone as TrackTone)
    : "emerald";
  return {
    id: row.id,
    key: row.track_key,
    name: row.name,
    shortName: row.short_name || row.name,
    tone,
    sortOrder: row.sort_order,
    isDefault: row.is_default,
    archived: row.archived,
  };
}

export function mapResumeRow(row: DbResumeVariantRow): ResumeVariantOption {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name || row.name,
    version: row.version || "v1.0",
    archetype: row.archetype || "Executive Assistant",
    isDefault: Boolean(row.is_default),
  };
}

function parseAffinityReasons(raw: unknown): AffinityReason[] {
  if (!Array.isArray(raw)) return [];
  const out: AffinityReason[] = [];
  for (const item of raw) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const label = typeof rec.label === "string" ? rec.label : "";
      if (label) {
        out.push({
          kind: typeof rec.kind === "string" ? rec.kind : "affinity",
          label,
          detail: typeof rec.detail === "string" ? rec.detail : undefined,
        });
      }
    }
  }
  return out;
}

function parseInterviewers(raw: unknown): InterviewInterviewer[] {
  if (!Array.isArray(raw)) return [];
  const out: InterviewInterviewer[] = [];
  for (const item of raw) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === "string" ? rec.name.trim() : "";
      if (name) {
        out.push({
          name,
          title: typeof rec.title === "string" ? rec.title : undefined,
          contactId: typeof rec.contactId === "string" ? rec.contactId : undefined,
        });
      }
    }
  }
  return out;
}

function mapConnectionDegree(
  tier: string,
  persona: string
): PipelineContact["degree"] {
  if (tier === "direct_1st") return "1st";
  if (tier === "inferred_2nd_bridge") return "2nd";
  if (tier === "shared_affinity") return "Affinity";
  if (persona === "recruiter") return "Recruiter";
  return "Cold";
}

function mapContactStatus(outreachStatus: string): PipelineContact["status"] {
  switch (outreachStatus) {
    case "Replied":
      return "Replied";
    case "Intro Requested":
      return "Intro Requested";
    case "Draft Ready":
      return "Draft Ready";
    case "Sequenced":
      return "Sequenced";
    case "Bounced":
      return "Bounced";
    case "Not Contacted":
    default:
      return "Not contacted";
  }
}

export function mapActivityRow(
  row: DbActivityRow,
  timezone: string
): PipelineActivity {
  return {
    id: row.id,
    kind: (row.kind as ActivityKind) || "note",
    actor: row.actor || "You",
    message: row.message,
    timestamp: formatTimestampInTimezone(row.created_at, timezone),
    createdAt: row.created_at,
    editable: Boolean(row.editable),
    metadata: row.metadata ?? {},
  };
}

export function mapInterviewRow(
  row: DbInterviewRow,
  timezone: string
): InterviewEvent {
  return {
    id: row.id,
    opportunityId: row.opportunity_id,
    title: row.title,
    roundType: (row.round_type as InterviewRoundType) || "screen",
    scheduledAt: row.scheduled_at,
    scheduledLabel: row.scheduled_at
      ? formatTimestampInTimezone(row.scheduled_at, timezone)
      : "Unscheduled",
    durationMinutes: row.duration_minutes ?? 45,
    interviewers: parseInterviewers(row.interviewers),
    meetingUrl: row.meeting_url,
    status: (row.status as InterviewEventStatus) || "scheduled",
    prepNotes: row.prep_notes ?? "",
    orionBriefMarkdown: row.orion_brief_markdown ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapThreadRow(row: DbThreadRow, timezone: string): PipelineThread {
  return {
    id: row.id,
    subject: row.subject || "(no subject)",
    snippet: row.snippet || "",
    fromName: row.from_name || row.from_email || "Unknown",
    fromEmail: row.from_email || "",
    unread: Boolean(row.unread),
    needsReply: Boolean(row.needs_reply),
    lastMessageAt: row.last_message_at,
    lastMessageLabel: formatTimestampInTimezone(row.last_message_at, timezone),
  };
}

function mapOpportunityRow(
  row: DbOpportunityRow,
  ctx: {
    timezone: string;
    resumeMap: Map<string, ResumeVariantOption>;
    subtasksByOpp: Map<string, PipelineSubtask[]>;
    contactsByOpp: Map<string, PipelineContact[]>;
    activitiesByOpp: Map<string, PipelineActivity[]>;
    interviewsByOpp: Map<string, InterviewEvent[]>;
    threadsByOpp: Map<string, PipelineThread[]>;
  }
): PipelineCard {
  const subtasks = ctx.subtasksByOpp.get(row.id) ?? [];
  const contacts = ctx.contactsByOpp.get(row.id) ?? [];
  const activity = ctx.activitiesByOpp.get(row.id) ?? [];
  const interviewEvents = ctx.interviewsByOpp.get(row.id) ?? [];
  const linkedThreads = ctx.threadsByOpp.get(row.id) ?? [];

  const resumeOption = row.resume_variant_id
    ? ctx.resumeMap.get(row.resume_variant_id)
    : undefined;

  const salaryMinUsd = row.salary_min_usd ?? null;
  const salaryMaxUsd = row.salary_max_usd ?? null;
  const targetCompUsd =
    row.target_comp_usd ??
    (salaryMinUsd && salaryMaxUsd
      ? Math.round((salaryMinUsd + salaryMaxUsd) / 2)
      : salaryMinUsd ?? salaryMaxUsd ?? null);

  const fitScore = Number(row.fit_score ?? 0);
  const conversionScore = Number(row.conversion_score ?? 0);
  const priorityScore = Number(row.priority_score ?? 0);
  const matchScore = priorityScore > 0 ? priorityScore : fitScore;

  const warmContacts = contacts.filter(
    (c) => c.connectionTier && c.connectionTier !== "cold"
  );
  const bestContact =
    contacts.find((c) => c.isPrimary) ??
    warmContacts[0] ??
    contacts[0];

  const topConnection =
    row.connection_summary ||
    (bestContact
      ? `${bestContact.name} (${bestContact.degree}${bestContact.role ? ` · ${bestContact.role}` : ""})`
      : "Not enriched yet");

  const followUp =
    row.follow_up_label || row.follow_up_due_at
      ? {
          label: row.follow_up_label || "Follow up",
          dueDate: row.follow_up_due_at
            ? row.follow_up_state === "overdue"
              ? "Overdue"
              : formatShortDateInTimezone(row.follow_up_due_at, ctx.timezone)
            : "Scheduled",
          dueAt: row.follow_up_due_at,
          state: (row.follow_up_state as FollowUpState) || "scheduled",
        }
      : null;

  return {
    id: row.id,
    code: row.code,
    discoveredJobId: row.discovered_job_id,
    trackKey: row.track_key || "c-suite-ea",
    boardPosition: Number(row.board_position ?? 1024),
    company: row.company,
    companyDomain: row.company_domain || "",
    role: row.role,
    location: row.location || "Remote (US)",
    remoteStatus: (row.remote_status as RemoteStatus) || "Remote",
    remoteVerification:
      (row.remote_verification as RemoteVerificationStatus) || "unclear",
    employmentType:
      (row.employment_type as EmploymentTypeKind) || "w2_full_time",
    healthcareStatus:
      (row.healthcare_status as HealthcareCoverageStatus) || "unlisted",
    employerKind: (row.employer_kind as EmployerKind) || "direct_hire",
    stage: (row.stage as KanbanStage) || "Saved",
    priority: (row.priority as PriorityLevel) || "Medium",
    fitScore,
    conversionScore,
    priorityScore,
    matchScore,
    bestConnectionTier: (row.best_connection_tier as ConnectionTier) || "cold",
    connectionSummary: row.connection_summary,
    enrichmentStatus: (row.enrichment_status as EnrichmentStatus) || "none",
    strengths: Array.isArray(row.strengths) ? row.strengths : [],
    gaps: Array.isArray(row.gaps) ? row.gaps : [],
    resumeVariantId: row.resume_variant_id,
    resumeVariant: resumeOption?.name ?? "Unassigned",
    tailoredResumeId: row.tailored_resume_id,
    tailoredResumeReady: Boolean(row.tailored_resume_id),
    coverLetterDraftId: row.cover_letter_draft_id,
    coverLetterStatus:
      (row.cover_letter_status as CoverLetterStatus) || "None",
    salaryMinUsd,
    salaryMaxUsd,
    targetCompUsd,
    salaryMin: salaryMinUsd ?? 0,
    salaryMax: salaryMaxUsd ?? 0,
    targetComp: targetCompUsd ?? 0,
    warmPaths: warmContacts.length || (row.best_connection_tier !== "cold" ? 1 : 0),
    topConnection,
    primaryContactId: row.primary_contact_id,
    primaryThreadId: row.primary_thread_id,
    contacts,
    linkedThreads,
    interviewEvents,
    gmailSynced: Boolean(row.gmail_synced || linkedThreads.length > 0),
    responded: Boolean(row.responded),
    lastEmailSubject:
      row.last_email_subject ?? linkedThreads[0]?.subject ?? undefined,
    lastEmailPreview:
      row.last_email_preview ?? linkedThreads[0]?.snippet ?? undefined,
    appliedAt: row.applied_at,
    stageChangedAt: row.stage_changed_at,
    lastActivityAt: row.last_activity_at,
    lastActivityLabel: formatTimestampInTimezone(
      row.last_activity_at || row.updated_at,
      ctx.timezone
    ),
    followUp,
    tags: Array.isArray(row.tags) ? row.tags : [],
    subtasks,
    activity,
    jobUrl: row.job_url || "",
  };
}

export async function getUserTimezone(
  supabase: SupabaseClient,
  userId: string
): Promise<string> {
  const { data } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .maybeSingle();

  const tz = typeof data?.timezone === "string" ? data.timezone.trim() : "";
  return tz || "America/Chicago";
}

async function hydrateOpportunityRows(
  supabase: SupabaseClient,
  userId: string,
  oppRows: DbOpportunityRow[],
  timezone: string,
  resumeVariants: ResumeVariantOption[]
): Promise<PipelineCard[]> {
  if (oppRows.length === 0) return [];
  const oppIds = oppRows.map((o) => o.id);

  const [
    subtasksRes,
    contactsRes,
    activitiesRes,
    interviewsRes,
    threadsRes,
    enrollmentsRes,
  ] = await Promise.all([
    supabase
      .from("opportunity_subtasks")
      .select("id, opportunity_id, title, done, sort_order")
      .eq("user_id", userId)
      .in("opportunity_id", oppIds)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("opportunity_contacts")
      .select(
        `
        id,
        opportunity_id,
        contact_id,
        persona,
        is_primary,
        contacts (
          id,
          name,
          title,
          company,
          email,
          linkedin_url,
          connection_tier,
          affinity_score,
          affinity_reasons,
          outreach_status,
          email_verification_status,
          hunter_confidence,
          source
        )
      `
      )
      .eq("user_id", userId)
      .in("opportunity_id", oppIds)
      .order("is_primary", { ascending: false })
      .order("created_at", { ascending: true }),
    supabase
      .from("opportunity_activities")
      .select("id, opportunity_id, kind, actor, message, metadata, editable, created_at")
      .eq("user_id", userId)
      .in("opportunity_id", oppIds)
      .order("created_at", { ascending: false })
      .limit(Math.min(1000, oppIds.length * 30)),
    supabase
      .from("interview_events")
      .select(
        "id, opportunity_id, title, round_type, scheduled_at, duration_minutes, interviewers, meeting_url, status, prep_notes, orion_brief_markdown, created_at, updated_at"
      )
      .eq("user_id", userId)
      .in("opportunity_id", oppIds)
      .order("scheduled_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
    supabase
      .from("email_threads")
      .select(
        "id, opportunity_id, subject, snippet, from_name, from_email, unread, needs_reply, last_message_at"
      )
      .eq("user_id", userId)
      .in("opportunity_id", oppIds)
      .eq("trashed", false)
      .order("last_message_at", { ascending: false }),
    supabase
      .from("sequence_enrollments")
      .select("opportunity_id, contact_id, status, current_step")
      .eq("user_id", userId)
      .in("opportunity_id", oppIds)
      .in("status", ["draft_ready", "active", "replied", "paused"]),
  ]);

  const enrollmentByKey = new Map<string, string>();
  for (const enr of (enrollmentsRes.data ?? []) as DbEnrollmentRow[]) {
    if (enr.opportunity_id) {
      enrollmentByKey.set(`${enr.opportunity_id}:${enr.contact_id}`, enr.status);
    }
  }

  const subtasksByOpp = new Map<string, PipelineSubtask[]>();
  for (const row of (subtasksRes.data ?? []) as DbSubtaskRow[]) {
    const arr = subtasksByOpp.get(row.opportunity_id) ?? [];
    arr.push({
      id: row.id,
      title: row.title,
      done: Boolean(row.done),
      sortOrder: Number(row.sort_order ?? 1024),
    });
    subtasksByOpp.set(row.opportunity_id, arr);
  }

  const contactsByOpp = new Map<string, PipelineContact[]>();
  for (const row of (contactsRes.data ?? []) as unknown as DbContactJoinedRow[]) {
    const c = row.contacts;
    if (!c) continue;
    const arr = contactsByOpp.get(row.opportunity_id) ?? [];
    arr.push({
      id: c.id,
      linkId: row.id,
      name: c.name,
      role: c.title || "Contact",
      company: c.company || undefined,
      email: c.email,
      linkedinUrl: c.linkedin_url,
      degree: mapConnectionDegree(c.connection_tier, row.persona),
      channel: c.email ? "Gmail" : "LinkedIn",
      status: mapContactStatus(c.outreach_status),
      persona: (row.persona as ContactPersona) || "hiring_manager",
      isPrimary: Boolean(row.is_primary),
      connectionTier: (c.connection_tier as ConnectionTier) || "cold",
      affinityScore: Number(c.affinity_score ?? 0),
      affinityReasons: parseAffinityReasons(c.affinity_reasons),
      emailVerificationStatus:
        (c.email_verification_status as EmailVerificationStatus) || "unverified",
      hunterConfidence: c.hunter_confidence ?? null,
      sequenceStatus: enrollmentByKey.get(`${row.opportunity_id}:${c.id}`) ?? null,
    });
    contactsByOpp.set(row.opportunity_id, arr);
  }

  const activitiesByOpp = new Map<string, PipelineActivity[]>();
  for (const row of (activitiesRes.data ?? []) as DbActivityRow[]) {
    const arr = activitiesByOpp.get(row.opportunity_id) ?? [];
    arr.push(mapActivityRow(row, timezone));
    activitiesByOpp.set(row.opportunity_id, arr);
  }

  const interviewsByOpp = new Map<string, InterviewEvent[]>();
  for (const row of (interviewsRes.data ?? []) as DbInterviewRow[]) {
    const arr = interviewsByOpp.get(row.opportunity_id) ?? [];
    arr.push(mapInterviewRow(row, timezone));
    interviewsByOpp.set(row.opportunity_id, arr);
  }

  const threadsByOpp = new Map<string, PipelineThread[]>();
  for (const row of (threadsRes.data ?? []) as DbThreadRow[]) {
    if (!row.opportunity_id) continue;
    const arr = threadsByOpp.get(row.opportunity_id) ?? [];
    arr.push(mapThreadRow(row, timezone));
    threadsByOpp.set(row.opportunity_id, arr);
  }

  const resumeMap = new Map(resumeVariants.map((r) => [r.id, r]));

  return oppRows.map((row) =>
    mapOpportunityRow(row, {
      timezone,
      resumeMap,
      subtasksByOpp,
      contactsByOpp,
      activitiesByOpp,
      interviewsByOpp,
      threadsByOpp,
    })
  );
}

/**
 * Loads the authenticated user's complete Pipeline CRM board data from Supabase.
 * Gracefully returns an unconfigured/unauthenticated empty state without throwing
 * when env vars are missing or user is signed out.
 */
export async function loadPipelineBoardData(): Promise<PipelineBoardData> {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      cards: [],
      tracks: DEFAULT_EA_TRACKS,
      resumeVariants: [],
      timezone: "America/Chicago",
      configured: false,
      authenticated: false,
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      cards: [],
      tracks: DEFAULT_EA_TRACKS,
      resumeVariants: [],
      timezone: "America/Chicago",
      configured: true,
      authenticated: false,
    };
  }

  return loadPipelineBoardDataForUser(supabase, user.id);
}

export async function loadPipelineBoardDataForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<PipelineBoardData> {
  const [timezone, tracksRes, resumesRes, oppsRes] = await Promise.all([
    getUserTimezone(supabase, userId),
    supabase
      .from("search_tracks")
      .select("id, track_key, name, short_name, tone, sort_order, is_default, archived")
      .eq("user_id", userId)
      .eq("archived", false)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("resume_variants")
      .select("id, name, short_name, version, archetype, is_default")
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("opportunities")
      .select("*")
      .eq("user_id", userId)
      .order("board_position", { ascending: true })
      .order("created_at", { ascending: false }),
  ]);

  const dbTracks = ((tracksRes.data ?? []) as DbTrackRow[]).map(mapTrackRow);
  const tracks = dbTracks.length > 0 ? dbTracks : DEFAULT_EA_TRACKS;
  const resumeVariants = ((resumesRes.data ?? []) as DbResumeVariantRow[]).map(
    mapResumeRow
  );
  const oppRows = (oppsRes.data ?? []) as DbOpportunityRow[];

  const cards = await hydrateOpportunityRows(
    supabase,
    userId,
    oppRows,
    timezone,
    resumeVariants
  );

  return {
    cards,
    tracks,
    resumeVariants,
    timezone,
    configured: true,
    authenticated: true,
  };
}

/**
 * Loads and hydrates a single opportunity by UUID or `BC-XXX` code.
 */
export async function loadSingleOpportunity(
  supabase: SupabaseClient,
  userId: string,
  idOrCode: string
): Promise<PipelineCard | null> {
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      idOrCode
    );

  const query = supabase
    .from("opportunities")
    .select("*")
    .eq("user_id", userId);

  const [{ data: oppRow }, timezone, resumesRes] = await Promise.all([
    isUuid
      ? query.eq("id", idOrCode).maybeSingle()
      : query.ilike("code", idOrCode).maybeSingle(),
    getUserTimezone(supabase, userId),
    supabase
      .from("resume_variants")
      .select("id, name, short_name, version, archetype, is_default")
      .eq("user_id", userId),
  ]);

  if (!oppRow) return null;

  const resumeVariants = ((resumesRes.data ?? []) as DbResumeVariantRow[]).map(
    mapResumeRow
  );
  const cards = await hydrateOpportunityRows(
    supabase,
    userId,
    [oppRow as DbOpportunityRow],
    timezone,
    resumeVariants
  );
  return cards[0] ?? null;
}

/**
 * Logs stage transitions, opportunity timeline activity, funnel `activity_events`,
 * and implicit `job_feedback` signals when an opportunity changes stage.
 */
export async function recordStageTransitionEffects(
  supabase: SupabaseClient,
  userId: string,
  opp: {
    id: string;
    company: string;
    role: string;
    track_key: string;
    discovered_job_id?: string | null;
    priority_score?: number | null;
  },
  fromStage: KanbanStage | null,
  toStage: KanbanStage,
  actor = "user"
): Promise<void> {
  const message = fromStage
    ? `Moved from ${fromStage} → ${toStage}.`
    : `Added ${opp.company} — ${opp.role} to ${toStage}.`;

  await Promise.all([
    supabase.from("stage_transitions").insert({
      user_id: userId,
      opportunity_id: opp.id,
      from_stage: fromStage,
      to_stage: toStage,
      actor,
    }),
    supabase.from("opportunity_activities").insert({
      user_id: userId,
      opportunity_id: opp.id,
      kind: "stage",
      actor: actor === "user" ? "You" : actor,
      message,
      metadata: { fromStage, toStage },
      editable: false,
    }),
  ]);

  let eventType:
    | "application_submitted"
    | "interview_scheduled"
    | "offer_received"
    | null = null;
  if (toStage === "Applied" && fromStage !== "Applied") {
    eventType = "application_submitted";
  } else if (toStage === "Interviewing" && fromStage !== "Interviewing") {
    eventType = "interview_scheduled";
  } else if (toStage === "Offer" && fromStage !== "Offer") {
    eventType = "offer_received";
  }

  if (eventType) {
    await supabase.from("activity_events").insert({
      user_id: userId,
      event_type: eventType,
      track_key: opp.track_key,
      opportunity_id: opp.id,
      metadata: { company: opp.company, role: opp.role, fromStage, toStage },
    });
  }

  if (opp.discovered_job_id && (toStage === "Applied" || toStage === "Interviewing")) {
    const signalKind =
      toStage === "Interviewing" ? "implicit_interview" : "implicit_apply";
    await supabase.from("job_feedback").insert({
      user_id: userId,
      job_id: opp.discovered_job_id,
      job_label: `${opp.company} — ${opp.role}`,
      signal_kind: signalKind,
      sentiment: "positive",
      agent_score: opp.priority_score ?? null,
      note: `Moved opportunity to ${toStage}`,
    });
  }
}

/**
 * Recomputes `primary_contact_id`, `best_connection_tier`, and `connection_summary`
 * on `opportunities` from currently linked `opportunity_contacts`.
 */
export async function syncOpportunityConnectionSummary(
  supabase: SupabaseClient,
  userId: string,
  opportunityId: string
): Promise<void> {
  const { data } = await supabase
    .from("opportunity_contacts")
    .select(
      `
      contact_id,
      persona,
      is_primary,
      contacts (
        id,
        name,
        title,
        connection_tier,
        affinity_reasons
      )
    `
    )
    .eq("user_id", userId)
    .eq("opportunity_id", opportunityId);

  const rows = (data ?? []) as unknown as Array<{
    contact_id: string;
    persona: string;
    is_primary: boolean;
    contacts: {
      id: string;
      name: string;
      title: string;
      connection_tier: string;
      affinity_reasons: unknown;
    } | null;
  }>;

  let bestTier: ConnectionTier = "cold";
  let bestContactName: string | null = null;
  let primaryContactId: string | null = null;
  let affinityLabel: string | null = null;

  for (const r of rows) {
    const c = r.contacts;
    if (!c) continue;
    if (r.is_primary) {
      primaryContactId = c.id;
    }
    const tier = (c.connection_tier as ConnectionTier) || "cold";
    if (TIER_RANK[tier] > TIER_RANK[bestTier] || !bestContactName) {
      bestTier = tier;
      bestContactName = c.name;
      const reasons = parseAffinityReasons(c.affinity_reasons);
      affinityLabel = reasons[0]?.label ?? null;
    }
  }

  if (!primaryContactId && rows[0]?.contact_id) {
    primaryContactId = rows[0].contact_id;
  }

  let connectionSummary: string | null = null;
  if (bestContactName) {
    if (bestTier === "direct_1st") {
      connectionSummary = `${bestContactName} (1st-degree)`;
    } else if (bestTier === "inferred_2nd_bridge") {
      connectionSummary = `${bestContactName} (2nd-degree bridge)`;
    } else if (bestTier === "shared_affinity") {
      connectionSummary = affinityLabel
        ? `${bestContactName} (${affinityLabel})`
        : `${bestContactName} (Shared affinity)`;
    } else {
      connectionSummary = bestContactName;
    }
  }

  await supabase
    .from("opportunities")
    .update({
      primary_contact_id: primaryContactId,
      best_connection_tier: bestTier,
      connection_summary: connectionSummary,
      last_activity_at: new Date().toISOString(),
    })
    .eq("id", opportunityId)
    .eq("user_id", userId);
}

/**
 * Recomputes `gmail_synced`, `primary_thread_id`, `last_email_subject`,
 * and `last_email_preview` from linked `email_threads`.
 */
export async function syncOpportunityEmailFields(
  supabase: SupabaseClient,
  userId: string,
  opportunityId: string
): Promise<void> {
  const { data } = await supabase
    .from("email_threads")
    .select("id, subject, snippet, last_message_at")
    .eq("user_id", userId)
    .eq("opportunity_id", opportunityId)
    .eq("trashed", false)
    .order("last_message_at", { ascending: false })
    .limit(1);

  const latest = data?.[0];

  await supabase
    .from("opportunities")
    .update({
      gmail_synced: Boolean(latest),
      primary_thread_id: latest?.id ?? null,
      last_email_subject: latest?.subject ?? null,
      last_email_preview: latest?.snippet ?? null,
      last_activity_at: new Date().toISOString(),
    })
    .eq("id", opportunityId)
    .eq("user_id", userId);
}
