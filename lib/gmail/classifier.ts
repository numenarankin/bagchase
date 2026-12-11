import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  generateEmbedding,
  generateOpenRouterText,
  generateStructuredJson,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import type { DetectedEmailSignal, InboxVoiceStyle } from "@/lib/gmail/types";

export interface BounceCheckResult {
  isBounce: boolean;
  reason: string | null;
  bouncedAddress: string | null;
}

/**
 * Deterministic RFC 3464 DSN & mailer-daemon bounce detector.
 */
export function detectBounceMessage(input: {
  fromEmail: string;
  subject: string;
  bodyText: string;
  headers: Record<string, string>;
}): BounceCheckResult {
  const fromLower = input.fromEmail.toLowerCase();
  const subjectLower = input.subject.toLowerCase();
  const bodyLower = input.bodyText.toLowerCase();
  const autoSubmitted = (input.headers["auto-submitted"] ?? "").toLowerCase();
  const contentType = (input.headers["content-type"] ?? "").toLowerCase();

  const isMailerDaemon =
    fromLower.includes("mailer-daemon@") ||
    fromLower.includes("postmaster@") ||
    fromLower.startsWith("mail-delivery") ||
    contentType.includes("multipart/report") ||
    contentType.includes("delivery-status");

  const hasBounceSubject =
    /delivery status notification|undeliverable|mail delivery failed|returned mail|address not found|delivery incomplete|failure notice/i.test(
      subjectLower
    );

  const dsnCodeMatch = /\b5\.\d\.\d\b/.exec(input.bodyText);
  const hasHardBounceBody =
    /address not found|user unknown|mailbox unavailable|does not exist|550\s+5\.1\.1|recipient address rejected|message not delivered|couldn't be delivered/i.test(
      bodyLower
    );

  const isAutoRepliedBounce =
    autoSubmitted.includes("auto-replied") &&
    (hasBounceSubject || hasHardBounceBody || Boolean(dsnCodeMatch));

  if (
    isMailerDaemon ||
    isAutoRepliedBounce ||
    (hasBounceSubject && (hasHardBounceBody || Boolean(dsnCodeMatch)))
  ) {
    // Attempt to extract the bounced recipient email from the DSN text
    const failedRecipientHeader =
      input.headers["x-failed-recipients"] ||
      input.headers["final-recipient"] ||
      "";
    const headerEmailMatch = /([^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+)/.exec(
      failedRecipientHeader
    );
    const bodyEmailMatch =
      /(?:delivered to|recipient|to:?|address)\s+<?([^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+)>?/i.exec(
        input.bodyText
      );

    const bouncedAddress =
      headerEmailMatch?.[1]?.toLowerCase() ??
      bodyEmailMatch?.[1]?.toLowerCase() ??
      null;

    return {
      isBounce: true,
      reason: dsnCodeMatch
        ? `mailer_daemon_dsn_${dsnCodeMatch[0]}`
        : "mailer_daemon_bounce",
      bouncedAddress,
    };
  }

  return { isBounce: false, reason: null, bouncedAddress: null };
}

const ThreadClassificationSchema = z.object({
  category: z.enum([
    "offer",
    "interview",
    "recruiter",
    "warm_intro",
    "rejection",
    "application_ack",
    "other",
  ]),
  needsReply: z.boolean(),
  summary: z.string().max(180),
  suggestedStage: z
    .enum(["Applied", "Outreach", "Interviewing", "Offer", "Lost"])
    .nullable(),
  confidence: z.number().min(0).max(1),
  suggestedReply: z.string().max(1000).default(""),
});

export interface ThreadClassificationResult {
  aiCategory: string;
  needsReply: boolean;
  detectedSignal: DetectedEmailSignal | null;
  suggestedDraft: string;
}

/**
 * Classifies an inbound email thread via OpenRouter `fast` with **ZDR MANDATORY**
 * (`zdr: true` -> `provider: { data_collection: "deny" }`).
 */
export async function classifyInboundThread(params: {
  userId: string;
  subject: string;
  senderName: string;
  senderEmail: string;
  bodyText: string;
  company?: string | null;
  role?: string | null;
  currentStage?: string | null;
}): Promise<ThreadClassificationResult> {
  if (!isOpenRouterConfigured()) {
    return {
      aiCategory: "other",
      needsReply: true,
      detectedSignal: null,
      suggestedDraft: "",
    };
  }

  try {
    const { object } = await generateStructuredJson({
      tier: "fast",
      zdr: true, // MANDATORY Zero Data Retention for Gmail data
      userId: params.userId,
      feature: "gmail_thread_classifier",
      schema: ThreadClassificationSchema,
      schemaName: "GmailThreadClassification",
      maxOutputTokens: 4096,
      system:
        "You classify inbound job-search emails for a candidate's CRM. Identify stage signals (Offer, Interviewing, Lost) conservatively, flag whether the candidate needs to reply, and draft a concise, warm plain-text reply if a reply is warranted.",
      prompt: [
        `From: ${params.senderName} <${params.senderEmail}>`,
        `Subject: ${params.subject}`,
        params.company ? `Linked Company: ${params.company}` : "",
        params.role ? `Linked Role: ${params.role}` : "",
        params.currentStage ? `Current Stage: ${params.currentStage}` : "",
        ``,
        `Message Body:`,
        params.bodyText.slice(0, 4000),
      ]
        .filter(Boolean)
        .join("\n"),
    });

    const detectedSignal: DetectedEmailSignal | null =
      object.suggestedStage || object.category !== "other"
        ? {
            summary: object.summary,
            suggestedStage: object.suggestedStage ?? undefined,
            applied: false,
            confidence: object.confidence,
          }
        : null;

    return {
      aiCategory: object.category,
      needsReply: object.needsReply,
      detectedSignal,
      suggestedDraft: object.suggestedReply.trim(),
    };
  } catch {
    return {
      aiCategory: "other",
      needsReply: true,
      detectedSignal: null,
      suggestedDraft: "",
    };
  }
}

/**
 * Generates a contextual AI reply draft using OpenRouter `deep` with **ZDR MANDATORY**
 * conditioned on `agent_memory_rules (category='outbound_voice')` and top-3 similar sent
 * emails from `match_sent_outreach` (`pgvector`).
 */
export async function generateAiReplyDraft(params: {
  supabase: SupabaseClient;
  userId: string;
  threadId: string;
  voiceStyle: InboxVoiceStyle;
  instruction?: string | null;
}): Promise<{ draft: string; modelId: string }> {
  const { supabase, userId, threadId, voiceStyle } = params;

  const [threadRes, messagesRes, voiceRulesRes, profileRes] = await Promise.all([
    supabase
      .from("email_threads")
      .select("id, subject, from_name, from_email, opportunity_id")
      .eq("id", threadId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("email_messages")
      .select("direction, sender_name, sender_email, body_text, sent_at")
      .eq("thread_id", threadId)
      .eq("user_id", userId)
      .order("sent_at", { ascending: true })
      .limit(12),
    supabase
      .from("agent_memory_rules")
      .select("summary, sentiment")
      .eq("user_id", userId)
      .eq("category", "outbound_voice")
      .eq("active", true)
      .order("evidence_count", { ascending: false })
      .limit(10),
    supabase
      .from("profiles")
      .select("full_name, headline")
      .eq("id", userId)
      .maybeSingle(),
  ]);

  const thread = threadRes.data;
  if (!thread) {
    throw new Error("Thread not found.");
  }

  let opportunityContext = "";
  if (thread.opportunity_id) {
    const { data: opp } = await supabase
      .from("opportunities")
      .select("company, role, stage, location")
      .eq("id", thread.opportunity_id)
      .maybeSingle();
    if (opp) {
      opportunityContext = `${opp.company} — ${opp.role} (Stage: ${opp.stage})`;
    }
  }

  const messages = messagesRes.data ?? [];
  const transcript = messages
    .map(
      (m) =>
        `[${m.direction.toUpperCase()} · ${m.sender_name} <${m.sender_email}>]\n${m.body_text.slice(0, 1800)}`
    )
    .join("\n\n---\n\n");

  // Few-shot retrieval via pgvector `match_sent_outreach` (ZDR enforced)
  let fewShots = "";
  try {
    const queryVec = await generateEmbedding(
      `${thread.subject}\n${messages[messages.length - 1]?.body_text.slice(0, 600) ?? ""}`,
      { userId, feature: "inbox_ai_reply_fewshot", zdr: true }
    );
    const { data: matched } = await supabase.rpc("match_sent_outreach", {
      p_user_id: userId,
      p_query_embedding: toPgVectorLiteral(queryVec),
      p_match_count: 3,
    });
    if (Array.isArray(matched) && matched.length > 0) {
      fewShots = matched
        .map((m, i) => `Sent Example ${i + 1}:\n${String(m.final_body ?? "")}`)
        .join("\n---\n");
    }
  } catch {
    // Non-fatal
  }

  const styleGuide: Record<InboxVoiceStyle, string> = {
    Crisp: "Direct, concise, zero fluff (60–110 words).",
    Warm: "Friendly, appreciative, natural warmth while staying professional (75–130 words).",
    Executive:
      "Poised, high-trust executive partner tone—proactive, clear on logistics and next steps (80–130 words).",
  };

  const voiceRules = (voiceRulesRes.data ?? [])
    .map((r) => `- (${r.sentiment}) ${r.summary}`)
    .join("\n");

  const candidateName = profileRes.data?.full_name?.trim() || "Me";

  const result = await generateOpenRouterText({
    tier: "deep",
    zdr: true, // MANDATORY Zero Data Retention for Gmail data
    userId,
    feature: "inbox_ai_reply",
    temperature: 0.4,
    maxOutputTokens: 4096,
    system: [
      `You are drafting a plain-text Gmail reply for ${candidateName}.`,
      `Voice style requested: ${voiceStyle} — ${styleGuide[voiceStyle]}`,
      `Output ONLY the email body text (no subject line, no markdown fences, no commentary).`,
      `Never fabricate dates, offers, or details not in the thread.`,
    ].join("\n"),
    prompt: [
      `Subject: ${thread.subject}`,
      opportunityContext ? `Linked Role: ${opportunityContext}` : "",
      voiceRules ? `Learned Voice Rules:\n${voiceRules}` : "",
      fewShots ? `User's Sent Email Style Examples:\n${fewShots}` : "",
      params.instruction?.trim()
        ? `User Steering Note: ${params.instruction.trim()}`
        : "",
      ``,
      `Conversation History:`,
      transcript || `(No prior messages; reply to ${thread.from_name} <${thread.from_email}>)`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  });

  return {
    draft: result.text.trim(),
    modelId: result.modelId,
  };
}

/**
 * Generates a concise follow-up bump draft for stalled threads via OpenRouter `deep` (ZDR).
 */
export async function generateFollowUpBumpDraft(params: {
  userId: string;
  recipientName: string;
  subject: string;
  lastMessageSnippet: string;
  company?: string | null;
  role?: string | null;
}): Promise<string> {
  const firstName = params.recipientName.split(/\s+/)[0] || "there";
  if (!isOpenRouterConfigured()) {
    return `Hi ${firstName},\n\nJust wanted to bump this to the top of your inbox in case it got buried this week. Still very interested in ${params.role || "the role"}${params.company ? ` at ${params.company}` : ""} and happy to share any additional details.\n\nBest,`;
  }

  try {
    const res = await generateOpenRouterText({
      tier: "deep",
      zdr: true, // MANDATORY Zero Data Retention
      userId: params.userId,
      feature: "followup_nudge_draft",
      temperature: 0.35,
      maxOutputTokens: 4096,
      system:
        "Write a polite, concise 40–65 word plain-text follow-up email bump. Output ONLY the email body.",
      prompt: [
        `Recipient: ${params.recipientName}`,
        `Subject: ${params.subject}`,
        params.company ? `Company: ${params.company}` : "",
        params.role ? `Role: ${params.role}` : "",
        `Previous snippet: ${params.lastMessageSnippet}`,
      ]
        .filter(Boolean)
        .join("\n"),
    });
    return res.text.trim();
  } catch {
    return `Hi ${firstName},\n\nChecking back in on my note below—would love to connect whenever you have a moment.\n\nBest,`;
  }
}
