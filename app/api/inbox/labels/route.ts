import { NextResponse } from "next/server";
import { z } from "zod";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const CreateLabelSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().max(32).optional(),
});

/**
 * GET /api/inbox/labels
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

  const { data, error } = await supabase
    .from("email_labels")
    .select("id, name, color, is_system")
    .eq("user_id", user.id)
    .order("name", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ labels: data ?? [] });
}

/**
 * POST /api/inbox/labels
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

  let parsed: z.infer<typeof CreateLabelSchema>;
  try {
    parsed = CreateLabelSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid label."
            : "Invalid label.",
      },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("email_labels")
    .upsert(
      {
        user_id: user.id,
        name: parsed.name,
        color: parsed.color ?? null,
      },
      { onConflict: "user_id,name" }
    )
    .select("id, name, color")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ label: data }, { status: 201 });
}
