import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  generateEmbedding,
  generateStructuredJson,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import type { AffinityReason, FollowupDraft } from "@/lib/gmail/types";

const OutboundDraftBundleSchema = z.object({
  subject: z.string().min(3).max(160),
  touch1Body: z.string().min(20).max(2000),
  touch2DelayDays: z.number().int().min(2).max(6).default(3),
  touch2Body: z.string().min(15).max(900),
  touch3DelayDays: z.number().int().min(5).max(12).default(7),
  touch3Body: z.string().min(15).max(900),
  companionLinkedinDm: z.string().min(15).max(480),
});

export interface GeneratedOutboundBundle {
  subject: string;
  body: string;
  followupDrafts: FollowupDraft[];
  companionLinkedinDm: string;
  mode: "direct" | "warm-intro" | "referral" | "shared-affinity" | "follow-up";
  usedFewShotCount: number;
  usedVoiceRuleCount: number;
}

export interface GenerateOutboundDraftInput {
  supabase: SupabaseClient;
  userId: string;
  opportunityId?: string | null;
  targetContactId: string;
  recipientContactId?: string | null;
  hint?: string | null;
}

function inferOutreachMode(
  connectionTier: string | null | undefined,
  hasBridge: boolean
): "direct" | "warm-intro" | "referral" | "shared-affinity" {
  if (hasBridge || connectionTier === "inferred_2nd_bridge") return "warm-intro";
  if (connectionTier === "direct_1st") return "referral";
  if (connectionTier === "shared_affinity") return "shared-affinity";
  return "direct";
}

function buildDeterministicFallback(ctx: {
  candidateFirstName: string;
  recipientFirstName: string;
  company: string;
  role: string;
  affinityLead?: string;
  hookLead?: string;
  mode: "direct" | "warm-intro" | "referral" | "shared-affinity";
}): GeneratedOutboundBundle {
  const opener = ctx.affinityLead
    ? `${ctx.affinityLead} — I noticed ${ctx.company} is hiring a ${ctx.role} and wanted to reach out directly.`
    : ctx.hookLead
      ? `Congrats on ${ctx.hookLead}. I saw ${ctx.company} is hiring a ${ctx.role} and wanted to reach out directly.`
      : `I saw ${ctx.company} is hiring a ${ctx.role} and wanted to reach out directly.`;

  const subject = ctx.affinityLead
    ? `${ctx.affinityLead.split("·")[0]?.trim()} — ${ctx.role} at ${ctx.company}`
    : `${ctx.role} at ${ctx.company}`;

  const body = [
    `Hi ${ctx.recipientFirstName},`,
    ``,
    opener,
    ``,
    `I specialize in supporting senior executives remotely—owning complex calendars, board prep, travel logistics, and cross-functional follow-through so leadership stays focused on highest-leverage priorities.`,
    ``,
    `Would you be open to a quick 10-minute chat this week? Happy to send over my resume or connect with whoever is running the search.`,
    ``,
    `Best,`,
    ctx.candidateFirstName,
  ].join("\n");

  const touch2Body = [
    `Hi ${ctx.recipientFirstName},`,
    ``,
    `Bumping this in case it got buried this week — still very excited about the ${ctx.role} opening at ${ctx.company} and would love to be helpful however makes sense.`,
    ``,
    `Best,`,
    ctx.candidateFirstName,
  ].join("\n");

  const touch3Body = [
    `Hi ${ctx.recipientFirstName},`,
    ``,
    `Last quick note from me so I don't crowd your inbox. If the ${ctx.role} search is with someone else on your team, I'd be grateful for a pointer—otherwise wishing you and the ${ctx.company} team a great quarter.`,
    ``,
    `Best,`,
    ctx.candidateFirstName,
  ].join("\n");

  const companionLinkedinDm = ctx.affinityLead
    ? `Hi ${ctx.recipientFirstName} — ${ctx.affinityLead.toLowerCase()}! Just sent a quick note to your email regarding the ${ctx.role} opening at ${ctx.company}. Would love to connect here as well.`
    : `Hi ${ctx.recipientFirstName} — saw ${ctx.company} is hiring for ${ctx.role} and sent a brief note via email. Would love to connect here as well.`;

  return {
    subject,
    body,
    followupDrafts: [
      { stepIndex: 1, delayDays: 3, kind: "in_thread_bump", body: touch2Body },
      { stepIndex: 2, delayDays: 7, kind: "close_loop", body: touch3Body },
    ],
    companionLinkedinDm,
    mode: ctx.mode,
    usedFewShotCount: 0,
    usedVoiceRuleCount: 0,
  };
}

