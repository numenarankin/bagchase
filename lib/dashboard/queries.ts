import "server-only";

import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import {
  buildDemoDashboardSnapshot,
  buildDeterministicBriefSegments,
  buildEmptyDashboardSnapshot,
  formatRelativeFoundLabel,
  type ActivitySeriesPoint,
  type ConnectionTier,
  type DashboardKpis,
  type DashboardSnapshot,
  type DashboardTask,
  type DiscoveredJob,
  type EmployerKind,
  type EmploymentTypeKind,
  type HealthcareCoverageStatus,
  type OpportunityRow,
  type PipelineStage,
  type RemoteStatus,
  type RemoteVerificationStatus,
  type TaskCategory,
  type TrackActivitySeries,
  type TrackSummaryRow,
} from "@/lib/dashboard/data";
import {
  collectMorningBriefMetrics,
  sanitizeBriefSegments,
} from "@/lib/dashboard/morning-brief";
import { loadWeeklyGoalSummaryForDashboard } from "@/lib/goals/queries";
import {
  addCalendarDays,
  formatDueLabelInTimezone,
  formatIsoDate,
  getLocalDateString,
  getZonedDateParts,
  normalizeTimezone,
} from "@/lib/goals/periods";

const DAY_MS = 24 * 60 * 60 * 1000;

interface DbTrackRow {
  track_key: string;
  name: string;
  short_name: string;
  tone: string;
  sort_order: number;
}

interface DbRollupRow {
  metric_date: string;
  track_key: string;
  applications_count: number;
  outreach_count: number;
  responses_count: number;
  interviews_count: number;
  avg_fit_score: number | null;
  avg_priority_score: number | null;
  followups_due_count: number;
  followups_completed_on_time: number;
  follow_up_adherence_pct: number | null;
}

interface DbOppRow {
  id: string;
  code: string;
  track_key: string;
  company: string;
  role: string;
  location: string;
  remote_status: string;
  remote_verification: string;
  stage: string;
  fit_score: number;
  conversion_score: number;
  priority_score: number;
  best_connection_tier: string;
  connection_summary: string | null;
  target_comp_usd: number | null;
  responded: boolean;
  applied_at: string | null;
  last_activity_at: string;
  follow_up_due_at: string | null;
  follow_up_state: string | null;
  created_at: string;
}

interface DbJobRow {
  id: string;
  company: string;
  title: string;
  location: string;
  remote_status: string;
  remote_verification: string;
  employment_type: string;
  healthcare_status: string;
  employer_kind: string;
  salary_min_usd: number | null;
  salary_max_usd: number | null;
  fit_score: number;
  conversion_score: number;
  priority_score: number;
  best_connection_tier: string;
  connection_summary: string | null;
  source: string;
  apply_url: string;
  canonical_url: string;
  discovered_at: string;
}

interface DbTaskRow {
  id: string;
  opportunity_id: string | null;
  title: string;
  company: string | null;
  category: string;
  source_tag: string;
  origin: string;
  due_at: string | null;
  completed_at: string | null;
  target_href: string;
}

interface DbOutreachRow {
  id: string;
  status: string;
  sent_at: string | null;
  replied_at: string | null;
}

function pctDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return (current - previous) / previous;
}

function rateDelta(currentRate: number, previousRate: number, previousDenom: number): number | null {
  if (previousDenom <= 0) return null;
  return currentRate - previousRate;
}

function buildContiguousDates(timezone: string, now: Date, days: number): string[] {
  const parts = getZonedDateParts(now, timezone);
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const cal = addCalendarDays(parts.year, parts.month, parts.day, -i);
    dates.push(formatIsoDate(cal.year, cal.month, cal.day));
  }
  return dates;
}

