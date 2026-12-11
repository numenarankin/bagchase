import { NextResponse } from "next/server";
import { distillDreamJobPrompt } from "@/lib/config/dream-job";
import { dreamJobPromptSchema } from "@/lib/config/schemas";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = dreamJobPromptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { dreamJobPrompt } = parsed.data;

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error:
          "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local to analyze and persist your Dream Job rubric.",
        setupRequired: true,
      },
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

  const distilled = await distillDreamJobPrompt(dreamJobPrompt, user.id);

  const { data: existing } = await supabase
    .from("search_configs")
    .select("config_version")
    .eq("user_id", user.id)
    .maybeSingle();

  const nextVersion =
    (typeof existing?.config_version === "number"
      ? existing.config_version
      : 1) + 1;

  const upsertPayload: Record<string, unknown> = {
    user_id: user.id,
    dream_job_prompt: dreamJobPrompt,
    dream_job_rubric: distilled.rubric,
    config_version: nextVersion,
  };

  if (distilled.embeddingVectorLiteral) {
    upsertPayload.dream_job_embedding = distilled.embeddingVectorLiteral;
  }

  const { error: upsertErr } = await supabase
    .from("search_configs")
    .upsert(upsertPayload, { onConflict: "user_id" });

  if (upsertErr) {
    return NextResponse.json(
      { error: "Failed to persist Dream Job rubric", detail: upsertErr.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    persisted: true,
    rubric: distilled.rubric,
    hasEmbedding: Boolean(distilled.embeddingVectorLiteral),
    inferredCompFloorUsd: distilled.inferredCompFloorUsd ?? null,
    inferredTitles: distilled.inferredTitles ?? [],
    mode: distilled.mode,
    modelId: distilled.modelId,
    warning: distilled.warning,
    configVersion: nextVersion,
    updatedAt: new Date().toISOString(),
  });
}
