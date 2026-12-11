import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  generateEmbedding,
  generateStructuredJson,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import { requireNetworkUser } from "@/lib/network/auth-helper";
import {
  mapDbContactToNetworkContact,
  type DbContactRow,
} from "@/lib/network/data";
import type {
  NetworkContact,
  OutreachMode,
  VoiceProfile,
} from "@/lib/network/types";

const draftRequestSchema = z.object({
  contactId: z.string().uuid("Invalid contact ID."),
  bridgeId: z.string().uuid().optional().nullable(),
  opportunityId: z.string().uuid().optional().nullable(),
  mode: z
    .enum(["direct", "warm-intro", "referral", "shared-affinity", "follow-up"])
    .optional(),
  voiceProfile: z
    .enum(["Crisp Operator", "Warm & Direct", "Executive Brief"])
    .optional()
    .default("Warm & Direct"),
});

const aiDraftSchema = z.object({
  subject: z.string().min(3).max(160),
  body: z.string().min(20).max(2400),
  companionLinkedinDm: z.string().min(10).max(900),
  hookUsed: z.string().default(""),
});

function buildDeterministicDraft(params: {
  candidateFirstName: string;
  target: NetworkContact;
  bridge: NetworkContact | null;
  mode: OutreachMode;
  voice: VoiceProfile;
  companyHook: string;
  targetRole: string;
}): {
  subject: string;
  body: string;
  companionLinkedinDm: string;
  hookUsed: string;
} {
  const {
    candidateFirstName,
    target,
    bridge,
    mode,
    voice,
    companyHook,
    targetRole,
  } = params;
  const targetFirst = target.name.split(" ")[0] ?? target.name;
  const roleLabel = targetRole || target.targetRole || "Executive Assistant";
  const company = target.targetCompany || target.company;
  const topAffinity = target.affinityReasons[0];
  const signoff =
    voice === "Executive Brief"
      ? `Best regards,\n${candidateFirstName}`
      : voice === "Warm & Direct"
        ? `Warmly,\n${candidateFirstName}`
        : `Best,\n${candidateFirstName}`;

  if (mode === "warm-intro" && bridge) {
    const bridgeFirst = bridge.name.split(" ")[0] ?? bridge.name;
    const hookUsed = `2nd-degree bridge via ${bridge.name}`;
    return {
      subject: `Quick intro to ${target.name} at ${company}?`,
      body: `Hi ${bridgeFirst},\n\nHope you're doing well! I noticed ${company} is hiring for a ${roleLabel} role and saw you're connected with ${target.name} (${target.title}).\n\n${companyHook ? `${companyHook} ` : ""}If you're comfortable, would you be open to making a quick double opt-in intro to ${targetFirst}? Happy to send a 2-sentence forwardable blurb + resume so it takes 10 seconds.\n\nNo pressure at all either way.\n\n${signoff}`,
      companionLinkedinDm: `Hi ${bridgeFirst} — saw you know ${target.name} at ${company}. I'm exploring their ${roleLabel} role and would love a quick double opt-in intro if you're comfortable. Happy to send a short blurb!`,
      hookUsed,
    };
  }

  if (mode === "shared-affinity" || (target.connectionTier === "shared_affinity" && topAffinity)) {
    const affinityLabel = topAffinity?.label ?? "shared background";
    const affinityDetail = topAffinity?.detail ?? target.sharedContext;
    const hookUsed = affinityDetail || affinityLabel;
    return {
      subject: `${affinityLabel} — ${roleLabel} at ${company}`,
      body: `Hi ${targetFirst},\n\nFellow ${affinityLabel} here — I noticed our overlap (${affinityDetail}) while researching ${company}'s ${roleLabel} opening.\n\n${companyHook ? `${companyHook}\n\n` : ""}I specialize in remote C-suite executive support—owning complex calendars, board prep, and cross-functional priorities so leadership stays focused on high-leverage work. Would you be open to a brief 10-minute chat or pointing me to the right person on the team?\n\n${signoff}`,
      companionLinkedinDm: `Hi ${targetFirst} — fellow ${affinityLabel}! Saw ${company} is hiring a ${roleLabel} and loved your background. Would love to connect and share a quick note on how I support senior execs remotely.`,
      hookUsed,
    };
  }

  if (mode === "referral" || target.connectionTier === "direct_1st") {
    const hookUsed = target.sharedContext || `1st-degree connection at ${company}`;
    return {
      subject: `Quick hello + ${roleLabel} at ${company}`,
      body: `Hi ${targetFirst},\n\nHope your week is going well! I saw ${company} has a ${roleLabel} role open and immediately thought of reaching out since we're connected.\n\n${companyHook ? `${companyHook}\n\n` : ""}If you're open to it, I'd love your quick take on the team—or a referral if it feels like a fit. Happy to send over my resume and a short summary.\n\n${signoff}`,
      companionLinkedinDm: `Hi ${targetFirst}! Saw ${company} is hiring a ${roleLabel} and wanted to say hi—would love your quick take on the team or a referral if you think it's a fit.`,
      hookUsed,
    };
  }

  const hookUsed = companyHook || `${company} ${roleLabel} opening`;
  return {
    subject: `${roleLabel} at ${company}`,
    body: `Hi ${targetFirst},\n\n${companyHook ? `${companyHook} ` : ""}I'm reaching out about the ${roleLabel} opening at ${company}.\n\nI partner with busy founders and C-suite leaders in remote environments to keep calendars, board materials, travel, and executive priorities running seamlessly. Would you be open to a quick 10-minute conversation this week, or sharing who is leading the search?\n\n${signoff}`,
    companionLinkedinDm: `Hi ${targetFirst} — reached out by email about the ${roleLabel} role at ${company}. Would love to connect here as well!`,
    hookUsed,
  };
}

