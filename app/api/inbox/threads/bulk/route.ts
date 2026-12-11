import { NextResponse } from "next/server";
import { z } from "zod";
import { isComposioConfigured } from "@/lib/env";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const BulkActionSchema = z.object({
  action: z.enum([
    "read",
    "unread",
    "archive",
    "snooze",
    "label",
    "trash",
    "restore",
    "delete_forever",
    "empty_trash",
  ]),
  threadIds: z.array(z.string().uuid()).max(200).default([]),
  snoozedUntil: z.string().datetime().optional(),
  label: z.string().min(1).max(60).optional(),
});

/**
 * POST /api/inbox/threads/bulk
 */
export async function POST(req: Request) {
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

  let body: z.infer<typeof BulkActionSchema>;
  try {
    body = BulkActionSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid bulk payload."
            : "Invalid bulk payload.",
      },
      { status: 400 }
    );
  }

  if (body.action === "empty_trash") {
    const { data: trashed } = await supabase
      .from("email_threads")
      .select("id, gmail_thread_id")
      .eq("user_id", user.id)
      .eq("trashed", true);

    const ignoreRows = (trashed ?? [])
      .filter((t) => t.gmail_thread_id)
      .map((t) => ({
        user_id: user.id,
        gmail_thread_id: t.gmail_thread_id as string,
        reason: "emptied_trash",
      }));

    if (ignoreRows.length > 0) {
      await supabase
        .from("ignored_gmail_threads")
        .upsert(ignoreRows, { onConflict: "user_id,gmail_thread_id" });
    }

    await supabase
      .from("email_threads")
      .delete()
      .eq("user_id", user.id)
      .eq("trashed", true);

    return NextResponse.json({ ok: true, affected: trashed?.length ?? 0 });
  }

  if (body.threadIds.length === 0) {
    return NextResponse.json({ ok: true, affected: 0 });
  }

  const { data: targetThreads } = await supabase
    .from("email_threads")
    .select("id, gmail_thread_id, labels")
    .eq("user_id", user.id)
    .in("id", body.threadIds);

  const threads = targetThreads ?? [];
  const validIds = threads.map((t) => t.id);
  if (validIds.length === 0) {
    return NextResponse.json({ ok: true, affected: 0 });
  }

  switch (body.action) {
    case "read":
      await supabase
        .from("email_threads")
        .update({ unread: false })
        .eq("user_id", user.id)
        .in("id", validIds);
      break;
    case "unread":
      await supabase
        .from("email_threads")
        .update({ unread: true })
        .eq("user_id", user.id)
        .in("id", validIds);
      break;
    case "archive":
      await supabase
        .from("email_threads")
        .update({ archived: true, snoozed_until: null, unread: false })
        .eq("user_id", user.id)
        .in("id", validIds);
      break;
    case "snooze":
      if (!body.snoozedUntil) {
        return NextResponse.json(
          { error: "snoozedUntil ISO timestamp is required for snooze." },
          { status: 400 }
        );
      }
      await supabase
        .from("email_threads")
        .update({
          snoozed_until: body.snoozedUntil,
          archived: false,
          unread: false,
        })
        .eq("user_id", user.id)
        .in("id", validIds);
      break;
    case "label":
      if (!body.label) {
        return NextResponse.json(
          { error: "label is required." },
          { status: 400 }
        );
      }
      await Promise.all(
        threads.map((t) => {
          const nextLabels = Array.from(
            new Set([...(Array.isArray(t.labels) ? t.labels : []), body.label!])
          );
          return supabase
            .from("email_threads")
            .update({ labels: nextLabels })
            .eq("id", t.id)
            .eq("user_id", user.id);
        })
      );
      break;
    case "trash":
      await supabase
        .from("email_threads")
        .update({ trashed: true, unread: false })
        .eq("user_id", user.id)
        .in("id", validIds);
      break;
    case "restore":
      await supabase
        .from("email_threads")
        .update({ trashed: false })
        .eq("user_id", user.id)
        .in("id", validIds);
      break;
    case "delete_forever": {
      const ignoreRows = threads
        .filter((t) => t.gmail_thread_id)
        .map((t) => ({
          user_id: user.id,
          gmail_thread_id: t.gmail_thread_id as string,
          reason: "deleted_by_user",
        }));
      if (ignoreRows.length > 0) {
        await supabase
          .from("ignored_gmail_threads")
          .upsert(ignoreRows, { onConflict: "user_id,gmail_thread_id" });
      }
      await supabase
        .from("email_threads")
        .delete()
        .eq("user_id", user.id)
        .in("id", validIds);
      break;
    }
  }

  // Best-effort mirror to Gmail when connected with full-send
  if (isComposioConfigured()) {
    const { data: integration } = await supabase
      .from("connected_integrations")
      .select("status, external_account_id, permission_scope")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle();

    if (
      integration?.status === "connected" &&
      integration.external_account_id &&
      integration.permission_scope === "full-send"
    ) {
      const provider = getGmailProvider();
      const account = {
        userId: user.id,
        connectedAccountId: integration.external_account_id,
      };
      const gmailIds = threads
        .map((t) => t.gmail_thread_id)
        .filter((id): id is string => Boolean(id));

      await Promise.allSettled(
        gmailIds.map(async (gid) => {
          if (body.action === "trash") {
            await provider.trashThread(account, gid);
          } else if (body.action === "restore") {
            await provider.untrashThread(account, gid);
          } else if (body.action === "read") {
            await provider.modifyThreadLabels({
              account,
              gmailThreadId: gid,
              removeLabelIds: ["UNREAD"],
            });
          } else if (body.action === "unread") {
            await provider.modifyThreadLabels({
              account,
              gmailThreadId: gid,
              addLabelIds: ["UNREAD"],
            });
          } else if (body.action === "archive") {
            await provider.modifyThreadLabels({
              account,
              gmailThreadId: gid,
              removeLabelIds: ["INBOX", "UNREAD"],
            });
          }
        })
      );
    }
  }

  return NextResponse.json({ ok: true, affected: validIds.length });
}
