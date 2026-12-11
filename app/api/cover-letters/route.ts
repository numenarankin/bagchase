import { NextResponse } from "next/server";
import { countWords } from "@/lib/cover-letters/engine";
import { createCoverLetterSchema } from "@/lib/cover-letters/schemas";
import {
  computeCoverLetterHash,
  mapCoverLetterRow,
  normalizeStyleProfileId,
} from "@/lib/cover-letters/server";
import { requireAuthedSupabase } from "@/lib/resumes/server";

export async function GET() {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const { data, error } = await supabase
    .from("cover_letters")
    .select("*")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(100);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    drafts: (data ?? []).map((row) =>
      mapCoverLetterRow(row as Record<string, unknown>)
    ),
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createCoverLetterSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const wordCount = countWords(input.content);
  const contentHash = computeCoverLetterHash(input.content);

  const { data: created, error: createError } = await supabase
    .from("cover_letters")
    .insert({
      user_id: user.id,
      opportunity_id: input.opportunityId ?? null,
      discovered_job_id: input.discoveredJobId ?? null,
      resume_variant_id: input.resumeVariantId ?? null,
      template_id: input.templateId ?? null,
      template_name: input.templateName,
      title: input.title,
      company: input.company,
      role: input.role,
      hiring_manager: input.hiringManager,
      style_profile_id: normalizeStyleProfileId(input.styleProfileId),
      intensity: input.intensity,
      emphasis_ids: input.emphasisIds,
      custom_points: input.customPoints,
      original_ai_content: input.originalAiContent ?? null,
      content: input.content,
      voice_match_pct: input.voiceMatchPct,
      word_count: wordCount,
      status: input.status,
      grounding_meta: input.groundingMeta ?? {},
      content_hash: contentHash,
      version_number: 1,
    })
    .select("*")
    .single();

  if (createError || !created) {
    return NextResponse.json(
      { error: createError?.message || "Failed to save cover letter" },
      { status: 500 }
    );
  }

  // Write v1 snapshot
  await supabase.from("cover_letter_versions").insert({
    user_id: user.id,
    cover_letter_id: created.id,
    version_number: 1,
    source_kind: input.sourceKind,
    content: input.content,
    word_count: wordCount,
    voice_match_pct: input.voiceMatchPct,
  });

  // Sync opportunity cover_letter_draft_id & cover_letter_status
  if (input.opportunityId) {
    const oppStatus = input.status === "Polishing" ? "Drafted" : "Ready";
    await supabase
      .from("opportunities")
      .update({
        cover_letter_draft_id: created.id,
        cover_letter_status: oppStatus,
        last_activity_at: new Date().toISOString(),
      })
      .eq("id", input.opportunityId)
      .eq("user_id", user.id);
  }

  return NextResponse.json(
    { draft: mapCoverLetterRow(created as Record<string, unknown>) },
    { status: 201 }
  );
}
