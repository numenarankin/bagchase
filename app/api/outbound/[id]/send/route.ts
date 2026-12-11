import { after, NextResponse } from "next/server";
import { z } from "zod";
import { isComposioConfigured } from "@/lib/env";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import {
  buildRawMimeMessage,
  inferAttachmentKind,
  isValidEmailAddress,
} from "@/lib/gmail/mime";
import { GmailAuthExpiredError, GmailProviderError } from "@/lib/gmail/provider";
import { computeStaggeredBusinessHourSlot } from "@/lib/gmail/time";
import type { FollowupDraft } from "@/lib/gmail/types";
import {
  assertRecipientsNotHunterBlocked,
  checkDailySendCap,
  ensureDefaultSequence,
  getExistingPendingSlots,
  HunterBlockedEmailError,
  loadAttachmentsFromStorage,
  scheduleFollowupTouches,
  validateUserStorageAttachmentRef,
  type StoredAttachmentRef,
} from "@/lib/outbound/sequences";
import {
  analyzeOutboundEditAndEmbed,
  computeEditDistanceRatio,
} from "@/lib/outbound/style-diff";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const FollowupDraftSchema = z.object({
  stepIndex: z.number().int().min(1).max(10),
  delayDays: z.number().int().min(1).max(30),
  kind: z.enum(["in_thread_bump", "close_loop", "follow_up"]).default("in_thread_bump"),
  subject: z.string().max(240).optional(),
  body: z.string().min(1).max(4000),
});

const AttachmentRefSchema = z.object({
  bucket: z.string().min(1),
  path: z.string().min(1),
  filename: z.string().min(1),
  mimeType: z.string().optional(),
});

const SendOutboundSchema = z.object({
  toEmail: z.string().email().optional(),
  finalSubject: z.string().min(1).max(240),
  finalBody: z.string().min(1).max(15000),
  attachments: z.array(AttachmentRefSchema).max(6).default([]),
  sendMode: z.enum(["now", "staggered", "scheduled"]).default("now"),
  scheduledAt: z.string().datetime().optional(),
  enrollFollowUps: z.boolean().default(true),
  followupDrafts: z.array(FollowupDraftSchema).max(5).optional(),
  companionDmSent: z.boolean().optional(),
});

