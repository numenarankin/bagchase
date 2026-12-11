import { NextResponse } from "next/server";
import {
  computeAvgSentenceWords,
  countWords,
} from "@/lib/cover-letters/engine";
import { updateWritingSampleSchema } from "@/lib/cover-letters/schemas";
import {
  extractVoiceDnaFromText,
  mapWritingSampleRow,
} from "@/lib/cover-letters/server";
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

  const parsed = updateWritingSampleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const patch = parsed.data;
  const dbPatch: Record<string, unknown> = {};
  if (patch.title !== undefined) dbPatch.title = patch.title;
  if (patch.sourceType !== undefined) dbPatch.source_type = patch.sourceType;
  if (patch.active !== undefined) dbPatch.active = patch.active;

  if (patch.fullText !== undefined) {
    const dna = await extractVoiceDnaFromText(patch.fullText, user.id);
    dbPatch.full_text = patch.fullText;
    dbPatch.excerpt =
      patch.fullText.length > 155
        ? `${patch.fullText.slice(0, 155).trim()}...`
        : patch.fullText;
    dbPatch.word_count = countWords(patch.fullText);
    dbPatch.avg_sentence_words = computeAvgSentenceWords(patch.fullText);
    dbPatch.directness_score = dna.directnessScore;
    dbPatch.detected_patterns = dna.detectedPatterns;
    dbPatch.voice_dna = dna.voiceDna;
    if (dna.aiUsed) dbPatch.dna_extracted_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from("writing_samples")
    .update(dbPatch)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json(
      { error: "Writing sample not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    sample: mapWritingSampleRow(data as Record<string, unknown>),
  });
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { error } = await supabase
    .from("writing_samples")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id });
}
