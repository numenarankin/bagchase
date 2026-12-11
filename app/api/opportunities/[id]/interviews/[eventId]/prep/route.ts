import { NextResponse } from "next/server";
import { generateOpenRouterText } from "@/lib/ai/openrouter";
import { EnvNotConfiguredError, isOpenRouterConfigured } from "@/lib/env";
import { getUserTimezone, mapInterviewRow } from "@/lib/pipeline/queries";
import {
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";

type RouteParams = { params: Promise<{ id: string; eventId: string }> };

export async function POST(_request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  if (!isOpenRouterConfigured()) {
    return NextResponse.json(
      {
        error:
          "OpenRouter API key is not configured yet. Add OPENROUTER_API_KEY in .env.local.",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  const { id, eventId } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;
  const eventCheck = validateUuidParam(eventId, "interview event id");
  if (!eventCheck.ok) return eventCheck.response;

  const { supabase, user } = auth;

  const [eventRes, oppRes, profileRes] = await Promise.all([
    supabase
      .from("interview_events")
      .select(
        "id, opportunity_id, title, round_type, scheduled_at, duration_minutes, interviewers, meeting_url, status, prep_notes, orion_brief_markdown, created_at, updated_at"
      )
      .eq("id", eventCheck.value)
      .eq("opportunity_id", oppCheck.value)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("opportunities")
      .select(
        "id, company, company_domain, role, location, remote_status, remote_verification, employment_type, healthcare_status, salary_min_usd, salary_max_usd, strengths, gaps, connection_summary, resume_variant_id, tailored_resume_id, discovered_job_id"
      )
      .eq("id", oppCheck.value)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("full_name, headline, timezone, default_resume_variant_id")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  if (!eventRes.data) {
    return NextResponse.json(
      { error: "Interview round not found" },
      { status: 404 }
    );
  }
  if (!oppRes.data) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const opp = oppRes.data;
  const event = eventRes.data;
  const resumeId =
    opp.tailored_resume_id ??
    opp.resume_variant_id ??
    profileRes.data?.default_resume_variant_id ??
    null;

  const [jobRes, companyRes, resumeRes] = await Promise.all([
    opp.discovered_job_id
      ? supabase
          .from("discovered_jobs")
          .select("description, responsibilities, requirements, benefits_summary")
          .eq("id", opp.discovered_job_id)
          .eq("user_id", user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    opp.company_domain
      ? supabase
          .from("company_profiles")
          .select("company_name, company_stage, summary, recent_signals, outreach_hooks")
          .eq("company_domain", opp.company_domain)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    resumeId
      ? supabase
          .from("resume_variants")
          .select("name, headline, summary, skills, highlights, experience, raw_text")
          .eq("id", resumeId)
          .eq("user_id", user.id)
          .maybeSingle()
      : supabase
          .from("resume_variants")
          .select("name, headline, summary, skills, highlights, experience, raw_text")
          .eq("user_id", user.id)
          .order("is_default", { ascending: false })
          .limit(1)
          .maybeSingle(),
  ]);

  const interviewersText = Array.isArray(event.interviewers) && event.interviewers.length > 0
    ? JSON.stringify(event.interviewers)
    : "Not listed";

  const jobSection = jobRes.data
    ? [
        `Description: ${(jobRes.data.description || "").slice(0, 3500)}`,
        Array.isArray(jobRes.data.responsibilities) && jobRes.data.responsibilities.length > 0
          ? `Responsibilities: ${jobRes.data.responsibilities.join(" | ")}`
          : "",
        Array.isArray(jobRes.data.requirements) && jobRes.data.requirements.length > 0
          ? `Requirements: ${jobRes.data.requirements.join(" | ")}`
          : "",
        jobRes.data.benefits_summary
          ? `Benefits: ${jobRes.data.benefits_summary}`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "No full job description attached yet (use role title, strengths, and gaps).";

  const companySection = companyRes.data
    ? [
        `Stage: ${companyRes.data.company_stage ?? "Unknown"}`,
        `Summary: ${companyRes.data.summary ?? ""}`,
        `Recent Signals: ${JSON.stringify(companyRes.data.recent_signals ?? [])}`,
        `Outreach Hooks: ${JSON.stringify(companyRes.data.outreach_hooks ?? [])}`,
      ].join("\n")
    : `Company: ${opp.company} (${opp.company_domain || "domain unknown"})`;

  const resumeSection = resumeRes.data
    ? [
        `Resume Variant: ${resumeRes.data.name}`,
        `Headline: ${resumeRes.data.headline}`,
        `Summary: ${resumeRes.data.summary}`,
        `Skills: ${(resumeRes.data.skills ?? []).join(", ")}`,
        `Highlights: ${(resumeRes.data.highlights ?? []).join(" | ")}`,
        `Experience: ${JSON.stringify(resumeRes.data.experience ?? []).slice(0, 3500)}`,
        resumeRes.data.raw_text
          ? `Raw Excerpt: ${resumeRes.data.raw_text.slice(0, 2000)}`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "No resume uploaded yet — give general executive-level framing and flag where candidate should plug in concrete stories.";

  const systemPrompt = [
    "You are Orion, an executive job-search strategist preparing a candidate for a high-stakes interview round.",
    "STRICT GROUNDING RULE: Ground every talking point, metric, and career story strictly in the provided Resume, Job Description, and Company Profile.",
    "NEVER invent employers, dates, metrics, or credentials not present in the context.",
    "Write concise, scannable Markdown with:",
    "1. **Round Focus & Executive Lens** (what this interviewer cares about most)",
    "2. **3 Grounded Proof Stories** (mapped from candidate resume to JD needs)",
    "3. **Likely Tough Questions & Crisp Answers** (including addressing any listed gaps)",
    "4. **Smart Questions to Ask** (including verifying True Remote, W-2/Healthcare benefits, executive working style, and comp expectations tactfully)",
    "5. **Pre-Call Checklist**",
  ].join("\n");

  const userPrompt = [
    `## Interview Round`,
    `- Title: ${event.title}`,
    `- Round Type: ${event.round_type}`,
    `- Duration: ${event.duration_minutes} minutes`,
    `- Interviewers: ${interviewersText}`,
    event.prep_notes ? `- Existing Notes: ${event.prep_notes}` : "",
    ``,
    `## Opportunity`,
    `- Company: ${opp.company}`,
    `- Role: ${opp.role}`,
    `- Location / Remote: ${opp.location} (${opp.remote_status} / ${opp.remote_verification})`,
    `- Employment / Healthcare: ${opp.employment_type} / ${opp.healthcare_status}`,
    opp.salary_min_usd || opp.salary_max_usd
      ? `- Salary Range: $${opp.salary_min_usd ?? "?"}–$${opp.salary_max_usd ?? "?"}`
      : "",
    opp.connection_summary ? `- Connection / Affinity: ${opp.connection_summary}` : "",
    Array.isArray(opp.strengths) && opp.strengths.length > 0
      ? `- Strengths: ${opp.strengths.join("; ")}`
      : "",
    Array.isArray(opp.gaps) && opp.gaps.length > 0
      ? `- Gaps to Address: ${opp.gaps.join("; ")}`
      : "",
    ``,
    `## Job Description`,
    jobSection,
    ``,
    `## Company Profile`,
    companySection,
    ``,
    `## Candidate Resume`,
    resumeSection,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const result = await generateOpenRouterText({
      tier: "deep",
      zdr: true,
      feature: "interview_prep_brief",
      userId: user.id,
      system: systemPrompt,
      prompt: userPrompt,
      temperature: 0.35,
      maxOutputTokens: 6144,
    });

    const briefMarkdown = result.text.trim();
    if (!briefMarkdown) {
      return NextResponse.json(
        { error: "AI returned an empty prep brief. Please try again." },
        { status: 502 }
      );
    }

    const { data: updated, error: updateErr } = await supabase
      .from("interview_events")
      .update({ orion_brief_markdown: briefMarkdown })
      .eq("id", eventCheck.value)
      .eq("opportunity_id", oppCheck.value)
      .eq("user_id", user.id)
      .select(
        "id, opportunity_id, title, round_type, scheduled_at, duration_minutes, interviewers, meeting_url, status, prep_notes, orion_brief_markdown, created_at, updated_at"
      )
      .single();

    if (updateErr || !updated) {
      return NextResponse.json(
        { error: "Failed to save prep brief", detail: updateErr?.message },
        { status: 500 }
      );
    }

    const [timezone] = await Promise.all([
      getUserTimezone(supabase, user.id),
      supabase.from("opportunity_activities").insert({
        user_id: user.id,
        opportunity_id: oppCheck.value,
        kind: "agent",
        actor: "Orion",
        message: `Generated deep interview prep brief for "${event.title}".`,
        metadata: { interviewEventId: event.id, modelId: result.modelId },
        editable: false,
      }),
    ]);

    return NextResponse.json({
      interview: mapInterviewRow(updated, timezone),
      briefMarkdown,
      modelId: result.modelId,
    });
  } catch (err) {
    if (err instanceof EnvNotConfiguredError) {
      return NextResponse.json(
        { error: err.message, setupRequired: true },
        { status: 503 }
      );
    }
    const message = err instanceof Error ? err.message : "Interview prep failed";
    return NextResponse.json(
      { error: "Failed to generate interview prep brief", detail: message },
      { status: 500 }
    );
  }
}
