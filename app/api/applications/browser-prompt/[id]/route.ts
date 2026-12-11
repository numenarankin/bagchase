import { NextResponse } from "next/server";
import {
  mapApplicationPromptRow,
  updateBrowserPromptSchema,
} from "@/lib/applications/browser-prompt";
import { updatePromptMarkdownQuestions } from "@/lib/applications/prompt-template";
import { requireAuthedSupabase } from "@/lib/resumes/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = updateBrowserPromptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("application_prompts")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json(
      { error: "Application prompt not found" },
      { status: 404 }
    );
  }

  const currentMapped = mapApplicationPromptRow(
    existing as Record<string, unknown>
  );
  const patch: Record<string, unknown> = {};

  if (parsed.data.preansweredQuestions) {
    patch.preanswered_questions = parsed.data.preansweredQuestions;
    // Deterministically re-render Q&A section while preserving verified facts & mandatory guardrails
    patch.prompt_markdown = updatePromptMarkdownQuestions(
      currentMapped.promptMarkdown,
      parsed.data.preansweredQuestions,
      currentMapped.resumeExportFilename
    );
  }

  if (parsed.data.markCopied) {
    patch.copied_at = new Date().toISOString();
  }

  const { data: updated, error: updateError } = await supabase
    .from("application_prompts")
    .update(patch)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: updateError?.message || "Failed to update application prompt" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    prompt: mapApplicationPromptRow(updated as Record<string, unknown>),
  });
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { error } = await supabase
    .from("application_prompts")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id });
}
