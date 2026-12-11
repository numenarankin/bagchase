import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import { isComposioConfigured } from "@/lib/env";
import {
  dispatchClaimedScheduledEmail,
  type ScheduledEmailRow,
} from "@/lib/outbound/sequences";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

async function handleDispatchScheduledCron(req: Request) {
  const auth = verifyCronRequest(req);
  if (!auth.ok) return cronAuthErrorResponse(auth);

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin is not configured yet.", setupRequired: true },
      { status: 503 }
    );
  }

  const nowIso = new Date().toISOString();

  // 1. Unsnooze expired threads
  const { data: unsnoozed } = await admin
    .from("email_threads")
    .update({ snoozed_until: null, unread: true })
    .lte("snoozed_until", nowIso)
    .not("snoozed_until", "is", null)
    .select("id");

  const unsnoozedCount = unsnoozed?.length ?? 0;

  // 2. Atomically claim due scheduled_emails using FOR UPDATE SKIP LOCKED RPC
  if (!isComposioConfigured()) {
    return NextResponse.json({
      ok: true,
      unsnoozedCount,
      claimedCount: 0,
      sentCount: 0,
      deferredCount: 0,
      canceledCount: 0,
      failedCount: 0,
      warning: "COMPOSIO_API_KEY missing; skipped Gmail dispatch.",
      executedAt: nowIso,
    });
  }

  const { data: claimed, error: claimErr } = await admin.rpc(
    "claim_due_scheduled_emails",
    { p_limit: 25 }
  );

  if (claimErr) {
    return NextResponse.json(
      { error: `claim_due_scheduled_emails RPC failed: ${claimErr.message}` },
      { status: 500 }
    );
  }

  const rows = Array.isArray(claimed) ? (claimed as ScheduledEmailRow[]) : [];

  let sentCount = 0;
  let deferredCount = 0;
  let canceledCount = 0;
  let failedCount = 0;

  for (const row of rows) {
    const outcome = await dispatchClaimedScheduledEmail(admin, row);
    if (outcome === "sent") sentCount += 1;
    else if (outcome === "deferred") deferredCount += 1;
    else if (outcome === "canceled") canceledCount += 1;
    else failedCount += 1;
  }

  return NextResponse.json({
    ok: true,
    unsnoozedCount,
    claimedCount: rows.length,
    sentCount,
    deferredCount,
    canceledCount,
    failedCount,
    executedAt: nowIso,
  });
}

export async function GET(req: Request) {
  return handleDispatchScheduledCron(req);
}

export async function POST(req: Request) {
  return handleDispatchScheduledCron(req);
}
