import { NextResponse } from "next/server";
import {
  computeFractionalPosition,
  reindexStageBoardPositions,
} from "@/lib/pipeline/fractional";
import {
  loadSingleOpportunity,
  recordStageTransitionEffects,
} from "@/lib/pipeline/queries";
import {
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { moveOpportunitySchema } from "@/lib/pipeline/schemas";
import type { KanbanStage } from "@/lib/pipeline/types";

type RouteParams = { params: Promise<{ id: string }> };

async function handleMove(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const idCheck = validateUuidParam(id, "opportunity id");
  if (!idCheck.ok) return idCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = moveOpportunitySchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const {
    targetStage,
    targetTrackKey,
    prevPosition,
    nextPosition,
    orderedIdsInStage,
  } = parsed.data;

  const { data: existing, error: fetchError } = await supabase
    .from("opportunities")
    .select(
      "id, stage, track_key, company, role, discovered_job_id, priority_score, applied_at"
    )
    .eq("id", idCheck.value)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const { position, needsReindex } = computeFractionalPosition(
    prevPosition,
    nextPosition
  );

  const prevStage = existing.stage as KanbanStage;
  const stageChanged = prevStage !== targetStage;
  const nowIso = new Date().toISOString();

  const dbUpdate: Record<string, unknown> = {
    stage: targetStage,
    board_position: position,
    last_activity_at: nowIso,
  };

  if (targetTrackKey) {
    dbUpdate.track_key = targetTrackKey;
  }
  if (stageChanged) {
    dbUpdate.stage_changed_at = nowIso;
    if (targetStage === "Applied" && !existing.applied_at) {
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
      { error: "Failed to move opportunity", detail: updateError.message },
      { status: 500 }
    );
  }

  let reindexed = false;
  if (needsReindex) {
    await reindexStageBoardPositions(
      supabase,
      user.id,
      targetStage,
      orderedIdsInStage
    );
    reindexed = true;
  }

  if (stageChanged) {
    await recordStageTransitionEffects(
      supabase,
      user.id,
      {
        id: existing.id,
        company: existing.company,
        role: existing.role,
        track_key: targetTrackKey ?? existing.track_key,
        discovered_job_id: existing.discovered_job_id,
        priority_score: existing.priority_score,
      },
      prevStage,
      targetStage,
      "user"
    );
  }

  const card = await loadSingleOpportunity(supabase, user.id, idCheck.value);
  return NextResponse.json({ card, reindexed });
}

export async function PATCH(request: Request, context: RouteParams) {
  return handleMove(request, context);
}

export async function POST(request: Request, context: RouteParams) {
  return handleMove(request, context);
}
