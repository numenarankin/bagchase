import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isComposioConfigured, isSupabaseConfigured } from "@/lib/env";
import { formatBytes, getLocalMidnightUtc } from "@/lib/gmail/time";
import type {
  AffinityReason,
  ConnectionTier,
  DetectedEmailSignal,
  EmailVerificationStatus,
  EmployerKind,
  EmploymentTypeKind,
  FollowupDraft,
  GmailConnectionStatus,
  GmailHealthView,
  GmailPermissionScope,
  HealthcareCoverageStatus,
  InboxAttachmentView,
  InboxMessageView,
  InboxThreadView,
  InboxWorkspaceInitialData,
  OpportunitySummaryOption,
  OutboundQueueItem,
  QuickAttachmentOption,
  RemoteVerificationStatus,
  SequenceEnrollmentStatus,
  SequenceEnrollmentSummary,
} from "@/lib/gmail/types";
import type { KanbanStage } from "@/lib/pipeline/data";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const DEFAULT_INBOX_LABELS = [
  "Offer",
  "Interview",
  "Recruiter",
  "Referral",
  "Follow-up",
];

function formatCompRangeUsd(
  minUsd?: number | null,
  maxUsd?: number | null,
  targetUsd?: number | null
): string {
  const fmt = (n: number) => `$${Math.round(n / 1000)}k`;
  if (minUsd && maxUsd) return `${fmt(minUsd)}–${fmt(maxUsd)}`;
  if (minUsd) return `${fmt(minUsd)}+`;
  if (maxUsd) return `Up to ${fmt(maxUsd)}`;
  if (targetUsd) return `Target ${fmt(targetUsd)}`;
  return "Comp unlisted";
}

function makeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "??";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export async function loadGmailHealthForUser(
  supabase: SupabaseClient,
  userId: string,
  timezone?: string | null
): Promise<GmailHealthView> {
  const tz = timezone ?? "America/Chicago";
  const midnightIso = getLocalMidnightUtc(tz).toISOString();

  const [integrationRes, sentCountRes] = await Promise.all([
    supabase
      .from("connected_integrations")
      .select(
        "status, external_email, permission_scope, daily_send_limit, last_synced_at, last_error"
      )
      .eq("user_id", userId)
      .eq("provider", "gmail")
      .maybeSingle(),
    supabase
      .from("email_messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("direction", "outbound")
      .gte("sent_at", midnightIso),
  ]);

  const row = integrationRes.data;
  return {
    status: (row?.status as GmailConnectionStatus) ?? "disconnected",
    externalEmail: row?.external_email ?? null,
    permissionScope:
      (row?.permission_scope as GmailPermissionScope) ?? "full-send",
    dailySendLimit: Number(row?.daily_send_limit ?? 20),
    sentToday: sentCountRes.count ?? 0,
    lastSyncedAt: row?.last_synced_at ?? null,
    lastError: row?.last_error ?? null,
    composioConfigured: isComposioConfigured(),
    supabaseConfigured: isSupabaseConfigured(),
  };
}

export async function loadHydratedThreadsForUser(
  supabase: SupabaseClient,
  userId: string,
  limit = 100
): Promise<InboxThreadView[]> {
  const { data: rawThreads } = await supabase
    .from("email_threads")
    .select("*")
    .eq("user_id", userId)
    .order("last_message_at", { ascending: false })
    .limit(limit);

  const threads = rawThreads ?? [];
  if (threads.length === 0) return [];

  const threadIds = threads.map((t) => t.id);
  const oppIds = Array.from(
    new Set(threads.map((t) => t.opportunity_id).filter(Boolean) as string[])
  );

  const [messagesRes, scheduledRes, enrollmentsRes, oppsRes] = await Promise.all([
    supabase
      .from("email_messages")
      .select("*")
      .eq("user_id", userId)
      .in("thread_id", threadIds)
      .order("sent_at", { ascending: true }),
    supabase
      .from("scheduled_emails")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "pending")
      .in("thread_id", threadIds)
      .order("send_at", { ascending: true }),
    supabase
      .from("sequence_enrollments")
      .select(
        "id, thread_id, contact_id, opportunity_id, status, current_step, stopped_reason, stopped_at, outreach_sequences(name, steps)"
      )
      .eq("user_id", userId)
      .in("thread_id", threadIds)
      .order("updated_at", { ascending: false }),
    oppIds.length > 0
      ? supabase
          .from("opportunities")
          .select(
            "id, code, company, role, stage, fit_score, conversion_score, salary_min_usd, salary_max_usd, target_comp_usd"
          )
          .eq("user_id", userId)
          .in("id", oppIds)
      : Promise.resolve({ data: [] }),
  ]);

  const messages = messagesRes.data ?? [];
  const messageIds = messages.map((m) => m.id);

  const attachmentsRes =
    messageIds.length > 0
      ? await supabase
          .from("email_attachments")
          .select("*")
          .eq("user_id", userId)
          .in("message_id", messageIds)
      : { data: [] };

  const attachmentsByMessage = new Map<string, InboxAttachmentView[]>();
  for (const att of attachmentsRes.data ?? []) {
    const list = attachmentsByMessage.get(att.message_id) ?? [];
    list.push({
      id: att.id,
      name: att.filename,
      size: formatBytes(Number(att.size_bytes ?? 0)),
      sizeBytes: Number(att.size_bytes ?? 0),
      mimeType: att.mime_type || "application/octet-stream",
      kind: (att.kind as InboxAttachmentView["kind"]) ?? "file",
      storageBucket: att.storage_bucket,
      storagePath: att.storage_path,
      gmailAttachmentId: att.gmail_attachment_id,
    });
    attachmentsByMessage.set(att.message_id, list);
  }

  const messagesByThread = new Map<string, InboxMessageView[]>();
  for (const m of messages) {
    const list = messagesByThread.get(m.thread_id) ?? [];
    list.push({
      id: m.id,
      gmailMessageId: m.gmail_message_id,
      rfcMessageId: m.rfc_message_id,
      senderName: m.sender_name,
      senderEmail: m.sender_email,
      senderRole: m.sender_role,
      to: Array.isArray(m.to_emails) ? m.to_emails : [],
      cc: Array.isArray(m.cc_emails) ? m.cc_emails : [],
      bcc: Array.isArray(m.bcc_emails) ? m.bcc_emails : [],
      direction: m.direction === "outbound" ? "outbound" : "inbound",
      sentAt: m.sent_at,
      body: m.body_text ?? "",
      isBounce: Boolean(m.is_bounce),
      attachments: attachmentsByMessage.get(m.id) ?? [],
    });
    messagesByThread.set(m.thread_id, list);
  }

  const scheduledByThread = new Map<
    string,
    { id: string; sendAt: string; bodyText: string; toEmails: string[]; ccEmails: string[]; bccEmails: string[] }
  >();
  const nextSendByEnrollment = new Map<string, string>();
  for (const s of scheduledRes.data ?? []) {
    if (s.thread_id && !scheduledByThread.has(s.thread_id)) {
      scheduledByThread.set(s.thread_id, {
        id: s.id,
        sendAt: s.send_at,
        bodyText: s.body_text,
        toEmails: Array.isArray(s.to_emails) ? s.to_emails : [],
        ccEmails: Array.isArray(s.cc_emails) ? s.cc_emails : [],
        bccEmails: Array.isArray(s.bcc_emails) ? s.bcc_emails : [],
      });
    }
    if (s.enrollment_id && !nextSendByEnrollment.has(s.enrollment_id)) {
      nextSendByEnrollment.set(s.enrollment_id, s.send_at);
    }
  }

  const enrollmentByThread = new Map<string, SequenceEnrollmentSummary>();
  for (const e of enrollmentsRes.data ?? []) {
    if (!e.thread_id || enrollmentByThread.has(e.thread_id)) continue;
    const seqMeta = (e.outreach_sequences as unknown as {
      name?: string;
      steps?: unknown[];
    } | null) ?? null;
    enrollmentByThread.set(e.thread_id, {
      id: e.id,
      status: e.status as SequenceEnrollmentStatus,
      currentStep: Number(e.current_step ?? 0),
      totalSteps: Array.isArray(seqMeta?.steps) ? seqMeta.steps.length : 3,
      nextSendAt: nextSendByEnrollment.get(e.id) ?? null,
      stoppedReason: e.stopped_reason ?? null,
      stoppedAt: e.stopped_at ?? null,
      sequenceName: seqMeta?.name ?? null,
    });
  }

  const oppById = new Map<
    string,
    {
      code: string;
      company: string;
      role: string;
      stage: KanbanStage;
      fitScore: number;
      conversionScore: number;
      compRange: string;
    }
  >();
  for (const o of oppsRes.data ?? []) {
    oppById.set(o.id, {
      code: o.code,
      company: o.company,
      role: o.role,
      stage: o.stage as KanbanStage,
      fitScore: Number(o.fit_score ?? 0),
      conversionScore: Number(o.conversion_score ?? 0),
      compRange: formatCompRangeUsd(
        o.salary_min_usd,
        o.salary_max_usd,
        o.target_comp_usd
      ),
    });
  }

  return threads.map((t) => {
    const opp = t.opportunity_id ? oppById.get(t.opportunity_id) : null;
    const sched = scheduledByThread.get(t.id) ?? null;
    const threadMessages = [...(messagesByThread.get(t.id) ?? [])];

    if (sched) {
      threadMessages.push({
        id: `sched-${sched.id}`,
        senderName: "You",
        senderEmail: "",
        to: sched.toEmails,
        cc: sched.ccEmails,
        bcc: sched.bccEmails,
        direction: "outbound",
        sentAt: sched.sendAt,
        body: sched.bodyText,
        isScheduled: true,
        scheduledEmailId: sched.id,
        attachments: [],
      });
    }

    const fallbackCompany =
      opp?.company ||
      (t.from_email?.includes("@")
        ? t.from_email
            .split("@")[1]
            ?.split(".")[0]
            ?.replace(/^./, (c: string) => c.toUpperCase())
        : "") ||
      "Direct";

    return {
      id: t.id,
      gmailThreadId: t.gmail_thread_id,
      gmailDraftId: t.gmail_draft_id,
      opportunityId: t.opportunity_id,
      opportunityCode: opp?.code ?? null,
      contactId: t.contact_id,
      company: fallbackCompany,
      role: opp?.role ?? "",
      stage: opp?.stage ?? null,
      fitScore: opp?.fitScore ?? null,
      conversionScore: opp?.conversionScore ?? null,
      compRange: opp?.compRange ?? null,
      subject: t.subject || "(no subject)",
      snippet: t.snippet || "",
      fromName: t.from_name || t.from_email || "Unknown",
      fromEmail: t.from_email || "",
      fromRole: t.from_role || "",
      toEmails: Array.isArray(t.to_emails) ? t.to_emails : [],
      cc: Array.isArray(t.cc_emails) ? t.cc_emails : [],
      bcc: Array.isArray(t.bcc_emails) ? t.bcc_emails : [],
      lastMessageAt: t.last_message_at,
      unread: Boolean(t.unread),
      starred: Boolean(t.starred),
      archived: Boolean(t.archived),
      trashed: Boolean(t.trashed),
      snoozedUntil: t.snoozed_until,
      scheduledFor: sched?.sendAt ?? null,
      scheduledEmailId: sched?.id ?? null,
      isDraft: Boolean(t.is_draft),
      draftBody: t.draft_body,
      labels: Array.isArray(t.labels) ? t.labels : [],
      needsReply: Boolean(t.needs_reply),
      followUpRemindAt: t.follow_up_remind_at,
      aiCategory: t.ai_category,
      detectedSignal: (t.detected_signal as DetectedEmailSignal | null) ?? null,
      suggestedDraft: t.suggested_draft ?? "",
      enrollment: enrollmentByThread.get(t.id) ?? null,
      messages: threadMessages,
    };
  });
}

