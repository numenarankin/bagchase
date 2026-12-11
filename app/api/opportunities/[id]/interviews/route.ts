import { NextResponse } from "next/server";
import { getUserTimezone, mapInterviewRow } from "@/lib/pipeline/queries";
import {
  parseJsonBody,
  requireAuthenticatedPipelineClient,
  validateUuidParam,
} from "@/lib/pipeline/route-helpers";
import { createInterviewSchema } from "@/lib/pipeline/schemas";

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;

  const { supabase, user } = auth;
  const [{ data: rows, error }, timezone] = await Promise.all([
    supabase
      .from("interview_events")
      .select(
        "id, opportunity_id, title, round_type, scheduled_at, duration_minutes, interviewers, meeting_url, status, prep_notes, orion_brief_markdown, created_at, updated_at"
      )
      .eq("user_id", user.id)
      .eq("opportunity_id", oppCheck.value)
      .order("scheduled_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
    getUserTimezone(supabase, user.id),
  ]);

  if (error) {
    return NextResponse.json(
      { error: "Failed to load interview rounds", detail: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    interviews: (rows ?? []).map((row) => mapInterviewRow(row, timezone)),
  });
}

export async function POST(request: Request, context: RouteParams) {
  const auth = await requireAuthenticatedPipelineClient();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const oppCheck = validateUuidParam(id, "opportunity id");
  if (!oppCheck.ok) return oppCheck.response;

  const json = await parseJsonBody(request);
  if (!json.ok) return json.response;

  const parsed = createInterviewSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { supabase, user } = auth;
  const { data: opp } = await supabase
    .from("opportunities")
    .select("id, company, role, track_key")
    .eq("id", oppCheck.value)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!opp) {
    return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
  }

  const input = parsed.data;
  const { data: inserted, error } = await supabase
    .from("interview_events")
    .insert({
      user_id: user.id,
      opportunity_id: opp.id,
      title: input.title,
      round_type: input.roundType,
      scheduled_at: input.scheduledAt ?? null,
      duration_minutes: input.durationMinutes,
      interviewers: input.interviewers,
      meeting_url: input.meetingUrl || null,
      status: input.status,
      prep_notes: input.prepNotes,
    })
    .select(
      "id, opportunity_id, title, round_type, scheduled_at, duration_minutes, interviewers, meeting_url, status, prep_notes, orion_brief_markdown, created_at, updated_at"
    )
    .single();

  if (error || !inserted) {
    return NextResponse.json(
      { error: "Failed to create interview round", detail: error?.message },
      { status: 500 }
    );
  }

  const sideEffects: PromiseLike<unknown>[] = [
    supabase.from("opportunity_activities").insert({
      user_id: user.id,
      opportunity_id: opp.id,
      kind: "interview",
      actor: "You",
      message: `Added interview round: ${input.title}`,
      metadata: { interviewEventId: inserted.id, roundType: input.roundType },
      editable: false,
    }),
    supabase
      .from("opportunities")
      .update({ last_activity_at: new Date().toISOString() })
      .eq("id", opp.id)
      .eq("user_id", user.id),
  ];

  if (input.scheduledAt) {
    sideEffects.push(
      supabase.from("tasks").upsert(
        {
          user_id: user.id,
          opportunity_id: opp.id,
          title: `Prep for ${opp.company}: ${input.title}`,
          company: opp.company,
          category: "Prep",
          source_tag: "Interview",
          origin: "manual",
          dedupe_key: `interview-prep:${inserted.id}`,
          due_at: input.scheduledAt,
          target_href: `/pipeline?card=${opp.id}`,
        },
        { onConflict: "user_id,dedupe_key" }
      ),
      supabase.from("activity_events").insert({
        user_id: user.id,
        event_type: "interview_scheduled",
        track_key: opp.track_key,
        opportunity_id: opp.id,
        metadata: {
          interviewEventId: inserted.id,
          title: input.title,
          scheduledAt: input.scheduledAt,
        },
      })
    );
  }

  const [timezone] = await Promise.all([
    getUserTimezone(supabase, user.id),
    ...sideEffects,
  ]);

  return NextResponse.json(
    { interview: mapInterviewRow(inserted, timezone) },
    { status: 201 }
  );
}
