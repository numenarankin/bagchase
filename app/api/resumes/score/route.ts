import { NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import {
  aiScoreOutputSchema,
  scoreResumeRequestSchema,
} from "@/lib/resumes/schemas";
import { evaluateResumeForRole } from "@/lib/resumes/scoring";
import {
  computeContextNotesHash,
  mapContextNoteRow,
  mapDiscoveredJobToTargetRole,
  mapOpportunityToTargetRole,
  mapResumeVariantRow,
  requireAuthedSupabase,
} from "@/lib/resumes/server";
import type { MatchEvaluation, TargetRole } from "@/lib/resumes/types";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = scoreResumeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { variantId, opportunityId, discoveredJobId, useAi } = parsed.data;

  const [variantRes, contextRes] = await Promise.all([
    supabase
      .from("resume_variants")
      .select("*")
      .eq("id", variantId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("candidate_context_notes")
      .select("*")
      .eq("user_id", user.id)
      .neq("title", "__search_scope_preferences__"),
  ]);

  if (!variantRes.data) {
    return NextResponse.json(
      { error: "Resume variant not found" },
      { status: 404 }
    );
  }

  const variant = mapResumeVariantRow(
    variantRes.data as Record<string, unknown>
  );
  const contextItems = (contextRes.data ?? []).map((row) =>
    mapContextNoteRow(row as Record<string, unknown>)
  );
  const contextHash = computeContextNotesHash(
    (contextRes.data ?? []) as Array<{
      id: string;
      active: boolean;
      updated_at?: string;
    }>
  );

  // Resolve target role
  let targetRole: TargetRole | null = null;
  const resolvedOpportunityId: string | null = opportunityId ?? null;
  let resolvedDiscoveredJobId: string | null = discoveredJobId ?? null;

  if (opportunityId) {
    const { data: opp } = await supabase
      .from("opportunities")
      .select("*")
      .eq("id", opportunityId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!opp) {
      return NextResponse.json(
        { error: "Opportunity not found" },
        { status: 404 }
      );
    }

    let linkedJob: Record<string, unknown> | null = null;
    if (opp.discovered_job_id) {
      resolvedDiscoveredJobId = String(opp.discovered_job_id);
      const { data: jobRow } = await supabase
        .from("discovered_jobs")
        .select("*")
        .eq("id", opp.discovered_job_id)
        .eq("user_id", user.id)
        .maybeSingle();
      linkedJob = (jobRow as Record<string, unknown> | null) ?? null;
    }

    targetRole = mapOpportunityToTargetRole(
      opp as Record<string, unknown>,
      linkedJob,
      variant.id
    );
  } else if (discoveredJobId) {
    const { data: jobRow } = await supabase
      .from("discovered_jobs")
      .select("*")
      .eq("id", discoveredJobId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!jobRow) {
      return NextResponse.json(
        { error: "Discovered job not found" },
        { status: 404 }
      );
    }

    targetRole = mapDiscoveredJobToTargetRole(
      jobRow as Record<string, unknown>,
      variant.id
    );
  }

  if (!targetRole) {
    return NextResponse.json(
      { error: "Could not resolve target role" },
      { status: 404 }
    );
  }

  const deterministic = evaluateResumeForRole(
    variant,
    targetRole,
    contextItems
  );
  let evaluation: MatchEvaluation = deterministic;

  if (useAi && isOpenRouterConfigured()) {
    try {
      const activeNotes = contextItems.filter((c) => c.active);
      const { object } = await generateStructuredJson({
        tier: "balanced",
        feature: "resume_score",
        userId: user.id,
        zdr: true,
        maxOutputTokens: 4096,
        schema: aiScoreOutputSchema,
        schemaName: "ResumeMatchScore",
        system: [
          "You evaluate how strongly a candidate's resume and active context notes match a target job posting.",
          "Be role-agnostic (Executive Assistant, Operations, Chief of Staff, etc.).",
          "Cite ONLY real facts from the provided resume and active context notes. Never fabricate experience.",
        ].join("\n"),
        prompt: [
          `TARGET ROLE: ${targetRole.title} at ${targetRole.company} (${targetRole.location}, ${targetRole.remoteMode}, ${targetRole.compRange})`,
          `ROLE SUMMARY & JD:\n${(targetRole.description || targetRole.roleSummary).slice(0, 6000)}`,
          "",
          `RESUME (${variant.name}, ${variant.archetype}):`,
          `Headline: ${variant.headline}`,
          `Summary: ${variant.summary}`,
          `Skills: ${variant.skills.join(", ")}`,
          `Experience:\n${variant.experience
            .map((e) => `- ${e.role} @ ${e.company} (${e.period}): ${e.bullets.join(" | ")}`)
            .join("\n")}`,
          "",
          `ACTIVE CONTEXT NOTES:\n${
            activeNotes.length > 0
              ? activeNotes
                  .map((n) => `[${n.category}] ${n.title}: ${n.detail}`)
                  .join("\n")
              : "None"
          }`,
          "",
          `Deterministic baseline scores for calibration: overall=${deterministic.overallScore}, skills=${deterministic.skillsScore}, scope=${deterministic.scopeScore}, context=${deterministic.contextScore}.`,
        ].join("\n"),
      });

      const skillsScore = Math.round(object.skillsScore);
      evaluation = {
        overallScore: Math.round(object.overallScore),
        skillsScore,
        technicalScore: skillsScore,
        scopeScore: Math.round(object.scopeScore),
        contextScore: Math.round(object.contextScore),
        activeContextMatched: deterministic.activeContextMatched,
        strengths: object.strengths.map((s, idx) => ({
          id: `ai-str-${idx}`,
          ...s,
        })),
        gaps: object.gaps.map((g, idx) => ({
          id: `ai-gap-${idx}`,
          ...g,
        })),
        evaluatorKind: "llm",
        scoredAt: new Date().toISOString(),
      };
    } catch {
      // Keep deterministic evaluation cleanly on AI error
    }
  }

  // Persist to resume_scores (upsert by partial unique index)
  const scorePayload = {
    user_id: user.id,
    variant_id: variant.id,
    opportunity_id: resolvedOpportunityId,
    discovered_job_id: resolvedOpportunityId ? null : resolvedDiscoveredJobId,
    variant_content_hash: variant.contentHash || "",
    context_hash: contextHash,
    overall_score: evaluation.overallScore,
    skills_score: evaluation.skillsScore,
    scope_score: evaluation.scopeScore,
    context_score: evaluation.contextScore,
    matched_context_ids: evaluation.activeContextMatched.map((c) => c.id),
    strengths: evaluation.strengths,
    gaps: evaluation.gaps,
    evaluator_kind: evaluation.evaluatorKind ?? "heuristic",
    scored_at: new Date().toISOString(),
  };

  // Delete prior score for this exact pair and insert fresh row (avoids partial-index conflict quirks)
  let delQuery = supabase
    .from("resume_scores")
    .delete()
    .eq("user_id", user.id)
    .eq("variant_id", variant.id);

  if (resolvedOpportunityId) {
    delQuery = delQuery.eq("opportunity_id", resolvedOpportunityId);
  } else if (resolvedDiscoveredJobId) {
    delQuery = delQuery.eq("discovered_job_id", resolvedDiscoveredJobId);
  }
  await delQuery;
  await supabase.from("resume_scores").insert(scorePayload);

  return NextResponse.json({
    evaluation,
    evaluatorKind: evaluation.evaluatorKind ?? "heuristic",
  });
}
