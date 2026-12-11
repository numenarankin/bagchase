import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import { generateFollowUpBumpDraft } from "@/lib/gmail/classifier";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

async function handleFollowUpNudgesCron(req: Request) {
  const auth = verifyCronRequest(req);
  if (!auth.ok) return cronAuthErrorResponse(auth);

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin is not configured yet.", setupRequired: true },
      { status: 503 }
    );
  }

  const now = new Date();
  const nowIso = now.toISOString();
  let triggeredReminders = 0;
  let stalledNudges = 0;

  // 1. Trigger explicit `follow_up_remind_at <= now()` reminders
  const { data: dueReminders } = await admin
    .from("email_threads")
    .select(
      "id, user_id, opportunity_id, subject, snippet, from_name, from_email, follow_up_remind_at"
    )
    .lte("follow_up_remind_at", nowIso)
    .not("follow_up_remind_at", "is", null)
    .eq("trashed", false)
    .limit(40);

  for (const thr of dueReminders ?? []) {
    let company: string | null = null;
    let role: string | null = null;
    if (thr.opportunity_id) {
      const { data: opp } = await admin
        .from("opportunities")
        .select("company, role")
        .eq("id", thr.opportunity_id)
        .eq("user_id", thr.user_id)
        .maybeSingle();
      company = opp?.company ?? null;
      role = opp?.role ?? null;
    }

    const bumpDraft = await generateFollowUpBumpDraft({
      userId: thr.user_id,
      recipientName: thr.from_name || thr.from_email,
      subject: thr.subject,
      lastMessageSnippet: thr.snippet,
      company,
      role,
    });

    await Promise.all([
      admin
        .from("email_threads")
        .update({
          needs_reply: true,
          follow_up_remind_at: null,
          suggested_draft: bumpDraft,
        })
        .eq("id", thr.id)
        .eq("user_id", thr.user_id),
      admin.from("tasks").upsert(
        {
          user_id: thr.user_id,
          opportunity_id: thr.opportunity_id,
          email_thread_id: thr.id,
          title: `Follow up with ${thr.from_name || thr.from_email}: ${thr.subject.slice(0, 70)}`,
          company,
          category: "Follow-up",
          source_tag: "Inbox Reminder",
          origin: "cron_followup",
          dedupe_key: `followup-remind:${thr.id}:${nowIso.slice(0, 10)}`,
          due_at: nowIso,
          target_href: `/inbox?thread=${thr.id}`,
        },
        { onConflict: "user_id,dedupe_key" }
      ),
    ]);
    triggeredReminders += 1;
  }

  // 2. Detect stalled threads awaiting reply past user's `follow_up_recruiter_days` without an active sequence
  const { data: configs } = await admin
    .from("search_configs")
    .select("user_id, follow_up_recruiter_days, follow_up_application_days")
    .limit(50);

  for (const cfg of configs ?? []) {
    const staleDays = Math.max(2, Number(cfg.follow_up_recruiter_days ?? 3));
    const cutoffIso = new Date(
      now.getTime() - staleDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const [{ data: activeSeqs }, { data: candidateThreads }] = await Promise.all([
      admin
        .from("sequence_enrollments")
        .select("thread_id")
        .eq("user_id", cfg.user_id)
        .in("status", ["active", "draft_ready"])
        .not("thread_id", "is", null),
      admin
        .from("email_threads")
        .select("id, opportunity_id, subject, snippet, from_name, from_email")
        .eq("user_id", cfg.user_id)
        .eq("trashed", false)
        .eq("archived", false)
        .eq("is_draft", false)
        .eq("needs_reply", false)
        .is("snoozed_until", null)
        .lte("last_message_at", cutoffIso)
        .not("opportunity_id", "is", null)
        .limit(10),
    ]);

    const sequencedThreadIds = new Set(
      (activeSeqs ?? []).map((s) => s.thread_id).filter(Boolean)
    );

    for (const thr of candidateThreads ?? []) {
      if (sequencedThreadIds.has(thr.id)) continue;

      // Check last message direction: only nudge if user sent the last message (awaiting their reply)
      const { data: lastMsg } = await admin
        .from("email_messages")
        .select("direction")
        .eq("thread_id", thr.id)
        .eq("user_id", cfg.user_id)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastMsg?.direction !== "outbound") continue;

      const { data: opp } = await admin
        .from("opportunities")
        .select("company, role, stage")
        .eq("id", thr.opportunity_id)
        .eq("user_id", cfg.user_id)
        .maybeSingle();

      if (!opp || opp.stage === "Closed" || opp.stage === "Lost") continue;

      const bumpDraft = await generateFollowUpBumpDraft({
        userId: cfg.user_id,
        recipientName: thr.from_name || thr.from_email,
        subject: thr.subject,
        lastMessageSnippet: thr.snippet,
        company: opp.company,
        role: opp.role,
      });

      await Promise.all([
        admin
          .from("email_threads")
          .update({ needs_reply: true, suggested_draft: bumpDraft })
          .eq("id", thr.id)
          .eq("user_id", cfg.user_id),
        admin.from("tasks").upsert(
          {
            user_id: cfg.user_id,
            opportunity_id: thr.opportunity_id,
            email_thread_id: thr.id,
            title: `Nudge ${thr.from_name || opp.company} (${staleDays}d without reply)`,
            company: opp.company,
            category: "Follow-up",
            source_tag: "Stalled Thread",
            origin: "cron_followup",
            dedupe_key: `stalled-thread:${thr.id}:${nowIso.slice(0, 7)}`,
            due_at: nowIso,
            target_href: `/inbox?thread=${thr.id}`,
          },
          { onConflict: "user_id,dedupe_key" }
        ),
      ]);
      stalledNudges += 1;
    }
  }

  return NextResponse.json({
    ok: true,
    triggeredReminders,
    stalledNudges,
    executedAt: nowIso,
  });
}

export async function GET(req: Request) {
  return handleFollowUpNudgesCron(req);
}

export async function POST(req: Request) {
  return handleFollowUpNudgesCron(req);
}
