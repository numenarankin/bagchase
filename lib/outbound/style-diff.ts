import "server-only";

import { z } from "zod";
import {
  generateEmbedding,
  generateStructuredJson,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

/**
 * Computes a normalized word-level Levenshtein edit distance ratio in [0, 1]
 * between the original AI draft and the user's final sent email.
 */
export function computeEditDistanceRatio(
  original: string,
  finalText: string
): number {
  const tokenize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}'-]+/gu, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

  const a = tokenize(original);
  const b = tokenize(finalText);

  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0 || b.length === 0) return 1;

  // Cap token arrays for O(N*M) safety on huge emails
  const left = a.slice(0, 400);
  const right = b.slice(0, 400);
  const m = left.length;
  const n = right.length;

  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const li = left[i - 1];
    for (let j = 1; j <= n; j++) {
      const cost = li === right[j - 1] ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  const dist = prev[n];
  return Number((dist / Math.max(m, n)).toFixed(4));
}

const StyleDiffResultSchema = z.object({
  newRules: z
    .array(
      z.object({
        summary: z.string().min(8).max(220),
        sentiment: z.enum(["positive", "negative"]),
      })
    )
    .max(3)
    .default([]),
  reinforcedRuleIds: z.array(z.string()).max(5).default([]),
  supersededRuleIds: z.array(z.string()).max(3).default([]),
});

export interface AnalyzeOutboundEditParams {
  userId: string;
  outreachMessageId: string;
  originalAiSubject: string;
  originalAiBody: string;
  finalSubject: string;
  finalBody: string;
  editDistanceRatio: number;
}

/**
 * Edit-to-Learn post-send pipeline (safe to call inside Next.js `after()`):
 * 1. Embeds `finalBody` into `outreach_messages.embedding` (vector(1536)) with ZDR
 *    for future top-3 `match_sent_outreach` pgvector few-shot retrieval.
 * 2. When `editDistanceRatio >= 0.10` (user meaningfully edited the AI draft), runs
 *    an OpenRouter `fast` Style Diff Analyzer (`zdr: true`) comparing the AI draft vs.
 *    final sent draft and upserts/consolidates writing voice rules into
 *    `agent_memory_rules (category = 'outbound_voice', origin = 'draft_edit')`.
 */