/**
 * Generates a ready-to-send Touch 1 email, Touch 2 & 3 follow-ups, and Companion LinkedIn DM
 * using OpenRouter `deep` (`zdr: true`), conditioned on:
 * - Exa `company_profiles.outreach_hooks`
 * - `contacts.affinity_reasons` & 4-tier connection context (e.g., SMU opener)
 * - Active `agent_memory_rules (category = 'outbound_voice')`
 * - Top 3 similar actually-sent emails via `match_sent_outreach` `pgvector` RPC
 */
export async function generateOutboundDraftBundle(
  input: GenerateOutboundDraftInput
): Promise<GeneratedOutboundBundle> {
  const { supabase, userId } = input;

  const [
    profileRes,
    configRes,
    voiceRulesRes,
    targetContactRes,
    recipientContactRes,
    opportunityRes,
    resumeRes,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, headline, location, affiliations")
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("search_configs")
      .select("prose_tone, avoid_phrases, elevator_pitch, dream_job_prompt")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("agent_memory_rules")
      .select("summary, sentiment, evidence_count")
      .eq("user_id", userId)
      .eq("category", "outbound_voice")
      .eq("active", true)
      .order("evidence_count", { ascending: false })
      .limit(12),
    supabase
      .from("contacts")
      .select(
        "id, name, title, company, company_domain, persona, connection_tier, affinity_score, affinity_reasons, shared_context, signals, preferred_bridge_id"
      )
      .eq("id", input.targetContactId)
      .eq("user_id", userId)
      .maybeSingle(),
    input.recipientContactId && input.recipientContactId !== input.targetContactId
      ? supabase
          .from("contacts")
          .select("id, name, title, company, shared_context")
          .eq("id", input.recipientContactId)
          .eq("user_id", userId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    input.opportunityId
      ? supabase
          .from("opportunities")
          .select(
            "id, company, company_domain, role, location, remote_verification, employment_type, healthcare_status, strengths, connection_summary"
          )
          .eq("id", input.opportunityId)
          .eq("user_id", userId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("resume_variants")
      .select("summary, highlights, skills")
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const targetContact = targetContactRes.data;
  if (!targetContact) {
    throw new Error("Target contact not found.");
  }

  const recipientContact = recipientContactRes.data ?? targetContact;
  const opportunity = opportunityRes.data;
  const companyName = opportunity?.company || targetContact.company || "your team";
  const companyDomain =
    opportunity?.company_domain || targetContact.company_domain || "";
  const roleTitle = opportunity?.role || "Executive Assistant";

  // Load Exa company_profiles hooks if domain exists
  let companyHooks: string[] = [];
  let companySummary = "";
  if (companyDomain) {
    const { data: companyProfile } = await supabase
      .from("company_profiles")
      .select("summary, outreach_hooks, recent_signals")
      .eq("company_domain", companyDomain.toLowerCase())
      .maybeSingle();

    if (companyProfile) {
      companySummary = companyProfile.summary ?? "";
      if (Array.isArray(companyProfile.outreach_hooks)) {
        companyHooks = companyProfile.outreach_hooks
          .map((h) => (typeof h === "string" ? h : JSON.stringify(h)))
          .filter(Boolean)
          .slice(0, 4);
      }
      if (companyHooks.length === 0 && Array.isArray(companyProfile.recent_signals)) {
        companyHooks = companyProfile.recent_signals
          .map((s) => (typeof s === "string" ? s : JSON.stringify(s)))
          .filter(Boolean)
          .slice(0, 3);
      }
    }
  }

  const affinityReasons: AffinityReason[] = Array.isArray(
    targetContact.affinity_reasons
  )
    ? (targetContact.affinity_reasons as AffinityReason[])
    : [];
  const contactSignals: string[] = Array.isArray(targetContact.signals)
    ? targetContact.signals.map((s) => (typeof s === "string" ? s : String(s)))
    : [];

  const hasBridge = recipientContact.id !== targetContact.id;
  const mode = inferOutreachMode(targetContact.connection_tier, hasBridge);

  const candidateName = profileRes.data?.full_name?.trim() || "Candidate";
  const candidateFirstName = candidateName.split(/\s+/)[0] || candidateName;
  const recipientFirstName =
    recipientContact.name.trim().split(/\s+/)[0] || recipientContact.name;

  // Fallback gracefully when OpenRouter is not configured yet
  if (!isOpenRouterConfigured()) {
    return buildDeterministicFallback({
      candidateFirstName,
      recipientFirstName,
      company: companyName,
      role: roleTitle,
      affinityLead: affinityReasons[0]?.label,
      hookLead: companyHooks[0],
      mode,
    });
  }

  // Retrieve top-3 similar sent emails via pgvector `match_sent_outreach` RPC
  let similarSent: Array<{
    final_subject: string;
    final_body: string;
    mode: string;
  }> = [];
  try {
    const querySeed = `${mode} outreach for ${roleTitle} at ${companyName} to ${recipientContact.title}. ${affinityReasons.map((a) => a.label).join(" ")} ${companyHooks.slice(0, 2).join(" ")}`;
    const queryVec = await generateEmbedding(querySeed, {
      userId,
      feature: "outbound_fewshot_query",
      zdr: true,
    });
    const { data: matched } = await supabase.rpc("match_sent_outreach", {
      p_user_id: userId,
      p_query_embedding: toPgVectorLiteral(queryVec),
      p_match_count: 3,
    });
    if (Array.isArray(matched)) {
      similarSent = matched.slice(0, 3).map((m) => ({
        final_subject: String(m.final_subject ?? ""),
        final_body: String(m.final_body ?? ""),
        mode: String(m.mode ?? "direct"),
      }));
    }
  } catch {
    // Few-shot retrieval is best-effort
  }

  const voiceRules = voiceRulesRes.data ?? [];
  const avoidPhrases = configRes.data?.avoid_phrases ?? [];

  const promptParts = [
    `CANDIDATE:`,
    `- Name: ${candidateName}`,
    `- Headline: ${profileRes.data?.headline || "Executive Assistant"}`,
    `- Elevator pitch: ${configRes.data?.elevator_pitch || resumeRes.data?.summary || ""}`,
    `- Key highlights: ${(resumeRes.data?.highlights ?? []).slice(0, 4).join(" | ")}`,
    `- Preferred tone: ${configRes.data?.prose_tone || "Warm & Direct"}`,
    avoidPhrases.length > 0 ? `- Avoid these phrases: ${avoidPhrases.join(", ")}` : "",
    ``,
    `TARGET ROLE & COMPANY:`,
    `- Company: ${companyName}`,
    `- Role: ${roleTitle}`,
    opportunity?.strengths?.length
      ? `- Fit strengths: ${opportunity.strengths.slice(0, 3).join("; ")}`
      : "",
    companySummary ? `- Company summary: ${companySummary}` : "",
    companyHooks.length > 0
      ? `- Exa Research Hooks:\n${companyHooks.map((h) => `  * ${h}`).join("\n")}`
      : "",
    ``,
    `RECIPIENT & CONNECTION CONTEXT:`,
    `- Mode: ${mode}`,
    hasBridge
      ? `- Recipient (1st-degree bridge): ${recipientContact.name} (${recipientContact.title} at ${recipientContact.company}) — asking for a warm intro to ${targetContact.name} (${targetContact.title} at ${companyName}).`
      : `- Recipient: ${targetContact.name} (${targetContact.title} at ${companyName}, persona=${targetContact.persona ?? "decision_maker"})`,
    `- Connection Tier: ${targetContact.connection_tier}`,
    affinityReasons.length > 0
      ? `- Shared Affinities (USE THIS NATURALLY IN OPENER): ${affinityReasons.map((a) => `${a.label}${a.detail ? ` (${a.detail})` : ""}`).join("; ")}`
      : "",
    targetContact.shared_context ? `- Shared context: ${targetContact.shared_context}` : "",
    contactSignals.length > 0
      ? `- Contact signals: ${contactSignals.slice(0, 3).join("; ")}`
      : "",
    ``,
    voiceRules.length > 0
      ? `LEARNED OUTBOUND VOICE RULES (HIGH PRIORITY — FOLLOW STRICTLY):\n${voiceRules.map((r) => `- (${r.sentiment}) ${r.summary}`).join("\n")}`
      : "",
    similarSent.length > 0
      ? `USER'S PAST ACTUALLY-SENT EMAILS (MIRROR THIS VOICE, LENGTH, AND CADENCE):\n${similarSent
          .map(
            (s, i) =>
              `Example ${i + 1} (${s.mode}):\nSubject: ${s.final_subject}\n${s.final_body}`
          )
          .join("\n---\n")}`
      : "",
    input.hint?.trim() ? `\nUSER STEERING INSTRUCTION: ${input.hint.trim()}` : "",
  ].filter(Boolean);

  const { object } = await generateStructuredJson({
    tier: "deep",
    zdr: true,
    userId,
    feature: "outbound_draft_bundle",
    schema: OutboundDraftBundleSchema,
    schemaName: "OutboundDraftBundle",
    temperature: 0.45,
    maxOutputTokens: 4096,
    system: [
      "You are an elite personal outbound ghostwriter for a senior Executive Assistant / Operations job search.",
      "Write plain-text-only emails that read like a sharp, warm human sent them from personal Gmail.",
      "Rules:",
      "- Touch 1: 70–115 words. Open immediately with the shared affinity (e.g., SMU) or specific Exa hook—never generic fluff like 'I hope this email finds you well'. Plain text only, no bullet bloat, low-friction CTA.",
      "- Touch 2 (Day 3–4 in-thread bump): 35–55 words. Friendly, brief, adds one crisp proof point or angle.",
      "- Touch 3 (Day 7–8 close-the-loop): 30–50 words. Gracious, zero-pressure close or offer to connect with whoever owns the search.",
      "- Companion LinkedIn DM: <= 280 characters. Casual, references the email naturally without sounding automated.",
      "- Never fabricate employers, metrics, or shared connections not listed in the prompt.",
    ].join("\n"),
    prompt: promptParts.join("\n"),
  });

  return {
    subject: object.subject.trim(),
    body: object.touch1Body.trim(),
    followupDrafts: [
      {
        stepIndex: 1,
        delayDays: object.touch2DelayDays,
        kind: "in_thread_bump",
        body: object.touch2Body.trim(),
      },
      {
        stepIndex: 2,
        delayDays: object.touch3DelayDays,
        kind: "close_loop",
        body: object.touch3Body.trim(),
      },
    ],
    companionLinkedinDm: object.companionLinkedinDm.trim(),
    mode,
    usedFewShotCount: similarSent.length,
    usedVoiceRuleCount: voiceRules.length,
  };
}
