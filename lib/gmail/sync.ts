import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyInboundThread, detectBounceMessage } from "@/lib/gmail/classifier";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import {
  extractBodyAndAttachments,
  extractGmailHeadersMap,
  parseAddressHeader,
  parseAddressList,
} from "@/lib/gmail/mime";
import {
  GmailAuthExpiredError,
  GmailNotConfiguredError,
  type RawGmailMessage,
} from "@/lib/gmail/provider";
import {
  stopEnrollmentOnBounce,
  stopEnrollmentOnReply,
} from "@/lib/outbound/sequences";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface GmailSyncSummary {
  status: "synced" | "locked" | "disconnected" | "reauth_required" | "not_configured";
  syncedMessages: number;
  syncedThreads: number;
  newReplies: number;
  autoStoppedSequences: number;
  bouncedSequences: number;
  lastSyncedAt: string | null;
  error?: string;
}

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
]);

function extractDomain(email: string): string {
  const parts = email.toLowerCase().split("@");
  return parts.length === 2 ? parts[1].trim() : "";
}

function makeInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "??";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

/**
 * Incremental Gmail sync for a single user:
 * - Acquires distributed `sync_lock_until` lease (4 min)
 * - Syncs via Gmail `historyId` (with 14-day fallback if cursor missing/expired)
 * - Idempotently upserts `email_threads`, `email_messages`, `email_attachments`
 * - Detects bounces -> stops enrollments, cancels pending touches, marks contact bounced
 * - Detects inbound replies -> auto-stops active enrollments, cancels pending touches, marks opportunity responded
 * - Classifies new inbound threads via OpenRouter `fast` (ZDR enforced) & respects `autonomy_settings.moveCards`
 * - Mines external correspondents into `contacts` (`source = 'gmail'`, `connection_tier = 'direct_1st'`)
 */
