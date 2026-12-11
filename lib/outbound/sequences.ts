import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import {
  buildRawMimeMessage,
  isValidEmailAddress,
  type MimeAttachmentInput,
} from "@/lib/gmail/mime";
import { GmailAuthExpiredError } from "@/lib/gmail/provider";
import {
  computeStaggeredBusinessHourSlot,
  getLocalMidnightUtc,
  isWithinBusinessHours,
} from "@/lib/gmail/time";
import type { EmailVerificationStatus, FollowupDraft } from "@/lib/gmail/types";

export interface DailyCapCheckResult {
  allowed: boolean;
  sentToday: number;
  dailySendLimit: number;
  remaining: number;
}

export interface SequenceStepDefinition {
  stepIndex: number;
  delayDays: number;
  kind: "initial" | "in_thread_bump" | "close_loop" | "follow_up";
}

export const DEFAULT_SEQUENCE_STEPS: SequenceStepDefinition[] = [
  { stepIndex: 0, delayDays: 0, kind: "initial" },
  { stepIndex: 1, delayDays: 3, kind: "in_thread_bump" },
  { stepIndex: 2, delayDays: 7, kind: "close_loop" },
];

export class HunterBlockedEmailError extends Error {
  public readonly blockedEmails: Array<{
    email: string;
    status: EmailVerificationStatus;
  }>;

  constructor(
    blockedEmails: Array<{ email: string; status: EmailVerificationStatus }>
  ) {
    const desc = blockedEmails
      .map((b) => `${b.email} (${b.status})`)
      .join(", ");
    super(
      `Send blocked to protect Gmail deliverability: Hunter.io marked ${desc} as undeliverable.`
    );
    this.name = "HunterBlockedEmailError";
    this.blockedEmails = blockedEmails;
  }
}

export class DailySendCapError extends Error {
  public readonly sentToday: number;
  public readonly dailySendLimit: number;

  constructor(sentToday: number, dailySendLimit: number) {
    super(
      `Daily Gmail send limit reached (${sentToday}/${dailySendLimit}). Queue this email for tomorrow's business-hour window or adjust your cap in Settings.`
    );
    this.name = "DailySendCapError";
    this.sentToday = sentToday;
    this.dailySendLimit = dailySendLimit;
  }
}

/**
 * Checks if any recipient email matches a contact with Hunter status `invalid` or `bounced`.
 * Throws `HunterBlockedEmailError` if blocked.
 */
export async function assertRecipientsNotHunterBlocked(
  supabase: SupabaseClient,
  userId: string,
  recipientEmails: string[]
): Promise<void> {
  const normalized = Array.from(
    new Set(
      recipientEmails
        .map((e) => e.trim().toLowerCase())
        .filter(isValidEmailAddress)
    )
  );
  if (normalized.length === 0) return;

  const { data: contacts } = await supabase
    .from("contacts")
    .select("email, email_verification_status")
    .eq("user_id", userId)
    .in("email_verification_status", ["invalid", "bounced"]);

  if (!contacts || contacts.length === 0) return;

  const blockedMap = new Map<string, EmailVerificationStatus>();
  for (const c of contacts) {
    if (c.email) {
      blockedMap.set(
        String(c.email).trim().toLowerCase(),
        c.email_verification_status as EmailVerificationStatus
      );
    }
  }

  const blocked: Array<{ email: string; status: EmailVerificationStatus }> = [];
  for (const email of normalized) {
    const status = blockedMap.get(email);
    if (status === "invalid" || status === "bounced") {
      blocked.push({ email, status });
    }
  }

  if (blocked.length > 0) {
    throw new HunterBlockedEmailError(blocked);
  }
}

/**
 * Counts outbound messages sent since local midnight in the user's timezone
 * and compares against `connected_integrations.daily_send_limit` (default 20).
 */
