import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_MODEL_CHOICE } from "@/lib/ai/model-choice";
import { isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const resetSchema = z.object({
  pathname: z.string().max(300).optional().default("/"),
  modelChoice: z
    .enum(["fast", "balanced", "deep"])
    .optional()
    .default(DEFAULT_MODEL_CHOICE),
});

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", code: "ENV_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable.", code: "ENV_NOT_CONFIGURED" },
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
    const raw = await request.text();
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid reset payload.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Create a fresh drawer conversation so previous drawer sessions remain safe
  // (or can be opened in /orion if ever needed), and becomes the latest active drawer thread.
  const { data: created, error } = await supabase
    .from("ai_conversations")
    .insert({
      user_id: user.id,
      title: `Sidekick · ${parsed.data.pathname}`,
      surface: "drawer",
      route_context: parsed.data.pathname,
      model_tier: parsed.data.modelChoice,
    })
    .select("id, model_tier")
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to reset drawer session." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    reset: true,
    conversationId: created.id,
    modelChoice: created.model_tier,
  });
}
