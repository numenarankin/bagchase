import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import {
  aiTailorOutputSchema,
  tailorSuggestRequestSchema,
} from "@/lib/resumes/schemas";
import { evaluateResumeForRole } from "@/lib/resumes/scoring";
import {
  computeContextNotesHash,
  mapContextNoteRow,
  mapDiscoveredJobToTargetRole,
  mapOpportunityToTargetRole,
  mapResumeVariantRow,
  mapTweakRow,
  requireAuthedSupabase,
} from "@/lib/resumes/server";
import type {
  MatchEvaluation,
  ResumeTweak,
  TargetRole,
  TweakTargetSection,
} from "@/lib/resumes/types";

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

  const parsed = tailorSuggestRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const {
    baseVariantId,
    opportunityId,
    discoveredJobId,
    customJob,
    forceRegenerate,
  } = parsed.data;

  const [variantRes, contextRes, configRes] = await Promise.all([
    supabase
      .from("resume_variants")
      .select("*")
      .eq("id", baseVariantId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("candidate_context_notes")
      .select("*")
      .eq("user_id", user.id)
      .neq("title", "__search_scope_preferences__"),
    supabase
      .from("search_configs")
      .select("tailoring_aggressiveness")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (!variantRes.data) {
    return NextResponse.json(
      { error: "Base resume variant not found" },
      { status: 404 }
    );
  }

  const variant = mapResumeVariantRow(
    variantRes.data as Record<string, unknown>
  );
  const contextItems = (contextRes.data ?? []).map((row) =>
    mapContextNoteRow(row as Record<string, unknown>)
  );
  const activeNotes = contextItems.filter((c) => c.active);
  const contextHash = computeContextNotesHash(
    (contextRes.data ?? []) as Array<{
      id: string;
      active: boolean;
      updated_at?: string;
    }>
  );

  // Resolve target role + company profile hooks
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
  } else if (customJob) {
    targetRole = {
      id: "__custom__",
      opportunityId: null,
      discoveredJobId: null,
      isInboxJob: false,
      company: customJob.company,
      companyDomain: "",
      title: customJob.title,
      location: customJob.location?.trim() || "Remote",
      remoteMode: "Remote",
      compRange: "Comp unlisted",
      compMidK: 100,
      stage: "Saved",
      recommendedArchetype: variant.archetype,
      preferredVariantId: variant.id,
      requiredSkills: [],
      preferredSignals: [],
      roleSummary: customJob.description.slice(0, 360),
      description: customJob.description,
      tweaks: [],
    };
  }

  if (!targetRole) {
    return NextResponse.json(
      { error: "Target role not found" },
      { status: 404 }
    );
  }

  const isCustomTarget = !resolvedOpportunityId && !resolvedDiscoveredJobId;

  // Return cached pending suggestions if content hash matches and not regenerating
  if (!forceRegenerate && !isCustomTarget) {
    let existingQuery = supabase
      .from("resume_tailoring_suggestions")
      .select("*")
      .eq("user_id", user.id)
      .eq("base_variant_id", variant.id)
      .eq("base_content_hash", variant.contentHash || "")
      .eq("status", "pending");

    if (resolvedOpportunityId) {
      existingQuery = existingQuery.eq("opportunity_id", resolvedOpportunityId);
    } else if (resolvedDiscoveredJobId) {
      existingQuery = existingQuery.eq(
        "discovered_job_id",
        resolvedDiscoveredJobId
      );
    }

    const { data: existingTweaks } = await existingQuery.order("created_at", {
      ascending: true,
    });

    if (existingTweaks && existingTweaks.length > 0) {
      return NextResponse.json({
        tweaks: existingTweaks.map((r) =>
          mapTweakRow(r as Record<string, unknown>)
        ),
        evaluation: evaluateResumeForRole(variant, targetRole, contextItems),
        cached: true,
      });
    }
  }

  if (!isOpenRouterConfigured()) {
    return NextResponse.json(
      {
        error:
          "OpenRouter API key is not configured yet. Add OPENROUTER_API_KEY to .env.local to generate grounded AI tailoring diffs.",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  // Pull optional Exa company profile context
  let companySummary = "";
  let outreachHooks: string[] = [];
  if (targetRole.companyDomain) {
    const { data: cp } = await supabase
      .from("company_profiles")
      .select("summary, outreach_hooks")
      .eq("company_domain", targetRole.companyDomain)
      .maybeSingle();
    if (cp) {
      companySummary = String(cp.summary ?? "");
      if (Array.isArray(cp.outreach_hooks)) {
        outreachHooks = cp.outreach_hooks
          .map((h) =>
            typeof h === "string"
              ? h
              : typeof h === "object" && h !== null
                ? String(
                    (h as { hook?: string; summary?: string; title?: string })
                      .hook ??
                      (h as { summary?: string }).summary ??
                      (h as { title?: string }).title ??
                      ""
                  )
                : ""
          )
          .filter(Boolean)
          .slice(0, 4);
      }
    }
  }

  const aggressiveness =
    (configRes.data as { tailoring_aggressiveness?: string } | null)
      ?.tailoring_aggressiveness ?? "targeted";

  const aggressivenessGuidance =
    aggressiveness === "light"
      ? "Light polish: keep 85%+ of original phrasing, focus on crisp keyword alignment and summary lead."
      : aggressiveness === "deep"
        ? "Deep rewrite: reframe summary and up to 4 bullets decisively for this exact executive/role rubric while remaining 100% truthful."
        : "Targeted tweaks: propose 3–4 surgical high-leverage edits across Summary, key Experience bullets, and Core Skills.";

  const { object, modelId } = await generateStructuredJson({
    tier: "deep",
    feature: "resume_tailor_suggest",
    userId: user.id,
    zdr: true,
    maxOutputTokens: 4096,
    schema: aiTailorOutputSchema,
    schemaName: "ResumeTailoringPlan",
    system: [
      "You are BagChase's grounded resume tailoring strategist.",
      "Generate surgical, truthful resume edits (`tweaks`) to maximize fit for the target role.",
      "ABSOLUTE TRUTHFULNESS GUARDRAIL:",
      "- You may ONLY cite employers, job titles, dates, tools, scopes, and metrics that explicitly appear in the BASE RESUME or the ACTIVE CANDIDATE CONTEXT NOTES.",
      "- NEVER invent a company, executive title, budget, headcount, percentage, or software tool that is not grounded in the provided inputs.",
      "- For every experience tweak, copy the exact `experienceId` and 0-based `bulletIndex` from the base resume and set `before` to the exact existing bullet text.",
      "- For every summary tweak, set `before` to the exact current summary.",
      "- For every skills tweak, only add skills truthfully evidenced in the resume or active context notes.",
      `Tailoring aggressiveness mode: ${aggressivenessGuidance}`,
    ].join("\n"),
    prompt: [
      `TARGET ROLE: ${targetRole.title} at ${targetRole.company}`,
      `Location: ${targetRole.location} (${targetRole.remoteMode}) · Comp: ${targetRole.compRange}`,
      companySummary ? `Company Overview: ${companySummary}` : "",
      outreachHooks.length > 0
        ? `Company Signals:\n${outreachHooks.map((h) => `- ${h}`).join("\n")}`
        : "",
      `JOB DESCRIPTION:\n${(targetRole.description || targetRole.roleSummary).slice(0, 8000)}`,
      "",
      "=== BASE RESUME (VERIFIED FACTS ONLY) ===",
      `Name: ${variant.candidateName}`,
      `Archetype: ${variant.archetype}`,
      `Headline: ${variant.headline}`,
      `Summary: ${variant.summary}`,
      `Skills: ${variant.skills.join(", ")}`,
      "Experience:",
      ...variant.experience.map((exp) =>
        [
          `  experienceId="${exp.id}" | ${exp.role} at ${exp.company} (${exp.period}, ${exp.location})`,
          ...exp.bullets.map((b, i) => `    [bulletIndex=${i}] ${b}`),
        ].join("\n")
      ),
      "",
      "=== ACTIVE CANDIDATE CONTEXT NOTES (VERIFIED FACTS ONLY) ===",
      activeNotes.length > 0
        ? activeNotes
            .map(
              (n) =>
                `noteId="${n.id}" [${n.category}] ${n.title}: ${n.detail}${n.impactMetric ? ` (Metric: ${n.impactMetric})` : ""}`
            )
            .join("\n")
        : "No active candidate context notes.",
    ]
      .filter(Boolean)
      .join("\n"),
  });

  const validNoteIds = new Set(activeNotes.map((n) => n.id));
  const rowsToInsert = object.tweaks.map((tw) => {
    let targetSpec: TweakTargetSection;
    if (tw.sectionKind === "skills") {
      targetSpec = {
        kind: "skills",
        addSkills: (tw.addSkills ?? []).filter(Boolean),
      };
    } else if (tw.sectionKind === "experience") {
      const matchedExp =
        variant.experience.find((e) => e.id === tw.experienceId) ??
        variant.experience[0];
      const bulletIndex =
        typeof tw.bulletIndex === "number" && tw.bulletIndex >= 0
          ? tw.bulletIndex
          : 0;
      targetSpec = {
        kind: "experience",
        experienceId: matchedExp?.id ?? "exp-0",
        bulletIndex,
        label: matchedExp
          ? `${matchedExp.company} · Bullet ${bulletIndex + 1}`
          : tw.sectionLabel,
      };
    } else {
      targetSpec = { kind: "summary" };
    }

    const validNoteId =
      tw.sourceContextNoteId && validNoteIds.has(tw.sourceContextNoteId)
        ? tw.sourceContextNoteId
        : null;

    return {
      user_id: user.id,
      base_variant_id: variant.id,
      base_content_hash: variant.contentHash || "",
      opportunity_id: resolvedOpportunityId,
      discovered_job_id: resolvedOpportunityId ? null : resolvedDiscoveredJobId,
      section_label: tw.sectionLabel,
      title: tw.title,
      rationale: tw.rationale,
      grounded_in: tw.groundedIn,
      source_context_note_id: validNoteId,
      score_lift: Math.min(8, Math.max(1, Math.round(tw.scoreLift))),
      before_text: tw.before,
      after_text: tw.after,
      target_spec: targetSpec,
      status: "pending",
      model_id: modelId,
    };
  });

  const deterministic = evaluateResumeForRole(variant, targetRole, contextItems);
  const skillsScore = Math.round(object.skillsScore);
  const evaluation: MatchEvaluation = {
    overallScore: Math.round(object.overallScore),
    skillsScore,
    technicalScore: skillsScore,
    scopeScore: Math.round(object.scopeScore),
    contextScore: Math.round(object.contextScore),
    activeContextMatched: deterministic.activeContextMatched,
    strengths: object.strengths.map((s, i) => ({ id: `ai-s-${i}`, ...s })),
    gaps: object.gaps.map((g, i) => ({ id: `ai-g-${i}`, ...g })),
    evaluatorKind: "llm",
    scoredAt: new Date().toISOString(),
  };

  if (isCustomTarget) {
    // Ephemeral tweaks for custom pasted JD (resume_tailoring_suggestions requires opp or job FK)
    const customTweaks: ResumeTweak[] = rowsToInsert.map((r, idx) => ({
      id: `custom-tweak-${idx + 1}-${crypto.randomUUID().slice(0, 8)}`,
      roleId: "__custom__",
      sectionLabel: r.section_label,
      title: r.title,
      rationale: r.rationale,
      groundedIn: r.grounded_in,
      sourceContextNoteId: r.source_context_note_id,
      scoreLift: r.score_lift,
      before: r.before_text,
      after: r.after_text,
      target: r.target_spec,
      status: "pending",
    }));

    return NextResponse.json({
      tweaks: customTweaks,
      evaluation,
      cached: false,
      modelId,
    });
  }

  // Clear older pending tweaks for this (baseVariantId, target)
  let clearQuery = supabase
    .from("resume_tailoring_suggestions")
    .delete()
    .eq("user_id", user.id)
    .eq("base_variant_id", variant.id)
    .eq("status", "pending");

  if (resolvedOpportunityId) {
    clearQuery = clearQuery.eq("opportunity_id", resolvedOpportunityId);
  } else if (resolvedDiscoveredJobId) {
    clearQuery = clearQuery.eq("discovered_job_id", resolvedDiscoveredJobId);
  }
  await clearQuery;

  const { data: insertedTweaks, error: insertErr } = await supabase
    .from("resume_tailoring_suggestions")
    .insert(rowsToInsert)
    .select("*");

  if (insertErr) {
    return NextResponse.json({ error: insertErr.message }, { status: 500 });
  }

  // Persist fresh LLM score
  let delScore = supabase
    .from("resume_scores")
    .delete()
    .eq("user_id", user.id)
    .eq("variant_id", variant.id);
  if (resolvedOpportunityId) {
    delScore = delScore.eq("opportunity_id", resolvedOpportunityId);
  } else if (resolvedDiscoveredJobId) {
    delScore = delScore.eq("discovered_job_id", resolvedDiscoveredJobId);
  }
  await delScore;

  await supabase.from("resume_scores").insert({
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
    evaluator_kind: "llm",
    scored_at: evaluation.scoredAt,
  });

  const tweaks: ResumeTweak[] = (insertedTweaks ?? []).map((row) =>
    mapTweakRow(row as Record<string, unknown>)
  );

  return NextResponse.json({
    tweaks,
    evaluation,
    cached: false,
    modelId,
  });
}
