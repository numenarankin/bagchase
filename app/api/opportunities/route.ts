import { NextResponse } from "next/server";
import { BOARD_POSITION_STEP } from "@/lib/pipeline/fractional";
import {
  loadPipelineBoardDataForUser,
  loadSingleOpportunity,
  recordStageTransitionEffects,
} from "@/lib/pipeline/queries";
import {
  deriveDomainFromCompanyOrUrl,
  parseJsonBody,
  requireAuthenticatedPipelineClient,
} from "@/lib/pipeline/route-helpers";
import {
  createOpportunitySchema,
  normalizeOpportunityComp,
} from "@/lib/pipeline/schemas";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { supabase, user } = auth;
  const data = await loadPipelineBoardDataForUser(supabase, user.id);

  const url = new URL(request.url);
  const stageFilter = url.searchParams.get("stage");
  const trackFilter = url.searchParams.get("trackKey");
  const query = url.searchParams.get("q")?.trim().toLowerCase();

  let cards = data.cards;
  if (stageFilter) {
    cards = cards.filter((c) => c.stage === stageFilter);
  }
  if (trackFilter) {
    cards = cards.filter((c) => c.trackKey === trackFilter);
  }
  if (query) {
    cards = cards.filter((c) =>
      `${c.company} ${c.role} ${c.code} ${c.location}`
        .toLowerCase()
        .includes(query)
    );
  }

  return NextResponse.json({
    cards,
    tracks: data.tracks,
    resumeVariants: data.resumeVariants,
    timezone: data.timezone,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { supabase, user } = auth;
  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = createOpportunitySchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const comp = normalizeOpportunityComp({
    salaryMinUsd: input.salaryMinUsd,
    salaryMaxUsd: input.salaryMaxUsd,
    targetCompUsd: input.targetCompUsd,
    hourlyMinUsd: input.hourlyMinUsd,
    hourlyMaxUsd: input.hourlyMaxUsd,
  });

  // Allocate atomic BC-XXX code via RPC
  const { data: allocatedCode, error: rpcError } = await supabase.rpc(
    "allocate_opportunity_code",
    { p_user_id: user.id }
  );

  if (rpcError || typeof allocatedCode !== "string" || !allocatedCode) {
    return NextResponse.json(
      {
        error: "Failed to allocate opportunity code",
        detail: rpcError?.message ?? "RPC returned empty code",
      },
      { status: 500 }
    );
  }

  // Compute top board_position in target stage
  const { data: topRows } = await supabase
    .from("opportunities")
    .select("board_position")
    .eq("user_id", user.id)
    .eq("stage", input.stage)
    .order("board_position", { ascending: true })
    .limit(1);

  const minExistingPos = topRows?.[0]?.board_position;
  const boardPosition =
    typeof minExistingPos === "number" && Number.isFinite(minExistingPos)
      ? minExistingPos - BOARD_POSITION_STEP
      : BOARD_POSITION_STEP;

  const companyDomain =
    input.companyDomain?.trim() ||
    deriveDomainFromCompanyOrUrl(input.company, input.jobUrl);

  const fitScore = input.fitScore ?? 0;
  const conversionScore = input.conversionScore ?? 0;
  const priorityScore =
    input.priorityScore ??
    (fitScore > 0 || conversionScore > 0
      ? Math.round(fitScore * 0.65 + conversionScore * 0.35)
      : 0);

  const nowIso = new Date().toISOString();
  const tags =
    input.tags && input.tags.length > 0
      ? input.tags
      : [
          input.remoteVerification === "true_remote"
            ? "True Remote"
            : input.remoteStatus,
          ...(input.employmentType === "w2_full_time" &&
          input.healthcareStatus === "confirmed"
            ? ["W-2 + Healthcare"]
            : []),
        ];

  const { data: inserted, error: insertError } = await supabase
    .from("opportunities")
    .insert({
      user_id: user.id,
      code: allocatedCode,
      discovered_job_id: input.discoveredJobId ?? null,
      track_key: input.trackKey,
      stage: input.stage,
      board_position: boardPosition,
      priority: input.priority,
      company: input.company,
      company_domain: companyDomain,
      role: input.role,
      location: input.location || "Remote (US)",
      remote_status: input.remoteStatus,
      remote_verification: input.remoteVerification,
      employment_type: input.employmentType,
      healthcare_status: input.healthcareStatus,
      employer_kind: input.employerKind,
      job_url: input.jobUrl || "",
      salary_min_usd: comp.salaryMinUsd,
      salary_max_usd: comp.salaryMaxUsd,
      target_comp_usd: comp.targetCompUsd,
      fit_score: fitScore,
      conversion_score: conversionScore,
      priority_score: priorityScore,
      strengths: input.strengths ?? [],
      gaps: input.gaps ?? [],
      tags,
      resume_variant_id: input.resumeVariantId ?? null,
      cover_letter_status: input.coverLetterStatus,
      applied_at: input.stage === "Applied" ? nowIso : null,
      stage_changed_at: nowIso,
      last_activity_at: nowIso,
    })
    .select("id, company, role, track_key, discovered_job_id, priority_score")
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      {
        error: "Failed to create opportunity",
        detail: insertError?.message,
      },
      { status: 500 }
    );
  }

  // Create default subtasks, initial stage_transitions, and opportunity_activities
  await Promise.all([
    supabase.from("opportunity_subtasks").insert([
      {
        user_id: user.id,
        opportunity_id: inserted.id,
        title: "Verify remote, W-2 & healthcare benefits fit",
        done: false,
        sort_order: 1024,
      },
      {
        user_id: user.id,
        opportunity_id: inserted.id,
        title: "Enrich decision-makers & check warm/affinity paths",
        done: false,
        sort_order: 2048,
      },
      {
        user_id: user.id,
        opportunity_id: inserted.id,
        title: "Tailor resume & prepare outbound touch or portal prompt",
        done: false,
        sort_order: 3072,
      },
    ]),
    recordStageTransitionEffects(
      supabase,
      user.id,
      inserted,
      null,
      input.stage,
      "user"
    ),
  ]);

  const card = await loadSingleOpportunity(supabase, user.id, inserted.id);
  return NextResponse.json({ card }, { status: 201 });
}
