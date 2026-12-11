import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import {
  runDiscoveryForUser,
  scorePendingDiscoveredJobsForUser,
} from "@/lib/jobs/discover-runner";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

const MAX_USERS_PER_CRON_TICK = 5;
const LEASE_DURATION_MS = 15 * 60 * 1000;

function isCadenceDue(
  cadence: string,
  lastStartedAt: string | null | undefined
): boolean {
  if (cadence === "manual") return false;
  if (!lastStartedAt) return true;
  const lastMs = Date.parse(lastStartedAt);
  if (Number.isNaN(lastMs)) return true;

  const intervalMs =
    cadence === "daily" ? 23 * 60 * 60 * 1000 : 5.5 * 60 * 60 * 1000;
  return Date.now() - lastMs >= intervalMs;
}

export async function GET(request: Request) {
  const auth = verifyCronRequest(request);
  if (!auth.ok) {
    return cronAuthErrorResponse(auth);
  }

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Supabase service_role credentials are not configured yet (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  const nowIso = new Date().toISOString();

  // Fetch non-manual users whose discovery lease is currently free or expired
  const { data: candidates, error: queryErr } = await admin
    .from("search_configs")
    .select("user_id, discovery_cadence, discovery_lock_until")
    .neq("discovery_cadence", "manual")
    .or(`discovery_lock_until.is.null,discovery_lock_until.lt.${nowIso}`)
    .limit(25);

  if (queryErr) {
    return NextResponse.json(
      { error: "Failed to query eligible search_configs", detail: queryErr.message },
      { status: 500 }
    );
  }

  const eligible = (candidates ?? []) as Array<{
    user_id: string;
    discovery_cadence: string;
    discovery_lock_until: string | null;
  }>;

  const claimedUsers: string[] = [];
  const leaseUntil = new Date(Date.now() + LEASE_DURATION_MS).toISOString();

  for (const row of eligible) {
    if (claimedUsers.length >= MAX_USERS_PER_CRON_TICK) break;

    // Check user's latest completed/running discovery run to honor cadence
    const { data: lastRun } = await admin
      .from("discovery_runs")
      .select("started_at")
      .eq("user_id", row.user_id)
      .in("trigger_kind", ["cron", "manual"])
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!isCadenceDue(row.discovery_cadence, lastRun?.started_at as string | null)) {
      continue;
    }

    // Optimistically claim `discovery_lock_until` lease lock
    const { data: claimed } = await admin
      .from("search_configs")
      .update({ discovery_lock_until: leaseUntil })
      .eq("user_id", row.user_id)
      .or(`discovery_lock_until.is.null,discovery_lock_until.lt.${nowIso}`)
      .select("user_id")
      .maybeSingle();

    if (claimed?.user_id) {
      claimedUsers.push(String(claimed.user_id));
    }
  }

  const results: Array<{
    userId: string;
    runId: string | null;
    status: string;
    evaluatedCount: number;
    matchedCount: number;
    dedupedCount: number;
    channelsUsed: string[];
    warnings?: string[];
    error?: string;
  }> = [];

  for (const userId of claimedUsers) {
    try {
      const outcome = await runDiscoveryForUser({
        supabase: admin,
        userId,
        triggerKind: "cron",
        maxJobsToScore: 250,
        immediateAiLimit: 30,
      });

      if (outcome.pendingAiCount > 0) {
        await scorePendingDiscoveredJobsForUser({
          supabase: admin,
          userId,
          maxJobs: 220,
          timeBudgetMs: 120_000,
        });
      }

      results.push({
        userId,
        runId: outcome.runId,
        status: outcome.status,
        evaluatedCount: outcome.evaluatedCount,
        matchedCount: outcome.matchedCount,
        dedupedCount: outcome.dedupedCount,
        channelsUsed: outcome.channelsUsed,
        ...(outcome.warnings.length > 0 ? { warnings: outcome.warnings } : {}),
      });
    } catch (err) {
      results.push({
        userId,
        runId: null,
        status: "failed",
        evaluatedCount: 0,
        matchedCount: 0,
        dedupedCount: 0,
        channelsUsed: [],
        error: err instanceof Error ? err.message : "Unknown cron user error",
      });
    } finally {
      await admin
        .from("search_configs")
        .update({ discovery_lock_until: null })
        .eq("user_id", userId);
    }
  }

  return NextResponse.json({
    ok: true,
    processedUsers: results.length,
    results,
  });
}
