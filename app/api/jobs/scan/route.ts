import { after, NextResponse } from "next/server";
import {
  runDiscoveryForUser,
  scorePendingDiscoveredJobsForUser,
} from "@/lib/jobs/discover-runner";
import { scanRequestSchema } from "@/lib/jobs/schemas";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export const maxDuration = 300;

export async function POST(request: Request) {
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

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = scanRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Atomically acquire per-user discovery lock (3-minute lease to prevent concurrent double scans)
  const nowIso = new Date().toISOString();
  const leaseUntil = new Date(Date.now() + 3 * 60 * 1000).toISOString();

  // Ensure search_configs row exists without clobbering any active lock
  await supabase
    .from("search_configs")
    .upsert(
      { user_id: user.id },
      { onConflict: "user_id", ignoreDuplicates: true }
    );

  // Optimistically claim `discovery_lock_until` only if currently null or expired
  const { data: claimedLock, error: claimErr } = await supabase
    .from("search_configs")
    .update({ discovery_lock_until: leaseUntil })
    .eq("user_id", user.id)
    .or(`discovery_lock_until.is.null,discovery_lock_until.lt.${nowIso}`)
    .select("user_id")
    .maybeSingle();

  if (claimErr) {
    return NextResponse.json(
      { error: "Failed to acquire discovery scan lock." },
      { status: 500 }
    );
  }

  if (!claimedLock?.user_id) {
    const { data: cfg } = await supabase
      .from("search_configs")
      .select("discovery_lock_until")
      .eq("user_id", user.id)
      .maybeSingle();

    const existingLock = cfg?.discovery_lock_until
      ? Date.parse(String(cfg.discovery_lock_until))
      : 0;
    const waitSeconds =
      Number.isFinite(existingLock) && existingLock > Date.now()
        ? Math.max(1, Math.ceil((existingLock - Date.now()) / 1000))
        : 60;
    return NextResponse.json(
      {
        error: `A discovery scan is already running or recently completed. Please wait ~${waitSeconds}s.`,
        retryAfterSeconds: waitSeconds,
      },
      { status: 429 }
    );
  }

  // Auto-recover any stale `discovery_runs` rows stuck in `running` older than 2 minutes
  const staleCutoffIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  await supabase
    .from("discovery_runs")
    .update({
      status: "failed",
      error_message: "Recovered stale scan run that exceeded 2 minutes without completion.",
      completed_at: nowIso,
    })
    .eq("user_id", user.id)
    .eq("status", "running")
    .lt("started_at", staleCutoffIso);

  try {
    const result = await runDiscoveryForUser({
      supabase,
      userId: user.id,
      triggerKind: "manual",
      maxJobsToScore: parsed.data.maxJobs ?? 250,
      immediateAiLimit: 30,
      requestedChannels: parsed.data.channels,
    });

    // Continue AI-scoring all remaining ingested jobs server-side AFTER returning the HTTP response
    if (result.pendingAiCount > 0) {
      const targetUserId = user.id;
      after(async () => {
        const admin = tryCreateAdminSupabaseClient();
        if (!admin) return;
        try {
          await scorePendingDiscoveredJobsForUser({
            supabase: admin,
            userId: targetUserId,
            maxJobs: 220,
            timeBudgetMs: 210_000,
          });
        } catch {
          // Non-fatal: deterministic baseline scores remain saved and cron drains any backlog
        }
      });
    }

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Discovery scan failed unexpectedly.",
      },
      { status: 500 }
    );
  } finally {
    // Release only our own lease lock on completion
    await supabase
      .from("search_configs")
      .update({ discovery_lock_until: null })
      .eq("user_id", user.id)
      .eq("discovery_lock_until", leaseUntil);
  }
}
