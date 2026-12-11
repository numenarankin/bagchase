import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { generateStructuredJson } from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import { buildDeterministicBriefSegments } from "@/lib/dashboard/data";
import type { BriefSegment, MorningBriefMetrics } from "@/lib/dashboard/types";
import { loadWeeklyGoalSummaryForDashboard } from "@/lib/goals/queries";

const SAFE_INTERNAL_PREFIXES = [
  "/jobs",
  "/pipeline",
  "/inbox",
  "/network",
  "/goals",
  "/config",
  "/settings",
  "/resumes",
  "/cover-letters",
  "/orion",
] as const;

const BriefNarrativeSchema = z.object({
  summaryText: z.string().min(10).max(700),
  segments: z
    .array(
      z.object({
        text: z.string().min(1).max(260),
        strong: z.boolean().optional(),
        href: z.string().max(160).optional(),
      })
    )
    .min(1)
    .max(24),
});

function sanitizeBriefHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return undefined;
  const allowed = SAFE_INTERNAL_PREFIXES.some(
    (prefix) =>
      trimmed === prefix ||
      trimmed.startsWith(`${prefix}?`) ||
      trimmed.startsWith(`${prefix}/`)
  );
  return allowed ? trimmed : undefined;
}

export function sanitizeBriefSegments(raw: unknown): BriefSegment[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: BriefSegment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const text = typeof obj.text === "string" ? obj.text : "";
    if (!text) continue;
    const href = sanitizeBriefHref(
      typeof obj.href === "string" ? obj.href : undefined
    );
    cleaned.push({
      text,
      ...(obj.strong === true ? { strong: true } : {}),
      ...(href ? { href } : {}),
    });
  }
  return cleaned;
}

/**
 * Aggregates live SQL metrics for a user's Morning Brief.
 * Works with either an authenticated RLS Supabase client or service_role admin client.
 */
export async function collectMorningBriefMetrics(
  supabase: SupabaseClient,
  userId: string,
  timezone: string,
  now: Date = new Date()
): Promise<MorningBriefMetrics> {
  const since24hIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const next48hIso = new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString();

  const [
    oppsRes,
    overnightJobsRes,
    draftsRes,
    threadsRes,
    dueTasksRes,
    weeklyGoals,
  ] = await Promise.all([
    supabase
      .from("opportunities")
      .select("id, company, stage, follow_up_due_at, follow_up_state")
      .eq("user_id", userId)
      .not("stage", "in", '("Closed","Lost")'),
    supabase
      .from("discovered_jobs")
      .select("id, company, title, priority_score, best_connection_tier")
      .eq("user_id", userId)
      .eq("status", "inbox")
      .eq("is_expired", false)
      .gte("discovered_at", since24hIso)
      .order("priority_score", { ascending: false })
      .limit(20),
    supabase
      .from("outreach_messages")
      .select("id, opportunity_id, opportunities(company)")
      .eq("user_id", userId)
      .eq("status", "draft_ready")
      .order("created_at", { ascending: false })
      .limit(25),
    supabase
      .from("email_threads")
      .select("id, from_name, from_email, opportunity_id, opportunities(company)")
      .eq("user_id", userId)
      .eq("needs_reply", true)
      .eq("trashed", false)
      .eq("archived", false)
      .order("last_message_at", { ascending: false })
      .limit(20),
    supabase
      .from("tasks")
      .select("id")
      .eq("user_id", userId)
      .is("completed_at", null)
      .lte("due_at", next48hIso),
    loadWeeklyGoalSummaryForDashboard(supabase, userId, timezone, now),
  ]);

  const activeOpps = (oppsRes.data ?? []) as Array<{
    id: string;
    company: string;
    stage: string;
    follow_up_due_at: string | null;
    follow_up_state: string | null;
  }>;

  const activeCount = activeOpps.length;
  const interviewCount = activeOpps.filter(
    (o) => o.stage === "Interviewing" || o.stage === "Offer"
  ).length;
  const oppFollowUpsDue = activeOpps.filter((o) => {
    if (o.follow_up_state === "done") return false;
    if (o.follow_up_state === "overdue" || o.follow_up_state === "due-soon") {
      return true;
    }
    if (!o.follow_up_due_at) return false;
    const ms = new Date(o.follow_up_due_at).getTime();
    return !Number.isNaN(ms) && ms <= now.getTime() + 48 * 60 * 60 * 1000;
  }).length;
  const taskFollowUpsDue = (dueTasksRes.data ?? []).length;
  const followUpsDue = Math.max(oppFollowUpsDue, taskFollowUpsDue);

  const overnightJobs = (overnightJobsRes.data ?? []) as Array<{
    id: string;
    company: string;
    title: string;
    priority_score: number;
    best_connection_tier: string;
  }>;
  const overnightMatchesCount = overnightJobs.length;
  const overnightAffinityCount = overnightJobs.filter(
    (j) => j.best_connection_tier && j.best_connection_tier !== "cold"
  ).length;
  const topOvernight = overnightJobs[0] ?? null;

  const draftRows = (draftsRes.data ?? []) as unknown as Array<{
    id: string;
    opportunities: { company?: string } | { company?: string }[] | null;
  }>;
  const draftCompanies = Array.from(
    new Set(
      draftRows
        .map((d) => {
          const opp = Array.isArray(d.opportunities)
            ? d.opportunities[0]
            : d.opportunities;
          return opp?.company?.trim() ?? "";
        })
        .filter(Boolean)
    )
  ).slice(0, 3);

  const threadRows = (threadsRes.data ?? []) as unknown as Array<{
    id: string;
    from_name: string | null;
    from_email: string | null;
    opportunities: { company?: string } | { company?: string }[] | null;
  }>;
  const repliedCompanies = Array.from(
    new Set(
      threadRows
        .map((t) => {
          const opp = Array.isArray(t.opportunities)
            ? t.opportunities[0]
            : t.opportunities;
          if (opp?.company?.trim()) return opp.company.trim();
          if (t.from_name?.trim()) return t.from_name.trim();
          return "";
        })
        .filter(Boolean)
    )
  ).slice(0, 3);

  return {
    activeCount,
    interviewCount,
    followUpsDue,
    repliesWaitingCount: threadRows.length,
    repliedCompanies,
    draftsReadyCount: draftRows.length,
    draftCompanies,
    overnightMatchesCount,
    overnightAffinityCount,
    topOvernightCompany: topOvernight?.company ?? null,
    topOvernightTitle: topOvernight?.title ?? null,
    topOvernightScore: topOvernight ? Number(topOvernight.priority_score) : null,
    weeklyOutboundDone: weeklyGoals.weeklyOutbound.done,
    weeklyOutboundTarget: weeklyGoals.weeklyOutbound.target,
    weeklyAppsDone: weeklyGoals.weeklyApps.done,
    weeklyAppsTarget: weeklyGoals.weeklyApps.target,
  };
}

