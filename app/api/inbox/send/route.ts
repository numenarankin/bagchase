import { NextResponse } from "next/server";
import { z } from "zod";
import { isComposioConfigured } from "@/lib/env";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import {
  buildRawMimeMessage,
  inferAttachmentKind,
  isValidEmailAddress,
} from "@/lib/gmail/mime";
import { GmailAuthExpiredError, GmailProviderError } from "@/lib/gmail/provider";
import {
  assertRecipientsNotHunterBlocked,
  checkDailySendCap,
  HunterBlockedEmailError,
  loadAttachmentsFromStorage,
  validateUserStorageAttachmentRef,
  type StoredAttachmentRef,
} from "@/lib/outbound/sequences";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const AttachmentRefSchema = z.object({
  bucket: z.string().min(1),
  path: z.string().min(1),
  filename: z.string().min(1),
  mimeType: z.string().optional(),
  sizeBytes: z.number().int().min(0).optional(),
});

const SendInboxEmailSchema = z.object({
  threadId: z.string().uuid().nullable().optional(),
  draftThreadId: z.string().uuid().nullable().optional(),
  opportunityId: z.string().uuid().nullable().optional(),
  mode: z.enum(["new", "reply", "reply-all", "forward"]).default("new"),
  to: z.array(z.string().email()).min(1).max(20),
  cc: z.array(z.string().email()).max(20).default([]),
  bcc: z.array(z.string().email()).max(20).default([]),
  subject: z.string().max(240).default("(no subject)"),
  body: z.string().min(1).max(20000),
  attachments: z.array(AttachmentRefSchema).max(10).default([]),
  followUpRemindAt: z.string().datetime().nullable().optional(),
  scheduledFor: z.string().datetime().nullable().optional(),
});

/**
 * POST /api/inbox/send
 *
 * Handles New Compose, Reply, Reply-All, and Forward — immediate send via Composio Gmail
 * OR scheduled send via `scheduled_emails`.
 * Enforces Hunter `invalid`/`bounced` hard block and daily send cap.
 */