export async function checkDailySendCap(
  supabase: SupabaseClient,
  userId: string,
  timezone?: string | null
): Promise<DailyCapCheckResult> {
  const [integrationRes, profileRes] = await Promise.all([
    supabase
      .from("connected_integrations")
      .select("daily_send_limit")
      .eq("user_id", userId)
      .eq("provider", "gmail")
      .maybeSingle(),
    timezone
      ? Promise.resolve({ data: { timezone } })
      : supabase
          .from("profiles")
          .select("timezone")
          .eq("id", userId)
          .maybeSingle(),
  ]);

  const tz = profileRes.data?.timezone ?? timezone ?? "America/Chicago";
  const dailySendLimit = Math.max(
    1,
    Number(integrationRes.data?.daily_send_limit ?? 20)
  );
  const midnightUtc = getLocalMidnightUtc(tz).toISOString();

  const { count } = await supabase
    .from("email_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("direction", "outbound")
    .gte("sent_at", midnightUtc);

  const sentToday = count ?? 0;
  const remaining = Math.max(0, dailySendLimit - sentToday);

  return {
    allowed: sentToday < dailySendLimit,
    sentToday,
    dailySendLimit,
    remaining,
  };
}

/**
 * Ensures the user has a default multi-touch sequence template and returns its ID + steps.
 */
export async function ensureDefaultSequence(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  id: string;
  name: string;
  steps: SequenceStepDefinition[];
  stopOnReply: boolean;
}> {
  const { data: existing } = await supabase
    .from("outreach_sequences")
    .select("id, name, steps, stop_on_reply")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    const parsedSteps = Array.isArray(existing.steps)
      ? (existing.steps as SequenceStepDefinition[])
      : DEFAULT_SEQUENCE_STEPS;
    return {
      id: existing.id,
      name: existing.name,
      steps: parsedSteps.length > 0 ? parsedSteps : DEFAULT_SEQUENCE_STEPS,
      stopOnReply: existing.stop_on_reply ?? true,
    };
  }

  const { data: created, error } = await supabase
    .from("outreach_sequences")
    .insert({
      user_id: userId,
      name: "3-Touch Warm Outbound",
      description:
        "Day 0 personalized hook + resume, Day 3 in-thread bump, Day 7 polite close-the-loop.",
      steps: DEFAULT_SEQUENCE_STEPS,
      stop_on_reply: true,
      is_default: true,
    })
    .select("id, name, steps, stop_on_reply")
    .single();

  if (error || !created) {
    throw new Error(`Failed to initialize default outreach sequence: ${error?.message ?? "unknown"}`);
  }

  return {
    id: created.id,
    name: created.name,
    steps: DEFAULT_SEQUENCE_STEPS,
    stopOnReply: created.stop_on_reply ?? true,
  };
}

/**
 * Fetches upcoming pending `scheduled_emails` timestamps for a user so new touches
 * are staggered 5–15 minutes apart without collisions.
 */
export async function getExistingPendingSlots(
  supabase: SupabaseClient,
  userId: string
): Promise<Date[]> {
  const { data } = await supabase
    .from("scheduled_emails")
    .select("send_at")
    .eq("user_id", userId)
    .eq("status", "pending")
    .gte("send_at", new Date().toISOString())
    .order("send_at", { ascending: true })
    .limit(100);

  return (data ?? [])
    .map((r) => new Date(r.send_at))
    .filter((d) => !Number.isNaN(d.getTime()));
}

/**
 * Schedules Touch 2 & Touch 3 follow-up emails into `scheduled_emails` for an active enrollment
 * using randomized business-hour slots (8:30 AM – 4:30 PM user timezone) with 5–15 min jitter.
 */
export async function scheduleFollowupTouches(params: {
  supabase: SupabaseClient;
  userId: string;
  enrollmentId: string;
  outreachMessageId?: string | null;
  threadId?: string | null;
  toEmail: string;
  baseSubject: string;
  followups: FollowupDraft[];
  timezone: string;
  baseDate?: Date;
}): Promise<number> {
  if (params.followups.length === 0) return 0;

  const existingSlots = await getExistingPendingSlots(params.supabase, params.userId);
  const replySubject = params.baseSubject.toLowerCase().startsWith("re:")
    ? params.baseSubject
    : `Re: ${params.baseSubject}`;

  let scheduledCount = 0;
  for (const touch of params.followups) {
    const cleanBody = touch.body.trim();
    if (!cleanBody) continue;

    const slot = computeStaggeredBusinessHourSlot({
      timezone: params.timezone,
      baseDate: params.baseDate ?? new Date(),
      delayDays: Math.max(1, touch.delayDays),
      existingSlots,
    });
    existingSlots.push(slot);

    const { error } = await params.supabase.from("scheduled_emails").insert({
      user_id: params.userId,
      thread_id: params.threadId ?? null,
      enrollment_id: params.enrollmentId,
      outreach_message_id: params.outreachMessageId ?? null,
      step_index: touch.stepIndex,
      reply_mode: "reply",
      to_emails: [params.toEmail],
      cc_emails: [],
      bcc_emails: [],
      subject: touch.subject?.trim() || replySubject,
      body_text: cleanBody,
      attachment_storage_paths: [],
      send_at: slot.toISOString(),
      status: "pending",
    });

    if (!error) {
      scheduledCount += 1;
    }
  }

  return scheduledCount;
}

