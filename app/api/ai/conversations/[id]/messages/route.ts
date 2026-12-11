import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_MODEL_CHOICE } from "@/lib/ai/model-choice";
import { createOrionSseStreamResponse } from "@/lib/ai/orion-server";
import { isUuid } from "@/lib/ai/orion-tools";
import { isOpenRouterConfigured, isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const sendMessageSchema = z.object({
  text: z.string().max(12000).default(""),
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
    .max(10)
    .optional()
    .default([]),
  attachmentIds: z.array(z.string().uuid()).max(5).optional().default([]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json(
      { error: "Invalid conversation ID." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = sendMessageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid message payload.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { text, modelChoice, contextItems, attachmentIds } = parsed.data;
  if (
    text.trim().length === 0 &&
    contextItems.length === 0 &&
    attachmentIds.length === 0
  ) {
    return NextResponse.json(
      { error: "Message text, context, or attachment is required." },
      { status: 400 }
    );
  }

  return createOrionSseStreamResponse({
    supabase,
    userId: user.id,
    conversationId: id,
    surface: "orion",
    text: text.trim(),
    modelChoice,
    contextRefs: contextItems,
    attachmentIds,
    abortSignal: request.signal,
  });
}