export async function analyzeOutboundEditAndEmbed(
  params: AnalyzeOutboundEditParams
): Promise<{
  embedded: boolean;
  rulesCreated: number;
  rulesReinforced: number;
}> {
  const admin = tryCreateAdminSupabaseClient();
  if (!admin || !isOpenRouterConfigured()) {
    return { embedded: false, rulesCreated: 0, rulesReinforced: 0 };
  }

  let embedded = false;
  let rulesCreated = 0;
  let rulesReinforced = 0;

  // 1. Embed final sent message into pgvector (ZDR enforced)
  try {
    const embedInput = `Subject: ${params.finalSubject}\n\n${params.finalBody}`.trim();
    if (embedInput.length >= 12) {
      const vec = await generateEmbedding(embedInput, {
        userId: params.userId,
        feature: "outbound_sent_embedding",
        zdr: true,
      });
      await admin
        .from("outreach_messages")
        .update({ embedding: toPgVectorLiteral(vec) })
        .eq("id", params.outreachMessageId)
        .eq("user_id", params.userId);
      embedded = true;
    }
  } catch {
    // Non-fatal: embedding failures never block outbound workflow
  }

  // 2. Check autonomy setting & edit threshold (>= 10% edited)
  if (params.editDistanceRatio < 0.1) {
    await admin
      .from("outreach_messages")
      .update({ style_diff_analyzed: true })
      .eq("id", params.outreachMessageId)
      .eq("user_id", params.userId);
    return { embedded, rulesCreated, rulesReinforced };
  }

  try {
    const { data: config } = await admin
      .from("search_configs")
      .select("autonomy_settings")
      .eq("user_id", params.userId)
      .maybeSingle();

    const learnSetting = (
      config?.autonomy_settings as Record<string, unknown> | null | undefined
    )?.learnStyleFromEdits;
    if (learnSetting === "off") {
      return { embedded, rulesCreated, rulesReinforced };
    }

    const { data: existingRules } = await admin
      .from("agent_memory_rules")
      .select("id, summary, sentiment, evidence_count")
      .eq("user_id", params.userId)
      .eq("category", "outbound_voice")
      .eq("active", true)
      .order("evidence_count", { ascending: false })
      .limit(20);

    const rulesListText =
      (existingRules ?? []).length > 0
        ? (existingRules ?? [])
            .map(
              (r) =>
                `- [${r.id}] (${r.sentiment}, evidence=${r.evidence_count}): ${r.summary}`
            )
            .join("\n")
        : "(none yet)";

    const { object } = await generateStructuredJson({
      tier: "fast",
      zdr: true,
      userId: params.userId,
      feature: "outbound_style_diff_analyzer",
      schema: StyleDiffResultSchema,
      schemaName: "OutboundStyleDiff",
      maxOutputTokens: 4096,
      system:
        "You are an expert writing-style diff analyzer. Compare an AI-generated outbound email draft against the user's final edited version. Extract ONLY durable, concrete, reusable writing-voice rules (e.g., opening style, length preference, sign-off, tone, phrases removed/added). Ignore company-specific facts or one-off names. Consolidate with existing rules whenever possible.",
      prompt: [
        `Existing active outbound_voice rules:`,
        rulesListText,
        ``,
        `--- ORIGINAL AI DRAFT ---`,
        `Subject: ${params.originalAiSubject}`,
        params.originalAiBody,
        ``,
        `--- USER FINAL SENT VERSION (edit ratio ${(params.editDistanceRatio * 100).toFixed(0)}%) ---`,
        `Subject: ${params.finalSubject}`,
        params.finalBody,
        ``,
        `Return JSON with:`,
        `- newRules: up to 2 concrete, concise rules not already captured above (sentiment='positive' for patterns the user prefers, 'negative' for patterns/phrases the user stripped).`,
        `- reinforcedRuleIds: IDs from existing rules that this edit confirms.`,
        `- supersededRuleIds: IDs from existing rules that this edit directly contradicts.`,
      ].join("\n"),
    });

    const validExistingIds = new Set((existingRules ?? []).map((r) => r.id));

    for (const ruleId of object.reinforcedRuleIds) {
      if (!validExistingIds.has(ruleId)) continue;
      const current = (existingRules ?? []).find((r) => r.id === ruleId);
      if (!current) continue;
      await admin
        .from("agent_memory_rules")
        .update({ evidence_count: (current.evidence_count ?? 1) + 1 })
        .eq("id", ruleId)
        .eq("user_id", params.userId);
      rulesReinforced += 1;
    }

    let firstNewId: string | null = null;
    for (const rule of object.newRules) {
      const cleanedSummary = rule.summary.trim();
      if (!cleanedSummary) continue;
      const { data: inserted } = await admin
        .from("agent_memory_rules")
        .insert({
          user_id: params.userId,
          category: "outbound_voice",
          sentiment: rule.sentiment,
          summary: cleanedSummary,
          source_label: "Draft Edit",
          origin: "draft_edit",
          evidence_count: 1,
          active: true,
        })
        .select("id")
        .maybeSingle();
      if (inserted?.id) {
        if (!firstNewId) firstNewId = inserted.id;
        rulesCreated += 1;
      }
    }

    for (const oldId of object.supersededRuleIds) {
      if (!validExistingIds.has(oldId)) continue;
      await admin
        .from("agent_memory_rules")
        .update({
          active: false,
          superseded_by: firstNewId,
        })
        .eq("id", oldId)
        .eq("user_id", params.userId);
    }

    await admin
      .from("outreach_messages")
      .update({ style_diff_analyzed: true })
      .eq("id", params.outreachMessageId)
      .eq("user_id", params.userId);
  } catch {
    // Non-fatal background style analysis
  }

  return { embedded, rulesCreated, rulesReinforced };
}
