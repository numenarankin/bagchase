import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  generateEmbedding,
  generateStructuredJson,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import {
  computeEditDistanceRatio,
  shouldAnalyzeStyleDiff,
  type LearnedVoiceRule,
  type LinkedInMessageKind,
} from "@/lib/linkedin/types";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export { computeEditDistanceRatio, shouldAnalyzeStyleDiff };

export interface AnalyzeLinkedInEditParams {
  userId: string;
  messageId: string;
  messageKind: LinkedInMessageKind;
  originalBody: string;
  finalBody: string;
  supabase?: SupabaseClient;
}

export interface AnalyzeLinkedInEditResult {
  embedded: boolean;
  analyzed: boolean;
  editDistanceRatio: number;
  learnedRules: LearnedVoiceRule[];
}

interface ExistingVoiceRuleRow {
  id: string;
  summary: string;
  sentiment: string;
  evidence_count: number;
  structured_rule: Record<string, unknown> | null;
}

const extractedRuleSchema = z.object({
  action: z.enum(["create", "reinforce"]),
  existingRuleId: z.string().nullable().optional(),
  summary: z.string().min(8).max(180),
  sentiment: z.enum(["positive", "negative"]).default("positive"),
  patternType: z
    .enum([
      "opening",
      "tone",
      "length",
      "cta",
      "signoff",
      "phrasing",
      "structure",
    ])
    .default("phrasing"),
});

const styleDiffResponseSchema = z.object({
  rules: z.array(extractedRuleSchema).max(2),
});

function sourceLabelForKind(kind: LinkedInMessageKind): string {
  switch (kind) {
    case "connection_note":
      return "LinkedIn Connection Note Edit";
    case "warm_intro_ask":
      return "LinkedIn Warm Intro Edit";
    case "dm":
    default:
      return "LinkedIn DM Edit";
  }
}