export async function syncGmailForUser(
  userId: string,
  options: { maxResults?: number; fallbackDays?: number; adminClient?: SupabaseClient } = {}
): Promise<GmailSyncSummary> {
  const admin = options.adminClient ?? createAdminSupabaseClient();

  const { data: integration } = await admin
    .from("connected_integrations")
    .select(
      "id, status, external_account_id, external_email, sync_cursor, sync_lock_until, last_synced_at"
    )
    .eq("user_id", userId)
    .eq("provider", "gmail")
    .maybeSingle();

  if (
    !integration ||
    integration.status !== "connected" ||
    !integration.external_account_id
  ) {
    return {
      status:
        integration?.status === "reauth_required"
          ? "reauth_required"
          : "disconnected",
      syncedMessages: 0,
      syncedThreads: 0,
      newReplies: 0,
      autoStoppedSequences: 0,
      bouncedSequences: 0,
      lastSyncedAt: integration?.last_synced_at ?? null,
    };
  }

  // Acquire atomic lease lock (`sync_lock_until`) so overlapping manual + cron syncs never collide
  const now = new Date();
  const nowIso = now.toISOString();
  const leaseUntil = new Date(now.getTime() + 4 * 60 * 1000).toISOString();

  const { data: claimed } = await admin
    .from("connected_integrations")
    .update({ sync_lock_until: leaseUntil })
    .eq("id", integration.id)
    .eq("user_id", userId)
    .or(`sync_lock_until.is.null,sync_lock_until.lt.${nowIso}`)
    .select("id")
    .maybeSingle();

  if (!claimed) {
    return {
      status: "locked",
      syncedMessages: 0,
      syncedThreads: 0,
      newReplies: 0,
      autoStoppedSequences: 0,
      bouncedSequences: 0,
      lastSyncedAt: integration.last_synced_at ?? null,
    };
  }

  let syncedMessages = 0;
  const touchedThreadIds = new Set<string>();
  let newReplies = 0;
  let autoStoppedSequences = 0;
  let bouncedSequences = 0;

  try {
    const provider = getGmailProvider();
    const syncResult = await provider.syncMessages({
      account: {
        userId,
        connectedAccountId: integration.external_account_id,
      },
      startHistoryId: integration.sync_cursor,
      maxResults: options.maxResults ?? 35,
      fallbackDays: options.fallbackDays ?? 14,
    });

    const userEmail = (integration.external_email ?? "").toLowerCase();

    // Load ignored Gmail threads, user's contacts, opportunities, active enrollments, and autonomy settings
    const [
      ignoredRes,
      contactsRes,
      opportunitiesRes,
      activeEnrollmentsRes,
      configRes,
    ] = await Promise.all([
      admin
        .from("ignored_gmail_threads")
        .select("gmail_thread_id")
        .eq("user_id", userId),
      admin
        .from("contacts")
        .select("id, email, company_domain, opportunity_id")
        .eq("user_id", userId),
      admin
        .from("opportunities")
        .select("id, company, company_domain, role, stage")
        .eq("user_id", userId),
      admin
        .from("sequence_enrollments")
        .select("id, contact_id, opportunity_id, thread_id, status")
        .eq("user_id", userId)
        .eq("status", "active"),
      admin
        .from("search_configs")
        .select("autonomy_settings")
        .eq("user_id", userId)
        .maybeSingle(),
    ]);

    const ignoredSet = new Set(
      (ignoredRes.data ?? []).map((r) => r.gmail_thread_id)
    );
    const contactByEmail = new Map<
      string,
      { id: string; company_domain: string | null; opportunity_id: string | null }
    >();
    for (const c of contactsRes.data ?? []) {
      if (c.email) {
        contactByEmail.set(c.email.toLowerCase(), {
          id: c.id,
          company_domain: c.company_domain,
          opportunity_id: c.opportunity_id,
        });
      }
    }

    const oppByDomain = new Map<
      string,
      { id: string; company: string; role: string; stage: string }
    >();
    const oppById = new Map<
      string,
      { id: string; company: string; role: string; stage: string; domain: string }
    >();
    for (const o of opportunitiesRes.data ?? []) {
      oppById.set(o.id, {
        id: o.id,
        company: o.company,
        role: o.role,
        stage: o.stage,
        domain: (o.company_domain ?? "").toLowerCase(),
      });
      if (o.company_domain) {
        oppByDomain.set(o.company_domain.toLowerCase(), {
          id: o.id,
          company: o.company,
          role: o.role,
          stage: o.stage,
        });
      }
    }

    const activeEnrollments = [...(activeEnrollmentsRes.data ?? [])];
    const moveCardsAutonomy =
      (
        configRes.data?.autonomy_settings as
          | Record<string, unknown>
          | null
          | undefined
      )?.moveCards === "auto";

    // Sort chronologically so thread metadata ends with newest message
    const orderedMessages = [...syncResult.messages].sort(
      (a, b) => Number(a.internalDate ?? 0) - Number(b.internalDate ?? 0)
    );

    const newlyInboundThreads = new Map<
      string,
      {
        threadId: string;
        subject: string;
        senderName: string;
        senderEmail: string;
        bodyText: string;
        opportunityId: string | null;
      }
    >();

    for (const rawMsg of orderedMessages) {
      if (!rawMsg.id || !rawMsg.threadId) continue;
      if (ignoredSet.has(rawMsg.threadId)) continue;

      const processed = await processSingleGmailMessage({
        admin,
        userId,
        userEmail,
        rawMsg,
        contactByEmail,
        oppByDomain,
      });

      if (!processed) continue;
      syncedMessages += 1;
      touchedThreadIds.add(processed.threadId);

      if (processed.direction === "inbound" && processed.isNewMessage) {
        // 1. Check Bounce Detection first
        const bounce = detectBounceMessage({
          fromEmail: processed.senderEmail,
          subject: processed.subject,
          bodyText: processed.bodyText,
          headers: processed.headers,
        });

        if (bounce.isBounce) {
          await admin
            .from("email_messages")
            .update({ is_bounce: true })
            .eq("id", processed.messageId)
            .eq("user_id", userId);
          await admin
            .from("email_threads")
            .update({ ai_category: "bounce", needs_reply: false })
            .eq("id", processed.threadId)
            .eq("user_id", userId);

          const bouncedContact = bounce.bouncedAddress
            ? contactByEmail.get(bounce.bouncedAddress)
            : null;

          // Match any active enrollment by thread or bounced contact
          const matchingEnrollments = activeEnrollments.filter(
            (e) =>
              e.thread_id === processed.threadId ||
              (bouncedContact && e.contact_id === bouncedContact.id)
          );

          for (const enr of matchingEnrollments) {
            await stopEnrollmentOnBounce({
              supabase: admin,
              userId,
              enrollmentId: enr.id,
              contactId: enr.contact_id ?? bouncedContact?.id ?? null,
              opportunityId: enr.opportunity_id,
              bounceReason: bounce.reason ?? "mailer_daemon_bounce",
            });
            enr.status = "bounced";
            bouncedSequences += 1;
          }

          if (matchingEnrollments.length === 0 && bouncedContact) {
            await admin
              .from("contacts")
              .update({
                email_verification_status: "bounced",
                outreach_status: "Bounced",
              })
              .eq("id", bouncedContact.id)
              .eq("user_id", userId);
          }
          continue;
        }

        // 2. Reply Detection & Auto-Stop on Active Sequences
        const senderLower = processed.senderEmail.toLowerCase();
        const senderDomain = extractDomain(senderLower);
        const senderContact = contactByEmail.get(senderLower);

        const matchedForReply = activeEnrollments.filter((enr) => {
          if (enr.status !== "active") return false;
          if (enr.thread_id && enr.thread_id === processed.threadId) return true;
          if (senderContact && enr.contact_id === senderContact.id) return true;
          if (
            senderDomain &&
            !FREE_EMAIL_DOMAINS.has(senderDomain) &&
            enr.opportunity_id
          ) {
            const opp = oppById.get(enr.opportunity_id);
            if (opp && opp.domain === senderDomain) return true;
          }
          return false;
        });

        for (const enr of matchedForReply) {
          const reason =
            enr.thread_id === processed.threadId
              ? "inbound_reply_on_thread"
              : senderContact && enr.contact_id === senderContact.id
                ? "inbound_reply_from_contact"
                : "inbound_reply_from_company_domain";

          await stopEnrollmentOnReply({
            supabase: admin,
            userId,
            enrollmentId: enr.id,
            reason,
            threadId: processed.threadId,
            opportunityId: enr.opportunity_id ?? processed.opportunityId,
            contactId: enr.contact_id,
          });
          enr.status = "replied";
          autoStoppedSequences += 1;
        }

        if (matchedForReply.length > 0 || processed.opportunityId) {
          newReplies += 1;
        }

        // Queue thread for ZDR AI classification
        newlyInboundThreads.set(processed.threadId, {
          threadId: processed.threadId,
          subject: processed.subject,
          senderName: processed.senderName,
          senderEmail: processed.senderEmail,
          bodyText: processed.bodyText,
          opportunityId: processed.opportunityId,
        });

        // 3. Mine external Gmail correspondent into 1st-degree contacts (best-effort)
        if (
          senderLower &&
          senderLower !== userEmail &&
          !senderContact &&
          !/no-?reply|notifications?|donotreply|automated|mailer-daemon/i.test(
            senderLower
          )
        ) {
          const domain = extractDomain(senderLower);
          const companyFromDomain =
            domain && !FREE_EMAIL_DOMAINS.has(domain)
              ? domain.split(".")[0]?.replace(/^./, (c) => c.toUpperCase()) ?? ""
              : "";
          await admin
            .from("contacts")
            .insert({
              user_id: userId,
              name: processed.senderName || senderLower.split("@")[0] || senderLower,
              initials: makeInitials(processed.senderName || senderLower),
              company: companyFromDomain,
              company_domain:
                domain && !FREE_EMAIL_DOMAINS.has(domain) ? domain : null,
              email: senderLower,
              email_verification_status: "valid",
              connection_tier: "direct_1st",
              strength: 65,
              source: "gmail",
              sources: ["gmail"],
              opportunity_id: processed.opportunityId,
              last_touchpoint_label: "Emailed via Gmail",
              last_touchpoint_at: processed.sentAtIso,
            })
            .then(() => undefined, () => undefined);
        }
      }
    }

    // 4. Run ZDR AI classification on newly received inbound threads (capped at 10 per sync run)
    const threadsToClassify = Array.from(newlyInboundThreads.values()).slice(0, 10);
    for (const item of threadsToClassify) {
      const opp = item.opportunityId ? oppById.get(item.opportunityId) : null;
      const classification = await classifyInboundThread({
        userId,
        subject: item.subject,
        senderName: item.senderName,
        senderEmail: item.senderEmail,
        bodyText: item.bodyText,
        company: opp?.company,
        role: opp?.role,
        currentStage: opp?.stage,
      });

      const signal = classification.detectedSignal
        ? { ...classification.detectedSignal }
        : null;

      // Apply stage move automatically if user autonomy_settings.moveCards === 'auto'
      if (
        moveCardsAutonomy &&
        opp &&
        signal?.suggestedStage &&
        signal.suggestedStage !== opp.stage &&
        (signal.confidence ?? 0) >= 0.78
      ) {
        await admin
          .from("opportunities")
          .update({
            stage: signal.suggestedStage,
            stage_changed_at: new Date().toISOString(),
            last_activity_at: new Date().toISOString(),
            responded: true,
          })
          .eq("id", opp.id)
          .eq("user_id", userId);

        await admin.from("stage_transitions").insert({
          user_id: userId,
          opportunity_id: opp.id,
          from_stage: opp.stage,
          to_stage: signal.suggestedStage,
          actor: "agent_gmail_sync",
        });

        signal.applied = true;
      }

      await admin
        .from("email_threads")
        .update({
          ai_category: classification.aiCategory,
          needs_reply: classification.needsReply,
          detected_signal: signal,
          ...(classification.suggestedDraft
            ? { suggested_draft: classification.suggestedDraft }
            : {}),
        })
        .eq("id", item.threadId)
        .eq("user_id", userId);
    }

    const finishedIso = new Date().toISOString();
    await admin
      .from("connected_integrations")
      .update({
        sync_cursor: syncResult.latestHistoryId ?? integration.sync_cursor,
        last_synced_at: finishedIso,
        last_error: null,
        sync_lock_until: null,
      })
      .eq("id", integration.id)
      .eq("user_id", userId);

    return {
      status: "synced",
      syncedMessages,
      syncedThreads: touchedThreadIds.size,
      newReplies,
      autoStoppedSequences,
      bouncedSequences,
      lastSyncedAt: finishedIso,
    };
  } catch (err) {
    if (err instanceof GmailNotConfiguredError) {
      await admin
        .from("connected_integrations")
        .update({ sync_lock_until: null })
        .eq("id", integration.id)
        .eq("user_id", userId);
      return {
        status: "not_configured",
        syncedMessages,
        syncedThreads: touchedThreadIds.size,
        newReplies,
        autoStoppedSequences,
        bouncedSequences,
        lastSyncedAt: integration.last_synced_at ?? null,
        error: err.message,
      };
    }

    if (err instanceof GmailAuthExpiredError) {
      await Promise.all([
        admin
          .from("connected_integrations")
          .update({
            status: "reauth_required",
            last_error: err.message,
            sync_lock_until: null,
          })
          .eq("id", integration.id)
          .eq("user_id", userId),
        admin
          .from("sequence_enrollments")
          .update({ status: "paused", stopped_reason: "gmail_reauth_required" })
          .eq("user_id", userId)
          .eq("status", "active"),
      ]);
      return {
        status: "reauth_required",
        syncedMessages,
        syncedThreads: touchedThreadIds.size,
        newReplies,
        autoStoppedSequences,
        bouncedSequences,
        lastSyncedAt: integration.last_synced_at ?? null,
        error: err.message,
      };
    }

    const errMsg = err instanceof Error ? err.message : "Gmail sync error";
    await admin
      .from("connected_integrations")
      .update({
        last_error: errMsg,
        sync_lock_until: null,
      })
      .eq("id", integration.id)
      .eq("user_id", userId);

    throw err;
  }
}