/**
 * POST /api/outbound/[id]/send
 *
 * 1-Click Send & Sequence Enrollment from the Split-Pane Outbound Review Queue:
 * 1. Hard-blocks Hunter `invalid` or `bounced` contacts.
 * 2. Computes `edit_distance_ratio` (`original_ai_body` vs `final_body`).
 * 3. Sends Touch 1 immediately via Composio Gmail (respecting `daily_send_limit`) OR
 *    queues staggered Touch 1 into `scheduled_emails` in business hours (8:30 AM–4:30 PM + jitter).
 * 4. If `enrollFollowUps === true`, activates `sequence_enrollments` and inserts
 *    Touch 2 & Touch 3 into `scheduled_emails`.
 * 5. Updates `contacts.outreach_status` and promotes `opportunities.stage` (`Saved`/`Applied` -> `Outreach`).
 * 6. Fires async `analyzeOutboundEditAndEmbed()` via Next.js `after()` to extract voice rules
 *    into `agent_memory_rules` (>10% edited) and embed `final_body` into `pgvector`.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let parsed: z.infer<typeof SendOutboundSchema>;
  try {
    parsed = SendOutboundSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid outbound send payload."
            : "Invalid outbound send payload.",
      },
      { status: 400 }
    );
  }

  const { data: outreach } = await supabase
    .from("outreach_messages")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!outreach) {
    return NextResponse.json(
      { error: "Outbound draft not found." },
      { status: 404 }
    );
  }

  if (outreach.status !== "draft_ready") {
    return NextResponse.json(
      { error: "This outbound draft has already been sent or queued." },
      { status: 409 }
    );
  }

  const [recipientRes, integrationRes, profileRes] = await Promise.all([
    supabase
      .from("contacts")
      .select("id, name, email, email_verification_status")
      .eq("id", outreach.recipient_contact_id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("connected_integrations")
      .select("status, external_account_id, external_email, permission_scope, daily_send_limit")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("full_name, reply_to_email, timezone")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  const recipientContact = recipientRes.data;
  const toEmail = (parsed.toEmail ?? recipientContact?.email ?? "")
    .trim()
    .toLowerCase();

  if (!toEmail || !isValidEmailAddress(toEmail)) {
    return NextResponse.json(
      { error: "A valid recipient email address is required." },
      { status: 400 }
    );
  }

  // 1. Hard-block Hunter `invalid` or `bounced` recipient email.
  // If the user explicitly supplied a different alternate email, validate that
  // alternate email via `assertRecipientsNotHunterBlocked` below instead of
  // blocking on the contact's stale invalid email.
  const contactStoredEmail = (recipientContact?.email ?? "").trim().toLowerCase();
  const isSendingToStoredEmail = !contactStoredEmail || toEmail === contactStoredEmail;
  if (
    isSendingToStoredEmail &&
    (recipientContact?.email_verification_status === "invalid" ||
      recipientContact?.email_verification_status === "bounced")
  ) {
    return NextResponse.json(
      {
        error: `Send blocked: ${toEmail} is marked ${recipientContact.email_verification_status} by Hunter.io. Enter an alternate verified email or use the Companion LinkedIn DM.`,
        code: "hunter_invalid_blocked",
      },
      { status: 422 }
    );
  }

  try {
    await assertRecipientsNotHunterBlocked(supabase, user.id, [toEmail]);
  } catch (err) {
    if (err instanceof HunterBlockedEmailError) {
      return NextResponse.json(
        { error: err.message, code: "hunter_invalid_blocked" },
        { status: 422 }
      );
    }
    throw err;
  }

  const integration = integrationRes.data;
  const timezone = profileRes.data?.timezone ?? "America/Chicago";

  // 2. Compute normalized edit distance ratio for Edit-to-Learn
  const editDistanceRatio = computeEditDistanceRatio(
    outreach.original_ai_body || "",
    parsed.finalBody
  );

  // Strictly validate attachment bucket & path ownership
  const invalidAttachment = parsed.attachments.find(
    (att) => !validateUserStorageAttachmentRef(att, user.id)
  );
  if (invalidAttachment) {
    return NextResponse.json(
      { error: "Invalid attachment storage reference." },
      { status: 400 }
    );
  }
  const safeAttachments: StoredAttachmentRef[] = parsed.attachments.map((att) => ({
    bucket: att.bucket,
    path: att.path,
    filename: att.filename,
    mimeType: att.mimeType,
  }));

  if (parsed.sendMode === "scheduled" && parsed.scheduledAt) {
    const parsedScheduleDate = new Date(parsed.scheduledAt);
    if (Number.isNaN(parsedScheduleDate.getTime())) {
      return NextResponse.json(
        { error: "Invalid scheduledAt timestamp." },
        { status: 400 }
      );
    }
  }

  // Decide immediate vs. queued dispatch before mutating state
  const cap = await checkDailySendCap(supabase, user.id, timezone);
  const canSendNow =
    parsed.sendMode === "now" &&
    isComposioConfigured() &&
    integration?.status === "connected" &&
    Boolean(integration.external_account_id) &&
    integration.permission_scope === "full-send" &&
    cap.allowed;

  if (parsed.sendMode === "now" && !canSendNow) {
    if (!cap.allowed) {
      return NextResponse.json(
        {
          error: `Daily send limit reached (${cap.sentToday}/${cap.dailySendLimit}). Choose Schedule / Staggered Queue instead.`,
          code: "daily_send_cap_reached",
          sentToday: cap.sentToday,
          dailySendLimit: cap.dailySendLimit,
        },
        { status: 429 }
      );
    }
    if (!isComposioConfigured()) {
      return NextResponse.json(
        {
          error:
            "Composio Gmail is not configured yet. Add COMPOSIO_API_KEY in .env.local or queue for later.",
          setupRequired: true,
        },
        { status: 503 }
      );
    }
    if (!integration || integration.status !== "connected") {
      return NextResponse.json(
        {
          error: "Connect Gmail before sending immediately, or choose Staggered Queue.",
          code: "gmail_disconnected",
        },
        { status: 400 }
      );
    }
    if (integration.permission_scope !== "full-send") {
      return NextResponse.json(
        {
          error: "Upgrade Gmail permission to Full Send to send directly.",
          code: "gmail_scope_upgrade_required",
        },
        { status: 403 }
      );
    }
  }

  // 3. Atomically claim the draft BEFORE creating enrollments or sending email
  // to eliminate concurrent double-send and double-enrollment races.
  const { data: claimedOutreach, error: claimError } = await supabase
    .from("outreach_messages")
    .update({ status: "queued" })
    .eq("id", outreach.id)
    .eq("user_id", user.id)
    .eq("status", "draft_ready")
    .select("id")
    .maybeSingle();

  if (claimError) {
    return NextResponse.json(
      { error: "Failed to claim outbound draft for sending." },
      { status: 500 }
    );
  }
  if (!claimedOutreach?.id) {
    return NextResponse.json(
      { error: "This outbound draft has already been sent or queued." },
      { status: 409 }
    );
  }

  const revertClaimToDraftReady = async () => {
    await supabase
      .from("outreach_messages")
      .update({ status: "draft_ready" })
      .eq("id", outreach.id)
      .eq("user_id", user.id)
      .eq("status", "queued");
  };

  // Ensure sequence_enrollments row exists (safe after atomic claim)
  let enrollmentId: string | null = outreach.enrollment_id;
  if (!enrollmentId) {
    try {
      const seq = await ensureDefaultSequence(supabase, user.id);
      const { data: createdEnr } = await supabase
        .from("sequence_enrollments")
        .insert({
          user_id: user.id,
          sequence_id: seq.id,
          opportunity_id: outreach.opportunity_id,
          contact_id: outreach.recipient_contact_id,
          current_step: 0,
          status: "draft_ready",
        })
        .select("id")
        .single();
      enrollmentId = createdEnr?.id ?? null;
    } catch (err) {
      await revertClaimToDraftReady();
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Failed to initialize outreach sequence.",
        },
        { status: 500 }
      );
    }
  }

  const now = new Date();
  const nowIso = now.toISOString();
  let threadId: string | null = outreach.email_thread_id ?? null;
  let touch1SentAt: Date = now;
  let dispatchedImmediately = false;

  if (canSendNow && integration?.external_account_id) {
    let gmailSent = false;
    try {
      const loadedAttachments = await loadAttachmentsFromStorage(
        supabase,
        safeAttachments,
        user.id
      );
      const senderEmail =
        integration.external_email || profileRes.data?.reply_to_email || user.email || "";
      const senderName = profileRes.data?.full_name?.trim() || "You";
      const fromHeader = senderEmail
        ? profileRes.data?.full_name?.trim()
          ? `"${profileRes.data.full_name.trim().replace(/"/g, "")}" <${senderEmail}>`
          : senderEmail
        : undefined;

      const mime = buildRawMimeMessage({
        from: fromHeader,
        to: [toEmail],
        subject: parsed.finalSubject,
        bodyText: parsed.finalBody,
        attachments: loadedAttachments,
      });

      const provider = getGmailProvider();
      const sent = await provider.sendMessage({
        account: {
          userId: user.id,
          connectedAccountId: integration.external_account_id,
        },
        rawBase64Url: mime.rawBase64Url,
      });
      gmailSent = true;

      const { data: upsertedThread } = await supabase
        .from("email_threads")
        .upsert(
          {
            user_id: user.id,
            gmail_thread_id: sent.gmailThreadId,
            opportunity_id: outreach.opportunity_id,
            contact_id: outreach.recipient_contact_id,
            subject: parsed.finalSubject,
            snippet: parsed.finalBody.replace(/\s+/g, " ").slice(0, 140),
            from_name: recipientContact?.name || toEmail.split("@")[0] || toEmail,
            from_email: toEmail,
            to_emails: [toEmail],
            unread: false,
            is_draft: false,
            needs_reply: false,
            labels: ["Follow-up"],
            last_message_at: nowIso,
          },
          { onConflict: "user_id,gmail_thread_id" }
        )
        .select("id")
        .single();

      threadId = upsertedThread?.id ?? null;

      if (threadId) {
        const { data: insertedMsg } = await supabase
          .from("email_messages")
          .upsert(
            {
              user_id: user.id,
              thread_id: threadId,
              gmail_message_id: sent.gmailMessageId,
              rfc_message_id: mime.rfcMessageId,
              direction: "outbound",
              sender_name: senderName,
              sender_email: senderEmail,
              to_emails: [toEmail],
              body_text: parsed.finalBody,
              sent_at: nowIso,
            },
            { onConflict: "user_id,gmail_message_id" }
          )
          .select("id")
          .single();

        if (insertedMsg?.id && loadedAttachments.length > 0) {
          await supabase.from("email_attachments").insert(
            safeAttachments.map((ref, idx) => ({
              user_id: user.id,
              message_id: insertedMsg.id,
              storage_bucket: ref.bucket,
              storage_path: ref.path,
              filename: ref.filename,
              mime_type: ref.mimeType || "application/octet-stream",
              size_bytes: loadedAttachments[idx]?.content.length ?? 0,
              kind: inferAttachmentKind(ref.filename, ref.mimeType),
            }))
          );
        }
      }

      dispatchedImmediately = true;
    } catch (err) {
      // Only revert to `draft_ready` if Gmail dispatch failed BEFORE sending
      if (!gmailSent) {
        await revertClaimToDraftReady();
      }
      if (err instanceof GmailAuthExpiredError) {
        await supabase
          .from("connected_integrations")
          .update({ status: "reauth_required", last_error: err.message })
          .eq("user_id", user.id)
          .eq("provider", "gmail");
        return NextResponse.json(
          { error: err.message, code: "gmail_reauth_required" },
          { status: 401 }
        );
      }
      if (err instanceof GmailProviderError) {
        return NextResponse.json(
          { error: err.message, code: err.code },
          { status: err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502 }
        );
      }
      return NextResponse.json(
        { error: "Failed to send outbound email via Gmail." },
        { status: 500 }
      );
    }
  } else {
    // Queue Touch 1 into `scheduled_emails` with staggered business-hour slot or explicit scheduledAt
    const existingSlots = await getExistingPendingSlots(supabase, user.id);
    touch1SentAt =
      parsed.sendMode === "scheduled" && parsed.scheduledAt
        ? new Date(parsed.scheduledAt)
        : computeStaggeredBusinessHourSlot({
            timezone,
            baseDate: now,
            delayDays: cap.allowed ? 0 : 1,
            existingSlots,
          });

    const { data: createdThread } = await supabase
      .from("email_threads")
      .insert({
        user_id: user.id,
        opportunity_id: outreach.opportunity_id,
        contact_id: outreach.recipient_contact_id,
        subject: parsed.finalSubject,
        snippet: parsed.finalBody.replace(/\s+/g, " ").slice(0, 140),
        from_name: recipientContact?.name || toEmail.split("@")[0] || toEmail,
        from_email: toEmail,
        to_emails: [toEmail],
        unread: false,
        is_draft: false,
        labels: ["Follow-up"],
        last_message_at: nowIso,
      })
      .select("id")
      .single();

    threadId = createdThread?.id ?? null;

    const { error: schedErr } = await supabase.from("scheduled_emails").insert({
      user_id: user.id,
      thread_id: threadId,
      enrollment_id: enrollmentId,
      outreach_message_id: outreach.id,
      step_index: 0,
      reply_mode: "new",
      to_emails: [toEmail],
      cc_emails: [],
      bcc_emails: [],
      subject: parsed.finalSubject,
      body_text: parsed.finalBody,
      attachment_storage_paths: safeAttachments,
      send_at: touch1SentAt.toISOString(),
      status: "pending",
    });

    if (schedErr) {
      await revertClaimToDraftReady();
      return NextResponse.json(
        { error: schedErr.message || "Failed to queue scheduled email." },
        { status: 500 }
      );
    }
  }

  // 4. Schedule Touch 2 & Touch 3 follow-ups if `enrollFollowUps === true`
  const followupsToEnroll: FollowupDraft[] = parsed.enrollFollowUps
    ? (parsed.followupDrafts ??
        (Array.isArray(outreach.followup_drafts)
          ? (outreach.followup_drafts as FollowupDraft[])
          : []))
    : [];

  let scheduledFollowups = 0;
  if (enrollmentId) {
    if (followupsToEnroll.length > 0) {
      scheduledFollowups = await scheduleFollowupTouches({
        supabase,
        userId: user.id,
        enrollmentId,
        outreachMessageId: outreach.id,
        threadId,
        toEmail,
        baseSubject: parsed.finalSubject,
        followups: followupsToEnroll,
        timezone,
        baseDate: touch1SentAt,
      });
    }

    const nextEnrollmentStatus =
      !dispatchedImmediately || scheduledFollowups > 0 ? "active" : "completed";

    await supabase
      .from("sequence_enrollments")
      .update({
        status: nextEnrollmentStatus,
        thread_id: threadId,
        current_step: dispatchedImmediately ? 1 : 0,
        enrolled_at: nowIso,
        stopped_reason: null,
        stopped_at: null,
      })
      .eq("id", enrollmentId)
      .eq("user_id", user.id);
  }

  // 5. Persist final_subject, final_body, edit_distance_ratio & status on `outreach_messages`
  await supabase
    .from("outreach_messages")
    .update({
      enrollment_id: enrollmentId,
      email_thread_id: threadId,
      final_subject: parsed.finalSubject,
      final_body: parsed.finalBody,
      edit_distance_ratio: editDistanceRatio,
      followup_drafts: followupsToEnroll,
      status: dispatchedImmediately ? "sent" : "queued",
      sent_at: dispatchedImmediately ? nowIso : null,
      ...(parsed.companionDmSent ? { linkedin_dm_sent_at: nowIso } : {}),
    })
    .eq("id", outreach.id)
    .eq("user_id", user.id);

  // 6. Update Contact outreach status & Opportunity CRM stage
  await supabase
    .from("contacts")
    .update({
      outreach_status:
        outreach.mode === "warm-intro" ? "Intro Requested" : "Sequenced",
      last_touchpoint_label: dispatchedImmediately
        ? "Outbound sent via Gmail"
        : "Outbound queued",
      last_touchpoint_at: nowIso,
    })
    .eq("id", outreach.target_contact_id)
    .eq("user_id", user.id);

  if (outreach.opportunity_id) {
    const { data: opp } = await supabase
      .from("opportunities")
      .select("stage")
      .eq("id", outreach.opportunity_id)
      .eq("user_id", user.id)
      .maybeSingle();

    const shouldAdvanceToOutreach =
      opp?.stage === "Saved" || opp?.stage === "Applied";

    await supabase
      .from("opportunities")
      .update({
        primary_thread_id: threadId,
        gmail_synced: true,
        last_email_subject: parsed.finalSubject,
        last_email_preview: parsed.finalBody.replace(/\s+/g, " ").slice(0, 140),
        last_activity_at: nowIso,
        ...(shouldAdvanceToOutreach
          ? { stage: "Outreach", stage_changed_at: nowIso }
          : {}),
      })
      .eq("id", outreach.opportunity_id)
      .eq("user_id", user.id);

    if (shouldAdvanceToOutreach && opp) {
      await supabase.from("stage_transitions").insert({
        user_id: user.id,
        opportunity_id: outreach.opportunity_id,
        from_stage: opp.stage,
        to_stage: "Outreach",
        actor: "outbound_queue",
      });
    }

    await supabase.from("opportunity_activities").insert({
      user_id: user.id,
      opportunity_id: outreach.opportunity_id,
      kind: "sequence",
      actor: "You",
      message: dispatchedImmediately
        ? `Sent Touch 1 to ${toEmail}${scheduledFollowups > 0 ? ` and enrolled ${scheduledFollowups} follow-up touches (auto-stops on reply)` : ""}.`
        : `Queued Touch 1 to ${toEmail} for ${touch1SentAt.toISOString()}${scheduledFollowups > 0 ? ` + ${scheduledFollowups} follow-up touches` : ""}.`,
      metadata: {
        outreachMessageId: outreach.id,
        enrollmentId,
        editDistanceRatio,
      },
    });
  }

  if (dispatchedImmediately) {
    await supabase.from("activity_events").insert({
      user_id: user.id,
      event_type: "outreach_sent",
      opportunity_id: outreach.opportunity_id,
      metadata: {
        outreachMessageId: outreach.id,
        enrollmentId,
        threadId,
        scheduledFollowups,
      },
    });
  }

  // 7. Trigger Edit-to-Learn Style Diff Analyzer + pgvector embedding asynchronously
  after(async () => {
    await analyzeOutboundEditAndEmbed({
      userId: user.id,
      outreachMessageId: outreach.id,
      originalAiSubject: outreach.original_ai_subject || "",
      originalAiBody: outreach.original_ai_body || "",
      finalSubject: parsed.finalSubject,
      finalBody: parsed.finalBody,
      editDistanceRatio,
    });
  });

  return NextResponse.json({
    ok: true,
    id: outreach.id,
    dispatchedImmediately,
    sendAt: touch1SentAt.toISOString(),
    threadId,
    enrollmentId,
    scheduledFollowups,
    editDistanceRatio,
    willLearnStyle: editDistanceRatio >= 0.1,
    sentToday: dispatchedImmediately ? cap.sentToday + 1 : cap.sentToday,
    dailySendLimit: cap.dailySendLimit,
  });
}
