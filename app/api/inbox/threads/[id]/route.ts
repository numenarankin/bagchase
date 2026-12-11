import { NextResponse } from "next/server";
import { z } from "zod";
import { isComposioConfigured } from "@/lib/env";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import { loadHydratedThreadsForUser } from "@/lib/gmail/queries";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const PatchThreadSchema = z.object({
  unread: z.boolean().optional(),
  starred: z.boolean().optional(),
  archived: z.boolean().optional(),
  trashed: z.boolean().optional(),
  snoozedUntil: z.string().datetime().nullable().optional(),
  needsReply: z.boolean().optional(),
  followUpRemindAt: z.string().datetime().nullable().optional(),
  labels: z.array(z.string().min(1).max(60)).max(30).optional(),
  opportunityId: z.string().uuid().nullable().optional(),
  stage: z
    .enum(["Saved", "Applied", "Outreach", "Interviewing", "Offer", "Closed", "Lost"])
    .optional(),
  applyDetectedSignal: z.boolean().optional(),
  sequenceAction: z.enum(["pause", "resume", "cancel"]).optional(),
  cancelSchedule: z.boolean().optional(),
});

async function mirrorThreadStateToGmail(
  supabase: NonNullable<Awaited<ReturnType<typeof tryCreateServerSupabaseClient>>>,
  userId: string,
  gmailThreadId: string | null,
  patch: z.infer<typeof PatchThreadSchema>
) {
  if (!gmailThreadId || !isComposioConfigured()) return;

  const { data: integration } = await supabase
    .from("connected_integrations")
    .select("status, external_account_id, permission_scope")
    .eq("user_id", userId)
    .eq("provider", "gmail")
    .maybeSingle();

  if (
    !integration ||
    integration.status !== "connected" ||
    !integration.external_account_id ||
    integration.permission_scope !== "full-send"
  ) {
    return;
  }

  const account = {
    userId,
    connectedAccountId: integration.external_account_id,
  };
  const provider = getGmailProvider();

  try {
    if (patch.trashed === true) {
      await provider.trashThread(account, gmailThreadId);
      return;
    }
    if (patch.trashed === false) {
      await provider.untrashThread(account, gmailThreadId);
    }

    const addLabelIds: string[] = [];
    const removeLabelIds: string[] = [];

    if (patch.unread === true) addLabelIds.push("UNREAD");
    if (patch.unread === false) removeLabelIds.push("UNREAD");
    if (patch.starred === true) addLabelIds.push("STARRED");
    if (patch.starred === false) removeLabelIds.push("STARRED");
    if (patch.archived === true) removeLabelIds.push("INBOX");
    if (patch.archived === false) addLabelIds.push("INBOX");

    if (addLabelIds.length > 0 || removeLabelIds.length > 0) {
      await provider.modifyThreadLabels({
        account,
        gmailThreadId,
        addLabelIds,
        removeLabelIds,
      });
    }
  } catch {
    // Gmail mirror is best-effort so local state never fails unexpectedly
  }
}

/**
 * GET /api/inbox/threads/[id]
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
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

  const all = await loadHydratedThreadsForUser(supabase, user.id, 150);
  const thread = all.find((t) => t.id === id);
  if (!thread) {
    return NextResponse.json({ error: "Thread not found" }, { status: 404 });
  }

  return NextResponse.json({ thread });
}

/**
 * PATCH /api/inbox/threads/[id]
 */