async function processSingleGmailMessage(params: {
  admin: SupabaseClient;
  userId: string;
  userEmail: string;
  rawMsg: RawGmailMessage;
  contactByEmail: Map<
    string,
    { id: string; company_domain: string | null; opportunity_id: string | null }
  >;
  oppByDomain: Map<
    string,
    { id: string; company: string; role: string; stage: string }
  >;
}): Promise<{
  threadId: string;
  messageId: string;
  isNewMessage: boolean;
  direction: "inbound" | "outbound";
  subject: string;
  senderName: string;
  senderEmail: string;
  bodyText: string;
  headers: Record<string, string>;
  opportunityId: string | null;
  sentAtIso: string;
} | null> {
  const { admin, userId, userEmail, rawMsg, contactByEmail, oppByDomain } = params;

  const headers = extractGmailHeadersMap(rawMsg.payload?.headers);
  const fromParsed = parseAddressHeader(headers["from"]);
  const toEmails = parseAddressList(headers["to"]);
  const ccEmails = parseAddressList(headers["cc"]);
  const bccEmails = parseAddressList(headers["bcc"]);
  const subject = headers["subject"]?.trim() || "(no subject)";
  const rfcMessageId = headers["message-id"]?.trim() || null;
  const inReplyTo = headers["in-reply-to"]?.trim() || null;
  const referencesHeader = headers["references"]?.trim() || null;

  const labelIds = rawMsg.labelIds ?? [];
  const isSentLabel = labelIds.includes("SENT");
  const isDraft = labelIds.includes("DRAFT");
  const isTrash = labelIds.includes("TRASH");
  const isSpam = labelIds.includes("SPAM");
  if (isSpam) return null;

  const direction: "inbound" | "outbound" =
    isSentLabel || (userEmail && fromParsed.email === userEmail)
      ? "outbound"
      : "inbound";

  const sentAtMs = Number(rawMsg.internalDate);
  const sentAtIso = Number.isFinite(sentAtMs) && sentAtMs > 0
    ? new Date(sentAtMs).toISOString()
    : new Date().toISOString();

  const { bodyText, attachments } = extractBodyAndAttachments(rawMsg.payload);
  const snippet =
    rawMsg.snippet?.trim() || bodyText.replace(/\s+/g, " ").slice(0, 140);

  // Match contact & opportunity by counterparty email/domain
  const counterpartyEmail =
    direction === "inbound"
      ? fromParsed.email
      : toEmails[0] ?? fromParsed.email;
  const matchedContact = counterpartyEmail
    ? contactByEmail.get(counterpartyEmail.toLowerCase())
    : null;
  const counterpartyDomain = counterpartyEmail
    ? extractDomain(counterpartyEmail)
    : "";
  const matchedOpp =
    matchedContact?.opportunity_id
      ? { id: matchedContact.opportunity_id }
      : counterpartyDomain && !FREE_EMAIL_DOMAINS.has(counterpartyDomain)
        ? oppByDomain.get(counterpartyDomain) ?? null
        : null;

  const unread = labelIds.includes("UNREAD");
  const starred = labelIds.includes("STARRED");
  const archived =
    !labelIds.includes("INBOX") && !isTrash && !isDraft && direction === "inbound";

  // Check if message already exists (for idempotency + avoiding duplicate classification)
  const { data: existingMsg } = await admin
    .from("email_messages")
    .select("id, thread_id")
    .eq("user_id", userId)
    .eq("gmail_message_id", rawMsg.id)
    .maybeSingle();

  // Upsert thread idempotently
  const { data: existingThread } = await admin
    .from("email_threads")
    .select("id, opportunity_id, contact_id, last_message_at")
    .eq("user_id", userId)
    .eq("gmail_thread_id", rawMsg.threadId)
    .maybeSingle();

  const effectiveOppId = existingThread?.opportunity_id ?? matchedOpp?.id ?? null;
  const effectiveContactId =
    existingThread?.contact_id ?? matchedContact?.id ?? null;

  const shouldUpdateThreadMeta =
    !existingThread ||
    new Date(sentAtIso).getTime() >=
      new Date(existingThread.last_message_at).getTime();

  let threadId: string;
  if (!existingThread) {
    const { data: insertedThread, error: threadErr } = await admin
      .from("email_threads")
      .upsert(
        {
          user_id: userId,
          gmail_thread_id: rawMsg.threadId,
          opportunity_id: effectiveOppId,
          contact_id: effectiveContactId,
          subject,
          snippet,
          from_name:
            direction === "inbound"
              ? fromParsed.name || fromParsed.email
              : (toEmails[0]?.split("@")[0] ?? fromParsed.name),
          from_email:
            direction === "inbound"
              ? fromParsed.email
              : toEmails[0] ?? fromParsed.email,
          to_emails: toEmails,
          cc_emails: ccEmails,
          bcc_emails: bccEmails,
          unread,
          starred,
          archived,
          trashed: isTrash,
          is_draft: isDraft,
          draft_body: isDraft ? bodyText : null,
          needs_reply: direction === "inbound" && unread,
          last_message_at: sentAtIso,
        },
        { onConflict: "user_id,gmail_thread_id" }
      )
      .select("id")
      .single();

    if (threadErr || !insertedThread?.id) return null;
    threadId = insertedThread.id;
  } else {
    threadId = existingThread.id;
    if (shouldUpdateThreadMeta) {
      await admin
        .from("email_threads")
        .update({
          opportunity_id: effectiveOppId,
          contact_id: effectiveContactId,
          snippet,
          unread,
          starred,
          trashed: isTrash,
          last_message_at: sentAtIso,
          ...(direction === "inbound"
            ? {
                from_name: fromParsed.name || fromParsed.email,
                from_email: fromParsed.email,
              }
            : {}),
        })
        .eq("id", threadId)
        .eq("user_id", userId);
    }
  }

  let messageId: string;
  const isNewMessage = !existingMsg?.id;

  if (existingMsg?.id) {
    messageId = existingMsg.id;
  } else {
    const { data: insertedMsg, error: msgErr } = await admin
      .from("email_messages")
      .upsert(
        {
          user_id: userId,
          thread_id: threadId,
          gmail_message_id: rawMsg.id,
          rfc_message_id: rfcMessageId,
          in_reply_to: inReplyTo,
          references_header: referencesHeader,
          direction,
          sender_name:
            direction === "outbound"
              ? "You"
              : fromParsed.name || fromParsed.email,
          sender_email: fromParsed.email || userEmail,
          to_emails: toEmails,
          cc_emails: ccEmails,
          bcc_emails: bccEmails,
          body_text: bodyText,
          sent_at: sentAtIso,
        },
        { onConflict: "user_id,gmail_message_id" }
      )
      .select("id")
      .single();

    if (msgErr || !insertedMsg?.id) return null;
    messageId = insertedMsg.id;

    // Insert attachment metadata rows
    if (attachments.length > 0) {
      await admin.from("email_attachments").insert(
        attachments.map((att) => ({
          user_id: userId,
          message_id: messageId,
          gmail_attachment_id: att.gmailAttachmentId,
          filename: att.filename,
          mime_type: att.mimeType,
          size_bytes: att.sizeBytes,
          kind: att.kind,
        }))
      );
    }
  }

  // Keep linked opportunity synced
  if (effectiveOppId && isNewMessage) {
    await admin
      .from("opportunities")
      .update({
        primary_thread_id: threadId,
        gmail_synced: true,
        last_email_subject: subject,
        last_email_preview: snippet,
        last_activity_at: sentAtIso,
        ...(direction === "inbound" ? { responded: true } : {}),
      })
      .eq("id", effectiveOppId)
      .eq("user_id", userId);
  }

  return {
    threadId,
    messageId,
    isNewMessage,
    direction,
    subject,
    senderName: fromParsed.name || fromParsed.email,
    senderEmail: fromParsed.email,
    bodyText,
    headers,
    opportunityId: effectiveOppId,
    sentAtIso,
  };
}