function rollupPointsByMonth(points: ActivitySeriesPoint[]): ActivitySeriesPoint[] {
  const grouped = new Map<string, ActivitySeriesPoint[]>();
  for (const pt of points) {
    const month = pt.date.slice(0, 7);
    const list = grouped.get(month) ?? [];
    list.push(pt);
    grouped.set(month, list);
  }

  return [...grouped.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, pts]) => {
      const sum = (fn: (p: ActivitySeriesPoint) => number) =>
        Math.round(pts.reduce((acc, p) => acc + fn(p), 0) * 10) / 10;
      const nonZeroAvg = (fn: (p: ActivitySeriesPoint) => number) => {
        const valid = pts.map(fn).filter((v) => v > 0);
        if (valid.length === 0) return 0;
        return (
          Math.round(
            (valid.reduce((acc, v) => acc + v, 0) / valid.length) * 10
          ) / 10
        );
      };
      return {
        date: month,
        applications: sum((p) => p.applications),
        responses: sum((p) => p.responses),
        interviews: sum((p) => p.interviews),
        outreach: sum((p) => p.outreach),
        avgMatch: nonZeroAvg((p) => p.avgMatch),
        followUpAdherence: nonZeroAvg((p) => p.followUpAdherence),
      };
    });
}

function normalizeStage(raw: string): PipelineStage {
  if (
    raw === "Saved" ||
    raw === "Applied" ||
    raw === "Outreach" ||
    raw === "Interviewing" ||
    raw === "Offer"
  ) {
    return raw;
  }
  return "Saved";
}

function normalizeRemoteStatus(raw: string): RemoteStatus {
  if (raw === "Remote" || raw === "Hybrid" || raw === "On-site") return raw;
  return "Remote";
}

function normalizeTaskCategory(raw: string): TaskCategory {
  if (
    raw === "Follow-up" ||
    raw === "Outreach" ||
    raw === "Application" ||
    raw === "Prep" ||
    raw === "Custom"
  ) {
    return raw;
  }
  return "Follow-up";
}

