import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import { safeExternalFetch } from "@/lib/jobs/ats-feeds";
import { isSafeExternalUrl } from "@/lib/security/url";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

const DAY_MS = 24 * 60 * 60 * 1000;
const DUE_SOON_WINDOW_MS = 48 * 60 * 60 * 1000;
const EXPIRY_AGE_DAYS = 7;
const MAX_EXPIRY_CHECKS_PER_RUN = 25;

interface CadenceConfig {
  applicationDays: number;
  recruiterDays: number;
  interviewDays: number;
}

const DEFAULT_CADENCE: CadenceConfig = {
  applicationDays: 5,
  recruiterDays: 3,
  interviewDays: 2,
};

function getWeekBucket(date: Date): string {
  const year = date.getUTCFullYear();
  const startOfYear = Date.UTC(year, 0, 1);
  const dayOfYear = Math.floor((date.getTime() - startOfYear) / DAY_MS);
  const week = Math.floor(dayOfYear / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/**
 * Checks whether a job posting URL is explicitly expired (`404` or `410`) via
 * Greenhouse/Lever/Ashby public JSON APIs or a safe `HEAD` check.
 * Never throws; returns `true` only on confirmed 404/410 responses.
 */
async function checkJobPostingExpired(rawUrl: string): Promise<boolean> {
  if (!rawUrl || !isSafeExternalUrl(rawUrl)) {
    return false;
  }

  let checkUrl = rawUrl;
  let method: "GET" | "HEAD" = "HEAD";

  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split("/").filter(Boolean);

    // Greenhouse: boards.greenhouse.io/{slug}/jobs/{jobId} -> boards-api.greenhouse.io/v1/boards/{slug}/jobs/{jobId}
    if (
      (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io") &&
      parts.length >= 3 &&
      parts[1] === "jobs" &&
      /^\d+$/.test(parts[2])
    ) {
      checkUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(parts[0])}/jobs/${encodeURIComponent(parts[2])}`;
      method = "GET";
    } else if (host === "jobs.lever.co" && parts.length >= 2) {
      // Lever: jobs.lever.co/{slug}/{postingId}
      checkUrl = `https://api.lever.co/v0/postings/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`;
      method = "GET";
    } else if (host === "jobs.ashbyhq.com" && parts.length >= 2) {
      // Ashby posting page returns 404 when closed
      checkUrl = rawUrl;
      method = "HEAD";
    }

    if (!isSafeExternalUrl(checkUrl)) {
      return false;
    }

    const res = await safeExternalFetch(
      checkUrl,
      {
        method,
        headers: {
          "user-agent": "BagChase-LinkCheck/1.0",
          accept: method === "GET" ? "application/json" : "*/*",
        },
      },
      4000
    );

    if (res.status === 404 || res.status === 410) {
      return true;
    }

    // Some ATS endpoints return 200 with closed/error payload; only mark expired on clear HTTP 404/410.
    return false;
  } catch {
    // Network timeouts or blocks are treated conservatively as non-expired.
    return false;
  }
}

async function runStalePipelineCheck(req: Request) {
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

  const now = new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const weekBucket = getWeekBucket(now);

  let markedOverdue = 0;
  let markedDueSoon = 0;
  let markedScheduled = 0;
  let stalledNudgesCreated = 0;
  let expiryChecked = 0;
  let expiryFlagged = 0;

  // ---------------------------------------------------------------------------
  // 1. Recompute follow_up_state across active opportunities with due dates
  // ---------------------------------------------------------------------------
  const { data: followUpOpps } = await admin
    .from("opportunities")
    .select("id, user_id, follow_up_due_at, follow_up_state")
    .not("follow_up_due_at", "is", null)
    .neq("follow_up_state", "done")
    .limit(500);

  for (const opp of followUpOpps ?? []) {
    if (!opp.follow_up_due_at) continue;
    const dueMs = new Date(opp.follow_up_due_at).getTime();
    if (Number.isNaN(dueMs)) continue;

    let desiredState: "overdue" | "due-soon" | "scheduled" = "scheduled";
    if (dueMs < nowMs) {
      desiredState = "overdue";
    } else if (dueMs <= nowMs + DUE_SOON_WINDOW_MS) {
      desiredState = "due-soon";
    }

    if (opp.follow_up_state !== desiredState) {
      const { error } = await admin
        .from("opportunities")
        .update({ follow_up_state: desiredState })
        .eq("id", opp.id)
        .eq("user_id", opp.user_id);

      if (!error) {
        if (desiredState === "overdue") markedOverdue++;
        else if (desiredState === "due-soon") markedDueSoon++;
        else markedScheduled++;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Stalled stage detection based on search_configs cadences
  // ---------------------------------------------------------------------------
  const { data: activeOpps } = await admin
    .from("opportunities")
    .select(
      "id, user_id, company, role, stage, stage_changed_at, last_activity_at, follow_up_due_at, follow_up_state"
    )
    .in("stage", ["Applied", "Outreach", "Interviewing"])
    .limit(500);

  const userIds = Array.from(
    new Set((activeOpps ?? []).map((o) => String(o.user_id)))
  );

  const cadenceByUser = new Map<string, CadenceConfig>();
  if (userIds.length > 0) {
    const { data: configs } = await admin
      .from("search_configs")
      .select(
        "user_id, follow_up_application_days, follow_up_recruiter_days, follow_up_interview_days"
      )
      .in("user_id", userIds);

    for (const cfg of configs ?? []) {
      cadenceByUser.set(String(cfg.user_id), {
        applicationDays:
          typeof cfg.follow_up_application_days === "number"
            ? cfg.follow_up_application_days
            : DEFAULT_CADENCE.applicationDays,
        recruiterDays:
          typeof cfg.follow_up_recruiter_days === "number"
            ? cfg.follow_up_recruiter_days
            : DEFAULT_CADENCE.recruiterDays,
        interviewDays:
          typeof cfg.follow_up_interview_days === "number"
            ? cfg.follow_up_interview_days
            : DEFAULT_CADENCE.interviewDays,
      });
    }
  }

  for (const opp of activeOpps ?? []) {
    // Skip if there is already an active (non-done) follow-up scheduled
    if (opp.follow_up_due_at && opp.follow_up_state !== "done") {
      continue;
    }

    const cadence = cadenceByUser.get(String(opp.user_id)) ?? DEFAULT_CADENCE;
    const thresholdDays =
      opp.stage === "Applied"
        ? cadence.applicationDays
        : opp.stage === "Outreach"
          ? cadence.recruiterDays
          : cadence.interviewDays;

    const lastTouchedIso = opp.last_activity_at || opp.stage_changed_at;
    const lastTouchedMs = lastTouchedIso ? new Date(lastTouchedIso).getTime() : nowMs;
    const ageDays = (nowMs - lastTouchedMs) / DAY_MS;

    if (ageDays < thresholdDays) continue;

    const roundedDays = Math.floor(ageDays);
    const label =
      opp.stage === "Applied"
        ? `Follow up on application (${roundedDays}d quiet)`
        : opp.stage === "Outreach"
          ? `Bump outreach contact (${roundedDays}d quiet)`
          : `Check in on interview next steps (${roundedDays}d quiet)`;

    const dedupeKey = `stale:${opp.id}:${opp.stage}:${weekBucket}`;

    const [oppRes, taskRes] = await Promise.all([
      admin
        .from("opportunities")
        .update({
          follow_up_label: label,
          follow_up_due_at: nowIso,
          follow_up_state: "due-soon",
        })
        .eq("id", opp.id)
        .eq("user_id", opp.user_id),
      admin.from("tasks").upsert(
        {
          user_id: opp.user_id,
          opportunity_id: opp.id,
          title: `${opp.company}: ${label}`,
          company: opp.company,
          category: "Follow-up",
          source_tag: "Stale Pipeline",
          origin: "cron_stale",
          dedupe_key: dedupeKey,
          due_at: nowIso,
          target_href: `/pipeline?card=${opp.id}`,
        },
        { onConflict: "user_id,dedupe_key", ignoreDuplicates: true }
      ),
    ]);

    if (!oppRes.error && !taskRes.error) {
      await admin.from("opportunity_activities").insert({
        user_id: opp.user_id,
        opportunity_id: opp.id,
        kind: "agent",
        actor: "Orion",
        message: `Flagged stalled ${opp.stage} card after ${roundedDays} days with no activity — created follow-up task.`,
        metadata: {
          cron: "stale-pipeline-check",
          stage: opp.stage,
          thresholdDays,
          ageDays: roundedDays,
        },
        editable: false,
      });
      stalledNudgesCreated++;
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Sweep expired discovered_jobs (>7d old) via ATS JSON / safe HEAD check
  // ---------------------------------------------------------------------------
  const cutoffIso = new Date(nowMs - EXPIRY_AGE_DAYS * DAY_MS).toISOString();
  const { data: oldJobs } = await admin
    .from("discovered_jobs")
    .select("id, user_id, canonical_url, apply_url, company, title")
    .eq("is_expired", false)
    .in("status", ["inbox", "pipeline"])
    .lt("discovered_at", cutoffIso)
    .order("discovered_at", { ascending: true })
    .limit(MAX_EXPIRY_CHECKS_PER_RUN);

  for (const job of oldJobs ?? []) {
    const urlToCheck = job.apply_url || job.canonical_url;
    if (!urlToCheck) continue;
    expiryChecked++;

    const expired = await checkJobPostingExpired(urlToCheck);
    if (!expired) continue;

    expiryFlagged++;
    await admin
      .from("discovered_jobs")
      .update({ is_expired: true })
      .eq("id", job.id)
      .eq("user_id", job.user_id);

    // If a Saved opportunity points to this job, append "Expired" tag & log agent note
    const { data: linkedOpp } = await admin
      .from("opportunities")
      .select("id, stage, tags")
      .eq("user_id", job.user_id)
      .eq("discovered_job_id", job.id)
      .eq("stage", "Saved")
      .maybeSingle();

    if (linkedOpp) {
      const existingTags: string[] = Array.isArray(linkedOpp.tags)
        ? linkedOpp.tags
        : [];
      const nextTags = existingTags.includes("Expired")
        ? existingTags
        : [...existingTags, "Expired"];

      await Promise.all([
        admin
          .from("opportunities")
          .update({ tags: nextTags })
          .eq("id", linkedOpp.id)
          .eq("user_id", job.user_id),
        admin.from("opportunity_activities").insert({
          user_id: job.user_id,
          opportunity_id: linkedOpp.id,
          kind: "agent",
          actor: "Orion",
          message: `Detected closed/404 posting for ${job.company} — ${job.title}. Tagged card as Expired.`,
          metadata: { cron: "stale-pipeline-check", discoveredJobId: job.id },
          editable: false,
        }),
      ]);
    }
  }

  return NextResponse.json({
    ok: true,
    ranAt: nowIso,
    followUps: {
      markedOverdue,
      markedDueSoon,
      markedScheduled,
    },
    stalledNudgesCreated,
    expiredSweep: {
      checked: expiryChecked,
      flaggedExpired: expiryFlagged,
    },
  });
}

export async function GET(req: Request) {
  return runStalePipelineCheck(req);
}

export async function POST(req: Request) {
  return runStalePipelineCheck(req);
}
