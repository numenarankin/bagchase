import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import {
  addCalendarDays,
  formatIsoDate,
  getLocalDateString,
  getZonedDateParts,
  normalizeTimezone,
} from "@/lib/goals/periods";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

const DAY_MS = 24 * 60 * 60 * 1000;

interface BucketAccumulator {
  applications: number;
  outreach: number;
  responses: number;
  interviews: number;
  fitScores: number[];
  priorityScores: number[];
  followupsDue: number;
  followupsOnTime: number;
}

function createAccumulator(): BucketAccumulator {
  return {
    applications: 0,
    outreach: 0,
    responses: 0,
    interviews: 0,
    fitScores: [],
    priorityScores: [],
    followupsDue: 0,
    followupsOnTime: 0,
  };
}

function avgOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((a, b) => a + b, 0);
  return Math.round((sum / values.length) * 100) / 100;
}

async function runActivityRollupCron(req: Request) {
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
  const daysParam = Number.parseInt(url.searchParams.get("days") ?? "3", 10);
  const lookbackDays = Number.isFinite(daysParam)
    ? Math.max(1, Math.min(30, daysParam))
    : 3;

  const now = new Date();
  // Add 1 extra UTC buffer day so all user timezones are safely covered
  const sinceUtcIso = new Date(
    now.getTime() - (lookbackDays + 1) * DAY_MS
  ).toISOString();

  const { data: profiles, error: profilesErr } = await admin
    .from("profiles")
    .select("id, timezone")
    .limit(500);

  if (profilesErr) {
    return NextResponse.json(
      { error: profilesErr.message || "Failed to load profiles." },
      { status: 500 }
    );
  }

  let usersProcessed = 0;
  let rowsUpserted = 0;
  let errors = 0;

  for (const profile of profiles ?? []) {
    const userId = String(profile.id);
    const timezone = normalizeTimezone(profile.timezone);
    const parts = getZonedDateParts(now, timezone);

    const validDates = new Set<string>();
    for (let i = 0; i < lookbackDays; i++) {
      const cal = addCalendarDays(parts.year, parts.month, parts.day, -i);
      validDates.add(formatIsoDate(cal.year, cal.month, cal.day));
    }

    try {
      const [eventsRes, oppsRes, tasksRes, outreachRes, threadsRes, interviewsRes] =
        await Promise.all([
          admin
            .from("activity_events")
            .select("event_type, track_key, occurred_at")
            .eq("user_id", userId)
            .gte("occurred_at", sinceUtcIso),
          admin
            .from("opportunities")
            .select(
              "id, track_key, applied_at, fit_score, priority_score, created_at"
            )
            .eq("user_id", userId),
          admin
            .from("tasks")
            .select("category, due_at, completed_at, opportunity_id")
            .eq("user_id", userId)
            .eq("category", "Follow-up")
            .gte("due_at", sinceUtcIso),
          admin
            .from("outreach_messages")
            .select("opportunity_id, status, sent_at, replied_at")
            .eq("user_id", userId)
            .or(`sent_at.gte.${sinceUtcIso},replied_at.gte.${sinceUtcIso}`),
          admin
            .from("email_threads")
            .select("opportunity_id, needs_reply, last_message_at")
            .eq("user_id", userId)
            .eq("needs_reply", true)
            .eq("trashed", false)
            .gte("last_message_at", sinceUtcIso),
          admin
            .from("interview_events")
            .select("opportunity_id, scheduled_at, created_at")
            .eq("user_id", userId)
            .gte("created_at", sinceUtcIso),
        ]);

      const oppTrackById = new Map<string, string>();
      for (const opp of oppsRes.data ?? []) {
        oppTrackById.set(String(opp.id), String(opp.track_key || "c-suite-ea"));
      }

      const buckets = new Map<string, BucketAccumulator>();
      const touchBucket = (metricDate: string, trackKey: string): BucketAccumulator => {
        const key = `${metricDate}|${trackKey}`;
        let acc = buckets.get(key);
        if (!acc) {
          acc = createAccumulator();
          buckets.set(key, acc);
        }
        return acc;
      };

      const recordBoth = (
        iso: string | null | undefined,
        trackKey: string | null | undefined,
        fn: (acc: BucketAccumulator) => void
      ) => {
        if (!iso) return;
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return;
        const localDate = getLocalDateString(d, timezone);
        if (!validDates.has(localDate)) return;

        fn(touchBucket(localDate, "__all__"));
        if (trackKey && trackKey !== "__all__") {
          fn(touchBucket(localDate, trackKey));
        }
      };

      // 1. Opportunities applied_at + score averages
      for (const opp of oppsRes.data ?? []) {
        const trackKey = String(opp.track_key || "c-suite-ea");
        if (opp.applied_at) {
          recordBoth(opp.applied_at, trackKey, (b) => {
            b.applications += 1;
          });
        }
        recordBoth(opp.created_at, trackKey, (b) => {
          const fit = Number(opp.fit_score ?? 0);
          const pri = Number(opp.priority_score ?? 0);
          if (fit > 0) b.fitScores.push(fit);
          if (pri > 0) b.priorityScores.push(pri);
        });
      }

      // 2. Outreach messages (sent & replied)
      const repliedOppDateSet = new Set<string>();
      for (const msg of outreachRes.data ?? []) {
        const trackKey = msg.opportunity_id
          ? oppTrackById.get(String(msg.opportunity_id))
          : undefined;

        if (
          (msg.status === "sent" || msg.status === "replied") &&
          msg.sent_at
        ) {
          recordBoth(msg.sent_at, trackKey, (b) => {
            b.outreach += 1;
          });
        }

        if (msg.replied_at) {
          const localDate = getLocalDateString(new Date(msg.replied_at), timezone);
          if (msg.opportunity_id) {
            repliedOppDateSet.add(`${localDate}|${msg.opportunity_id}`);
          }
          recordBoth(msg.replied_at, trackKey, (b) => {
            b.responses += 1;
          });
        }
      }

      // 3. Email thread inbound replies not already counted via outreach_messages
      for (const thread of threadsRes.data ?? []) {
        if (!thread.last_message_at) continue;
        const localDate = getLocalDateString(
          new Date(thread.last_message_at),
          timezone
        );
        if (
          thread.opportunity_id &&
          repliedOppDateSet.has(`${localDate}|${thread.opportunity_id}`)
        ) {
          continue;
        }
        const trackKey = thread.opportunity_id
          ? oppTrackById.get(String(thread.opportunity_id))
          : undefined;
        recordBoth(thread.last_message_at, trackKey, (b) => {
          b.responses += 1;
        });
      }

      // 4. Interviews
      for (const iv of interviewsRes.data ?? []) {
        const trackKey = iv.opportunity_id
          ? oppTrackById.get(String(iv.opportunity_id))
          : undefined;
        recordBoth(iv.scheduled_at ?? iv.created_at, trackKey, (b) => {
          b.interviews += 1;
        });
      }

      // 5. Follow-up tasks adherence
      for (const task of tasksRes.data ?? []) {
        if (!task.due_at) continue;
        const trackKey = task.opportunity_id
          ? oppTrackById.get(String(task.opportunity_id))
          : undefined;
        const dueMs = new Date(task.due_at).getTime();
        const completedOnTime =
          Boolean(task.completed_at) &&
          new Date(task.completed_at as string).getTime() <= dueMs + DAY_MS;

        recordBoth(task.due_at, trackKey, (b) => {
          b.followupsDue += 1;
          if (completedOnTime) b.followupsOnTime += 1;
        });
      }

      // 6. Activity events supplemental signals (only increment if not already tracked above)
      for (const ev of eventsRes.data ?? []) {
        const trackKey = ev.track_key ? String(ev.track_key) : undefined;
        if (ev.event_type === "followup_completed") {
          recordBoth(ev.occurred_at, trackKey, (b) => {
            if (b.followupsDue === 0) {
              b.followupsDue += 1;
              b.followupsOnTime += 1;
            }
          });
        } else if (ev.event_type === "followup_missed") {
          recordBoth(ev.occurred_at, trackKey, (b) => {
            if (b.followupsDue === 0) {
              b.followupsDue += 1;
            }
          });
        }
      }

      const upsertRows = [...buckets.entries()].map(([compoundKey, acc]) => {
        const [metric_date, track_key] = compoundKey.split("|");
        const adherence =
          acc.followupsDue > 0
            ? Math.min(
                100,
                Math.round((acc.followupsOnTime / acc.followupsDue) * 10000) /
                  100
              )
            : null;

        return {
          user_id: userId,
          metric_date,
          track_key,
          applications_count: acc.applications,
          outreach_count: acc.outreach,
          responses_count: acc.responses,
          interviews_count: acc.interviews,
          avg_fit_score: avgOrNull(acc.fitScores),
          avg_priority_score: avgOrNull(acc.priorityScores),
          followups_due_count: acc.followupsDue,
          followups_completed_on_time: acc.followupsOnTime,
          follow_up_adherence_pct: adherence,
          updated_at: now.toISOString(),
        };
      });

      if (upsertRows.length > 0) {
        const { error: upsertErr } = await admin
          .from("daily_activity_rollups")
          .upsert(upsertRows, { onConflict: "user_id,metric_date,track_key" });

        if (upsertErr) {
          errors++;
        } else {
          rowsUpserted += upsertRows.length;
        }
      }

      usersProcessed++;
    } catch {
      errors++;
    }
  }

  return NextResponse.json({
    ok: true,
    ranAt: now.toISOString(),
    lookbackDays,
    usersProcessed,
    rowsUpserted,
    errors,
  });
}

export async function GET(req: Request) {
  return runActivityRollupCron(req);
}

export async function POST(req: Request) {
  return runActivityRollupCron(req);
}
