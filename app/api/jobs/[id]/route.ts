import { NextResponse } from "next/server";
import { loadSingleDiscoveredJob } from "@/lib/jobs/queries";
import { jobPatchSchema } from "@/lib/jobs/schemas";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  const job = await loadSingleDiscoveredJob(supabase, user.id, id);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, job });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = jobPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { id } = await context.params;
  const { data: existing, error: fetchErr } = await supabase
    .from("discovered_jobs")
    .select("id, title, company, status, priority_score")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;
  if (parsed.data.isExpired !== undefined) patch.is_expired = parsed.data.isExpired;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "No fields to update" }, { status: 400 });
  }

  const { error: updateErr } = await supabase
    .from("discovered_jobs")
    .update(patch)
    .eq("id", id)
    .eq("user_id", user.id);

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  // Record implicit dismiss signal for compounding pgvector scoring calibration
  if (parsed.data.status === "dismissed" && existing.status !== "dismissed") {
    await supabase.from("job_feedback").insert({
      user_id: user.id,
      job_id: id,
      job_label: `${String(existing.company ?? "")} · ${String(existing.title ?? "")}`.slice(
        0,
        140
      ),
      signal_kind: "implicit_dismiss",
      sentiment: "negative",
      agent_score:
        typeof existing.priority_score === "number"
          ? existing.priority_score
          : null,
      tags: ["Dismissed"],
      note: "Dismissed from Jobs Inbox",
    });
  }

  const updated = await loadSingleDiscoveredJob(supabase, user.id, id);
  return NextResponse.json({ ok: true, job: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  const { error } = await supabase
    .from("discovered_jobs")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, id });
}
