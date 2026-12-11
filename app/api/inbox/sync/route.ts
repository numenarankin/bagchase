import { NextResponse } from "next/server";
import { isComposioConfigured, isSupabaseAdminConfigured } from "@/lib/env";
import { syncGmailForUser } from "@/lib/gmail/sync";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

/**
 * POST /api/inbox/sync
 *
 * Manual Gmail sync button handler. Acquires per-user `sync_lock_until` lease,
 * syncs incrementally via Composio Gmail, runs bounce + reply auto-stop + ZDR
 * classification, and returns sync counts.
 */
export async function POST() {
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

  if (!isComposioConfigured() || !isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        error:
          "Gmail sync requires COMPOSIO_API_KEY and SUPABASE_SERVICE_ROLE_KEY in .env.local.",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  try {
    const summary = await syncGmailForUser(user.id, { maxResults: 35 });
    return NextResponse.json({
      syncedCount: summary.syncedMessages,
      syncedThreads: summary.syncedThreads,
      newReplies: summary.newReplies,
      autoStoppedSequences: summary.autoStoppedSequences,
      bouncedSequences: summary.bouncedSequences,
      lastSyncedAt: summary.lastSyncedAt,
      status: summary.status,
      error: summary.error ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to sync Gmail.",
      },
      { status: 502 }
    );
  }
}