export async function loadDashboardData(): Promise<DashboardSnapshot> {
  const now = new Date();
  const supabase = await tryCreateServerSupabaseClient();

  if (!supabase) {
    return buildDemoDashboardSnapshot(now);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return buildEmptyDashboardSnapshot("unauthenticated", "America/Chicago", now);
  }

  const since180dDate = new Date(now.getTime() - 180 * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const since60dIso = new Date(now.getTime() - 60 * DAY_MS).toISOString();
  const yesterdayIso = new Date(now.getTime() - DAY_MS).toISOString();

  const [
    profileRes,
    gmailRes,
    tracksRes,
    rollupsRes,
    oppsRes,
    jobsRes,
    tasksRes,
    outreachRes,
    contactsCountRes,
    interviewsRes,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("timezone")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("connected_integrations")
      .select("status")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle(),
    supabase
      .from("search_tracks")
      .select("track_key, name, short_name, tone, sort_order")
      .eq("user_id", user.id)
      .eq("archived", false)
      .order("sort_order", { ascending: true }),
    supabase
      .from("daily_activity_rollups")
      .select(
        "metric_date, track_key, applications_count, outreach_count, responses_count, interviews_count, avg_fit_score, avg_priority_score, followups_due_count, followups_completed_on_time, follow_up_adherence_pct"
      )
      .eq("user_id", user.id)
      .gte("metric_date", since180dDate)
      .order("metric_date", { ascending: true }),
    supabase
      .from("opportunities")
      .select(
        "id, code, track_key, company, role, location, remote_status, remote_verification, stage, fit_score, conversion_score, priority_score, best_connection_tier, connection_summary, target_comp_usd, responded, applied_at, last_activity_at, follow_up_due_at, follow_up_state, created_at"
      )
      .eq("user_id", user.id)
      .order("last_activity_at", { ascending: false })
      .limit(300),
    supabase
      .from("discovered_jobs")
      .select(
        "id, company, title, location, remote_status, remote_verification, employment_type, healthcare_status, employer_kind, salary_min_usd, salary_max_usd, fit_score, conversion_score, priority_score, best_connection_tier, connection_summary, source, apply_url, canonical_url, discovered_at"
      )
      .eq("user_id", user.id)
      .eq("status", "inbox")
      .eq("is_expired", false)
      .order("priority_score", { ascending: false })
      .order("discovered_at", { ascending: false })
      .limit(10),
    supabase
      .from("tasks")
      .select(
        "id, opportunity_id, title, company, category, source_tag, origin, due_at, completed_at, target_href"
      )
      .eq("user_id", user.id)
      .or(`completed_at.is.null,completed_at.gte.${yesterdayIso}`)
      .order("completed_at", { ascending: true, nullsFirst: true })
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(30),
    supabase
      .from("outreach_messages")
      .select("id, status, sent_at, replied_at")
      .eq("user_id", user.id)
      .gte("created_at", since60dIso),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id),
    supabase
      .from("interview_events")
      .select("id, scheduled_at, created_at")
      .eq("user_id", user.id)
      .gte("created_at", since60dIso),
  ]);

  const timezone = normalizeTimezone(
    (profileRes.data as { timezone?: string | null } | null)?.timezone
  );
  const todayLocalDate = getLocalDateString(now, timezone);

  const [cachedBriefRes, liveMetrics, weeklyGoalSummary] = await Promise.all([
    supabase
      .from("morning_briefs")
      .select("brief_date, summary_text, segments, metrics, model_used, generated_at")
      .eq("user_id", user.id)
      .eq("brief_date", todayLocalDate)
      .maybeSingle(),
    collectMorningBriefMetrics(supabase, user.id, timezone, now),
    loadWeeklyGoalSummaryForDashboard(supabase, user.id, timezone, now),
  ]);

  const gmailStatus =
    ((gmailRes.data as { status?: string } | null)?.status as
      | "connected"
      | "disconnected"
      | "reauth_required"
      | "error"
      | undefined) ?? null;

  // Build Morning Brief payload: prefer cached morning_briefs row for today, else live SQL brief
  const cachedBrief = cachedBriefRes.data as {
    brief_date: string;
    summary_text: string;
    segments: unknown;
    metrics: unknown;
    model_used: string | null;
    generated_at: string | null;
  } | null;

  const cachedSegments = cachedBrief
    ? sanitizeBriefSegments(cachedBrief.segments)
    : [];
  const fallbackBrief = buildDeterministicBriefSegments(liveMetrics);

  const brief =
    cachedBrief && cachedSegments.length > 0
      ? {
          source: "cached" as const,
          briefDate: cachedBrief.brief_date,
          generatedAt: cachedBrief.generated_at,
          modelUsed: cachedBrief.model_used,
          segments: cachedSegments,
          summaryText: cachedBrief.summary_text || fallbackBrief.summaryText,
          gmailStatus,
          metrics: liveMetrics,
        }
      : {
          source: "live_sql" as const,
          briefDate: todayLocalDate,
          generatedAt: null,
          modelUsed: null,
          segments: fallbackBrief.segments,
          summaryText: fallbackBrief.summaryText,
          gmailStatus,
          metrics: liveMetrics,
        };

  // Opportunities & Active Pipeline rows
  const allOpps = (oppsRes.data ?? []) as DbOppRow[];
  const activeOpps = allOpps.filter(
    (o) => o.stage !== "Closed" && o.stage !== "Lost"
  );

  const opportunities: OpportunityRow[] = activeOpps.map((o) => ({
    id: o.id,
    code: o.code,
    trackKey: o.track_key,
    company: o.company,
    role: o.role,
    location: o.location,
    remoteStatus: normalizeRemoteStatus(o.remote_status),
    remoteVerification:
      (o.remote_verification as RemoteVerificationStatus) || "unclear",
    stage: normalizeStage(o.stage),
    fitScore: Number(o.fit_score ?? 0),
    conversionScore: Number(o.conversion_score ?? 0),
    priorityScore: Number(o.priority_score ?? 0),
    bestConnectionTier: (o.best_connection_tier as ConnectionTier) || "cold",
    connectionSummary: o.connection_summary,
    targetComp: o.target_comp_usd,
    responded: Boolean(o.responded),
    lastActivityAt: o.last_activity_at,
  }));

  // Search tracks (user-defined; also include any track_key present on opportunities)
  const dbTracks = (tracksRes.data ?? []) as DbTrackRow[];
  const trackMap = new Map<string, TrackSummaryRow>();
  for (const t of dbTracks) {
    trackMap.set(t.track_key, {
      key: t.track_key,
      name: t.name,
      shortName: t.short_name || t.name,
      tone: t.tone || "emerald",
      activeRoles: 0,
    });
  }
  for (const opp of opportunities) {
    const existing = trackMap.get(opp.trackKey);
    if (existing) {
      existing.activeRoles += 1;
    } else {
      trackMap.set(opp.trackKey, {
        key: opp.trackKey,
        name: opp.trackKey
          .split("-")
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" "),
        shortName: opp.trackKey,
        tone: "emerald",
        activeRoles: 1,
      });
    }
  }
  const tracks = [...trackMap.values()];

  // Real KPIs & 7d / 30d deltas
  const nowMs = now.getTime();
  const inWindow = (iso: string | null | undefined, startDaysAgo: number, endDaysAgo: number) => {
    if (!iso) return false;
    const ms = new Date(iso).getTime();
    if (Number.isNaN(ms)) return false;
    const startMs = nowMs - startDaysAgo * DAY_MS;
    const endMs = nowMs - endDaysAgo * DAY_MS;
    return ms >= startMs && ms < endMs;
  };

  const apps7d = allOpps.filter((o) => inWindow(o.applied_at, 7, 0)).length;
  const appsPrev7d = allOpps.filter((o) => inWindow(o.applied_at, 14, 7)).length;
  const apps30d = allOpps.filter((o) => inWindow(o.applied_at, 30, 0)).length;
  const appsPrev30d = allOpps.filter((o) => inWindow(o.applied_at, 60, 30)).length;

  const outreachRows = (outreachRes.data ?? []) as DbOutreachRow[];
  const sentOutreach = outreachRows.filter(
    (m) => (m.status === "sent" || m.status === "replied") && m.sent_at
  );
  const outbound7d = sentOutreach.filter((m) => inWindow(m.sent_at, 7, 0)).length;
  const outboundPrev7d = sentOutreach.filter((m) =>
    inWindow(m.sent_at, 14, 7)
  ).length;
  const outbound30d = sentOutreach.filter((m) =>
    inWindow(m.sent_at, 30, 0)
  ).length;
  const outboundPrev30d = sentOutreach.filter((m) =>
    inWindow(m.sent_at, 60, 30)
  ).length;

  const contactedOpps = allOpps.filter((o) => o.stage !== "Saved");
  const respondedOpps = contactedOpps.filter((o) => o.responded).length;
  const interviewOpps = contactedOpps.filter(
    (o) => o.stage === "Interviewing" || o.stage === "Offer"
  ).length;

  const sentReplies = sentOutreach.filter((m) => Boolean(m.replied_at)).length;
  const totalContactedDenom = Math.max(contactedOpps.length, sentOutreach.length);
  const responseRate =
    totalContactedDenom > 0
      ? Math.min(1, Math.max(respondedOpps, sentReplies) / totalContactedDenom)
      : 0;
  const interviewConversion =
    contactedOpps.length > 0 ? interviewOpps / contactedOpps.length : 0;

  // 7d & 30d rate deltas from daily_activity_rollups when available
  const dbRollups = (rollupsRes.data ?? []) as DbRollupRow[];
  const allRollups = dbRollups.filter((r) => r.track_key === "__all__");

  const sumRollupWindow = (startDaysAgo: number, endDaysAgo: number) => {
    const startDate = getLocalDateString(
      new Date(nowMs - startDaysAgo * DAY_MS),
      timezone
    );
    const endDate = getLocalDateString(
      new Date(nowMs - endDaysAgo * DAY_MS),
      timezone
    );
    let apps = 0;
    let outreach = 0;
    let responses = 0;
    let interviews = 0;
    let due = 0;
    let onTime = 0;
    for (const r of allRollups) {
      if (r.metric_date >= startDate && r.metric_date <= endDate) {
        apps += Number(r.applications_count ?? 0);
        outreach += Number(r.outreach_count ?? 0);
        responses += Number(r.responses_count ?? 0);
        interviews += Number(r.interviews_count ?? 0);
        due += Number(r.followups_due_count ?? 0);
        onTime += Number(r.followups_completed_on_time ?? 0);
      }
    }
    return { apps, outreach, responses, interviews, due, onTime };
  };

  const wCurr7 = sumRollupWindow(6, 0);
  const wPrev7 = sumRollupWindow(13, 7);
  const wCurr30 = sumRollupWindow(29, 0);
  const wPrev30 = sumRollupWindow(59, 30);

  const curr7Denom = wCurr7.apps + wCurr7.outreach;
  const prev7Denom = wPrev7.apps + wPrev7.outreach;
  const curr30Denom = wCurr30.apps + wCurr30.outreach;
  const prev30Denom = wPrev30.apps + wPrev30.outreach;

  const responseChange7d = rateDelta(
    curr7Denom > 0 ? wCurr7.responses / curr7Denom : 0,
    prev7Denom > 0 ? wPrev7.responses / prev7Denom : 0,
    prev7Denom
  );
  const responseChange30d = rateDelta(
    curr30Denom > 0 ? wCurr30.responses / curr30Denom : 0,
    prev30Denom > 0 ? wPrev30.responses / prev30Denom : 0,
    prev30Denom
  );

  const interviewChange7d = rateDelta(
    curr7Denom > 0 ? wCurr7.interviews / curr7Denom : 0,
    prev7Denom > 0 ? wPrev7.interviews / prev7Denom : 0,
    prev7Denom
  );
  const interviewChange30d = rateDelta(
    curr30Denom > 0 ? wCurr30.interviews / curr30Denom : 0,
    prev30Denom > 0 ? wPrev30.interviews / prev30Denom : 0,
    prev30Denom
  );

  // Follow-up adherence %: prefer rollup ratio, else active tasks/opportunities non-overdue ratio; null when no baseline exists yet
  const dbTasks = (tasksRes.data ?? []) as DbTaskRow[];
  const followUpTasks = dbTasks.filter((t) => t.category === "Follow-up");
  let followUpAdherencePct: number | null = null;
  if (wCurr30.due > 0) {
    followUpAdherencePct = Math.min(
      100,
      Math.round((wCurr30.onTime / wCurr30.due) * 100)
    );
  } else if (followUpTasks.length > 0) {
    const overdueCount = followUpTasks.filter(
      (t) => !t.completed_at && t.due_at && new Date(t.due_at).getTime() < nowMs
    ).length;
    followUpAdherencePct = Math.round(
      ((followUpTasks.length - overdueCount) / followUpTasks.length) * 100
    );
  } else if (activeOpps.length > 0) {
    const overdueOpps = activeOpps.filter(
      (o) => o.follow_up_state === "overdue"
    ).length;
    followUpAdherencePct = Math.round(
      ((activeOpps.length - overdueOpps) / activeOpps.length) * 100
    );
  }

  const kpis: DashboardKpis = {
    applications7d: Math.max(apps7d, wCurr7.apps),
    applications30d: Math.max(apps30d, wCurr30.apps),
    applicationsChange7d: pctDelta(
      Math.max(apps7d, wCurr7.apps),
      Math.max(appsPrev7d, wPrev7.apps)
    ),
    applicationsChange30d: pctDelta(
      Math.max(apps30d, wCurr30.apps),
      Math.max(appsPrev30d, wPrev30.apps)
    ),
    outboundSent7d: Math.max(outbound7d, wCurr7.outreach),
    outboundSent30d: Math.max(outbound30d, wCurr30.outreach),
    outboundChange7d: pctDelta(
      Math.max(outbound7d, wCurr7.outreach),
      Math.max(outboundPrev7d, wPrev7.outreach)
    ),
    outboundChange30d: pctDelta(
      Math.max(outbound30d, wCurr30.outreach),
      Math.max(outboundPrev30d, wPrev30.outreach)
    ),
    responseRate,
    responseChange7d,
    responseChange30d,
    interviewConversion,
    interviewChange7d,
    interviewChange30d,
    followUpAdherencePct,
    draftsReadyCount: liveMetrics.draftsReadyCount,
    repliesWaitingCount: liveMetrics.repliesWaitingCount,
    followUpsDueCount: liveMetrics.followUpsDue,
  };

  // Build zero-filled daily & monthly series from daily_activity_rollups (+ live fallback if rollups haven't run yet)
  const dateAxis = buildContiguousDates(timezone, now, 91);
  const rollupIndex = new Map<string, Map<string, DbRollupRow>>();
  for (const r of dbRollups) {
    let byDate = rollupIndex.get(r.track_key);
    if (!byDate) {
      byDate = new Map();
      rollupIndex.set(r.track_key, byDate);
    }
    byDate.set(r.metric_date, r);
  }

  // Live per-day fallback counts when daily_activity_rollups has no rows yet
  const liveAllByDate = new Map<string, ActivitySeriesPoint>();
  if (allRollups.length === 0) {
    for (const o of allOpps) {
      if (!o.applied_at) continue;
      const d = getLocalDateString(new Date(o.applied_at), timezone);
      const pt = liveAllByDate.get(d) ?? {
        date: d,
        applications: 0,
        responses: 0,
        interviews: 0,
        outreach: 0,
        avgMatch: 0,
        followUpAdherence: 0,
      };
      pt.applications += 1;
      if (o.responded) pt.responses += 1;
      if (o.priority_score > 0) {
        pt.avgMatch =
          pt.avgMatch > 0
            ? Math.round(((pt.avgMatch + o.priority_score) / 2) * 10) / 10
            : o.priority_score;
      }
      liveAllByDate.set(d, pt);
    }
    for (const m of sentOutreach) {
      if (!m.sent_at) continue;
      const d = getLocalDateString(new Date(m.sent_at), timezone);
      const pt = liveAllByDate.get(d) ?? {
        date: d,
        applications: 0,
        responses: 0,
        interviews: 0,
        outreach: 0,
        avgMatch: 0,
        followUpAdherence: 0,
      };
      pt.outreach += 1;
      if (m.replied_at) pt.responses += 1;
      liveAllByDate.set(d, pt);
    }
    for (const iv of (interviewsRes.data ?? []) as Array<{
      scheduled_at: string | null;
      created_at: string;
    }>) {
      const ts = iv.scheduled_at ?? iv.created_at;
      const d = getLocalDateString(new Date(ts), timezone);
      const pt = liveAllByDate.get(d) ?? {
        date: d,
        applications: 0,
        responses: 0,
        interviews: 0,
        outreach: 0,
        avgMatch: 0,
        followUpAdherence: 0,
      };
      pt.interviews += 1;
      liveAllByDate.set(d, pt);
    }
  }

  const buildSeriesForKey = (trackKey: string): ActivitySeriesPoint[] => {
    const byDate = rollupIndex.get(trackKey);
    return dateAxis.map((date) => {
      const r = byDate?.get(date);
      if (r) {
        return {
          date,
          applications: Number(r.applications_count ?? 0),
          responses: Number(r.responses_count ?? 0),
          interviews: Number(r.interviews_count ?? 0),
          outreach: Number(r.outreach_count ?? 0),
          avgMatch: Number(r.avg_priority_score ?? r.avg_fit_score ?? 0),
          followUpAdherence: Number(r.follow_up_adherence_pct ?? 0),
        };
      }
      if (trackKey === "__all__" && liveAllByDate.has(date)) {
        return liveAllByDate.get(date)!;
      }
      return {
        date,
        applications: 0,
        responses: 0,
        interviews: 0,
        outreach: 0,
        avgMatch: 0,
        followUpAdherence: 0,
      };
    });
  };

  const allDaily = buildSeriesForKey("__all__");
  const dailyByTrack: TrackActivitySeries[] = [
    {
      trackKey: "__all__",
      trackName: "All tracks",
      daily: allDaily,
      monthly: rollupPointsByMonth(allDaily),
    },
    ...tracks.map((t) => {
      const daily = buildSeriesForKey(t.key);
      return {
        trackKey: t.key,
        trackName: t.name,
        daily,
        monthly: rollupPointsByMonth(daily),
      };
    }),
  ];

  // Monthly all across up to 180 days of rollups
  const allRollupPoints: ActivitySeriesPoint[] =
    allRollups.length > 0
      ? allRollups.map((r) => ({
          date: r.metric_date,
          applications: Number(r.applications_count ?? 0),
          responses: Number(r.responses_count ?? 0),
          interviews: Number(r.interviews_count ?? 0),
          outreach: Number(r.outreach_count ?? 0),
          avgMatch: Number(r.avg_priority_score ?? r.avg_fit_score ?? 0),
          followUpAdherence: Number(r.follow_up_adherence_pct ?? 0),
        }))
      : allDaily;
  const monthlyAll = rollupPointsByMonth(allRollupPoints);

  const hasActivityData = allDaily.some(
    (p) =>
      p.applications > 0 ||
      p.outreach > 0 ||
      p.responses > 0 ||
      p.interviews > 0 ||
      p.avgMatch > 0
  );

  // Discovered Jobs
  const discoveredJobs: DiscoveredJob[] = ((jobsRes.data ?? []) as DbJobRow[]).map(
    (j) => ({
      id: j.id,
      company: j.company,
      role: j.title,
      location: j.location || "Remote",
      remoteStatus: normalizeRemoteStatus(j.remote_status),
      remoteVerification:
        (j.remote_verification as RemoteVerificationStatus) || "unclear",
      employmentType: (j.employment_type as EmploymentTypeKind) || "unclear",
      healthcareStatus:
        (j.healthcare_status as HealthcareCoverageStatus) || "unlisted",
      employerKind: (j.employer_kind as EmployerKind) || "direct_hire",
      salaryMin: j.salary_min_usd,
      salaryMax: j.salary_max_usd,
      fitScore: Number(j.fit_score ?? 0),
      conversionScore: Number(j.conversion_score ?? 0),
      priorityScore: Number(j.priority_score ?? 0),
      bestConnectionTier: (j.best_connection_tier as ConnectionTier) || "cold",
      connectionSummary: j.connection_summary,
      foundLabel: formatRelativeFoundLabel(j.discovered_at, now),
      source: j.source || "Discovery",
      applyUrl: j.apply_url || j.canonical_url || "",
    })
  );

  // Tasks with timezone-relative due labels
  const tasks: DashboardTask[] = dbTasks.map((t) => {
    const dueInfo = formatDueLabelInTimezone(t.due_at, timezone, now);
    return {
      id: t.id,
      title: t.title,
      company: t.company?.trim() || "—",
      category: normalizeTaskCategory(t.category),
      sourceTag: t.source_tag || "Manual",
      origin: t.origin || "manual",
      dueAtIso: t.due_at,
      dueLabel: dueInfo.dueLabel,
      dueToday: dueInfo.dueToday,
      isOverdue: dueInfo.isOverdue,
      completed: Boolean(t.completed_at),
      targetHref: t.target_href || "/pipeline",
      opportunityId: t.opportunity_id,
    };
  });

  return {
    mode: "live",
    timezone,
    serverNowIso: now.toISOString(),
    kpis,
    goals: {
      hasGoals: weeklyGoalSummary.hasGoals,
      overallPct: weeklyGoalSummary.overallPct,
      weeklyApps: weeklyGoalSummary.weeklyApps,
      weeklyOutbound: weeklyGoalSummary.weeklyOutbound,
      followUpAdherencePct,
    },
    brief,
    tracks,
    opportunities,
    tasks,
    discoveredJobs,
    dailyByTrack,
    monthlyAll,
    hasActivityData,
    setupHints: {
      hasContacts: (contactsCountRes.count ?? 0) > 0,
      hasGmailConnected: gmailStatus === "connected",
      hasJobs: discoveredJobs.length > 0,
      hasOpportunities: allOpps.length > 0,
    },
  };
}
