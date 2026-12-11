import { NextResponse } from "next/server";
import {
  loadSingleOpportunity,
  recordStageTransitionEffects,
} from "@/lib/pipeline/queries";
import {
  deriveDomainFromCompanyOrUrl,
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import {
  normalizeOpportunityComp,
  updateOpportunitySchema,
} from "@/lib/pipeline/schemas";
import type { KanbanStage } from "@/lib/pipeline/types";

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: "Invalid opportunity id" }, { status: 400 });
  }

  // Allow either UUID or BC-XXX code for deep-link hydration
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const isCode = /^BC-\d+$/i.test(id);
  if (!isUuid && !isCode) {
    return NextResponse.json(
      { error: "Invalid id: expected UUID or BC-XXX code" },
      { status: 400 }
    );
  }

  const card = await loadSingleOpportunity(auth.supabase, auth.user.id, id);
  if (!card) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  return NextResponse.json({ card });
}

export async function PATCH(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const idCheck = validateUuidParam(id, "opportunity id");
  if (!idCheck.ok) return idCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = updateOpportunitySchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const { data: existing, error: fetchError } = await supabase
    .from("opportunities")
    .select(
      "id, stage, company, role, track_key, discovered_job_id, priority_score, applied_at, salary_min_usd, salary_max_usd, target_comp_usd"
    )
    .eq("id", idCheck.value)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const patch = parsed.data;
  const nowIso = new Date().toISOString();
  const dbUpdate: Record<string, unknown> = {
    last_activity_at: nowIso,
  };

  if (patch.company !== undefined) {
    dbUpdate.company = patch.company;
    if (patch.companyDomain === undefined) {
      dbUpdate.company_domain = deriveDomainFromCompanyOrUrl(
        patch.company,
        patch.jobUrl
      );
    }
  }
  if (patch.companyDomain !== undefined) {
    dbUpdate.company_domain = patch.companyDomain;
  }
  if (patch.role !== undefined) dbUpdate.role = patch.role;
  if (patch.location !== undefined) dbUpdate.location = patch.location;
  if (patch.jobUrl !== undefined) dbUpdate.job_url = patch.jobUrl;
  if (patch.trackKey !== undefined) dbUpdate.track_key = patch.trackKey;
  if (patch.priority !== undefined) dbUpdate.priority = patch.priority;
  if (patch.remoteStatus !== undefined) dbUpdate.remote_status = patch.remoteStatus;
  if (patch.remoteVerification !== undefined) {
    dbUpdate.remote_verification = patch.remoteVerification;
  }
  if (patch.employmentType !== undefined) {
    dbUpdate.employment_type = patch.employmentType;
  }
  if (patch.healthcareStatus !== undefined) {
    dbUpdate.healthcare_status = patch.healthcareStatus;
  }
  if (patch.employerKind !== undefined) dbUpdate.employer_kind = patch.employerKind;
  if (patch.resumeVariantId !== undefined) {
    dbUpdate.resume_variant_id = patch.resumeVariantId;
  }
  if (patch.tailoredResumeId !== undefined) {
    dbUpdate.tailored_resume_id = patch.tailoredResumeId;
  }
  if (patch.coverLetterDraftId !== undefined) {
    dbUpdate.cover_letter_draft_id = patch.coverLetterDraftId;
  }
  if (patch.coverLetterStatus !== undefined) {
    dbUpdate.cover_letter_status = patch.coverLetterStatus;
  }
  if (patch.tags !== undefined) dbUpdate.tags = patch.tags;
  if (patch.strengths !== undefined) dbUpdate.strengths = patch.strengths;
  if (patch.gaps !== undefined) dbUpdate.gaps = patch.gaps;
  if (patch.appliedAt !== undefined) dbUpdate.applied_at = patch.appliedAt;

  if (
    patch.salaryMinUsd !== undefined ||
    patch.salaryMaxUsd !== undefined ||
    patch.targetCompUsd !== undefined
  ) {
    const normalized = normalizeOpportunityComp({
      salaryMinUsd:
        patch.salaryMinUsd !== undefined
          ? patch.salaryMinUsd
          : existing.salary_min_usd,
      salaryMaxUsd:
        patch.salaryMaxUsd !== undefined
          ? patch.salaryMaxUsd
          : existing.salary_max_usd,
      targetCompUsd: patch.targetCompUsd,
    });
    dbUpdate.salary_min_usd = normalized.salaryMinUsd;
    dbUpdate.salary_max_usd = normalized.salaryMaxUsd;
    dbUpdate.target_comp_usd = normalized.targetCompUsd;
  }

  const prevStage = existing.stage as KanbanStage;
  const stageChanged = patch.stage !== undefined && patch.stage !== prevStage;
  if (stageChanged && patch.stage) {
    dbUpdate.stage = patch.stage;
    dbUpdate.stage_changed_at = nowIso;
    if (patch.stage === "Applied" && !existing.applied_at && patch.appliedAt === undefined) {
      dbUpdate.applied_at = nowIso;
    }
  }

  const { error: updateError } = await supabase
    .from("opportunities")
    .update(dbUpdate)
    .eq("id", idCheck.value)
    .eq("user_id", user.id);

  if (updateError) {
    return NextResponse.json(
      { error: "Failed to update opportunity", detail: updateError.message },
      { status: 500 }
    );
  }

  if (stageChanged && patch.stage) {
    await recordStageTransitionEffects(
      supabase,
      user.id,
      {
        id: existing.id,
        company: patch.company ?? existing.company,
        role: patch.role ?? existing.role,
        track_key: patch.trackKey ?? existing.track_key,
        discovered_job_id: existing.discovered_job_id,
        priority_score: existing.priority_score,
      },
      prevStage,
      patch.stage,
      "user"
    );
  }

  const card = await loadSingleOpportunity(supabase, user.id, idCheck.value);
  return NextResponse.json({ card });
}

export async function DELETE(_request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const idCheck = validateUuidParam(id, "opportunity id");
  if (!idCheck.ok) return idCheck.response;

  const { supabase, user } = auth;
  const { data: deleted, error } = await supabase
    .from("opportunities")
    .delete()
    .eq("id", idCheck.value)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Failed to delete opportunity", detail: error.message },
      { status: 500 }
    );
  }

  if (!deleted) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, id: deleted.id });
}
