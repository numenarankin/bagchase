import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshOpportunityConnectionTiers } from "@/lib/network/affinity";
import { computeInitials, normalizeDomain } from "@/lib/network/data";

export interface GmailMineResult {
  scannedMessages: number;
  correspondentsFound: number;
  createdCount: number;
  updatedCount: number;
  relationshipsCreated: number;
  updatedOpportunities: number;
}

const AUTOMATED_LOCAL_PART_RE =
  /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|alerts?|updates?|newsletter|digest|billing|invoices?|receipts?|support|help|info|hello|team|admin|automated|calendar-notification|bounce|bounces|feedback|marketing|promo|offers?|jobs-noreply|invitations?|messages-noreply)/i;

const AUTOMATED_DOMAIN_RE =
  /(greenhouse\.io|greenhouse-mail\.io|ashbyhq\.com|lever\.co|hire\.lever\.co|myworkday\.com|icims\.com|smartrecruiters\.com|bamboohr\.com|workablemail\.com|rippling\.com|linkedin\.com|indeed\.com|glassdoor\.com|calendly\.com|docusign\.net|stripe\.com|github\.com|vercel\.com|google\.com|amazonses\.com|mailchimp\.com|sendgrid\.net|hubspot\.com|intercom-mail\.com|zendesk\.com|slack\.com|notion\.so)$/i;

function isHumanEmail(email: string, userEmails: Set<string>): boolean {
  const lower = email.trim().toLowerCase();
  if (!lower || !lower.includes("@") || userEmails.has(lower)) return false;
  const [localPart, domain] = lower.split("@");
  if (!localPart || !domain || !domain.includes(".")) return false;
  if (AUTOMATED_LOCAL_PART_RE.test(localPart)) return false;
  if (AUTOMATED_DOMAIN_RE.test(domain)) return false;
  if (localPart.includes("+") && localPart.length > 32) return false;
  return true;
}

function guessNameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const cleaned = local
    .replace(/[._-]+/g, " ")
    .replace(/\d+/g, "")
    .trim();
  if (!cleaned) return email.split("@")[0] ?? "Contact";
  return cleaned
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function guessCompanyFromDomain(domain: string | null): string {
  if (!domain) return "";
  const root = domain.split(".")[0] ?? "";
  if (!root) return "";
  return root.charAt(0).toUpperCase() + root.slice(1);
}

interface CorrespondentStats {
  email: string;
  name: string;
  inboundCount: number;
  outboundCount: number;
  lastSentAt: string;
  threadIds: Set<string>;
}

/**
 * Mines synced Gmail messages in Supabase (`email_messages`) to extract:
 * 1. Real 1st-degree human correspondents with recency & bidirectional frequency `strength` (0–100)
 * 2. Multi-party CC/intro thread bridges in `contact_relationships (source = 'gmail_cc')`
 * 3. Refreshed opportunity connection tiers
 */
