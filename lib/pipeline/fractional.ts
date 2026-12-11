import type { SupabaseClient } from "@supabase/supabase-js";
import type { KanbanStage } from "@/lib/pipeline/types";

export const BOARD_POSITION_STEP = 1024;
export const BOARD_POSITION_MIN_GAP = 1e-4;

export interface FractionalPositionResult {
  position: number;
  needsReindex: boolean;
}

/**
 * Computes an O(1) fractional `board_position` between optional neighbors.
 * Triggers automatic column re-indexing when precision gap falls below `1e-4`.
 */
export function computeFractionalPosition(
  prevPosition: number | null | undefined,
  nextPosition: number | null | undefined
): FractionalPositionResult {
  const hasPrev =
    typeof prevPosition === "number" && Number.isFinite(prevPosition);
  const hasNext =
    typeof nextPosition === "number" && Number.isFinite(nextPosition);

  if (!hasPrev && !hasNext) {
    return { position: BOARD_POSITION_STEP, needsReindex: false };
  }

  if (!hasPrev && hasNext) {
    return {
      position: nextPosition - BOARD_POSITION_STEP,
      needsReindex: false,
    };
  }

  if (hasPrev && !hasNext) {
    return {
      position: prevPosition + BOARD_POSITION_STEP,
      needsReindex: false,
    };
  }

  const lo = prevPosition as number;
  const hi = nextPosition as number;
  const gap = Math.abs(hi - lo);
  const midpoint = (lo + hi) / 2;

  if (!Number.isFinite(midpoint) || gap < BOARD_POSITION_MIN_GAP) {
    return {
      position: midpoint,
      needsReindex: true,
    };
  }

  return {
    position: midpoint,
    needsReindex: false,
  };
}

/**
 * Produces evenly spaced `1024`-stepped positions for an ordered list of card IDs.
 */
export function buildReindexedPositions(
  orderedIds: string[]
): Array<{ id: string; boardPosition: number }> {
  return orderedIds.map((id, idx) => ({
    id,
    boardPosition: (idx + 1) * BOARD_POSITION_STEP,
  }));
}

/**
 * Re-indexes all opportunities in a `(user_id, stage)` column with clean `1024`
 * gaps whenever fractional precision falls below `1e-4`.
 */
export async function reindexStageBoardPositions(
  supabase: SupabaseClient,
  userId: string,
  stage: KanbanStage,
  explicitOrderedIds?: string[]
): Promise<Map<string, number>> {
  let orderedIds = explicitOrderedIds;

  if (!orderedIds) {
    const { data } = await supabase
      .from("opportunities")
      .select("id")
      .eq("user_id", userId)
      .eq("stage", stage)
      .order("board_position", { ascending: true })
      .order("updated_at", { ascending: false });

    orderedIds = (data ?? []).map((row) => String(row.id));
  }

  const updates = buildReindexedPositions(orderedIds);
  const resultMap = new Map<string, number>();

  for (const item of updates) {
    resultMap.set(item.id, item.boardPosition);
    await supabase
      .from("opportunities")
      .update({ board_position: item.boardPosition })
      .eq("id", item.id)
      .eq("user_id", userId);
  }

  return resultMap;
}