function normalizeSummaryKey(summary: string): string {
  return summary
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isLinkedInVoiceRule(row: ExistingVoiceRuleRow): boolean {
  const sr = row.structured_rule;
  return Boolean(sr && typeof sr === "object" && sr.channel === "linkedin_dm");
}

/**
 * Persists the sent LinkedIn message embedding for pgvector retrieval and,
 * when the user meaningfully edited the AI draft (>=10% diff & >=15 chars),
 * runs a fast ZDR OpenRouter diff analyzer to learn/reinforce LinkedIn voice rules.
 */
export async function analyzeAndLearnFromLinkedInEdit(
  params: AnalyzeLinkedInEditParams
): Promise<AnalyzeLinkedInEditResult> {
  const { userId, messageId, messageKind, originalBody, finalBody } = params;
  const editDistanceRatio = computeEditDistanceRatio(originalBody, finalBody);

  const client =
    params.supabase ??
    tryCreateAdminSupabaseClient() ??
    (await tryCreateServerSupabaseClient());

  if (!client) {
    return {
      embedded: false,
      analyzed: false,
      editDistanceRatio,
      learnedRules: [],
    };
  }

  let embedded = false;

  // 1. Embed finalBody so future LinkedIn drafts immediately retrieve this sent example via pgvector.
  if (isOpenRouterConfigured() && finalBody.trim().length > 0) {
    try {
      const embedding = await generateEmbedding(finalBody.trim(), {
        zdr: true,
        userId,
        feature: "linkedin_dm_embed",
      });
      const { error: embedUpdateError } = await client
        .from("outreach_messages")
        .update({ embedding: toPgVectorLiteral(embedding) })
        .eq("id", messageId)
        .eq("user_id", userId);

      if (!embedUpdateError) {
        embedded = true;
      }
    } catch {
      // Non-fatal: sending & logging should succeed even if embedding call fails.
    }
  }

  // 2. Skip style diff extraction if edits are below threshold or OpenRouter is unconfigured.
  if (!shouldAnalyzeStyleDiff(originalBody, finalBody) || !isOpenRouterConfigured()) {
    return {
      embedded,
      analyzed: false,
      editDistanceRatio,
      learnedRules: [],
    };
  }

  // 3. Load existing active outbound_voice rules (prioritizing linkedin_dm rules).
  const { data: existingRows } = await client
    .from("agent_memory_rules")
    .select("id, summary, sentiment, evidence_count, structured_rule")
    .eq("user_id", userId)
    .eq("category", "outbound_voice")
    .eq("active", true)
    .is("superseded_by", null)
    .order("evidence_count", { ascending: false })
    .limit(40);

  const allRules = ((existingRows ?? []) as ExistingVoiceRuleRow[]).sort(
    (a, b) => Number(isLinkedInVoiceRule(b)) - Number(isLinkedInVoiceRule(a))
  );

  const rulesContext =
    allRules.length > 0
      ? allRules
          .slice(0, 20)
          .map((r) => {
            const channelTag = isLinkedInVoiceRule(r) ? "[linkedin_dm]" : "[general]";
            return `- id=${r.id} ${channelTag} (evidence=${r.evidence_count}, ${r.sentiment}): ${r.summary}`;
          })
          .join("\n")
      : "(none yet)";

  const systemPrompt = [
    "You are an expert writing-style diff analyzer for BagChase, a personal job-search CRM.",
    "Compare an AI-drafted LinkedIn message against the user's final edited version and extract 0 to 2 concise, durable LinkedIn writing style rules.",
    "Rules MUST:",
    "- Capture generalizable voice, length, opener, CTA, phrasing, or sign-off preferences (never hardcode one-off recipient names or single company names unless it's a reusable affiliation like SMU).",
    "- Be crisp, specific, and actionable (under 140 characters each), e.g. \"Skips 'I hope you are well' and leads with SMU/shared context\" or \"Keeps LinkedIn connection notes under 220 chars with casual sign-off\".",
    "- Prefer action='reinforce' with the matching existingRuleId when an existing rule already captures the same preference.",
    "- Return an empty array if the edit only fixed a factual detail (like a role title or name) with no reusable style signal.",
  ].join("\n");

  const userPrompt = [
    `LinkedIn Message Kind: ${messageKind}`,
    `Edit Distance Ratio: ${(editDistanceRatio * 100).toFixed(1)}%`,
    "",
    "EXISTING OUTBOUND VOICE RULES:",
    rulesContext,
    "",
    "ORIGINAL AI DRAFT:",
    originalBody.trim(),
    "",
    "USER FINAL SENT MESSAGE:",
    finalBody.trim(),
    "",
    "Extract 0 to 2 style rules capturing what the user consistently prefers on LinkedIn.",
  ].join("\n");

  const learnedRules: LearnedVoiceRule[] = [];
  let analyzed = false;

  try {
    const { object } = await generateStructuredJson({
      tier: "fast",
      zdr: true,
      feature: "linkedin_style_diff",
      userId,
      schema: styleDiffResponseSchema,
      schemaName: "linkedin_style_diff_rules",
      system: systemPrompt,
      prompt: userPrompt,
      temperature: 0.2,
      maxOutputTokens: 4096,
    });

    const existingById = new Map(allRules.map((r) => [r.id, r]));
    const existingLinkedInByKey = new Map(
      allRules
        .filter(isLinkedInVoiceRule)
        .map((r) => [normalizeSummaryKey(r.summary), r])
    );

    const seenRuleIds = new Set<string>();
    const seenNormalized = new Set<string>();

    for (const candidate of object.rules.slice(0, 2)) {
      const cleanedSummary = candidate.summary.trim().replace(/^[-•*\s]+/, "");
      if (cleanedSummary.length < 8) continue;

      const normKey = normalizeSummaryKey(cleanedSummary);
      if (seenNormalized.has(normKey)) continue;
      seenNormalized.add(normKey);

      const matchedExisting =
        (candidate.action === "reinforce" &&
        candidate.existingRuleId &&
        existingById.has(candidate.existingRuleId)
          ? existingById.get(candidate.existingRuleId)
          : undefined) ?? existingLinkedInByKey.get(normKey);

      if (matchedExisting && !seenRuleIds.has(matchedExisting.id)) {
        seenRuleIds.add(matchedExisting.id);
        const nextEvidence = (matchedExisting.evidence_count || 1) + 1;
        const mergedStructured = {
          ...(matchedExisting.structured_rule ?? {}),
          channel: "linkedin_dm",
          messageKind,
          patternType: candidate.patternType,
          lastMessageId: messageId,
        };

        const { data: updated, error: updateErr } = await client
          .from("agent_memory_rules")
          .update({
            evidence_count: nextEvidence,
            structured_rule: mergedStructured,
            active: true,
          })
          .eq("id", matchedExisting.id)
          .eq("user_id", userId)
          .select("id, summary, sentiment, evidence_count")
          .single();

        if (!updateErr && updated) {
          learnedRules.push({
            id: updated.id as string,
            summary: updated.summary as string,
            sentiment:
              updated.sentiment === "negative" ? "negative" : "positive",
            evidenceCount:
              typeof updated.evidence_count === "number"
                ? updated.evidence_count
                : nextEvidence,
            action: "reinforced",
            messageKind,
          });
        }
        continue;
      }

      const { data: inserted, error: insertErr } = await client
        .from("agent_memory_rules")
        .insert({
          user_id: userId,
          category: "outbound_voice",
          sentiment: candidate.sentiment,
          summary: cleanedSummary,
          source_label: sourceLabelForKind(messageKind),
          origin: "draft_edit",
          structured_rule: {
            channel: "linkedin_dm",
            messageKind,
            patternType: candidate.patternType,
            sourceMessageId: messageId,
          },
          evidence_count: 1,
          active: true,
        })
        .select("id, summary, sentiment, evidence_count")
        .single();

      if (!insertErr && inserted) {
        learnedRules.push({
          id: inserted.id as string,
          summary: inserted.summary as string,
          sentiment:
            inserted.sentiment === "negative" ? "negative" : "positive",
          evidenceCount:
            typeof inserted.evidence_count === "number"
              ? inserted.evidence_count
              : 1,
          action: "created",
          messageKind,
        });
      }
    }

    analyzed = true;

    await client
      .from("outreach_messages")
      .update({ style_diff_analyzed: true })
      .eq("id", messageId)
      .eq("user_id", userId);
  } catch {
    // Non-fatal: return whatever embedding state succeeded without failing the send.
  }

  return {
    embedded,
    analyzed,
    editDistanceRatio,
    learnedRules,
  };
}
