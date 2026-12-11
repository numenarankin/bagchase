import { NextResponse } from "next/server";
import { streamOpenRouterText } from "@/lib/ai/openrouter";
import { STYLE_PROFILES } from "@/lib/cover-letters/data";
import { generateCoverLetterRequestSchema } from "@/lib/cover-letters/schemas";
import { normalizeStyleProfileId } from "@/lib/cover-letters/server";
import type { GroundingMeta } from "@/lib/cover-letters/types";
import { isOpenRouterConfigured } from "@/lib/env";
import { mapResumeVariantRow, requireAuthedSupabase } from "@/lib/resumes/server";

export const maxDuration = 60;

function sseFrame(payload: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(payload)}\n\n`);
}

export async function POST(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  if (!isOpenRouterConfigured()) {
    return NextResponse.json(
      {
        error:
          "OpenRouter API key is not configured yet. Add OPENROUTER_API_KEY to .env.local to stream AI cover letters.",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = generateCoverLetterRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const styleId = normalizeStyleProfileId(input.styleProfileId);
  const stylePreset =
    STYLE_PROFILES.find((s) => s.id === styleId) ?? STYLE_PROFILES[0];

  // Hydrate grounding context in parallel
  const [
    profileRes,
    configRes,
    samplesRes,
    voiceRulesRes,
    contextNotesRes,
    oppRes,
    jobRes,
    templateRes,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, headline, location, affiliations, default_resume_variant_id")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("search_configs")
      .select("avoid_phrases, elevator_pitch, prose_tone")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("writing_samples")
      .select("id, title, source_type, full_text, detected_patterns, voice_dna")
      .eq("user_id", user.id)
      .eq("active", true)
      .order("updated_at", { ascending: false })
      .limit(4),
    supabase
      .from("agent_memory_rules")
      .select("id, summary, sentiment")
      .eq("user_id", user.id)
      .eq("category", "outbound_voice")
      .eq("active", true)
      .order("evidence_count", { ascending: false })
      .limit(12),
    supabase
      .from("candidate_context_notes")
      .select("category, title, detail, impact_metric")
      .eq("user_id", user.id)
      .eq("active", true)
      .neq("title", "__search_scope_preferences__")
      .limit(12),
    input.opportunityId
      ? supabase
          .from("opportunities")
          .select("*")
          .eq("id", input.opportunityId)
          .eq("user_id", user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    input.discoveredJobId
      ? supabase
          .from("discovered_jobs")
          .select("*")
          .eq("id", input.discoveredJobId)
          .eq("user_id", user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    input.templateId
      ? supabase
          .from("cover_letter_templates")
          .select("id, user_id, name, body, structure, word_target, use_count")
          .eq("id", input.templateId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const profile = (profileRes.data as Record<string, unknown> | null) ?? {};
  const config = (configRes.data as Record<string, unknown> | null) ?? {};
  const opp = (oppRes.data as Record<string, unknown> | null) ?? null;
  let job = (jobRes.data as Record<string, unknown> | null) ?? null;

  if (!job && opp?.discovered_job_id) {
    const { data: linkedJob } = await supabase
      .from("discovered_jobs")
      .select("*")
      .eq("id", opp.discovered_job_id)
      .eq("user_id", user.id)
      .maybeSingle();
    job = (linkedJob as Record<string, unknown> | null) ?? null;
  }

  // Load linked resume variant
  const targetResumeId =
    input.resumeVariantId ??
    (opp?.tailored_resume_id as string | null) ??
    (opp?.resume_variant_id as string | null) ??
    (profile.default_resume_variant_id as string | null);

  let resumeRow: Record<string, unknown> | null = null;
  if (targetResumeId) {
    const { data } = await supabase
      .from("resume_variants")
      .select("*")
      .eq("id", targetResumeId)
      .eq("user_id", user.id)
      .maybeSingle();
    resumeRow = (data as Record<string, unknown> | null) ?? null;
  }
  if (!resumeRow) {
    const { data } = await supabase
      .from("resume_variants")
      .select("*")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    resumeRow = (data as Record<string, unknown> | null) ?? null;
  }
  const resume = resumeRow ? mapResumeVariantRow(resumeRow) : null;

  // Load Exa company_profiles.outreach_hooks
  const companyDomain = String(
    opp?.company_domain ?? job?.company_domain ?? ""
  ).trim();
  let outreachHooks: string[] = [];
  let companySummary = "";

  if (companyDomain) {
    const { data: cp } = await supabase
      .from("company_profiles")
      .select("summary, outreach_hooks")
      .eq("company_domain", companyDomain)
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

  const samples = (samplesRes.data ?? []) as Array<Record<string, unknown>>;
  const voiceRules = (voiceRulesRes.data ?? []) as Array<
    Record<string, unknown>
  >;
  const contextNotes = (contextNotesRes.data ?? []) as Array<
    Record<string, unknown>
  >;
  const templateRow = (templateRes.data as Record<string, unknown> | null) ?? null;

  const mergedAvoidPhrases = Array.from(
    new Set([
      ...(input.avoidPhrases ?? []),
      ...(Array.isArray(config.avoid_phrases)
        ? config.avoid_phrases.map(String)
        : []),
      ...stylePreset.avoidedCliches,
    ])
  ).filter(Boolean);

  const candidateName =
    String(profile.full_name || resume?.candidateName || "Candidate").trim();
  const connectionTier = String(
    opp?.best_connection_tier ?? job?.best_connection_tier ?? "cold"
  );
  const connectionSummary = String(
    opp?.connection_summary ?? job?.connection_summary ?? ""
  );

  const intensityGuidance =
    input.intensity === "strict"
      ? "Mirror the candidate's sentence cadence, directness, and openings strictly. Keep total length crisp (160–210 words)."
      : input.intensity === "subtle"
        ? "Lightly reflect the candidate's warmth and clarity while following the template structure cleanly (200–260 words)."
        : "Blend the candidate's Voice DNA and learned rules seamlessly into a sharp, human cover letter (180–235 words).";

  const systemPrompt = [
    "You are BagChase's executive ghostwriter drafting a bespoke, authentic cover letter.",
    "STRICT TRUTHFULNESS GUARDRAIL:",
    "- Cite ONLY real employers, titles, tools, metrics, and experiences explicitly provided in the candidate's resume or active context notes.",
    "- NEVER fabricate companies, numbers, certifications, or connections.",
    `- Style Preset: ${stylePreset.name} (${stylePreset.tagline})`,
    `- Mirroring Intensity: ${intensityGuidance}`,
    mergedAvoidPhrases.length > 0
      ? `- STRICTLY AVOID these phrases/clichés: ${mergedAvoidPhrases.join(", ")}.`
      : "",
    voiceRules.length > 0
      ? `- ACTIVE LEARNED VOICE RULES (follow carefully):\n${voiceRules
          .map((r) => `  • [${r.sentiment}] ${String(r.summary)}`)
          .join("\n")}`
      : "",
    "Output ONLY the clean cover letter prose ready to send (greeting through sign-off). No markdown headings, no preamble, no meta-commentary.",
  ]
    .filter(Boolean)
    .join("\n");

  const jdText =
    input.jobDescription?.trim() ||
    String(job?.description ?? job?.agent_summary ?? "").trim();

  const userPrompt = [
    `CANDIDATE NAME: ${candidateName}`,
    `TARGET COMPANY: ${input.company}`,
    `TARGET ROLE: ${input.role}`,
    `ADDRESSED TO: ${input.hiringManager || "Hiring Team"}`,
    input.emphasisIds.length > 0
      ? `SELECTED EMPHASIS: ${input.emphasisIds.join(", ")}`
      : "",
    connectionSummary
      ? `CONNECTION / SHARED AFFINITY (${connectionTier}): ${connectionSummary}`
      : "",
    companySummary ? `COMPANY OVERVIEW: ${companySummary}` : "",
    outreachHooks.length > 0
      ? `EXA COMPANY / EXEC HOOKS (weave 1 naturally if relevant):\n${outreachHooks.map((h) => `- ${h}`).join("\n")}`
      : "",
    jdText ? `JOB DESCRIPTION:\n${jdText.slice(0, 6000)}` : "",
    "",
    resume
      ? [
          `=== CANDIDATE RESUME (${resume.name} · ${resume.archetype}) ===`,
          `Headline: ${resume.headline}`,
          `Summary: ${resume.summary}`,
          `Skills: ${resume.skills.join(", ")}`,
          ...resume.experience.map(
            (e) =>
              `- ${e.role} @ ${e.company} (${e.period}): ${e.bullets.join(" | ")}`
          ),
        ].join("\n")
      : `Candidate Headline: ${String(profile.headline ?? "")}`,
    "",
    contextNotes.length > 0
      ? [
          "=== ACTIVE CANDIDATE CONTEXT NOTES ===",
          ...contextNotes.map(
            (n) =>
              `[${String(n.category)}] ${String(n.title)}: ${String(n.detail)}${n.impact_metric ? ` (${String(n.impact_metric)})` : ""}`
          ),
        ].join("\n")
      : "",
    "",
    samples.length > 0
      ? [
          "=== CANDIDATE VOICE DNA & WRITING SAMPLES ===",
          ...samples.map((s) => {
            const dna = (s.voice_dna as Record<string, unknown> | null) ?? {};
            const patterns = Array.isArray(s.detected_patterns)
              ? s.detected_patterns.join(", ")
              : "";
            return [
              `Sample: "${String(s.title)}" (${String(s.source_type)})`,
              patterns ? `Patterns: ${patterns}` : "",
              dna.toneSummary ? `Tone: ${String(dna.toneSummary)}` : "",
              `Excerpt: ${String(s.full_text ?? "").slice(0, 700)}`,
            ]
              .filter(Boolean)
              .join("\n");
          }),
        ].join("\n\n")
      : "",
    "",
    templateRow || input.templateBody
      ? [
          `=== TEMPLATE STRUCTURE REFERENCE (${String(templateRow?.name ?? "Selected Template")}) ===`,
          String(templateRow?.body ?? input.templateBody ?? "").slice(0, 2500),
        ].join("\n")
      : "",
    input.customPoints.trim()
      ? `\n=== SPECIFIC TALKING POINTS TO WEAVE IN ===\n${input.customPoints.trim()}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const { stream, modelId } = streamOpenRouterText({
    tier: "deep",
    feature: "cover_letter_generate",
    userId: user.id,
    zdr: true,
    system: systemPrompt,
    prompt: userPrompt,
    temperature: 0.55,
    maxOutputTokens: 4096,
  });

  const groundingMeta: GroundingMeta = {
    exaHooksUsed: outreachHooks,
    sampleIdsUsed: samples.map((s) => String(s.id)),
    voiceRuleIdsUsed: voiceRules.map((r) => String(r.id)),
    connectionTier,
    resumeVariantName: resume?.name,
    modelId,
  };

  // Increment template use_count best-effort (only for user-owned templates)
  if (input.templateId && templateRow && templateRow.user_id === user.id) {
    void supabase
      .from("cover_letter_templates")
      .update({ use_count: Number(templateRow.use_count ?? 0) + 1 })
      .eq("id", input.templateId)
      .eq("user_id", user.id);
  }

  const bodyStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        controller.enqueue(sseFrame({ type: "meta", groundingMeta }));
        let fullText = "";
        for await (const delta of stream.textStream) {
          fullText += delta;
          controller.enqueue(sseFrame({ type: "delta", text: delta }));
        }
        const trimmed = fullText.trim();
        if (!trimmed) {
          controller.enqueue(
            sseFrame({
              type: "error",
              error:
                "The AI model returned an empty cover letter. Please try generating again.",
            })
          );
          return;
        }
        controller.enqueue(
          sseFrame({ type: "done", fullText: trimmed, groundingMeta })
        );
      } catch (err) {
        controller.enqueue(
          sseFrame({
            type: "error",
            error:
              err instanceof Error
                ? err.message
                : "Stream interrupted during generation",
          })
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(bodyStream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
