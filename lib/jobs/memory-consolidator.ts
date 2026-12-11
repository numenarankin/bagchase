import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { generateStructuredJson } from "@/lib/ai/openrouter";
import { bumpSearchConfigVersion } from "@/lib/config/dream-job";
import { isOpenRouterConfigured } from "@/lib/env";
import { formatRelativeTime } from "@/lib/jobs/comp";
import {
  memoryConsolidationSchema,
  type MemoryConsolidationOutput,
} from "@/lib/jobs/schemas";
import type { AgentFeedbackEntry, FeedbackSentiment } from "@/lib/jobs/types";

export interface ConsolidateFeedbackInput {
  supabase: SupabaseClient;
  userId: string;
  feedbackId: string;
  jobId: string;
  jobTitle: string;
  company: string;
  sentiment: FeedbackSentiment;
  userScore?: number | null;
  agentScore?: number | null;
  tags: string[];
  note: string;
}

export interface ConsolidateFeedbackResult {
  action: "merge" | "supersede" | "create";
  memoryRule: AgentFeedbackEntry;
  supersededRuleId?: string | null;
  suggestDealbreakerPromotion: boolean;
}

interface ExistingRuleRow {
  id: string;
  sentiment: string;
  summary: string;
  source_label: string;
  origin: string;
  evidence_count: number;
  structured_rule: Record<string, unknown> | null;
  active: boolean;
  created_at: string;
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function buildFallbackSummary(input: ConsolidateFeedbackInput): string {
  const tagText = input.tags.length > 0 ? input.tags.join(", ") : "";
  if (input.note.trim() && tagText) {
    return `${tagText}: ${input.note.trim()}`.slice(0, 240);
  }
  if (input.note.trim()) {
    return input.note.trim().slice(0, 240);
  }
  if (tagText) {
    return input.sentiment === "positive"
      ? `Prioritize roles with: ${tagText}`
      : `Avoid / penalize roles with: ${tagText}`;
  }
  return input.sentiment === "positive"
    ? `Prefer roles similar to ${input.jobTitle} at ${input.company}`
    : `Deprioritize roles similar to ${input.jobTitle} at ${input.company}`;
}

function chooseDeterministicConsolidation(
  input: ConsolidateFeedbackInput,
  existingRules: ExistingRuleRow[]
): MemoryConsolidationOutput {
  const proposedSummary = buildFallbackSummary(input);
  let bestSameSentiment: { rule: ExistingRuleRow; score: number } | null = null;
  let bestOppositeSentiment: { rule: ExistingRuleRow; score: number } | null = null;

  for (const rule of existingRules) {
    const sim = jaccardSimilarity(proposedSummary, rule.summary);
    if (rule.sentiment === input.sentiment) {
      if (!bestSameSentiment || sim > bestSameSentiment.score) {
        bestSameSentiment = { rule, score: sim };
      }
    } else if (!bestOppositeSentiment || sim > bestOppositeSentiment.score) {
      bestOppositeSentiment = { rule, score: sim };
    }
  }

  if (bestSameSentiment && bestSameSentiment.score >= 0.35) {
    return {
      action: "merge",
      targetRuleId: bestSameSentiment.rule.id,
      sentiment: input.sentiment,
      summary: bestSameSentiment.rule.summary,
      structuredRule: {
        kind: input.sentiment === "negative" ? "penalty" : "boost",
        scoreDelta: input.sentiment === "negative" ? -12 : 10,
      },
    };
  }

  if (bestOppositeSentiment && bestOppositeSentiment.score >= 0.5) {
    return {
      action: "supersede",
      targetRuleId: bestOppositeSentiment.rule.id,
      sentiment: input.sentiment,
      summary: proposedSummary,
      structuredRule: {
        kind: input.sentiment === "negative" ? "penalty" : "boost",
        scoreDelta: input.sentiment === "negative" ? -12 : 10,
      },
    };
  }

  return {
    action: "create",
    targetRuleId: null,
    sentiment: input.sentiment,
    summary: proposedSummary,
    structuredRule: {
      kind: input.sentiment === "negative" ? "penalty" : "boost",
      scoreDelta: input.sentiment === "negative" ? -10 : 8,
    },
  };
}

/**
 * Consolidates explicit job feedback into `agent_memory_rules (category='job_matching')`:
 * - Merges recurring patterns (incrementing `evidence_count`)
 * - Supersedes contradicted rules (`superseded_by = newRule.id`, `active = false`)
 * - Creates clean generalized rules when novel
 * - Proposes hard dealbreaker promotion when a negative rule reaches `evidence_count >= 3`.
 */
export async function consolidateJobFeedback(
  input: ConsolidateFeedbackInput
): Promise<ConsolidateFeedbackResult> {
  const { supabase, userId } = input;

  const { data: existingData } = await supabase
    .from("agent_memory_rules")
    .select(
      "id, sentiment, summary, source_label, origin, evidence_count, structured_rule, active, created_at"
    )
    .eq("user_id", userId)
    .eq("category", "job_matching")
    .eq("active", true)
    .is("superseded_by", null)
    .order("evidence_count", { ascending: false })
    .limit(40);

  const existingRules = (existingData ?? []) as ExistingRuleRow[];
  const existingMap = new Map(existingRules.map((r) => [r.id, r]));

  let decision: MemoryConsolidationOutput;

  if (isOpenRouterConfigured()) {
    try {
      const rulesList =
        existingRules.length > 0
          ? existingRules
              .map(
                (r) =>
                  `- id=${r.id} | sentiment=${r.sentiment} | evidence=${r.evidence_count} | summary="${r.summary}"`
              )
              .join("\n")
          : "No existing rules yet.";

      const { object } = await generateStructuredJson({
        tier: "fast",
        feature: "job_memory_consolidator",
        userId,
        zdr: true,
        schema: memoryConsolidationSchema,
        schemaName: "JobMemoryConsolidation",
        temperature: 0.15,
        maxOutputTokens: 2048,
        system: [
          "You are BagChase's Job-Matching Memory Consolidator.",
          "Given new user feedback on a discovered job and existing active memory rules, decide whether to:",
          "1. 'merge' into an existing rule with the SAME sentiment if they express the same preference or constraint (return its exact id as targetRuleId and a refined generalized summary).",
          "2. 'supersede' an existing rule if the new feedback directly contradicts it (return its exact id as targetRuleId and the new rule summary).",
          "3. 'create' a brand new concise, actionable rule (under 180 chars) if it represents a distinct preference or constraint.",
          "Always generalize beyond the single company name unless the user explicitly wants to block/prefer that company.",
        ].join("\n"),
        prompt: [
          `NEW FEEDBACK:`,
          `Job: ${input.jobTitle} at ${input.company}`,
          `Sentiment: ${input.sentiment}`,
          `User Score: ${input.userScore ?? "unset"} (Agent Score: ${input.agentScore ?? "unset"})`,
          `Tags: ${input.tags.join(", ") || "none"}`,
          `Note: ${input.note || "none"}`,
          "",
          `EXISTING ACTIVE JOB MATCHING RULES:`,
          rulesList,
        ].join("\n"),
      });

      // Validate targetRuleId actually belongs to existing rules
      if (
        (object.action === "merge" || object.action === "supersede") &&
        (!object.targetRuleId || !existingMap.has(object.targetRuleId))
      ) {
        decision = { ...object, action: "create", targetRuleId: null };
      } else {
        decision = object;
      }
    } catch {
      decision = chooseDeterministicConsolidation(input, existingRules);
    }
  } else {
    decision = chooseDeterministicConsolidation(input, existingRules);
  }

  const sourceLabel = `${input.company} · ${input.jobTitle}`.slice(0, 120);
  let savedRow: ExistingRuleRow | null = null;
  let supersededRuleId: string | null = null;

  if (decision.action === "merge" && decision.targetRuleId) {
    const target = existingMap.get(decision.targetRuleId)!;
    const nextEvidence = (target.evidence_count ?? 1) + 1;

    const { data, error } = await supabase
      .from("agent_memory_rules")
      .update({
        summary: decision.summary,
        sentiment: decision.sentiment,
        evidence_count: nextEvidence,
        source_feedback_id: input.feedbackId,
        structured_rule: decision.structuredRule ?? target.structured_rule ?? {},
      })
      .eq("id", target.id)
      .eq("user_id", userId)
      .select(
        "id, sentiment, summary, source_label, origin, evidence_count, structured_rule, active, created_at"
      )
      .single();

    if (!error && data) {
      savedRow = data as ExistingRuleRow;
    }
  } else {
    const { data, error } = await supabase
      .from("agent_memory_rules")
      .insert({
        user_id: userId,
        category: "job_matching",
        sentiment: decision.sentiment,
        summary: decision.summary,
        source_label: sourceLabel,
        origin: "job_feedback",
        source_feedback_id: input.feedbackId,
        structured_rule: decision.structuredRule ?? {},
        evidence_count: 1,
        active: true,
      })
      .select(
        "id, sentiment, summary, source_label, origin, evidence_count, structured_rule, active, created_at"
      )
      .single();

    if (!error && data) {
      savedRow = data as ExistingRuleRow;

      if (decision.action === "supersede" && decision.targetRuleId) {
        supersededRuleId = decision.targetRuleId;
        await supabase
          .from("agent_memory_rules")
          .update({
            active: false,
            superseded_by: savedRow.id,
          })
          .eq("id", decision.targetRuleId)
          .eq("user_id", userId);
      }
    }
  }

  await bumpSearchConfigVersion(supabase, userId);

  const nowIso = new Date().toISOString();
  const evidenceCount = savedRow?.evidence_count ?? 1;
  const finalSentiment: FeedbackSentiment =
    savedRow?.sentiment === "negative" ? "negative" : decision.sentiment;

  const memoryRule: AgentFeedbackEntry = {
    id: savedRow?.id ?? input.feedbackId,
    jobId: input.jobId,
    jobLabel: savedRow?.source_label || sourceLabel,
    sentiment: finalSentiment,
    userScore: input.userScore ?? null,
    agentScore: input.agentScore ?? null,
    tags: input.tags,
    note: input.note,
    memorySummary: savedRow?.summary ?? decision.summary,
    origin: "job_feedback",
    evidenceCount,
    active: savedRow?.active ?? true,
    createdAt: savedRow?.created_at ?? nowIso,
    createdAtLabel: formatRelativeTime(savedRow?.created_at ?? nowIso),
    structuredRule: savedRow?.structured_rule ?? decision.structuredRule ?? null,
  };

  const suggestDealbreakerPromotion =
    finalSentiment === "negative" && evidenceCount >= 3;

  return {
    action: decision.action,
    memoryRule,
    supersededRuleId,
    suggestDealbreakerPromotion,
  };
}
