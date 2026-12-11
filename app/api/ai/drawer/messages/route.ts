import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_MODEL_CHOICE } from "@/lib/ai/model-choice";
import { createOrionSseStreamResponse } from "@/lib/ai/orion-server";
import { isUuid } from "@/lib/ai/orion-tools";
import { isOpenRouterConfigured, isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const drawerMessageSchema = z.object({
  text: z.string().trim().min(1).max(8000),
  pathname: z.string().max(300).optional().default("/"),
  routeContext: z.string().max(500).optional(),
  conversationId: z.string().uuid().optional().nullable(),
  modelChoice: z
    .enum(["fast", "balanced", "deep"])
    .optional()
    .default(DEFAULT_MODEL_CHOICE),
  contextItems: z
    .array(
      z.object({
        id: z.string().uuid(),
        kind: z.enum(["opportunity", "resume"]),
      })
    )
    .max(6)
    .optional()
    .default([]),
});

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", code: "ENV_NOT_CONFIGURED" },
      { status: 503 }
    );
  }
  if (!isOpenRouterConfigured()) {
    return NextResponse.json(
      {
        error:
          "OpenRouter is not configured yet (OPENROUTER_API_KEY missing). Add your key in .env.local to chat with Orion.",
        code: "OPENROUTER_NOT_CONFIGURED",
      },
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = drawerMessageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid drawer message payload.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const {
    text,
    pathname,
    routeContext,
    conversationId: requestedConvId,
    modelChoice,
    contextItems,
  } = parsed.data;

  const normalizedRouteContext = routeContext?.trim() || pathname || "/";

  // Reuse requested drawer conversation if owned, or active latest drawer conversation, or create a fresh one
  let conversationId: string | null = null;
  if (requestedConvId && isUuid(requestedConvId)) {
    const { data: existing } = await supabase
      .from("ai_conversations")
      .select("id")
      .eq("id", requestedConvId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (existing) conversationId = existing.id as string;
  }

  if (!conversationId) {
    const { data: latestDrawer } = await supabase
      .from("ai_conversations")
      .select("id")
      .eq("user_id", user.id)
      .eq("surface", "drawer")
      .order("last_message_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestDrawer?.id) {
      conversationId = latestDrawer.id as string;
    } else {
      const { data: created, error: createErr } = await supabase
        .from("ai_conversations")
        .insert({
          user_id: user.id,
          title: `Sidekick · ${pathname}`,
          surface: "drawer",
          route_context: normalizedRouteContext,
          model_tier: modelChoice,
        })
        .select("id")
        .single();

      if (createErr || !created) {
        return NextResponse.json(
          { error: createErr?.message ?? "Failed to create drawer conversation." },
          { status: 500 }
        );
      }
      conversationId = created.id as string;
    }
  }

  return createOrionSseStreamResponse({
    supabase,
    userId: user.id,
    conversationId,
    surface: "drawer",
    text,
    modelChoice,
    contextRefs: contextItems,
    routeContext: normalizedRouteContext,
    abortSignal: request.signal,
  });
}
