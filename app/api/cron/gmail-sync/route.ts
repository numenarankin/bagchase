import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import { isComposioConfigured } from "@/lib/env";
import { syncGmailForUser } from "@/lib/gmail/sync";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

async function handleGmailSyncCron(req: Request) {
  const auth = verifyCronRequest(req);
  if (!auth.ok) return cronAuthErrorResponse(auth);

  const admin = tryCreateAdminSupabaseClient();
  if (!admin || !isComposioConfigured()) {
    return NextResponse.json(
      {
        error:
          "Gmail sync cron requires SUPABASE_SERVICE_ROLE_KEY and COMPOSIO_API_KEY.",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: integrations, error } = await admin
    .from("connected_integrations")
    .select("user_id")
    .eq("provider", "gmail")
    .eq("status", "connected")
    .or(`sync_lock_until.is.null,sync_lock_until.lt.${nowIso}`)
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const results: Array<{
    userId: string;
    status: string;
    syncedMessages: number;
    autoStoppedSequences: number;
    bouncedSequences: number;
    error?: string;
  }> = [];

  for (const row of integrations ?? []) {
    try {
      const summary = await syncGmailForUser(row.user_id, {
        maxResults: 35,
        adminClient: admin,
      });
      results.push({
        userId: row.user_id,
        status: summary.status,
        syncedMessages: summary.syncedMessages,
        autoStoppedSequences: summary.autoStoppedSequences,
        bouncedSequences: summary.bouncedSequences,
        ...(summary.error ? { error: summary.error } : {}),
      });
    } catch (err) {
      results.push({
        userId: row.user_id,
        status: "error",
        syncedMessages: 0,
        autoStoppedSequences: 0,
        bouncedSequences: 0,
        error: err instanceof Error ? err.message : "Sync failed",
      });
    }
  }

  return NextResponse.json({
    ok: true,
    processedUsers: results.length,
    results,
    executedAt: nowIso,
  });
}

export async function GET(req: Request) {
  return handleGmailSyncCron(req);
}

export async function POST(req: Request) {
  return handleGmailSyncCron(req);
}