export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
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

  let patch: z.infer<typeof PatchThreadSchema>;
  try {
    patch = PatchThreadSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid patch payload."
            : "Invalid patch payload.",
      },
      { status: 400 }
    );
  }

  const { data: existing } = await supabase
    .from("email_threads")
    .select("id, gmail_thread_id, opportunity_id, detected_signal")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Thread not found" }, { status: 404 });
  }

  const updateFields: Record<string, unknown> = {};
  if (patch.unread !== undefined) updateFields.unread = patch.unread;
  if (patch.starred !== undefined) updateFields.starred = patch.starred;
  if (patch.archived !== undefined) updateFields.archived = patch.archived;
  if (patch.trashed !== undefined) updateFields.trashed = patch.trashed;
  if (patch.snoozedUntil !== undefined) {
    updateFields.snoozed_until = patch.snoozedUntil;
    if (patch.snoozedUntil !== null) {
      updateFields.archived = false;
      updateFields.unread = false;
    }
  }
  if (patch.needsReply !== undefined) updateFields.needs_reply = patch.needsReply;
  if (patch.followUpRemindAt !== undefined) {
    updateFields.follow_up_remind_at = patch.followUpRemindAt;
  }
  if (patch.labels !== undefined) updateFields.labels = patch.labels;
  if (patch.opportunityId !== undefined) {
    updateFields.opportunity_id = patch.opportunityId;
  }

  const targetOppId =
    patch.opportunityId !== undefined ? patch.opportunityId : existing.opportunity_id;
  const existingSignal = existing.detected_signal as {
    summary?: string;
    suggestedStage?: string;
    applied?: boolean;
  } | null;

  const effectiveStage =
    patch.stage ??
    (patch.applyDetectedSignal ? existingSignal?.suggestedStage : undefined);

  if (effectiveStage && targetOppId) {
    const { data: currentOpp } = await supabase
      .from("opportunities")
      .select("stage")
      .eq("id", targetOppId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (currentOpp && currentOpp.stage !== effectiveStage) {
      const nowIso = new Date().toISOString();
      await Promise.all([
        supabase
          .from("opportunities")
          .update({
            stage: effectiveStage,
            stage_changed_at: nowIso,
            last_activity_at: nowIso,
          })
          .eq("id", targetOppId)
          .eq("user_id", user.id),
        supabase.from("stage_transitions").insert({
          user_id: user.id,
          opportunity_id: targetOppId,
          from_stage: currentOpp.stage,
          to_stage: effectiveStage,
          actor: "user_inbox",
        }),
      ]);
    }

    if (existingSignal) {
      updateFields.detected_signal = { ...existingSignal, applied: true };
    }
  }

  if (Object.keys(updateFields).length > 0) {
    const { error: updErr } = await supabase
      .from("email_threads")
      .update(updateFields)
      .eq("id", id)
      .eq("user_id", user.id);

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }
  }

  // Handle sequence control actions on this thread
  if (patch.sequenceAction) {
    const { data: enrollment } = await supabase
      .from("sequence_enrollments")
      .select("id, status")
      .eq("thread_id", id)
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (enrollment) {
      const nowIso = new Date().toISOString();
      if (patch.sequenceAction === "pause") {
        await supabase
          .from("sequence_enrollments")
          .update({ status: "paused", stopped_reason: "manual_pause" })
          .eq("id", enrollment.id)
          .eq("user_id", user.id);
      } else if (patch.sequenceAction === "resume") {
        await supabase
          .from("sequence_enrollments")
          .update({ status: "active", stopped_reason: null, stopped_at: null })
          .eq("id", enrollment.id)
          .eq("user_id", user.id);
      } else if (patch.sequenceAction === "cancel") {
        await Promise.all([
          supabase
            .from("sequence_enrollments")
            .update({
              status: "canceled",
              stopped_reason: "manual_cancel",
              stopped_at: nowIso,
            })
            .eq("id", enrollment.id)
            .eq("user_id", user.id),
          supabase
            .from("scheduled_emails")
            .update({ status: "canceled", last_error: "Canceled by user" })
            .eq("enrollment_id", enrollment.id)
            .eq("user_id", user.id)
            .eq("status", "pending"),
        ]);
      }
    }
  }

  // Handle cancel scheduled send on this thread
  if (patch.cancelSchedule) {
    await supabase
      .from("scheduled_emails")
      .update({ status: "canceled", last_error: "Canceled by user" })
      .eq("thread_id", id)
      .eq("user_id", user.id)
      .eq("status", "pending");
  }

  await mirrorThreadStateToGmail(
    supabase,
    user.id,
    existing.gmail_thread_id,
    patch
  );

  return NextResponse.json({ ok: true, id });
}

/**
 * DELETE /api/inbox/threads/[id]
 * Permanently deletes a thread (and adds its gmail_thread_id to `ignored_gmail_threads`
 * so future syncs won't resurrect it).
 */
export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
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

  const { data: existing } = await supabase
    .from("email_threads")
    .select("id, gmail_thread_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Thread not found" }, { status: 404 });
  }

  if (existing.gmail_thread_id) {
    await supabase
      .from("ignored_gmail_threads")
      .upsert(
        {
          user_id: user.id,
          gmail_thread_id: existing.gmail_thread_id,
          reason: "deleted_by_user",
        },
        { onConflict: "user_id,gmail_thread_id" }
      );
  }

  await supabase
    .from("email_threads")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  return NextResponse.json({ ok: true, id });
}