export async function POST(req: Request) {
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

  let parsed: z.infer<typeof SendInboxEmailSchema>;
  try {
    parsed = SendInboxEmailSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid send payload."
            : "Invalid send payload.",
      },
      { status: 400 }
    );
  }

  const allRecipients = [...parsed.to, ...parsed.cc, ...parsed.bcc].filter(
    isValidEmailAddress
  );
  if (allRecipients.length === 0) {
    return NextResponse.json(
      { error: "At least one valid recipient email is required." },
      { status: 400 }
    );
  }

  // Hard block Hunter invalid / bounced contacts
  try {
    await assertRecipientsNotHunterBlocked(supabase, user.id, allRecipients);
  } catch (err) {
    if (err instanceof HunterBlockedEmailError) {
      return NextResponse.json(
        {
          error: err.message,
          code: "hunter_invalid_blocked",
          blockedEmails: err.blockedEmails,
        },
        { status: 422 }
      );
    }
    throw err;
  }

  const [{ data: integration }, { data: profile }] = await Promise.all([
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

  const timezone = profile?.timezone ?? "America/Chicago";

  // Strictly validate storage attachment bucket & path ownership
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

  // Verify ownership of caller-supplied threadId and opportunityId before scheduling or sending
  let verifiedThread: {
    id: string;
    gmail_thread_id: string | null;
    opportunity_id: string | null;
    subject: string;
  } | null = null;

  if (parsed.threadId) {
    const { data: ownedThread } = await supabase
      .from("email_threads")
      .select("id, gmail_thread_id, opportunity_id, subject")
      .eq("id", parsed.threadId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!ownedThread) {
      return NextResponse.json(
        { error: "Email thread not found." },
        { status: 404 }
      );
    }
    verifiedThread = ownedThread;
  }

  if (parsed.opportunityId) {
    const { data: ownedOpp } = await supabase
      .from("opportunities")
      .select("id")
      .eq("id", parsed.opportunityId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!ownedOpp) {
      return NextResponse.json(
        { error: "Opportunity not found." },
        { status: 404 }
      );
    }
  }

  // 1. Scheduled send path -> insert into `scheduled_emails`
  if (parsed.scheduledFor) {
    const sendAtDate = new Date(parsed.scheduledFor);
    if (Number.isNaN(sendAtDate.getTime())) {
      return NextResponse.json(
        { error: "Invalid scheduledFor timestamp." },
        { status: 400 }
      );
    }

    let threadId = parsed.threadId ?? null;
    if (!threadId) {
      const primaryTo = parsed.to[0];
      const { data: createdThread, error: thrErr } = await supabase
        .from("email_threads")
        .insert({
          user_id: user.id,
          opportunity_id: parsed.opportunityId ?? null,
          subject: parsed.subject,
          snippet: parsed.body.replace(/\s+/g, " ").slice(0, 140),
          from_name: primaryTo.split("@")[0] || primaryTo,
          from_email: primaryTo,
          to_emails: parsed.to,
          cc_emails: parsed.cc,
          bcc_emails: parsed.bcc,
          unread: false,
          is_draft: false,
          follow_up_remind_at: parsed.followUpRemindAt ?? null,
          last_message_at: new Date().toISOString(),
        })
        .select("id")
        .single();

      if (thrErr || !createdThread) {
        return NextResponse.json(
          { error: thrErr?.message ?? "Failed to create thread." },
          { status: 500 }
        );
      }
      threadId = createdThread.id;
    }

    const { data: scheduled, error: schedErr } = await supabase
      .from("scheduled_emails")
      .insert({
        user_id: user.id,
        thread_id: threadId,
        reply_mode: parsed.mode,
        to_emails: parsed.to,
        cc_emails: parsed.cc,
        bcc_emails: parsed.bcc,
        subject: parsed.subject,
        body_text: parsed.body,
        attachment_storage_paths: safeAttachments,
        send_at: sendAtDate.toISOString(),
        follow_up_remind_at: parsed.followUpRemindAt ?? null,
        status: "pending",
      })
      .select("id, send_at")
      .single();

    if (schedErr || !scheduled) {
      return NextResponse.json(
        { error: schedErr?.message ?? "Failed to schedule email." },
        { status: 500 }
      );
    }

    if (parsed.draftThreadId && parsed.draftThreadId !== threadId) {
      await supabase
        .from("email_threads")
        .delete()
        .eq("id", parsed.draftThreadId)
        .eq("user_id", user.id)
        .eq("is_draft", true);
    }

    return NextResponse.json({
      ok: true,
      scheduled: true,
      threadId,
      scheduledEmailId: scheduled.id,
      sendAt: scheduled.send_at,
    });
  }

  // 2. Immediate Send Path -> verify Gmail connection, permission scope, and daily send cap
  if (!isComposioConfigured()) {
    return NextResponse.json(
      {
        error:
          "Composio Gmail is not configured yet. Add COMPOSIO_API_KEY in .env.local or save as a draft.",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  if (
    !integration ||
    integration.status !== "connected" ||
    !integration.external_account_id
  ) {
    return NextResponse.json(
      {
        error:
          "Connect your Gmail account first before sending emails from BagChase.",
        code: "gmail_disconnected",
      },
      { status: 400 }
    );
  }

  if (integration.permission_scope !== "full-send") {
    return NextResponse.json(
      {
        error:
          "Upgrade Gmail permission to Full Send to send directly from BagChase.",
        code: "gmail_scope_upgrade_required",
      },
      { status: 403 }
    );
  }

  const cap = await checkDailySendCap(supabase, user.id, timezone);
  if (!cap.allowed) {
    return NextResponse.json(
      {
        error: `Daily Gmail send limit reached (${cap.sentToday}/${cap.dailySendLimit}). Schedule this email for tomorrow or adjust your limit in Settings.`,
        code: "daily_send_cap_reached",
        sentToday: cap.sentToday,
        dailySendLimit: cap.dailySendLimit,
      },
      { status: 429 }
    );
  }

  // Resolve reply threading headers if replying to an existing thread
  let gmailThreadId: string | null = null;
  let inReplyTo: string | null = null;
  let references: string | null = null;
  let effectiveOppId = parsed.opportunityId ?? null;
  let effectiveSubject = parsed.subject;

  if (verifiedThread) {
    const thread = verifiedThread;
    gmailThreadId = parsed.mode === "forward" ? null : thread.gmail_thread_id;
    effectiveOppId = effectiveOppId ?? thread.opportunity_id;
    if (!effectiveSubject || effectiveSubject === "(no subject)") {
      effectiveSubject =
        parsed.mode === "forward"
          ? thread.subject.toLowerCase().startsWith("fwd:")
            ? thread.subject
            : `Fwd: ${thread.subject}`
          : thread.subject.toLowerCase().startsWith("re:")
            ? thread.subject
            : `Re: ${thread.subject}`;
    }

    if (parsed.mode !== "forward") {
      const { data: lastMsg } = await supabase
        .from("email_messages")
        .select("rfc_message_id, references_header")
        .eq("thread_id", thread.id)
        .eq("user_id", user.id)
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

  const loadedAttachments = await loadAttachmentsFromStorage(
    supabase,
    safeAttachments,
    user.id
  );
  const senderEmail =
    integration.external_email || profile?.reply_to_email || user.email || "";
  const senderName = profile?.full_name?.trim() || "You";
  const fromHeader = senderEmail
    ? profile?.full_name?.trim()
      ? `"${profile.full_name.trim().replace(/"/g, "")}" <${senderEmail}>`
      : senderEmail
    : undefined;

  const mime = buildRawMimeMessage({
    from: fromHeader,
    to: parsed.to,
    cc: parsed.cc,
    bcc: parsed.bcc,
    subject: effectiveSubject,
    bodyText: parsed.body,
    inReplyTo,
    references,
    attachments: loadedAttachments,
  });

  try {
    const provider = getGmailProvider();
    const sent = await provider.sendMessage({
      account: {
        userId: user.id,
        connectedAccountId: integration.external_account_id,
      },
      rawBase64Url: mime.rawBase64Url,
      threadId: gmailThreadId,
    });

    const sentAtIso = new Date().toISOString();
    let threadId = parsed.mode === "forward" ? null : (parsed.threadId ?? null);

    if (!threadId) {
      const primaryTo = parsed.to[0];
      const { data: upsertedThread, error: thrErr } = await supabase
        .from("email_threads")
        .upsert(
          {
            user_id: user.id,
            gmail_thread_id: sent.gmailThreadId,
            opportunity_id: effectiveOppId,
            subject: effectiveSubject,
            snippet: parsed.body.replace(/\s+/g, " ").slice(0, 140),
            from_name: primaryTo.split("@")[0] || primaryTo,
            from_email: primaryTo,
            to_emails: parsed.to,
            cc_emails: parsed.cc,
            bcc_emails: parsed.bcc,
            unread: false,
            is_draft: false,
            needs_reply: false,
            follow_up_remind_at: parsed.followUpRemindAt ?? null,
            last_message_at: sentAtIso,
          },
          { onConflict: "user_id,gmail_thread_id" }
        )
        .select("id")
        .single();

      if (thrErr || !upsertedThread) {
        return NextResponse.json(
          { error: thrErr?.message ?? "Sent via Gmail, but failed to persist thread." },
          { status: 500 }
        );
      }
      threadId = upsertedThread.id;
    } else {
      await supabase
        .from("email_threads")
        .update({
          gmail_thread_id: gmailThreadId ?? sent.gmailThreadId,
          snippet: parsed.body.replace(/\s+/g, " ").slice(0, 140),
          unread: false,
          needs_reply: false,
          is_draft: false,
          follow_up_remind_at: parsed.followUpRemindAt ?? null,
          last_message_at: sentAtIso,
        })
        .eq("id", threadId)
        .eq("user_id", user.id);
    }

    const { data: insertedMsg } = await supabase
      .from("email_messages")
      .upsert(
        {
          user_id: user.id,
          thread_id: threadId,
          gmail_message_id: sent.gmailMessageId,
          rfc_message_id: mime.rfcMessageId,
          in_reply_to: inReplyTo,
          references_header: references,
          direction: "outbound",
          sender_name: senderName,
          sender_email: senderEmail,
          to_emails: parsed.to,
          cc_emails: parsed.cc,
          bcc_emails: parsed.bcc,
          body_text: parsed.body,
          sent_at: sentAtIso,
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

    // Delete converted local/Gmail draft if sending from Drafts
    if (parsed.draftThreadId && parsed.draftThreadId !== threadId) {
      const { data: oldDraft } = await supabase
        .from("email_threads")
        .select("gmail_draft_id")
        .eq("id", parsed.draftThreadId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (oldDraft?.gmail_draft_id) {
        await provider
          .deleteDraft(
            {
              userId: user.id,
              connectedAccountId: integration.external_account_id,
            },
            oldDraft.gmail_draft_id
          )
          .catch(() => undefined);
      }
      await supabase
        .from("email_threads")
        .delete()
        .eq("id", parsed.draftThreadId)
        .eq("user_id", user.id)
        .eq("is_draft", true);
    }

    if (effectiveOppId) {
      await supabase
        .from("opportunities")
        .update({
          primary_thread_id: threadId,
          gmail_synced: true,
          last_email_subject: effectiveSubject,
          last_email_preview: parsed.body.replace(/\s+/g, " ").slice(0, 140),
          last_activity_at: sentAtIso,
        })
        .eq("id", effectiveOppId)
        .eq("user_id", user.id);
    }

    return NextResponse.json({
      ok: true,
      scheduled: false,
      threadId,
      messageId: insertedMsg?.id ?? null,
      gmailMessageId: sent.gmailMessageId,
      gmailThreadId: sent.gmailThreadId,
      sentAt: sentAtIso,
      sentToday: cap.sentToday + 1,
      dailySendLimit: cap.dailySendLimit,
    });
  } catch (err) {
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
      { error: "Failed to send email via Gmail." },
      { status: 500 }
    );
  }
}