/**
 * POST /api/network/outreach/draft
 * Generates a voice-mirrored outreach email + companion LinkedIn DM via OpenRouter
 * `deep` with ZDR (`provider: { data_collection: "deny" }`), grounded in:
 * - Contact's 4-tier `affinity_reasons` (e.g., SMU alum / former staff)
 * - `company_profiles` Exa hooks
 * - `agent_memory_rules (category = 'outbound_voice')`
 * - Top 3 `pgvector` `match_sent_outreach` exemplars
 */
export async function POST(request: NextRequest) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = draftRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid draft request." },
      { status: 400 }
    );
  }

  const { contactId, bridgeId, opportunityId, voiceProfile } = parsed.data;

  // Load target contact, optional bridge, profile, voice memory rules, and search config
  const [contactRes, bridgeRes, profileRes, configRes, voiceRulesRes] =
    await Promise.all([
      auth.supabase
        .from("contacts")
        .select("*")
        .eq("id", contactId)
        .eq("user_id", auth.user.id)
        .maybeSingle(),
      bridgeId
        ? auth.supabase
            .from("contacts")
            .select("*")
            .eq("id", bridgeId)
            .eq("user_id", auth.user.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      auth.supabase
        .from("profiles")
        .select("full_name, headline, affiliations")
        .eq("id", auth.user.id)
        .maybeSingle(),
      auth.supabase
        .from("search_configs")
        .select("prose_tone, avoid_phrases, elevator_pitch")
        .eq("user_id", auth.user.id)
        .maybeSingle(),
      auth.supabase
        .from("agent_memory_rules")
        .select("summary, sentiment")
        .eq("user_id", auth.user.id)
        .eq("category", "outbound_voice")
        .eq("active", true)
        .order("evidence_count", { ascending: false })
        .limit(8),
    ]);

  if (!contactRes.data) {
    return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  }

  const target = mapDbContactToNetworkContact(contactRes.data as DbContactRow);
  const bridge = bridgeRes.data
    ? mapDbContactToNetworkContact(bridgeRes.data as DbContactRow)
    : null;

  // Resolve effective outreach mode from contact tier if omitted
  const effectiveMode: OutreachMode =
    parsed.data.mode ??
    (target.connectionTier === "direct_1st"
      ? "referral"
      : target.connectionTier === "inferred_2nd_bridge" && bridge
        ? "warm-intro"
        : target.connectionTier === "shared_affinity"
          ? "shared-affinity"
          : "direct");

  // Load linked opportunity & Exa company dossier if available
  const resolvedOppId = opportunityId ?? target.opportunityId;
  const [oppRes, dossierRes] = await Promise.all([
    resolvedOppId
      ? auth.supabase
          .from("opportunities")
          .select("id, company, company_domain, role, strengths")
          .eq("id", resolvedOppId)
          .eq("user_id", auth.user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    target.companyDomain
      ? auth.supabase
          .from("company_profiles")
          .select("summary, recent_signals, outreach_hooks")
          .eq("company_domain", target.companyDomain)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const targetRole =
    oppRes.data?.role || target.targetRole || "Executive Assistant";
  const dossierHooks = Array.isArray(dossierRes.data?.outreach_hooks)
    ? (dossierRes.data.outreach_hooks as string[])
    : [];
  const companyHook = dossierHooks[0] ?? target.signals[0] ?? "";

  const candidateFullName =
    profileRes.data?.full_name?.trim() ||
    auth.user.email?.split("@")[0] ||
    "Candidate";
  const candidateFirstName = candidateFullName.split(" ")[0] || candidateFullName;

  const recipient =
    effectiveMode === "warm-intro" && bridge ? bridge : target;

  // Fallback deterministic draft if OpenRouter isn't configured
  let draft = buildDeterministicDraft({
    candidateFirstName,
    target,
    bridge,
    mode: effectiveMode,
    voice: voiceProfile,
    companyHook,
    targetRole,
  });
  let aiGenerated = false;

  if (isOpenRouterConfigured()) {
    try {
      // Retrieve top-3 similar actually-sent emails via pgvector (Edit-to-Learn)
      let fewShotExamples = "";
      try {
        const queryEmb = await generateEmbedding(
          `${effectiveMode} outreach to ${target.title} at ${target.company} for ${targetRole} (${target.connectionTier})`,
          { userId: auth.user.id, feature: "outreach_fewshot_lookup", zdr: true }
        );
        const { data: exemplars } = await auth.supabase.rpc(
          "match_sent_outreach",
          {
            p_user_id: auth.user.id,
            p_query_embedding: toPgVectorLiteral(queryEmb),
            p_match_count: 3,
          }
        );
        if (Array.isArray(exemplars) && exemplars.length > 0) {
          fewShotExamples = exemplars
            .map(
              (ex: { final_subject?: string; final_body?: string }, idx: number) =>
                `Sent Example ${idx + 1}:\nSubject: ${ex.final_subject ?? ""}\n${ex.final_body ?? ""}`
            )
            .join("\n\n");
        }
      } catch {
        // Non-fatal: pgvector few-shot is optional until user has sent emails
      }

      const voiceRules = (voiceRulesRes.data ?? [])
        .map((r) => `- (${r.sentiment}) ${r.summary}`)
        .join("\n");
      const avoidPhrases = Array.isArray(configRes.data?.avoid_phrases)
        ? (configRes.data.avoid_phrases as string[]).join(", ")
        : "";
      const affinityBlock = target.affinityReasons
        .map((r) => `- [${r.kind}] ${r.label}: ${r.detail}`)
        .join("\n");

      const { object } = await generateStructuredJson({
        tier: "deep",
        zdr: true, // Strictly enforce Zero Data Retention (`provider: { data_collection: "deny" }`)
        userId: auth.user.id,
        feature: "network_outreach_draft",
        schema: aiDraftSchema,
        schemaName: "NetworkOutreachDraft",
        system: `You are an elite executive ghostwriter drafting a crisp, human, high-conversion job-search outreach email AND a short companion LinkedIn DM (under 280 chars) for ${candidateFullName}.
Rules:
- Keep the email concise (75–125 words), plain text, warm, specific, and zero corporate fluff.
- Ground the opener directly in the provided 4-tier affinity reasons (e.g. SMU alma mater/former staff, 1st-deg connection, 2nd-deg bridge) or Exa company hooks.
- Never fabricate shared history, employers, or accomplishments not present in the context.
- Respect all Voice Rules and Avoid Phrases strictly.`,
        prompt: `Mode: ${effectiveMode}
Requested Voice Profile: ${voiceProfile}
Candidate: ${candidateFullName} (${profileRes.data?.headline ?? "Executive Assistant"})
Elevator Pitch: ${configRes.data?.elevator_pitch ?? ""}
Preferred Prose Tone: ${configRes.data?.prose_tone ?? voiceProfile}
Avoid Phrases: ${avoidPhrases || "None specified"}

Target Contact: ${target.name} — ${target.title} at ${target.company}
Connection Tier: ${target.connectionTier} (Affinity Score: ${target.affinityScore}/100)
Affinity Reasons:
${affinityBlock || "- None (cold outreach; rely on company hook)"}
${bridge ? `1st-Degree Bridge Contact: ${bridge.name} (${bridge.title} at ${bridge.company}) — ${bridge.sharedContext}` : ""}
Recipient of this email: ${recipient.name} (${recipient.title} at ${recipient.company})
Target Role: ${targetRole} at ${target.targetCompany}

Company Exa Hooks / Signals:
${[...dossierHooks, ...target.signals].slice(0, 4).map((s) => `- ${s}`).join("\n") || "- None"}

Learned Outbound Voice Rules:
${voiceRules || "- Concise, direct, and respectful of executive time."}

${fewShotExamples ? `User's Past Actually-Sent Emails (mirror this voice):\n${fewShotExamples}` : ""}`,
        temperature: 0.4,
        maxOutputTokens: 4096,
      });

      draft = {
        subject: object.subject.trim(),
        body: object.body.trim(),
        companionLinkedinDm: object.companionLinkedinDm.trim(),
        hookUsed: object.hookUsed || companyHook,
      };
      aiGenerated = true;
    } catch {
      // Fall back cleanly to deterministic draft
    }
  }

  return NextResponse.json({
    ok: true,
    aiGenerated,
    mode: effectiveMode,
    voiceProfile,
    recipient: {
      id: recipient.id,
      name: recipient.name,
      subtitle: `${recipient.title}${recipient.company ? ` · ${recipient.company}` : ""}`,
      email: recipient.email,
      emailVerificationStatus: recipient.emailVerificationStatus,
      hunterConfidence: recipient.hunterConfidence,
    },
    draft,
  });
}
