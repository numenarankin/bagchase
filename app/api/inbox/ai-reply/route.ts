import { NextResponse } from "next/server";
import { z } from "zod";
import { isOpenRouterConfigured } from "@/lib/env";
import { generateAiReplyDraft } from "@/lib/gmail/classifier";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const AiReplyBodySchema = z.object({
  threadId: z.string().uuid(),
  voiceStyle: z.enum(["Crisp", "Warm", "Executive"]).default("Crisp"),
  instruction: z.string().max(400).optional(),
});

/**
 * POST /api/inbox/ai-reply
 *
 * Generates a contextual reply draft via OpenRouter `balanced` with **ZDR enforced**
 * (`provider: { data_collection: "deny" }`), conditioned on `agent_memory_rules`
 * and top-3 `match_sent_outreach` pgvector sent emails.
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

  if (!isOpenRouterConfigured()) {
    return NextResponse.json(
      {
        error:
          "OpenRouter is not configured yet. Add OPENROUTER_API_KEY in .env.local to generate AI drafts.",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  let parsed: z.infer<typeof AiReplyBodySchema>;
  try {
    parsed = AiReplyBodySchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid AI reply request."
            : "Invalid AI reply request.",
      },
      { status: 400 }
    );
  }

  try {
    const { draft, modelId } = await generateAiReplyDraft({
      supabase,
      userId: user.id,
      threadId: parsed.threadId,
      voiceStyle: parsed.voiceStyle,
      instruction: parsed.instruction,
    });

    // Save latest suggested_draft back on thread for fast re-use
    await supabase
      .from("email_threads")
      .update({ suggested_draft: draft })
      .eq("id", parsed.threadId)
      .eq("user_id", user.id);

    return NextResponse.json({ draft, modelId, zdrEnforced: true });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to generate AI reply.",
      },
      { status: 500 }
    );
  }
}
