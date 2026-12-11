import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureDefaultSequence } from "@/lib/outbound/sequences";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const SequenceStepSchema = z.object({
  stepIndex: z.number().int().min(0).max(10),
  delayDays: z.number().int().min(0).max(45),
  kind: z.enum(["initial", "in_thread_bump", "close_loop", "follow_up"]),
});

const CreateSequenceSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(300).optional(),
  steps: z.array(SequenceStepSchema).min(1).max(6),
  stopOnReply: z.boolean().default(true),
  isDefault: z.boolean().default(false),
});

const UpdateSequenceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().max(300).nullable().optional(),
  steps: z.array(SequenceStepSchema).min(1).max(6).optional(),
  stopOnReply: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

/**
 * GET /api/outbound/sequences
 */
export async function GET() {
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

  await ensureDefaultSequence(supabase, user.id);

  const [sequencesRes, enrollmentsRes] = await Promise.all([
    supabase
      .from("outreach_sequences")
      .select("*")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true }),
    supabase
      .from("sequence_enrollments")
      .select("sequence_id, status")
      .eq("user_id", user.id),
  ]);

  const countsBySequence = new Map<
    string,
    { active: number; replied: number; completed: number; bounced: number }
  >();
  for (const e of enrollmentsRes.data ?? []) {
    if (!e.sequence_id) continue;
    const cur = countsBySequence.get(e.sequence_id) ?? {
      active: 0,
      replied: 0,
      completed: 0,
      bounced: 0,
    };
    if (e.status === "active") cur.active += 1;
    else if (e.status === "replied") cur.replied += 1;
    else if (e.status === "completed") cur.completed += 1;
    else if (e.status === "bounced") cur.bounced += 1;
    countsBySequence.set(e.sequence_id, cur);
  }

  const sequences = (sequencesRes.data ?? []).map((s) => ({
    ...s,
    metrics: countsBySequence.get(s.id) ?? {
      active: 0,
      replied: 0,
      completed: 0,
      bounced: 0,
    },
  }));

  return NextResponse.json({ sequences });
}

/**
 * POST /api/outbound/sequences
 */
export async function POST(req: Request) {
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

  let parsed: z.infer<typeof CreateSequenceSchema>;
  try {
    parsed = CreateSequenceSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid sequence payload."
            : "Invalid sequence payload.",
      },
      { status: 400 }
    );
  }

  if (parsed.isDefault) {
    await supabase
      .from("outreach_sequences")
      .update({ is_default: false })
      .eq("user_id", user.id);
  }

  const { data, error } = await supabase
    .from("outreach_sequences")
    .insert({
      user_id: user.id,
      name: parsed.name,
      description: parsed.description ?? null,
      steps: parsed.steps,
      stop_on_reply: parsed.stopOnReply,
      is_default: parsed.isDefault,
    })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to create sequence." },
      { status: 500 }
    );
  }

  return NextResponse.json({ sequence: data }, { status: 201 });
}

/**
 * PATCH /api/outbound/sequences
 */
export async function PATCH(req: Request) {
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

  let parsed: z.infer<typeof UpdateSequenceSchema>;
  try {
    parsed = UpdateSequenceSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid sequence update."
            : "Invalid sequence update.",
      },
      { status: 400 }
    );
  }

  if (parsed.isDefault) {
    await supabase
      .from("outreach_sequences")
      .update({ is_default: false })
      .eq("user_id", user.id);
  }

  const updates: Record<string, unknown> = {};
  if (parsed.name !== undefined) updates.name = parsed.name;
  if (parsed.description !== undefined) updates.description = parsed.description;
  if (parsed.steps !== undefined) updates.steps = parsed.steps;
  if (parsed.stopOnReply !== undefined) updates.stop_on_reply = parsed.stopOnReply;
  if (parsed.isDefault !== undefined) updates.is_default = parsed.isDefault;

  const { data, error } = await supabase
    .from("outreach_sequences")
    .update(updates)
    .eq("id", parsed.id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to update sequence." },
      { status: 500 }
    );
  }

  return NextResponse.json({ sequence: data });
}
