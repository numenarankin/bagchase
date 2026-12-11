import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  generateEmbedding,
  generateOpenRouterText,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import {
  enforceMaxChars,
  LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT,
  LINKEDIN_MESSAGE_KIND_CONFIG,
  sanitizeLinkedInUrl,
  type LinkedInDraftResponse,
  type LinkedInMessageKind,
  type LinkedInOutreachMode,
  type SimilarLinkedInMessage,
} from "@/lib/linkedin/types";

export class ContactNotFoundError extends Error {
  constructor(contactId: string) {
    super(`Contact ${contactId} was not found.`);
    this.name = "ContactNotFoundError";
  }
}

interface ContactRow {
  id: string;
  name: string;
  title: string;
  company: string;
  company_domain: string | null;
  connection_tier: string;
  affinity_score: number;
  affinity_reasons: unknown;
  shared_context: string;
  target_role: string;
  opportunity_id: string | null;
  outreach_status: string;
  linkedin_url: string | null;
  linkedin_handle: string | null;
  signals: unknown;
  persona: string | null;
  preferred_bridge_id: string | null;
}

interface OpportunityRow {
  id: string;
  role: string;
  company: string;
  company_domain: string;
  location: string;
  remote_status: string;
  remote_verification: string;
  employment_type: string;
  healthcare_status: string;
  salary_min_usd: number | null;
  salary_max_usd: number | null;
  target_comp_usd: number | null;
  connection_summary: string | null;
  strengths: string[];
}

interface CompanyProfileRow {
  company_domain: string;
  company_name: string;
  company_stage: string | null;
  summary: string | null;
  recent_signals: unknown;
  outreach_hooks: unknown;
}

interface VoiceRuleRow {
  id: string;
  summary: string;
  sentiment: string;
  evidence_count: number;
  structured_rule: Record<string, unknown> | null;
}

interface ProfileRow {
  full_name: string;
  headline: string;
}

interface SearchConfigRow {
  prose_tone: string;
  avoid_phrases: string[];
  elevator_pitch: string;
}

export interface DraftLinkedInMessageParams {
  supabase: SupabaseClient;
  userId: string;
  contactId: string;
  opportunityId?: string | null;
  bridgeContactId?: string | null;
  messageKind: LinkedInMessageKind;
  messageId?: string | null;
  customInstructions?: string;
}

function firstName(fullName: string): string {
  const cleaned = fullName.trim();
  if (!cleaned) return "there";
  return cleaned.split(/\s+/)[0] || "there";
}

function extractStringList(raw: unknown, maxItems = 5): string[] {
  if (!Array.isArray(raw)) return [];
  const results: string[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      results.push(item.trim());
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const label =
        typeof obj.label === "string" && obj.label.trim()
          ? obj.label.trim()
          : typeof obj.title === "string" && obj.title.trim()
            ? obj.title.trim()
            : typeof obj.hook === "string" && obj.hook.trim()
              ? obj.hook.trim()
              : typeof obj.summary === "string" && obj.summary.trim()
                ? obj.summary.trim()
                : "";
      const detail =
        typeof obj.detail === "string" && obj.detail.trim()
          ? obj.detail.trim()
          : typeof obj.description === "string" && obj.description.trim()
            ? obj.description.trim()
            : "";
      const combined =
        label && detail && !detail.toLowerCase().includes(label.toLowerCase())
          ? `${label}: ${detail}`
          : label || detail;
      if (combined) {
        results.push(combined);
      }
    }
    if (results.length >= maxItems) break;
  }
  return results;
}

function formatCompRange(opp: OpportunityRow | null): string | null {
  if (!opp) return null;
  const fmt = (n: number) => `$${Math.round(n / 1000)}k`;
  if (opp.salary_min_usd && opp.salary_max_usd) {
    return `${fmt(opp.salary_min_usd)}–${fmt(opp.salary_max_usd)}`;
  }
  if (opp.salary_max_usd) return `up to ${fmt(opp.salary_max_usd)}`;
  if (opp.salary_min_usd) return `${fmt(opp.salary_min_usd)}+`;
  if (opp.target_comp_usd) return `~${fmt(opp.target_comp_usd)}`;
  return null;
}

