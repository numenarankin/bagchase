import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import {
  collectMorningBriefMetrics,
  generateMorningBriefNarrative,
} from "@/lib/dashboard/morning-brief";
import {
  getLocalDateString,
  getZonedDateParts,
  normalizeTimezone,
} from "@/lib/goals/periods";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

const TARGET_LOCAL_HOUR = 6; // 6:00 AM local time

async function runMorningBriefCron(req: Request) {
  const auth = verifyCronRequest(req);
  if (!auth.ok) {
    return cronAuthErrorResponse(auth);
  }

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Supabase admin client is not configured (SUPABASE_SERVICE_ROLE_KEY missing).",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "1";
  const now = new Date();

  const { data: profiles, error: profilesErr } = await admin
    .from("profiles")
    .select("id, timezone")
    .limit(500);

  if (profilesErr) {
    return NextResponse.json(
      { error: profilesErr.message || "Failed to load user profiles." },
      { status: 500 }
    );
  }

  let checkedUsers = 0;
  let eligibleUsers = 0;
  let generated = 0;
  let skippedExisting = 0;
  let skippedOutsideWindow = 0;
  let failed = 0;

  for (const profile of profiles ?? []) {
    checkedUsers++;
    const userId = String(profile.id);
    const timezone = normalizeTimezone(profile.timezone);
    const parts = getZonedDateParts(now, timezone);

    if (!force && parts.hour !== TARGET_LOCAL_HOUR) {
      skippedOutsideWindow++;
      continue;
    }

    const briefDate = getLocalDateString(now, timezone);

    // Skip if today's brief already exists (unless forced)
    if (!force) {
      const { data: existing } = await admin
        .from("morning_briefs")
        .select("id")
        .eq("user_id", userId)
        .eq("brief_date", briefDate)
        .maybeSingle();

      if (existing) {
        skippedExisting++;
        continue;
      }
    }

    eligibleUsers++;

    try {
      const metrics = await collectMorningBriefMetrics(
        admin,
        userId,
        timezone,
        now
      );
      const narrative = await generateMorningBriefNarrative(userId, metrics);

      const { error: upsertErr } = await admin.from("morning_briefs").upsert(
        {
          user_id: userId,
          brief_date: briefDate,
          summary_text: narrative.summaryText,
          segments: narrative.segments,
          metrics,
          model_used: narrative.modelUsed,
          generated_at: now.toISOString(),
        },
        { onConflict: "user_id,brief_date" }
      );

      if (upsertErr) {
        failed++;
      } else {
        generated++;
      }
    } catch {
      failed++;
    }
  }

  return NextResponse.json({
    ok: true,
    ranAt: now.toISOString(),
    force,
    checkedUsers,
    eligibleUsers,
    generated,
    skippedExisting,
    skippedOutsideWindow,
    failed,
  });
}

export async function GET(req: Request) {
  return runMorningBriefCron(req);
}

export async function POST(req: Request) {
  return runMorningBriefCron(req);
}