export async function mineGmailCorrespondents(
  supabase: SupabaseClient,
  userId: string
): Promise<GmailMineResult> {
  // Collect user's own email addresses to exclude
  const [profileRes, gmailIntegRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("reply_to_email")
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("connected_integrations")
      .select("external_email")
      .eq("user_id", userId)
      .eq("provider", "gmail")
      .maybeSingle(),
  ]);

  const userEmails = new Set<string>();
  if (profileRes.data?.reply_to_email) {
    userEmails.add(String(profileRes.data.reply_to_email).trim().toLowerCase());
  }
  if (gmailIntegRes.data?.external_email) {
    userEmails.add(
      String(gmailIntegRes.data.external_email).trim().toLowerCase()
    );
  }

  // Paginate synced email_messages (safe for large mailboxes)
  const PAGE_SIZE = 500;
  const MAX_MESSAGES = 5000;
  let offset = 0;
  let scannedMessages = 0;

  const correspondents = new Map<string, CorrespondentStats>();
  const threadParticipants = new Map<string, Set<string>>();

  while (scannedMessages < MAX_MESSAGES) {
    const { data: messages, error } = await supabase
      .from("email_messages")
      .select(
        "thread_id, direction, sender_name, sender_email, to_emails, cc_emails, is_bounce, sent_at"
      )
      .eq("user_id", userId)
      .order("sent_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error || !Array.isArray(messages) || messages.length === 0) {
      break;
    }

    scannedMessages += messages.length;

    for (const msg of messages) {
      if (msg.is_bounce) continue;
      const threadId = String(msg.thread_id ?? "");
      const sentAt = String(msg.sent_at ?? new Date().toISOString());
      const direction = String(msg.direction ?? "inbound");
      const senderEmail = String(msg.sender_email ?? "").trim().toLowerCase();
      const senderName = String(msg.sender_name ?? "").trim();

      if (direction === "outbound" && senderEmail) {
        userEmails.add(senderEmail);
      }

      const participantsInMsg = new Set<string>();

      const recordParticipant = (
        rawEmail: string,
        displayName: string | null,
        isInbound: boolean
      ) => {
        const clean = rawEmail.trim().toLowerCase();
        if (!isHumanEmail(clean, userEmails)) return;
        participantsInMsg.add(clean);

        const existing = correspondents.get(clean);
        const usableName =
          displayName &&
          displayName.length >= 2 &&
          !displayName.includes("@")
            ? displayName
            : null;

        if (existing) {
          if (isInbound) existing.inboundCount++;
          else existing.outboundCount++;
          if (usableName && existing.name.includes("@")) {
            existing.name = usableName;
          }
          if (Date.parse(sentAt) > Date.parse(existing.lastSentAt)) {
            existing.lastSentAt = sentAt;
          }
          if (threadId) existing.threadIds.add(threadId);
        } else {
          correspondents.set(clean, {
            email: clean,
            name: usableName || guessNameFromEmail(clean),
            inboundCount: isInbound ? 1 : 0,
            outboundCount: isInbound ? 0 : 1,
            lastSentAt: sentAt,
            threadIds: threadId ? new Set([threadId]) : new Set(),
          });
        }
      };

      if (direction === "inbound") {
        recordParticipant(senderEmail, senderName, true);
      }

      const toList = Array.isArray(msg.to_emails) ? msg.to_emails : [];
      const ccList = Array.isArray(msg.cc_emails) ? msg.cc_emails : [];

      for (const recipient of [...toList, ...ccList]) {
        if (typeof recipient === "string") {
          // Only actual inbound senders prove address deliverability; recipients on
          // inbound or outbound messages are recorded with isInbound = false.
          recordParticipant(recipient, null, false);
        }
      }

      if (threadId && participantsInMsg.size > 0) {
        const set = threadParticipants.get(threadId) ?? new Set<string>();
        for (const p of participantsInMsg) set.add(p);
        threadParticipants.set(threadId, set);
      }
    }

    if (messages.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  if (correspondents.size === 0) {
    return {
      scannedMessages,
      correspondentsFound: 0,
      createdCount: 0,
      updatedCount: 0,
      relationshipsCreated: 0,
      updatedOpportunities: 0,
    };
  }

  // Paginate existing contacts to perform idempotent merge by email
  const existingByEmail = new Map<
    string,
    {
      id: string;
      sources: string[];
      emailVerificationStatus: string;
      company: string;
      strength: number;
    }
  >();

  let contactOffset = 0;
  while (true) {
    const { data: rows, error } = await supabase
      .from("contacts")
      .select(
        "id, email, sources, email_verification_status, company, strength"
      )
      .eq("user_id", userId)
      .not("email", "is", null)
      .range(contactOffset, contactOffset + 999);

    if (error || !Array.isArray(rows) || rows.length === 0) break;
    for (const row of rows) {
      const em = String(row.email ?? "").trim().toLowerCase();
      if (!em) continue;
      existingByEmail.set(em, {
        id: String(row.id),
        sources: Array.isArray(row.sources) ? (row.sources as string[]) : [],
        emailVerificationStatus: String(
          row.email_verification_status ?? "unverified"
        ),
        company: String(row.company ?? ""),
        strength: Number(row.strength ?? 50),
      });
    }
    if (rows.length < 1000) break;
    contactOffset += 1000;
  }

  const nowMs = Date.now();
  const contactIdByEmail = new Map<string, string>();
  let createdCount = 0;
  let updatedCount = 0;

  for (const stats of correspondents.values()) {
    const totalMsgs = stats.inboundCount + stats.outboundCount;
    const isBidirectional = stats.inboundCount > 0 && stats.outboundCount > 0;
    const ageDays = Math.max(
      0,
      (nowMs - Date.parse(stats.lastSentAt)) / (1000 * 60 * 60 * 24)
    );
    const recencyPoints =
      ageDays <= 14 ? 26 : ageDays <= 60 ? 20 : ageDays <= 180 ? 12 : 6;
    const freqPoints = Math.min(28, totalMsgs * 4);
    const biBonus = isBidirectional ? 16 : 0;
    const strength = Math.min(98, Math.max(45, 32 + recencyPoints + freqPoints + biBonus));

    const domain = normalizeDomain(stats.email);
    const companyGuess = guessCompanyFromDomain(domain);
    const existing = existingByEmail.get(stats.email);

    if (existing) {
      contactIdByEmail.set(stats.email, existing.id);
      const mergedSources = Array.from(new Set([...existing.sources, "gmail"]));
      // Only mark an email `valid` when we have actual inbound history from that sender.
      // NEVER overwrite `invalid` or `bounced` on outbound-only history.
      const nextVerification =
        existing.emailVerificationStatus === "bounced"
          ? "bounced"
          : stats.inboundCount > 0
            ? "valid"
            : existing.emailVerificationStatus;

      const { error } = await supabase
        .from("contacts")
        .update({
          connection_tier: "direct_1st",
          strength: Math.max(existing.strength, strength),
          email_verification_status: nextVerification,
          company: existing.company || companyGuess,
          company_domain: domain ?? undefined,
          last_touchpoint_at: stats.lastSentAt,
          last_touchpoint_label: `Gmail · ${totalMsgs} message${totalMsgs === 1 ? "" : "s"}`,
          sources: mergedSources,
        })
        .eq("id", existing.id)
        .eq("user_id", userId);

      if (!error) updatedCount++;
    } else {
      const { data: inserted, error } = await supabase
        .from("contacts")
        .insert({
          user_id: userId,
          name: stats.name,
          initials: computeInitials(stats.name),
          title: "",
          company: companyGuess,
          company_domain: domain,
          target_company: companyGuess || null,
          connection_tier: "direct_1st",
          affinity_score: strength,
          affinity_reasons: [
            {
              kind: "direct_colleague",
              label: "Gmail Correspondent",
              detail: `${totalMsgs} synced Gmail message${totalMsgs === 1 ? "" : "s"}`,
            },
          ],
          role_category: "Warm Bridge",
          persona: "warm_bridge",
          strength,
          shared_context: `Gmail correspondent (${totalMsgs} message${totalMsgs === 1 ? "" : "s"})`,
          email: stats.email,
          email_verification_status: stats.inboundCount > 0 ? "valid" : "unverified",
          last_touchpoint_at: stats.lastSentAt,
          last_touchpoint_label: `Gmail · ${totalMsgs} message${totalMsgs === 1 ? "" : "s"}`,
          source: "gmail",
          sources: ["gmail"],
          signals: [
            isBidirectional
              ? `Bidirectional Gmail history (${stats.inboundCount} received, ${stats.outboundCount} sent)`
              : `Synced from Gmail (${totalMsgs} message${totalMsgs === 1 ? "" : "s"})`,
          ],
        })
        .select("id")
        .single();

      if (!error && inserted?.id) {
        contactIdByEmail.set(stats.email, String(inserted.id));
        createdCount++;
      }
    }
  }

  // Create CC / intro thread relationships for threads with 2–6 human participants
  let relationshipsCreated = 0;
  const relPairsSeen = new Set<string>();

  for (const participants of threadParticipants.values()) {
    if (participants.size < 2 || participants.size > 6) continue;
    const ids = Array.from(participants)
      .map((em) => contactIdByEmail.get(em))
      .filter((id): id is string => Boolean(id));

    if (ids.length < 2) continue;

    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i];
        const b = ids[j];
        if (a === b) continue;
        const key = `${a}::${b}`;
        if (relPairsSeen.has(key)) continue;
        relPairsSeen.add(key);

        const { error } = await supabase.from("contact_relationships").upsert(
          {
            user_id: userId,
            bridge_contact_id: a,
            target_contact_id: b,
            weight: 78,
            relation_label: "Co-participants on Gmail thread (CC / intro)",
            source: "gmail_cc",
            confidence: 85,
          },
          { onConflict: "user_id,bridge_contact_id,target_contact_id" }
        );
        if (!error) relationshipsCreated++;
      }
    }
  }

  const { updatedOpportunities } = await refreshOpportunityConnectionTiers(
    supabase,
    userId
  );

  return {
    scannedMessages,
    correspondentsFound: correspondents.size,
    createdCount,
    updatedCount,
    relationshipsCreated,
    updatedOpportunities,
  };
}