export async function loadOutboundQueueForUser(
  supabase: SupabaseClient,
  userId: string,
  quickAttachments: QuickAttachmentOption[] = []
): Promise<OutboundQueueItem[]> {
  const { data: rawMessages } = await supabase
    .from("outreach_messages")
    .select("*")
    .eq("user_id", userId)
    .eq("channel", "gmail")
    .eq("status", "draft_ready")
    .order("created_at", { ascending: false })
    .limit(50);

  const items = rawMessages ?? [];
  if (items.length === 0) return [];

  const contactIds = Array.from(
    new Set(
      items
        .flatMap((m) => [m.target_contact_id, m.recipient_contact_id])
        .filter(Boolean) as string[]
    )
  );
  const oppIds = Array.from(
    new Set(items.map((m) => m.opportunity_id).filter(Boolean) as string[])
  );

  const [contactsRes, oppsRes, relsRes] = await Promise.all([
    contactIds.length > 0
      ? supabase
          .from("contacts")
          .select("*")
          .eq("user_id", userId)
          .in("id", contactIds)
      : Promise.resolve({ data: [] }),
    oppIds.length > 0
      ? supabase
          .from("opportunities")
          .select("*")
          .eq("user_id", userId)
          .in("id", oppIds)
      : Promise.resolve({ data: [] }),
    contactIds.length > 0
      ? supabase
          .from("contact_relationships")
          .select("bridge_contact_id, target_contact_id, relation_label")
          .eq("user_id", userId)
          .in("target_contact_id", contactIds)
      : Promise.resolve({ data: [] }),
  ]);

  const contactById = new Map((contactsRes.data ?? []).map((c) => [c.id, c]));
  const oppById = new Map((oppsRes.data ?? []).map((o) => [o.id, o]));

  const domains = Array.from(
    new Set(
      [
        ...(oppsRes.data ?? []).map((o) => o.company_domain),
        ...(contactsRes.data ?? []).map((c) => c.company_domain),
      ]
        .filter((d): d is string => Boolean(d && d.trim()))
        .map((d) => d.trim().toLowerCase())
    )
  );

  const companyProfilesRes =
    domains.length > 0
      ? await supabase
          .from("company_profiles")
          .select("company_domain, company_stage, summary, outreach_hooks, recent_signals")
          .in("company_domain", domains)
      : { data: [] };

  const companyProfileByDomain = new Map(
    (companyProfilesRes.data ?? []).map((cp) => [
      cp.company_domain.toLowerCase(),
      cp,
    ])
  );

  const relLabelByPair = new Map<string, string>();
  for (const r of relsRes.data ?? []) {
    relLabelByPair.set(`${r.bridge_contact_id}:${r.target_contact_id}`, r.relation_label);
  }

  const mapped: OutboundQueueItem[] = [];

  for (const m of items) {
    const targetContact = contactById.get(m.target_contact_id);
    if (!targetContact) continue;
    const recipientContact = contactById.get(m.recipient_contact_id) ?? targetContact;
    const opp = m.opportunity_id ? oppById.get(m.opportunity_id) : null;

    const domain = (
      opp?.company_domain ||
      targetContact.company_domain ||
      ""
    )
      .trim()
      .toLowerCase();
    const companyProfile = domain ? companyProfileByDomain.get(domain) : null;

    const rawHooks = Array.isArray(companyProfile?.outreach_hooks)
      ? companyProfile.outreach_hooks
      : Array.isArray(companyProfile?.recent_signals)
        ? companyProfile.recent_signals
        : [];
    const companyHooks = rawHooks
      .map((h) => (typeof h === "string" ? h : JSON.stringify(h)))
      .filter(Boolean)
      .slice(0, 4);

    const affinityReasons: AffinityReason[] = Array.isArray(
      targetContact.affinity_reasons
    )
      ? (targetContact.affinity_reasons as AffinityReason[])
      : [];
    const signals = Array.isArray(targetContact.signals)
      ? targetContact.signals.map((s: unknown) =>
          typeof s === "string" ? s : String(s)
        )
      : [];

    const followupDrafts: FollowupDraft[] = Array.isArray(m.followup_drafts)
      ? (m.followup_drafts as FollowupDraft[])
      : [];

    const recommendedAttachment =
      quickAttachments.find(
        (qa) =>
          (opp?.tailored_resume_id && qa.id === `resume-${opp.tailored_resume_id}`) ||
          (opp?.resume_variant_id && qa.id === `resume-${opp.resume_variant_id}`)
      ) ??
      quickAttachments[0] ??
      null;

    const isBridged = recipientContact.id !== targetContact.id;

    mapped.push({
      id: m.id,
      enrollmentId: m.enrollment_id,
      opportunityId: m.opportunity_id,
      targetContactId: m.target_contact_id,
      recipientContactId: m.recipient_contact_id,
      mode: m.mode as OutboundQueueItem["mode"],
      status: m.status as OutboundQueueItem["status"],
      originalAiSubject: m.original_ai_subject ?? "",
      originalAiBody: m.original_ai_body ?? "",
      finalSubject: m.final_subject ?? null,
      finalBody: m.final_body ?? null,
      companionLinkedinDm: m.companion_linkedin_dm ?? null,
      linkedinDmCopiedAt: m.linkedin_dm_copied_at ?? null,
      linkedinDmSentAt: m.linkedin_dm_sent_at ?? null,
      followupDrafts,
      createdAt: m.created_at,
      opportunity: opp
        ? {
            id: opp.id,
            code: opp.code,
            company: opp.company,
            companyDomain: opp.company_domain ?? "",
            role: opp.role,
            stage: opp.stage as KanbanStage,
            location: opp.location ?? "",
            jobUrl: opp.job_url ?? "",
            fitScore: Number(opp.fit_score ?? 0),
            conversionScore: Number(opp.conversion_score ?? 0),
            priorityScore: Number(opp.priority_score ?? 0),
            compRange: formatCompRangeUsd(
              opp.salary_min_usd,
              opp.salary_max_usd,
              opp.target_comp_usd
            ),
            remoteVerification:
              (opp.remote_verification as RemoteVerificationStatus) ?? "unclear",
            employmentType:
              (opp.employment_type as EmploymentTypeKind) ?? "w2_full_time",
            healthcareStatus:
              (opp.healthcare_status as HealthcareCoverageStatus) ?? "unlisted",
            employerKind: (opp.employer_kind as EmployerKind) ?? "direct_hire",
            bestConnectionTier:
              (opp.best_connection_tier as ConnectionTier) ?? "cold",
            connectionSummary: opp.connection_summary ?? null,
            strengths: Array.isArray(opp.strengths) ? opp.strengths : [],
            recommendedAttachment,
          }
        : null,
      contact: {
        id: targetContact.id,
        name: targetContact.name,
        initials: targetContact.initials || makeInitials(targetContact.name),
        title: targetContact.title ?? "",
        company: targetContact.company ?? opp?.company ?? "",
        persona: targetContact.persona ?? null,
        email: recipientContact.email ?? targetContact.email ?? null,
        emailVerificationStatus:
          ((recipientContact.email_verification_status ??
            targetContact.email_verification_status) as EmailVerificationStatus) ??
          "unverified",
        hunterConfidence:
          recipientContact.hunter_confidence ?? targetContact.hunter_confidence ?? null,
        linkedinUrl: targetContact.linkedin_url ?? null,
        connectionTier:
          (targetContact.connection_tier as ConnectionTier) ?? "cold",
        affinityScore: Number(targetContact.affinity_score ?? 0),
        affinityReasons,
        sharedContext: targetContact.shared_context ?? "",
        signals,
      },
      bridgeContact: isBridged
        ? {
            id: recipientContact.id,
            name: recipientContact.name,
            title: recipientContact.title ?? "",
            company: recipientContact.company ?? "",
            email: recipientContact.email ?? null,
            relationLabel:
              relLabelByPair.get(`${recipientContact.id}:${targetContact.id}`) ??
              null,
          }
        : null,
      companyHooks,
      companySummary: companyProfile?.summary ?? null,
      companyStage: companyProfile?.company_stage ?? null,
    });
  }

  // Sort by highest opportunity priority_score DESC, then newest
  return mapped.sort((a, b) => {
    const scoreDiff =
      (b.opportunity?.priorityScore ?? 0) - (a.opportunity?.priorityScore ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export async function loadQuickAttachmentsForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<QuickAttachmentOption[]> {
  const [resumesRes, coverLettersRes] = await Promise.all([
    supabase
      .from("resume_variants")
      .select("id, name, latest_export_pdf_path, source_storage_path, source_file_name, is_default")
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(10),
    supabase
      .from("cover_letters")
      .select("id, title, company, latest_export_pdf_path")
      .eq("user_id", userId)
      .not("latest_export_pdf_path", "is", null)
      .order("updated_at", { ascending: false })
      .limit(6),
  ]);

  const results: QuickAttachmentOption[] = [];

  for (const r of resumesRes.data ?? []) {
    if (r.latest_export_pdf_path) {
      results.push({
        id: `resume-${r.id}`,
        name: `${r.name.replace(/[^\w.-]+/g, "_")}.pdf`,
        size: "Resume PDF",
        sizeBytes: 0,
        mimeType: "application/pdf",
        kind: "pdf",
        storageBucket: "exports",
        storagePath: r.latest_export_pdf_path,
        sourceLabel: r.is_default ? "Default Resume" : "Resume",
      });
    } else if (r.source_storage_path) {
      results.push({
        id: `resume-${r.id}`,
        name: r.source_file_name || `${r.name.replace(/[^\w.-]+/g, "_")}.pdf`,
        size: "Uploaded Resume",
        sizeBytes: 0,
        mimeType: "application/pdf",
        kind: "pdf",
        storageBucket: "resume-uploads",
        storagePath: r.source_storage_path,
        sourceLabel: r.is_default ? "Default Resume" : "Resume",
      });
    }
  }

  for (const cl of coverLettersRes.data ?? []) {
    if (!cl.latest_export_pdf_path) continue;
    results.push({
      id: `cover-letter-${cl.id}`,
      name: `${(cl.company || cl.title).replace(/[^\w.-]+/g, "_")}_Cover_Letter.pdf`,
      size: "Cover Letter PDF",
      sizeBytes: 0,
      mimeType: "application/pdf",
      kind: "pdf",
      storageBucket: "exports",
      storagePath: cl.latest_export_pdf_path,
      sourceLabel: "Cover Letter",
    });
  }

  return results;
}

/**
 * Full server-side loader for `/inbox` page (call inside `<Suspense>` after `await connection()`).
 */
export async function loadInboxWorkspaceData(): Promise<InboxWorkspaceInitialData> {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      persistenceMode: "unconfigured",
      setupReason:
        "Supabase environment variables are not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.",
      authenticated: false,
      userEmail: "",
      userName: "",
      timezone: "America/Chicago",
      gmail: {
        status: "disconnected",
        externalEmail: null,
        permissionScope: "full-send",
        dailySendLimit: 20,
        sentToday: 0,
        lastSyncedAt: null,
        lastError: null,
        composioConfigured: isComposioConfigured(),
        supabaseConfigured: false,
      },
      threads: [],
      outboundQueue: [],
      labels: DEFAULT_INBOX_LABELS,
      opportunities: [],
      quickAttachments: [],
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      persistenceMode: "supabase",
      setupReason: null,
      authenticated: false,
      userEmail: "",
      userName: "",
      timezone: "America/Chicago",
      gmail: {
        status: "disconnected",
        externalEmail: null,
        permissionScope: "full-send",
        dailySendLimit: 20,
        sentToday: 0,
        lastSyncedAt: null,
        lastError: null,
        composioConfigured: isComposioConfigured(),
        supabaseConfigured: true,
      },
      threads: [],
      outboundQueue: [],
      labels: DEFAULT_INBOX_LABELS,
      opportunities: [],
      quickAttachments: [],
    };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, reply_to_email, timezone")
    .eq("id", user.id)
    .maybeSingle();

  const timezone = profile?.timezone ?? "America/Chicago";
  const quickAttachments = await loadQuickAttachmentsForUser(supabase, user.id);

  const [gmail, threads, outboundQueue, labelsRes, oppsRes] = await Promise.all([
    loadGmailHealthForUser(supabase, user.id, timezone),
    loadHydratedThreadsForUser(supabase, user.id, 120),
    loadOutboundQueueForUser(supabase, user.id, quickAttachments),
    supabase
      .from("email_labels")
      .select("name")
      .eq("user_id", user.id)
      .order("name", { ascending: true }),
    supabase
      .from("opportunities")
      .select(
        "id, code, company, role, stage, fit_score, conversion_score, salary_min_usd, salary_max_usd, target_comp_usd, primary_contact_id"
      )
      .eq("user_id", user.id)
      .order("last_activity_at", { ascending: false })
      .limit(60),
  ]);

  const userLabels = (labelsRes.data ?? []).map((l) => l.name);
  const mergedLabels = Array.from(
    new Set([...DEFAULT_INBOX_LABELS, ...userLabels])
  );

  // Hydrate primary contact emails for Compose / Link Role dropdown
  const primaryContactIds = Array.from(
    new Set(
      (oppsRes.data ?? [])
        .map((o) => o.primary_contact_id)
        .filter(Boolean) as string[]
    )
  );
  const primaryEmails = new Map<string, string>();
  if (primaryContactIds.length > 0) {
    const { data: cRows } = await supabase
      .from("contacts")
      .select("id, email")
      .eq("user_id", user.id)
      .in("id", primaryContactIds);
    for (const c of cRows ?? []) {
      if (c.email) primaryEmails.set(c.id, c.email);
    }
  }

  const opportunities: OpportunitySummaryOption[] = (oppsRes.data ?? []).map(
    (o) => ({
      id: o.id,
      code: o.code,
      company: o.company,
      role: o.role,
      stage: o.stage as KanbanStage,
      fitScore: Number(o.fit_score ?? 0),
      conversionScore: Number(o.conversion_score ?? 0),
      compRange: formatCompRangeUsd(
        o.salary_min_usd,
        o.salary_max_usd,
        o.target_comp_usd
      ),
      primaryEmail: o.primary_contact_id
        ? primaryEmails.get(o.primary_contact_id) ?? null
        : null,
    })
  );

  return {
    persistenceMode: "supabase",
    setupReason: null,
    authenticated: true,
    userEmail: gmail.externalEmail || profile?.reply_to_email || user.email || "",
    userName: profile?.full_name || "",
    timezone,
    gmail,
    threads,
    outboundQueue,
    labels: mergedLabels,
    opportunities,
    quickAttachments,
  };
}
