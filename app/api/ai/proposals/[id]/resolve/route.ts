import { NextResponse } from "next/server";
import { z } from "zod";
import {
  executeProposalAction,
  isUuid,
  mapProposalRowToDto,
  sanitizeInternalHref,
  undoProposalAction,
  type ProposalDbRow,
} from "@/lib/ai/orion-tools";
import { isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const resolveProposalSchema = z
  .object({
    status: z.enum(["approved", "dismissed", "pending"]).optional(),
    action: z.enum(["approve", "dismiss", "undo", "restore"]).optional(),
  })
  .refine((data) => Boolean(data.status || data.action), {
    message: "Either status or action is required.",
  });

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", code: "ENV_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable.", code: "ENV_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Invalid proposal ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = resolveProposalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid resolve payload.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const targetStatus: "approved" | "dismissed" | "pending" =
    parsed.data.status ??
    (parsed.data.action === "approve"
      ? "approved"
      : parsed.data.action === "dismiss"
        ? "dismissed"
        : "pending");

  const { data: existing, error: fetchErr } = await supabase
    .from("ai_action_proposals")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json(
      { error: "Action proposal not found." },
      { status: 404 }
    );
  }

  const row = existing as ProposalDbRow;

  // Case 1: Approve -> atomically claim pending proposal FIRST to prevent TOCTOU double-execution
  if (targetStatus === "approved") {
    const claimedAt = new Date().toISOString();
    const { data: claimed, error: claimErr } = await supabase
      .from("ai_action_proposals")
      .update({
        status: "approved",
        resolved_at: claimedAt,
      })
      .eq("id", id)
      .eq("user_id", user.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    if (claimErr) {
      return NextResponse.json(
        { error: claimErr.message ?? "Failed to claim proposal for approval." },
        { status: 500 }
      );
    }

    if (!claimed) {
      return NextResponse.json(
        {
          error: "Proposal is no longer pending and has already been resolved.",
          proposal: mapProposalRowToDto(row),
        },
        { status: 409 }
      );
    }

    try {
      const exec = await executeProposalAction(supabase, user.id, row);
      const { data: updated, error: updateErr } = await supabase
        .from("ai_action_proposals")
        .update({
          status: "approved",
          auto_executed: false,
          undo_snapshot: exec.undoSnapshot,
          execution_result: exec.executionResult,
          deep_link_label: exec.deepLinkLabel ?? row.deep_link_label,
          deep_link_href:
            sanitizeInternalHref(exec.deepLinkHref) ?? row.deep_link_href,
          resolved_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .eq("user_id", user.id)
        .select("*")
        .single();

      if (updateErr || !updated) {
        return NextResponse.json(
          { error: updateErr?.message ?? "Failed to update proposal status." },
          { status: 500 }
        );
      }

      return NextResponse.json({
        proposal: mapProposalRowToDto(updated as ProposalDbRow),
      });
    } catch (execErr) {
      const message =
        execErr instanceof Error ? execErr.message : "Proposal execution failed.";

      // Roll back claim so the proposal returns to `pending` (`resolved_at: null`)
      const { data: rolledBackRow } = await supabase
        .from("ai_action_proposals")
        .update({
          status: "pending",
          execution_result: { error: message },
          resolved_at: null,
        })
        .eq("id", row.id)
        .eq("user_id", user.id)
        .select("*")
        .single();

      return NextResponse.json(
        {
          error: message,
          proposal: rolledBackRow
            ? mapProposalRowToDto(rolledBackRow as ProposalDbRow)
            : mapProposalRowToDto({
                ...row,
                status: "pending",
                resolved_at: null,
                execution_result: { error: message },
              }),
        },
        { status: 422 }
      );
    }
  }

  // Case 2: Pending (Undo / Restore)
  if (targetStatus === "pending") {
    let undoSummary: string | null = null;
    if (
      (row.status === "approved" || row.status === "auto_applied") &&
      row.undo_snapshot
    ) {
      try {
        const res = await undoProposalAction(supabase, user.id, row);
        undoSummary = res.summary;
      } catch (undoErr) {
        return NextResponse.json(
          {
            error:
              undoErr instanceof Error
                ? undoErr.message
                : "Failed to revert proposal.",
          },
          { status: 500 }
        );
      }
    }

    const { data: updated, error: updateErr } = await supabase
      .from("ai_action_proposals")
      .update({
        status: "pending",
        auto_executed: false,
        undo_snapshot: null,
        execution_result: undoSummary ? { summary: undoSummary } : null,
        resolved_at: null,
      })
      .eq("id", row.id)
      .eq("user_id", user.id)
      .select("*")
      .single();

    if (updateErr || !updated) {
      return NextResponse.json(
        { error: updateErr?.message ?? "Failed to restore proposal." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      proposal: mapProposalRowToDto(updated as ProposalDbRow),
    });
  }

  // Case 3: Dismissed (undo first if previously applied)
  if (
    (row.status === "approved" || row.status === "auto_applied") &&
    row.undo_snapshot
  ) {
    await undoProposalAction(supabase, user.id, row);
  }

  const { data: updated, error: updateErr } = await supabase
    .from("ai_action_proposals")
    .update({
      status: "dismissed",
      auto_executed: false,
      undo_snapshot: null,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", row.id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message ?? "Failed to dismiss proposal." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    proposal: mapProposalRowToDto(updated as ProposalDbRow),
  });
}