export function resolveLinkedInOutreachMode(
  messageKind: LinkedInMessageKind,
  connectionTier: string
): LinkedInOutreachMode {
  if (messageKind === "warm_intro_ask") return "warm-intro";
  if (connectionTier === "shared_affinity") return "shared-affinity";
  if (connectionTier === "direct_1st") return "referral";
  return "direct";
}

function isLinkedInChannelRule(row: VoiceRuleRow): boolean {
  return Boolean(
    row.structured_rule &&
      typeof row.structured_rule === "object" &&
      row.structured_rule.channel === "linkedin_dm"
  );
}

function cleanLlmDraftOutput(raw: string): string {
  let text = raw.trim();
  // Strip wrapping markdown code fences if any.
  if (text.startsWith("```")) {
    text = text.replace(/^```[a-zA-Z]*\n?/, "").replace(/\n?```$/, "").trim();
  }
  // Strip surrounding quotation marks if the model wrapped the entire note.
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("“") && text.endsWith("”"))
  ) {
    text = text.slice(1, -1).trim();
  }
  // Strip accidental "Message:" / "Note:" / "Subject:" prefix lines.
  text = text.replace(/^(?:subject|message|note|draft)\s*:\s*/i, "").trim();
  return text;
}

function buildDeterministicFallback(params: {
  messageKind: LinkedInMessageKind;
  contact: ContactRow;
  bridgeContact: ContactRow | null;
  opportunity: OpportunityRow | null;
  affinityLabels: string[];
  hooks: string[];
  senderName: string;
}): string {
  const {
    messageKind,
    contact,
    bridgeContact,
    opportunity,
    affinityLabels,
    hooks,
    senderName,
  } = params;

  const recipientFirst = firstName(
    messageKind === "warm_intro_ask" && bridgeContact
      ? bridgeContact.name
      : contact.name
  );
  const company = opportunity?.company || contact.company || "your team";
  const role =
    opportunity?.role || contact.target_role || "Executive Assistant";
  const topAffinity = affinityLabels[0] || contact.shared_context.trim();
  const topHook = hooks[0];
  const signoffName = firstName(senderName) !== "there" ? firstName(senderName) : "";
  const signoff = signoffName ? `\n\nBest,\n${signoffName}` : "";

  if (messageKind === "connection_note") {
    const opener = topAffinity
      ? `Hi ${recipientFirst} — fellow ${topAffinity.replace(/^fellow\s+/i, "")} here.`
      : `Hi ${recipientFirst} —`;
    const body = topHook
      ? ` Saw ${company}'s momentum around ${topHook.slice(0, 70).replace(/[.!?]+$/, "")} and the ${role} opening. I support remote C-suite leaders and would love to connect.`
      : ` Noticed the ${role} opening at ${company}. I'm a remote C-suite Executive Assistant and would love to connect and learn more about the team.`;
    const closing = signoffName ? ` — ${signoffName}` : "";
    return enforceMaxChars(
      `${opener}${body}${closing}`,
      LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT
    );
  }

  if (messageKind === "warm_intro_ask") {
    const targetName = contact.name || "the hiring lead";
    const targetTitle = contact.title ? ` (${contact.title})` : "";
    const introReason = topAffinity
      ? `Given our ${topAffinity} connection, I`
      : "I";
    return [
      `Hi ${recipientFirst},`,
      "",
      `${introReason} noticed you're connected to ${targetName}${targetTitle} at ${company}. I'm exploring the remote ${role} role there and my background supporting senior executives lines up closely with what they're hiring for.`,
      "",
      `If you feel comfortable making a quick intro to ${firstName(targetName)}, I'd be glad to send over a 2-line forwardable blurb to make it effortless. No pressure either way!`,
      signoff.trim() ? `\n${signoff.trim()}` : "",
    ]
      .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
      .join("\n")
      .trim();
  }

  // Default: concise LinkedIn DM / InMail (40–90 words)
  const opener = topAffinity
    ? `Hi ${recipientFirst} — noticed our shared ${topAffinity} background and wanted to reach out directly.`
    : `Hi ${recipientFirst},`;
  const hookLine = topHook
    ? `I've been following ${company}'s recent momentum (${topHook.slice(0, 110).replace(/[.!?]+$/, "")}) and saw the ${role} opening.`
    : `I saw the ${role} role at ${company} and wanted to connect directly.`;
  const valueLine =
    "I specialize in supporting busy founders and C-suite executives remotely—owning complex calendars, board/exec prep, and cross-functional follow-through so leadership stays focused on high-leverage priorities.";
  const ctaLine =
    "Would you be open to a quick 10-minute chat or pointing me to the right person on the hiring side?";

  return [opener, "", `${hookLine} ${valueLine}`, "", ctaLine, signoff.trim()]
    .filter((part, idx, arr) => part !== "" || (idx > 0 && arr[idx - 1] !== ""))
    .join("\n")
    .trim();
}

