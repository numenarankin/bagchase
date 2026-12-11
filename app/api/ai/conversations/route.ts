import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_MODEL_CHOICE } from "@/lib/ai/model-choice";
import { listUserConversations } from "@/lib/ai/orion-server";
import { isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  surface: z.enum(["orion", "drawer"]).optional().default("orion"),
  modelChoice: z.enum(["fast", "balanced", "deep"]).optional().default(DEFAULT_MODEL_CHOICE),
  routeContext: z.string().max(300).optional(),
});

export async function GET(request: Request) {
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

  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? undefined;
  const surfaceParam = url.searchParams.get("surface");
  const surface = surfaceParam === "drawer" ? "drawer" : "orion";
  const limitParam = Number(url.searchParams.get("limit") ?? "30");
  const limit = Number.isFinite(limitParam) ? limitParam : 30;

  const conversations = await listUserConversations(supabase, user.id, {
    surface,
    query,
    limit,
  });

  return NextResponse.json({ conversations });
}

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

  const parsed = createConversationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { data: created, error } = await supabase
    .from("ai_conversations")
    .insert({
      user_id: user.id,
      title: parsed.data.title ?? "New chat",
      surface: parsed.data.surface,
      model_tier: parsed.data.modelChoice,
      route_context: parsed.data.routeContext ?? null,
    })
    .select("id, title, surface, route_context, model_tier, created_at, last_message_at")
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to create conversation." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      conversation: {
        id: created.id,
        title: created.title,
        surface: created.surface,
        routeContext: created.route_context,
        modelChoice: created.model_tier,
        messages: [],
        messagesLoaded: true,
        messageCount: 0,
        createdAt: new Date(created.created_at as string).getTime(),
        updatedAt: new Date(created.last_message_at as string).getTime(),
      },
    },
    { status: 201 }
  );
}
