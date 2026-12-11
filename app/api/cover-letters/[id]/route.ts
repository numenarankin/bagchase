import { NextResponse } from "next/server";
import { countWords } from "@/lib/cover-letters/engine";
import { updateCoverLetterSchema } from "@/lib/cover-letters/schemas";
import {
  computeCoverLetterHash,
  mapCoverLetterRow,
  mapCoverLetterVersionRow,
  maybeLearnVoiceRuleFromEdit,
  normalizeStyleProfileId,
} from "@/lib/cover-letters/server";
import { requireAuthedSupabase } from "@/lib/resumes/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const [letterRes, versionsRes] = await Promise.all([
    supabase
      .from("cover_letters")
      .select("*")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("cover_letter_versions")
      .select("*")
      .eq("cover_letter_id", id)
      .eq("user_id", user.id)
      .order("version_number", { ascending: false })
      .limit(25),
  ]);

  if (letterRes.error) {
    return NextResponse.json({ error: letterRes.error.message }, { status: 500 });
  }
  if (!letterRes.data) {
    return NextResponse.json(
      { error: "Cover letter not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    draft: mapCoverLetterRow(letterRes.data as Record<string, unknown>),
    versions: (versionsRes.data ?? []).map((row) =>
      mapCoverLetterVersionRow(row as Record<string, unknown>)
    ),
  });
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

  const parsed = updateCoverLetterSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("cover_letters")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json(
      { error: "Cover letter not found" },
      { status: 404 }
    );
  }

  const patch = parsed.data;
  const nextContent = patch.content ?? String(existing.content ?? "");
  const nextHash = computeCoverLetterHash(nextContent);
  const contentChanged = nextHash !== String(existing.content_hash ?? "");
  const nextWordCount = countWords(nextContent);
  const currentVersion = Number(existing.version_number ?? 1);
  const shouldAppendVersion = Boolean(patch.createVersion ?? contentChanged);
  const nextVersion = shouldAppendVersion ? currentVersion + 1 : currentVersion;

  const dbPatch: Record<string, unknown> = {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.company !== undefined ? { company: patch.company } : {}),
    ...(patch.role !== undefined ? { role: patch.role } : {}),
    ...(patch.hiringManager !== undefined
      ? { hiring_manager: patch.hiringManager }
      : {}),
    ...(patch.opportunityId !== undefined
      ? { opportunity_id: patch.opportunityId }
      : {}),
    ...(patch.discoveredJobId !== undefined
      ? { discovered_job_id: patch.discoveredJobId }
      : {}),
    ...(patch.resumeVariantId !== undefined
      ? { resume_variant_id: patch.resumeVariantId }
      : {}),
    ...(patch.templateId !== undefined ? { template_id: patch.templateId } : {}),
    ...(patch.templateName !== undefined
      ? { template_name: patch.templateName }
      : {}),
    ...(patch.styleProfileId !== undefined
      ? { style_profile_id: normalizeStyleProfileId(patch.styleProfileId) }
      : {}),
    ...(patch.intensity !== undefined ? { intensity: patch.intensity } : {}),
    ...(patch.emphasisIds !== undefined
      ? { emphasis_ids: patch.emphasisIds }
      : {}),
    ...(patch.customPoints !== undefined
      ? { custom_points: patch.customPoints }
      : {}),
    ...(patch.originalAiContent !== undefined
      ? { original_ai_content: patch.originalAiContent }
      : {}),
    ...(patch.voiceMatchPct !== undefined
      ? { voice_match_pct: patch.voiceMatchPct }
      : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.groundingMeta !== undefined
      ? { grounding_meta: patch.groundingMeta }
      : {}),
    content: nextContent,
    word_count: nextWordCount,
    content_hash: nextHash,
    version_number: nextVersion,
    ...(contentChanged
      ? { latest_export_pdf_path: null, latest_export_docx_path: null }
      : {}),
  };

  const { data: updated, error: updateError } = await supabase
    .from("cover_letters")
    .update(dbPatch)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: updateError?.message || "Failed to update cover letter" },
      { status: 500 }
    );
  }

  if (shouldAppendVersion) {
    await supabase.from("cover_letter_versions").insert({
      user_id: user.id,
      cover_letter_id: id,
      version_number: nextVersion,
      source_kind: patch.sourceKind ?? "manual",
      content: nextContent,
      word_count: nextWordCount,
      voice_match_pct: Number(updated.voice_match_pct ?? 0),
    });
  }

  // Sync opportunity cover_letter_status when linked
  const linkedOppId = (updated.opportunity_id as string | null) ?? null;
  if (linkedOppId && patch.status) {
    const oppStatus = patch.status === "Polishing" ? "Drafted" : "Ready";
    await supabase
      .from("opportunities")
      .update({
        cover_letter_draft_id: id,
        cover_letter_status: oppStatus,
        last_activity_at: new Date().toISOString(),
      })
      .eq("id", linkedOppId)
      .eq("user_id", user.id);
  }

  // Edit-to-Learn voice rule extraction if user edited AI draft meaningfully
  let learnedVoiceRule: string | null = null;
  const origAi = (updated.original_ai_content as string | null) ?? null;
  if (
    origAi &&
    !updated.style_diff_analyzed &&
    (patch.learnFromEdit || patch.status === "Ready" || patch.status === "Sent")
  ) {
    const learnRes = await maybeLearnVoiceRuleFromEdit({
      supabase,
      userId: user.id,
      coverLetterId: id,
      originalAiContent: origAi,
      finalContent: nextContent,
    });
    if (learnRes.learned && learnRes.summary) {
      learnedVoiceRule = learnRes.summary;
    }
  }

  return NextResponse.json({
    draft: mapCoverLetterRow(updated as Record<string, unknown>),
    learnedVoiceRule,
  });
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { error } = await supabase
    .from("cover_letters")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id });
}