/**
 * Generates (or regenerates) a personalized LinkedIn message (`connection_note`,
 * `dm`, or `warm_intro_ask`) grounded in contact affinities, opportunity/company
 * hooks, active `outbound_voice` memory rules, and top-3 pgvector similar sent
 * LinkedIn messages, then persists a `draft_ready` row in `outreach_messages`.
 */
export async function draftLinkedInMessage(
  params: DraftLinkedInMessageParams
): Promise<LinkedInDraftResponse> {
  const {
    supabase,
    userId,
    contactId,
    opportunityId,
    bridgeContactId,
    messageKind,
    messageId,
    customInstructions,
  } = params;

  // 1. Load target contact
  const { data: contactData, error: contactError } = await supabase
    .from("contacts")
    .select(
      "id, name, title, company, company_domain, connection_tier, affinity_score, affinity_reasons, shared_context, target_role, opportunity_id, outreach_status, linkedin_url, linkedin_handle, signals, persona, preferred_bridge_id"
    )
    .eq("id", contactId)
    .eq("user_id", userId)
    .maybeSingle();

  if (contactError) {
    throw new Error(`Failed to load contact: ${contactError.message}`);
  }
  if (!contactData) {
    throw new ContactNotFoundError(contactId);
  }
  const contact = contactData as ContactRow;

  const effectiveOpportunityId = opportunityId ?? contact.opportunity_id ?? null;
  const effectiveBridgeId =
    messageKind === "warm_intro_ask"
      ? bridgeContactId ?? contact.preferred_bridge_id ?? null
      : null;

  // 2. Load opportunity, bridge contact, profile, search_config, and active voice rules in parallel
  const [oppRes, bridgeRes, profileRes, configRes, voiceRulesRes] =
    await Promise.all([
      effectiveOpportunityId
        ? supabase
            .from("opportunities")
            .select(
              "id, role, company, company_domain, location, remote_status, remote_verification, employment_type, healthcare_status, salary_min_usd, salary_max_usd, target_comp_usd, connection_summary, strengths"
            )
            .eq("id", effectiveOpportunityId)
            .eq("user_id", userId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      effectiveBridgeId && effectiveBridgeId !== contact.id
        ? supabase
            .from("contacts")
            .select(
              "id, name, title, company, company_domain, connection_tier, affinity_score, affinity_reasons, shared_context, target_role, opportunity_id, outreach_status, linkedin_url, linkedin_handle, signals, persona, preferred_bridge_id"
            )
            .eq("id", effectiveBridgeId)
            .eq("user_id", userId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase
        .from("profiles")
        .select("full_name, headline")
        .eq("id", userId)
        .maybeSingle(),
      supabase
        .from("search_configs")
        .select("prose_tone, avoid_phrases, elevator_pitch")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("agent_memory_rules")
        .select("id, summary, sentiment, evidence_count, structured_rule")
        .eq("user_id", userId)
        .eq("category", "outbound_voice")
        .eq("active", true)
        .is("superseded_by", null)
        .order("evidence_count", { ascending: false })
        .limit(24),
    ]);

  const opportunity = (oppRes.data ?? null) as OpportunityRow | null;
  const bridgeContact = (bridgeRes.data ?? null) as ContactRow | null;
  const profile = (profileRes.data ?? null) as ProfileRow | null;
  const searchConfig = (configRes.data ?? null) as SearchConfigRow | null;

  const companyDomain = (
    opportunity?.company_domain ||
    contact.company_domain ||
    ""
  )
    .trim()
    .toLowerCase();

  // 3. Load company_profiles outreach hooks if we have a company domain
  let companyProfile: CompanyProfileRow | null = null;
  if (companyDomain) {
    const { data: cpData } = await supabase
      .from("company_profiles")
      .select(
        "company_domain, company_name, company_stage, summary, recent_signals, outreach_hooks"
      )
      .eq("company_domain", companyDomain)
      .maybeSingle();
    companyProfile = (cpData ?? null) as CompanyProfileRow | null;
  }

  // 4. Prioritize LinkedIn-tagged voice rules first, then general outbound_voice rules
  const rawVoiceRules = (voiceRulesRes.data ?? []) as VoiceRuleRow[];
  const prioritizedVoiceRules = [...rawVoiceRules]
    .sort((a, b) => {
      const channelDelta =
        Number(isLinkedInChannelRule(b)) - Number(isLinkedInChannelRule(a));
      if (channelDelta !== 0) return channelDelta;
      return (b.evidence_count || 1) - (a.evidence_count || 1);
    })
    .slice(0, 10);

  const affinityLabels = extractStringList(contact.affinity_reasons, 4);
  const contactSignals = extractStringList(contact.signals, 4);
  const companyHooks = extractStringList(companyProfile?.outreach_hooks, 4);
  const companySignals = extractStringList(companyProfile?.recent_signals, 3);

  // 5. Retrieve top 3 most similar actually-sent LinkedIn messages via pgvector RPC
  let similarExamples: SimilarLinkedInMessage[] = [];
  if (isOpenRouterConfigured()) {
    try {
      const queryText = [
        `LinkedIn ${messageKind}`,
        `Recipient: ${contact.title} at ${contact.company}`,
        `Connection tier: ${contact.connection_tier}`,
        affinityLabels.length > 0 ? `Affinities: ${affinityLabels.join("; ")}` : "",
        opportunity ? `Role: ${opportunity.role} at ${opportunity.company}` : "",
        companyHooks.length > 0 ? `Hooks: ${companyHooks[0]}` : "",
      ]
        .filter(Boolean)
        .join(" | ");

      const queryEmbedding = await generateEmbedding(queryText, {
        zdr: true,
        userId,
        feature: "linkedin_dm_retrieve_examples",
      });

      const { data: matchedRows, error: rpcError } = await supabase.rpc(
        "match_sent_outreach_by_channel",
        {
          p_user_id: userId,
          p_query_embedding: toPgVectorLiteral(queryEmbedding),
          p_channel: "linkedin_dm",
          p_match_count: 3,
        }
      );

      if (!rpcError && Array.isArray(matchedRows)) {
        similarExamples = matchedRows
          .filter(
            (r): r is Record<string, unknown> =>
              Boolean(r && typeof r === "object" && typeof r.final_body === "string")
          )
          .map((r) => ({
            id: String(r.id),
            finalSubject:
              typeof r.final_subject === "string" ? r.final_subject : null,
            finalBody: String(r.final_body),
            mode: typeof r.mode === "string" ? r.mode : "direct",
            similarity:
              typeof r.similarity === "number" ? Number(r.similarity) : 0,
          }));
      }
    } catch {
      // Non-fatal: continue drafting without few-shot examples if RPC/embedding fails.
    }
  }

  // 6. Generate draft with OpenRouter deep (ZDR=true) or crisp fallback
  const kindConfig = LINKEDIN_MESSAGE_KIND_CONFIG[messageKind];
  let draftBody = "";
  let usedFallback = false;

  if (isOpenRouterConfigured()) {
    const modeInstructions =
      messageKind === "connection_note"
        ? [
            "MODE: LinkedIn Personalized Connection Note.",
            "HARD LIMIT: MUST be <= 275 characters (strict ceiling 290 characters; LinkedIn rejects notes > 300 chars).",
            "Write 2–3 crisp sentences. No subject line, no markdown, no placeholders like [Name].",
            "Lead with shared affinity or a sharp company/exec hook, mention relevance for the role, and end with a low-friction connect CTA.",
          ].join("\n")
        : messageKind === "warm_intro_ask"
          ? [
              "MODE: LinkedIn Warm Intro Ask (short note to a 1st-degree bridge asking for an intro to a target executive / Chief of Staff / hiring lead).",
              "IDEAL LENGTH: 45–85 words across 2–3 short paragraphs. Plain text only, no subject line, no markdown.",
              "Make it effortless for the bridge to say yes (offer to send a 2-line forwardable blurb and include a no-pressure out).",
            ].join("\n")
          : [
              "MODE: Concise LinkedIn Direct Message / InMail.",
              "IDEAL LENGTH: 40–90 words across 2–3 short paragraphs. Plain text only, no subject line, no markdown.",
              "Open with shared affinity (if any) or a concrete company hook, state high-leverage executive support value concisely, and close with a light CTA.",
            ].join("\n");

    const systemPrompt = [
      "You are BagChase's executive job-search LinkedIn ghostwriter.",
      "Write natural, human, high-signal LinkedIn outreach that sounds like the candidate wrote it themselves — never robotic, salesy, or sycophantic.",
      "Output ONLY the message body text (no quotes around it, no 'Subject:', no explanations).",
      searchConfig?.prose_tone
        ? `Preferred tone: ${searchConfig.prose_tone}.`
        : "Preferred tone: Warm, confident, concise, and direct.",
      searchConfig?.avoid_phrases?.length
        ? `NEVER use these phrases: ${searchConfig.avoid_phrases.join(", ")}.`
        : "",
      modeInstructions,
    ]
      .filter(Boolean)
      .join("\n\n");

    const compRange = formatCompRange(opportunity);
    const contextLines = [
      "SENDER:",
      `- Name: ${profile?.full_name || "Candidate"}`,
      profile?.headline ? `- Headline: ${profile.headline}` : "",
      searchConfig?.elevator_pitch
        ? `- Elevator pitch: ${searchConfig.elevator_pitch}`
        : "",
      "",
      messageKind === "warm_intro_ask" && bridgeContact
        ? `RECIPIENT (1st-Degree Bridge):\n- Name: ${bridgeContact.name}\n- Title: ${bridgeContact.title || "Unknown"}\n- Company: ${bridgeContact.company || "Unknown"}\n- Shared context: ${bridgeContact.shared_context || "1st-degree connection"}\n\nTARGET EXEC / HIRING LEAD TO BE INTRODUCED TO:`
        : "RECIPIENT:",
      `- Name: ${contact.name}`,
      contact.title ? `- Title: ${contact.title}` : "",
      contact.company ? `- Company: ${contact.company}` : "",
      `- Connection tier: ${contact.connection_tier}`,
      contact.persona ? `- Persona: ${contact.persona}` : "",
      affinityLabels.length > 0
        ? `- Shared affinities: ${affinityLabels.join("; ")}`
        : "",
      contact.shared_context ? `- Shared context: ${contact.shared_context}` : "",
      contactSignals.length > 0
        ? `- Contact signals: ${contactSignals.join("; ")}`
        : "",
      "",
      opportunity
        ? [
            "TARGET OPPORTUNITY:",
            `- Role: ${opportunity.role} at ${opportunity.company}`,
            opportunity.remote_status
              ? `- Work mode: ${opportunity.remote_status} (${opportunity.remote_verification})`
              : "",
            compRange ? `- Compensation context: ${compRange}` : "",
            opportunity.connection_summary
              ? `- Connection summary: ${opportunity.connection_summary}`
              : "",
            opportunity.strengths?.length
              ? `- Candidate fit strengths: ${opportunity.strengths.slice(0, 3).join("; ")}`
              : "",
          ]
            .filter(Boolean)
            .join("\n")
        : contact.target_role
          ? `TARGET ROLE: ${contact.target_role}`
          : "",
      companyProfile
        ? [
            "",
            "COMPANY PROFILE & OUTREACH HOOKS:",
            companyProfile.company_stage
              ? `- Stage: ${companyProfile.company_stage}`
              : "",
            companyProfile.summary ? `- Summary: ${companyProfile.summary}` : "",
            companyHooks.length > 0
              ? `- Outreach hooks: ${companyHooks.join(" | ")}`
              : "",
            companySignals.length > 0
              ? `- Recent signals: ${companySignals.join(" | ")}`
              : "",
          ]
            .filter(Boolean)
            .join("\n")
        : "",
      prioritizedVoiceRules.length > 0
        ? [
            "",
            "LEARNED LINKEDIN & OUTBOUND VOICE RULES (MUST FOLLOW):",
            ...prioritizedVoiceRules.map((r) => {
              const scope = isLinkedInChannelRule(r) ? "LinkedIn" : "Voice";
              const prefix = r.sentiment === "negative" ? "AVOID" : "PREFER";
              return `- [${scope} · ${prefix} · ${r.evidence_count}x] ${r.summary}`;
            }),
          ].join("\n")
        : "",
      similarExamples.length > 0
        ? [
            "",
            "CANDIDATE'S OWN PREVIOUSLY SENT LINKEDIN MESSAGES (MATCH THIS VOICE & CADENCE):",
            ...similarExamples.map(
              (ex, i) => `Example ${i + 1} (${ex.mode}):\n${ex.finalBody}`
            ),
          ].join("\n\n")
        : "",
      customInstructions?.trim()
        ? `\nADDITIONAL USER INSTRUCTIONS:\n${customInstructions.trim()}`
        : "",
    ]
      .filter((line) => line !== "")
      .join("\n");

    try {
      const generated = await generateOpenRouterText({
        tier: "deep",
        zdr: true,
        feature: `linkedin_draft_${messageKind}`,
        userId,
        system: systemPrompt,
        prompt: contextLines,
        temperature: 0.55,
        maxOutputTokens: 1500,
      });

      draftBody = cleanLlmDraftOutput(generated.text);

      // Guardrail: LinkedIn connection notes have a hard 300-char limit; enforce <= 290 chars.
      if (
        messageKind === "connection_note" &&
        draftBody.length > LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT
      ) {
        try {
          const tightened = await generateOpenRouterText({
            tier: "deep",
            zdr: true,
            feature: "linkedin_connection_note_tighten",
            userId,
            system:
              "Tighten this LinkedIn connection request note so it is strictly under 270 characters while preserving the recipient's first name, shared affinity/hook, and warm human tone. Output ONLY the tightened note text.",
            prompt: `Current length: ${draftBody.length} chars (too long, max 270).\n\n${draftBody}`,
            temperature: 0.3,
            maxOutputTokens: 1500,
          });
          const cleanedTightened = cleanLlmDraftOutput(tightened.text);
          if (cleanedTightened) {
            draftBody = cleanedTightened;
          }
        } catch {
          // Fall through to deterministic truncation guard below.
        }
        draftBody = enforceMaxChars(
          draftBody,
          LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT
        );
      }
    } catch {
      usedFallback = true;
    }
  } else {
    usedFallback = true;
  }

  if (!draftBody) {
    usedFallback = true;
    draftBody = buildDeterministicFallback({
      messageKind,
      contact,
      bridgeContact,
      opportunity,
      affinityLabels,
      hooks: companyHooks,
      senderName: profile?.full_name || "",
    });
  }

  if (messageKind === "connection_note") {
    draftBody = enforceMaxChars(draftBody, LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT);
  }

  // 7. Persist or update draft_ready row in outreach_messages (channel = 'linkedin_dm')
  const recipientContactId =
    messageKind === "warm_intro_ask" && bridgeContact
      ? bridgeContact.id
      : contact.id;
  const outreachMode = resolveLinkedInOutreachMode(
    messageKind,
    contact.connection_tier
  );
  const voiceProfile = `linkedin:${messageKind}`;
  const draftSubjectLabel = kindConfig.shortLabel;

  let persistedMessageId: string | null = null;

  if (messageId) {
    const { data: updatedRow } = await supabase
      .from("outreach_messages")
      .update({
        recipient_contact_id: recipientContactId,
        opportunity_id: effectiveOpportunityId,
        mode: outreachMode,
        voice_profile: voiceProfile,
        original_ai_subject: draftSubjectLabel,
        original_ai_body: draftBody,
        final_subject: draftSubjectLabel,
        final_body: draftBody,
        edit_distance_ratio: 0,
        style_diff_analyzed: false,
      })
      .eq("id", messageId)
      .eq("user_id", userId)
      .eq("channel", "linkedin_dm")
      .eq("status", "draft_ready")
      .select("id")
      .maybeSingle();

    if (updatedRow?.id) {
      persistedMessageId = updatedRow.id as string;
    }
  }

  if (!persistedMessageId) {
    // Reuse an existing draft_ready row for the same contact + kind if present to avoid clutter.
    let existingQuery = supabase
      .from("outreach_messages")
      .select("id")
      .eq("user_id", userId)
      .eq("target_contact_id", contact.id)
      .eq("recipient_contact_id", recipientContactId)
      .eq("channel", "linkedin_dm")
      .eq("voice_profile", voiceProfile)
      .eq("status", "draft_ready")
      .order("updated_at", { ascending: false })
      .limit(1);

    if (effectiveOpportunityId) {
      existingQuery = existingQuery.eq("opportunity_id", effectiveOpportunityId);
    } else {
      existingQuery = existingQuery.is("opportunity_id", null);
    }

    const { data: existingDraft } = await existingQuery.maybeSingle();

    if (existingDraft?.id) {
      const { data: updatedExisting, error: updateErr } = await supabase
        .from("outreach_messages")
        .update({
          mode: outreachMode,
          original_ai_subject: draftSubjectLabel,
          original_ai_body: draftBody,
          final_subject: draftSubjectLabel,
          final_body: draftBody,
          edit_distance_ratio: 0,
          style_diff_analyzed: false,
        })
        .eq("id", existingDraft.id)
        .eq("user_id", userId)
        .select("id")
        .single();

      if (updateErr || !updatedExisting) {
        throw new Error(
          `Failed to update LinkedIn draft: ${updateErr?.message ?? "Unknown error"}`
        );
      }
      persistedMessageId = updatedExisting.id as string;
    } else {
      const { data: insertedRow, error: insertErr } = await supabase
        .from("outreach_messages")
        .insert({
          user_id: userId,
          target_contact_id: contact.id,
          recipient_contact_id: recipientContactId,
          opportunity_id: effectiveOpportunityId,
          mode: outreachMode,
          voice_profile: voiceProfile,
          channel: "linkedin_dm",
          original_ai_subject: draftSubjectLabel,
          original_ai_body: draftBody,
          final_subject: draftSubjectLabel,
          final_body: draftBody,
          edit_distance_ratio: 0,
          style_diff_analyzed: false,
          status: "draft_ready",
        })
        .select("id")
        .single();

      if (insertErr || !insertedRow) {
        throw new Error(
          `Failed to save LinkedIn draft: ${insertErr?.message ?? "Unknown error"}`
        );
      }
      persistedMessageId = insertedRow.id as string;
    }
  }

  const recipientContact =
    messageKind === "warm_intro_ask" && bridgeContact ? bridgeContact : contact;
  const linkedinUrl = sanitizeLinkedInUrl(
    recipientContact.linkedin_url,
    recipientContact.linkedin_handle
  );

  return {
    messageId: persistedMessageId,
    draftBody,
    originalAiBody: draftBody,
    charCount: draftBody.length,
    maxChars: kindConfig.maxChars,
    messageKind,
    appliedVoiceRulesCount: prioritizedVoiceRules.length,
    similarExamplesCount: similarExamples.length,
    usedFallback,
    linkedinUrl,
  };
}