/**
 * Auto-stops an active sequence enrollment upon detecting an inbound reply.
 * Immediately cancels all remaining `pending` `scheduled_emails`.
 */
export async function stopEnrollmentOnReply(params: {
  supabase: SupabaseClient;
  userId: string;
  enrollmentId: string;
  reason: string;
  threadId?: string | null;
  opportunityId?: string | null;
  contactId?: string | null;
}): Promise<void> {
  const nowIso = new Date().toISOString();

  await Promise.all([
    params.supabase
      .from("sequence_enrollments")
      .update({
        status: "replied",
        stopped_reason: params.reason,
        stopped_at: nowIso,
        ...(params.threadId ? { thread_id: params.threadId } : {}),
      })
      .eq("id", params.enrollmentId)
      .eq("user_id", params.userId),
    params.supabase
      .from("scheduled_emails")
      .update({
        status: "canceled",
        last_error: `Auto-stopped: ${params.reason}`,
      })
      .eq("enrollment_id", params.enrollmentId)
      .eq("user_id", params.userId)
      .eq("status", "pending"),
    params.supabase
      .from("outreach_messages")
      .update({
        status: "replied",
        replied_at: nowIso,
      })
      .eq("enrollment_id", params.enrollmentId)
      .eq("user_id", params.userId)
      .in("status", ["queued", "sent"]),
  ]);

  if (params.contactId) {
    await params.supabase
      .from("contacts")
      .update({
        outreach_status: "Replied",
        last_touchpoint_label: "Replied via Gmail",
        last_touchpoint_at: nowIso,
      })
      .eq("id", params.contactId)
      .eq("user_id", params.userId);
  }

  if (params.opportunityId) {
    await params.supabase
      .from("opportunities")
      .update({
        responded: true,
        gmail_synced: true,
        last_activity_at: nowIso,
      })
      .eq("id", params.opportunityId)
      .eq("user_id", params.userId);

    await params.supabase.from("opportunity_activities").insert({
      user_id: params.userId,
      opportunity_id: params.opportunityId,
      kind: "sequence",
      actor: "BagChase Autopilot",
      message:
        "Inbound reply detected — sequence auto-stopped and remaining follow-up touches canceled.",
      metadata: { enrollmentId: params.enrollmentId, reason: params.reason },
    });
  }

  await params.supabase.from("activity_events").insert({
    user_id: params.userId,
    event_type: "reply_received",
    opportunity_id: params.opportunityId ?? null,
    metadata: { enrollmentId: params.enrollmentId, threadId: params.threadId ?? null },
  });
}

/**
 * Stops an active sequence enrollment when a DSN / mailer-daemon bounce is detected.
 * Marks the contact `email_verification_status = 'bounced'` and cancels remaining touches.
 */