/**
 * Generates structured `TextSegment[]` Morning Brief narrative using OpenRouter `tier: "fast"`
 * (`z-ai/glm-5.3`) with ZDR enforced (`provider: { data_collection: "deny" }`).
 * Falls back cleanly to deterministic SQL narrative if OpenRouter is unconfigured or errors.
 */
export async function generateMorningBriefNarrative(
  userId: string,
  metrics: MorningBriefMetrics
): Promise<{
  segments: BriefSegment[];
  summaryText: string;
  modelUsed: string | null;
}> {
  const deterministic = buildDeterministicBriefSegments(metrics);

  const hasSignal =
    metrics.activeCount > 0 ||
    metrics.overnightMatchesCount > 0 ||
    metrics.draftsReadyCount > 0 ||
    metrics.repliesWaitingCount > 0 ||
    metrics.followUpsDue > 0 ||
    metrics.weeklyOutboundDone > 0 ||
    metrics.weeklyAppsDone > 0;

  if (!hasSignal || !isOpenRouterConfigured()) {
    return {
      ...deterministic,
      modelUsed: null,
    };
  }

  try {
    const { object, modelId } = await generateStructuredJson({
      tier: "fast",
      zdr: true,
      feature: "morning_brief",
      userId,
      schema: BriefNarrativeSchema,
      schemaName: "morning_brief_narrative",
      temperature: 0.2,
      maxOutputTokens: 2048,
      system:
        "You write ultra-crisp 2-sentence executive morning briefings for a personal job-search CRM. " +
        "Return structured segments that concatenate directly into the exact summaryText (preserve spaces cleanly). " +
        "Highlight key numbers/entities with strong: true and optional internal href from ONLY: /jobs, /pipeline, /inbox, /inbox?view=outbound-queue, /goals. " +
        "NEVER invent company names, counts, or facts not present in the JSON metrics. No fluff, no greeting.",
      prompt: `Generate today's morning brief from these live CRM metrics:\n${JSON.stringify(metrics, null, 2)}`,
    });

    const sanitizedSegments = sanitizeBriefSegments(object.segments);
    if (sanitizedSegments.length === 0) {
      return { ...deterministic, modelUsed: null };
    }

    const joined = sanitizedSegments.map((s) => s.text).join("").trim();
    return {
      segments: sanitizedSegments,
      summaryText: joined || object.summaryText.trim() || deterministic.summaryText,
      modelUsed: modelId,
    };
  } catch {
    return {
      ...deterministic,
      modelUsed: null,
    };
  }
}