export async function stopEnrollmentOnBounce(params: {
  supabase: SupabaseClient;
  userId: string;
  enrollmentId: string;
  contactId?: string | null;
  opportunityId?: string | null;
  bounceReason: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();

  await Promise.all([
    params.supabase
      .from("sequence_enrollments")
      .update({
        status: "bounced",
        stopped_reason: params.bounceReason,
        stopped_at: nowIso,
      })
      .eq("id", params.enrollmentId)
      .eq("user_id", params.userId),
    params.supabase
      .from("scheduled_emails")
      .update({
        status: "canceled",
        last_error: `Bounce detected: ${params.bounceReason}`,
      })
      .eq("enrollment_id", params.enrollmentId)
      .eq("user_id", params.userId)
      .eq("status", "pending"),
    params.supabase
      .from("outreach_messages")
      .update({ status: "bounced" })
      .eq("enrollment_id", params.enrollmentId)
      .eq("user_id", params.userId)
      .in("status", ["queued", "sent"]),
  ]);

  if (params.contactId) {
    await params.supabase
      .from("contacts")
      .update({
        email_verification_status: "bounced",
        outreach_status: "Bounced",
        last_touchpoint_label: "Email bounced",
        last_touchpoint_at: nowIso,
      })
      .eq("id", params.contactId)
      .eq("user_id", params.userId);
  }

  if (params.opportunityId) {
    await params.supabase.from("opportunity_activities").insert({
      user_id: params.userId,
      opportunity_id: params.opportunityId,
      kind: "sequence",
      actor: "BagChase Autopilot",
      message:
        "Email bounce detected — sequence stopped, remaining touches canceled, and contact flagged as Bounced.",
      metadata: { enrollmentId: params.enrollmentId, reason: params.bounceReason },
    });
  }
}

export interface StoredAttachmentRef {
  bucket: string;
  path: string;
  filename: string;
  mimeType?: string;
}

export const ALLOWED_STORAGE_ATTACHMENT_BUCKETS = [
  "resume-uploads",
  "document-uploads",
  "exports",
] as const;

const ALLOWED_STORAGE_ATTACHMENT_BUCKET_SET = new Set<string>(
  ALLOWED_STORAGE_ATTACHMENT_BUCKETS
);

/**
 * Validates that a Supabase Storage attachment reference is strictly scoped to `expectedUserId`:
 *  (a) `bucket` is allowlisted to `["resume-uploads", "document-uploads", "exports"]`
 *  (b) `path` rejects null bytes (`\0`), backslashes (`\`), `..`, percent-encoded
 *      `%2e`, `%2f`, `%5c`, `%00` (case-insensitive), or leading `/`
 *  (c) normalized path segments start strictly with `expectedUserId` and include a file segment.
 */
export function validateUserStorageAttachmentRef(
  ref: { bucket?: string | null; path?: string | null },
  expectedUserId: string
): boolean {
  const userId = typeof expectedUserId === "string" ? expectedUserId.trim() : "";
  if (!userId || userId.includes("/") || userId.includes("\\") || userId.includes("..")) {
    return false;
  }

  const bucket = typeof ref?.bucket === "string" ? ref.bucket.trim() : "";
  const rawPath = typeof ref?.path === "string" ? ref.path : "";

  if (!ALLOWED_STORAGE_ATTACHMENT_BUCKET_SET.has(bucket)) {
    return false;
  }

  if (!rawPath || rawPath.startsWith("/")) {
    return false;
  }

  if (
    rawPath.includes("\0") ||
    rawPath.includes("\\") ||
    rawPath.includes("..") ||
    /%(?:25)*(?:2e|2f|5c|00)/i.test(rawPath)
  ) {
    return false;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    return false;
  }

  if (
    decodedPath.startsWith("/") ||
    decodedPath.includes("\0") ||
    decodedPath.includes("\\") ||
    decodedPath.includes("..")
  ) {
    return false;
  }

  const rawSegments = rawPath.split("/");
  if (rawSegments.length < 2) return false;
  for (const seg of rawSegments) {
    if (!seg || seg === "." || seg === "..") {
      return false;
    }
  }

  const decodedSegments = decodedPath.split("/");
  if (decodedSegments.length < 2) return false;
  for (const seg of decodedSegments) {
    if (!seg || seg === "." || seg === "..") {
      return false;
    }
  }

  return rawSegments[0] === userId && decodedSegments[0] === userId;
}

/**
 * Downloads outbound attachment bytes from private Supabase Storage buckets
 * so they can be MIME-encoded into the Gmail send payload.
 * Strictly enforces `validateUserStorageAttachmentRef(ref, expectedUserId)` for every ref.
 */
export async function loadAttachmentsFromStorage(
  supabase: SupabaseClient,
  refs: StoredAttachmentRef[],
  expectedUserId: string
): Promise<MimeAttachmentInput[]> {
  const loaded: MimeAttachmentInput[] = [];
  for (const ref of refs) {
    if (!validateUserStorageAttachmentRef(ref, expectedUserId)) continue;
    const { data, error } = await supabase.storage
      .from(ref.bucket)
      .download(ref.path);
    if (error || !data) continue;
    const arrBuf = await data.arrayBuffer();
    loaded.push({
      filename: ref.filename || ref.path.split("/").pop() || "attachment.pdf",
      mimeType: ref.mimeType || data.type || "application/octet-stream",
      content: Buffer.from(arrBuf),
    });
  }
  return loaded;
}

export interface ScheduledEmailRow {
  id: string;
  user_id: string;
  thread_id: string | null;
  enrollment_id: string | null;
  outreach_message_id: string | null;
  step_index: number | null;
  reply_mode: "new" | "reply" | "reply-all" | "forward";
  to_emails: string[];
  cc_emails: string[];
  bcc_emails: string[];
  subject: string;
  body_text: string;
  attachment_storage_paths: StoredAttachmentRef[] | unknown;
  send_at: string;
  follow_up_remind_at: string | null;
  status: string;
  attempts: number;
}

/**
 * Dispatches a single claimed `scheduled_emails` row via Composio Gmail.
 * Enforces:
 * - Gmail connected + `full-send` scope
 * - Business-hour window for automated sequence touches
 * - Daily send cap
 * - Enrollment still `active` (guards reply auto-stop race)
 * - Hunter `invalid`/`bounced` hard send block
 */
export async function dispatchClaimedScheduledEmail(
  admin: SupabaseClient,
  row: ScheduledEmailRow
): Promise<"sent" | "deferred" | "canceled" | "failed"> {
  const now = new Date();
  const userId = row.user_id;

  try {
    // 1. Verify Gmail connection & user timezone
    const [{ data: integration }, { data: profile }] = await Promise.all([
      admin
        .from("connected_integrations")
        .select("status, external_account_id, external_email, permission_scope, daily_send_limit")
        .eq("user_id", userId)
        .eq("provider", "gmail")
        .maybeSingle(),
      admin
        .from("profiles")
        .select("full_name, reply_to_email, timezone")
        .eq("id", userId)
        .maybeSingle(),
    ]);

    const timezone = profile?.timezone ?? "America/Chicago";

    if (
      !integration ||
      integration.status !== "connected" ||
      !integration.external_account_id ||
      integration.permission_scope !== "full-send"
    ) {
      // Defer 30 min so user can reconnect without losing scheduled emails
      const deferUntil = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
      await admin
        .from("scheduled_emails")
        .update({
          status: "pending",
          send_at: deferUntil,
          last_error: "Gmail disconnected or lacks full-send permission; deferred.",
        })
        .eq("id", row.id)
        .eq("user_id", userId);
      return "deferred";
    }

    // 2. Re-verify sequence enrollment status (guards against race with reply/bounce auto-stop)
    let enrollmentOpportunityId: string | null = null;
    let enrollmentContactId: string | null = null;
    let enrollmentThreadId: string | null = row.thread_id;

    if (row.enrollment_id) {
      const { data: enrollment } = await admin
        .from("sequence_enrollments")
        .select("id, status, opportunity_id, contact_id, thread_id")
        .eq("id", row.enrollment_id)
        .eq("user_id", userId)
        .maybeSingle();

      if (!enrollment || enrollment.status !== "active") {
        await admin
          .from("scheduled_emails")
          .update({
            status: "canceled",
            last_error: `Enrollment is no longer active (${enrollment?.status ?? "missing"}).`,
          })
          .eq("id", row.id)
          .eq("user_id", userId);
        return "canceled";
      }

      enrollmentOpportunityId = enrollment.opportunity_id;
      enrollmentContactId = enrollment.contact_id;
      if (!enrollmentThreadId && enrollment.thread_id) {
        enrollmentThreadId = enrollment.thread_id;
      }

      // Automated sequence follow-ups respect Mon-Fri 8:30 AM - 4:30 PM local business hours
      if (!isWithinBusinessHours(now, timezone)) {
        const nextSlot = computeStaggeredBusinessHourSlot({
          timezone,
          baseDate: now,
          delayDays: 0,
        });
        await admin
          .from("scheduled_emails")
          .update({
            status: "pending",
            send_at: nextSlot.toISOString(),
            attempts: Math.max(0, row.attempts - 1),
          })
          .eq("id", row.id)
          .eq("user_id", userId);
        return "deferred";
      }
    }

    // 3. Enforce Hunter `invalid` / `bounced` hard block
    try {
      await assertRecipientsNotHunterBlocked(admin, userId, [
        ...row.to_emails,
        ...(row.cc_emails ?? []),
        ...(row.bcc_emails ?? []),
      ]);
    } catch (err) {
      if (err instanceof HunterBlockedEmailError) {
        await admin
          .from("scheduled_emails")
          .update({ status: "canceled", last_error: err.message })
          .eq("id", row.id)
          .eq("user_id", userId);
        return "canceled";
      }
      throw err;
    }

    // 4. Enforce Daily Send Cap
    const cap = await checkDailySendCap(admin, userId, timezone);
    if (!cap.allowed) {
      const tomorrowSlot = computeStaggeredBusinessHourSlot({
        timezone,
        baseDate: now,
        delayDays: 1,
      });
      await admin
        .from("scheduled_emails")
        .update({
          status: "pending",
          send_at: tomorrowSlot.toISOString(),
          attempts: Math.max(0, row.attempts - 1),
          last_error: `Daily send cap (${cap.dailySendLimit}/day) reached; rescheduled to next business day.`,
        })
        .eq("id", row.id)
        .eq("user_id", userId);
      return "deferred";
    }

    // 5. Resolve Gmail threadId + In-Reply-To / References headers for in-thread touches
    let gmailThreadId: string | null = null;
    let inReplyTo: string | null = null;
    let references: string | null = null;

    if (enrollmentThreadId) {
      const { data: thread } = await admin
        .from("email_threads")
        .select("id, gmail_thread_id")
        .eq("id", enrollmentThreadId)
        .eq("user_id", userId)
        .maybeSingle();

      if (!thread) {
        // Thread does not exist or is not owned by userId — null out so a new owned thread is created
        enrollmentThreadId = null;
      } else {
        gmailThreadId = thread.gmail_thread_id ?? null;

        const { data: lastMsg } = await admin
          .from("email_messages")
          .select("rfc_message_id, references_header")
          .eq("thread_id", enrollmentThreadId)
          .eq("user_id", userId)
          .order("sent_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (lastMsg?.rfc_message_id) {
          inReplyTo = lastMsg.rfc_message_id;
          references = lastMsg.references_header
            ? `${lastMsg.references_header} ${lastMsg.rfc_message_id}`
            : lastMsg.rfc_message_id;
        }
      }
    }

    const attachmentRefs = Array.isArray(row.attachment_storage_paths)
      ? (row.attachment_storage_paths as StoredAttachmentRef[])
      : [];
    const attachments = await loadAttachmentsFromStorage(
      admin,
      attachmentRefs,
      row.user_id
    );

    const senderEmail =
      integration.external_email || profile?.reply_to_email || "";
    const senderName = profile?.full_name?.trim() || "You";
    const fromHeader = senderEmail
      ? profile?.full_name?.trim()
        ? `"${profile.full_name.trim().replace(/"/g, "")}" <${senderEmail}>`
        : senderEmail
      : undefined;

    const mime = buildRawMimeMessage({
      from: fromHeader,
      to: row.to_emails,
      cc: row.cc_emails,
      bcc: row.bcc_emails,
      subject: row.subject,
      bodyText: row.body_text,
      inReplyTo,
      references,
      attachments,
    });

    const provider = getGmailProvider();
    const sent = await provider.sendMessage({
      account: {
        userId,
        connectedAccountId: integration.external_account_id,
      },
      rawBase64Url: mime.rawBase64Url,
      threadId: gmailThreadId,
    });

    const sentAtIso = new Date().toISOString();

    // 6. Upsert email_threads + insert email_messages
    let threadId = enrollmentThreadId;
    if (!threadId) {
      const primaryTo = row.to_emails[0] ?? "";
      const { data: upsertedThread } = await admin
        .from("email_threads")
        .upsert(
          {
            user_id: userId,
            gmail_thread_id: sent.gmailThreadId,
            opportunity_id: enrollmentOpportunityId,
            contact_id: enrollmentContactId,
            subject: row.subject,
            snippet: row.body_text.replace(/\s+/g, " ").slice(0, 140),
            from_name: primaryTo.split("@")[0] || primaryTo,
            from_email: primaryTo,
            to_emails: row.to_emails,
            cc_emails: row.cc_emails ?? [],
            bcc_emails: row.bcc_emails ?? [],
            unread: false,
            needs_reply: false,
            follow_up_remind_at: row.follow_up_remind_at,
            last_message_at: sentAtIso,
          },
          { onConflict: "user_id,gmail_thread_id" }
        )
        .select("id")
        .single();
      threadId = upsertedThread?.id ?? null;
    } else {
      await admin
        .from("email_threads")
        .update({
          gmail_thread_id: gmailThreadId ?? sent.gmailThreadId,
          snippet: row.body_text.replace(/\s+/g, " ").slice(0, 140),
          unread: false,
          needs_reply: false,
          follow_up_remind_at: row.follow_up_remind_at,
          last_message_at: sentAtIso,
        })
        .eq("id", threadId)
        .eq("user_id", userId);
    }

    if (threadId) {
      await admin.from("email_messages").upsert(
        {
          user_id: userId,
          thread_id: threadId,
          gmail_message_id: sent.gmailMessageId,
          rfc_message_id: mime.rfcMessageId,
          in_reply_to: inReplyTo,
          references_header: references,
          direction: "outbound",
          sender_name: senderName,
          sender_email: senderEmail || "me",
          to_emails: row.to_emails,
          cc_emails: row.cc_emails ?? [],
          bcc_emails: row.bcc_emails ?? [],
          body_text: row.body_text,
          sent_at: sentAtIso,
        },
        { onConflict: "user_id,gmail_message_id" }
      );
    }

    // 7. Mark scheduled_emails sent + update outreach_messages & enrollment
    await admin
      .from("scheduled_emails")
      .update({
        status: "sent",
        sent_at: sentAtIso,
        thread_id: threadId,
        last_error: null,
      })
      .eq("id", row.id)
      .eq("user_id", userId);

    if (row.outreach_message_id && (row.step_index ?? 0) === 0) {
      await admin
        .from("outreach_messages")
        .update({
          status: "sent",
          sent_at: sentAtIso,
          email_thread_id: threadId,
        })
        .eq("id", row.outreach_message_id)
        .eq("user_id", userId);
    }

    if (row.enrollment_id) {
      const { count: remainingPending } = await admin
        .from("scheduled_emails")
        .select("id", { count: "exact", head: true })
        .eq("enrollment_id", row.enrollment_id)
        .eq("user_id", userId)
        .eq("status", "pending");

      await admin
        .from("sequence_enrollments")
        .update({
          current_step: (row.step_index ?? 0) + 1,
          thread_id: threadId,
          status: (remainingPending ?? 0) === 0 ? "completed" : "active",
        })
        .eq("id", row.enrollment_id)
        .eq("user_id", userId);
    }

    if (enrollmentOpportunityId) {
      await admin
        .from("opportunities")
        .update({
          primary_thread_id: threadId,
          gmail_synced: true,
          last_email_subject: row.subject,
          last_email_preview: row.body_text.replace(/\s+/g, " ").slice(0, 140),
          last_activity_at: sentAtIso,
        })
        .eq("id", enrollmentOpportunityId)
        .eq("user_id", userId);
    }

    await admin.from("activity_events").insert({
      user_id: userId,
      event_type: "outreach_sent",
      opportunity_id: enrollmentOpportunityId,
      metadata: {
        scheduledEmailId: row.id,
        stepIndex: row.step_index ?? 0,
        threadId,
      },
    });

    return "sent";
  } catch (err) {
    if (err instanceof GmailAuthExpiredError) {
      await Promise.all([
        admin
          .from("connected_integrations")
          .update({ status: "reauth_required", last_error: err.message })
          .eq("user_id", userId)
          .eq("provider", "gmail"),
        admin
          .from("sequence_enrollments")
          .update({ status: "paused", stopped_reason: "gmail_reauth_required" })
          .eq("user_id", userId)
          .eq("status", "active"),
        admin
          .from("scheduled_emails")
          .update({
            status: "pending",
            send_at: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
            last_error: err.message,
          })
          .eq("id", row.id)
          .eq("user_id", userId),
      ]);
      return "deferred";
    }

    const message = err instanceof Error ? err.message : "Failed to dispatch email";
    if (row.attempts < 3) {
      const backoffMs = Math.pow(2, row.attempts) * 5 * 60 * 1000;
      await admin
        .from("scheduled_emails")
        .update({
          status: "pending",
          send_at: new Date(now.getTime() + backoffMs).toISOString(),
          last_error: message,
        })
        .eq("id", row.id)
        .eq("user_id", userId);
      return "deferred";
    }

    await admin
      .from("scheduled_emails")
      .update({
        status: "failed",
        last_error: message,
      })
      .eq("id", row.id)
      .eq("user_id", userId);
    return "failed";
  }
}
