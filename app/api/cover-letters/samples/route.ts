import { NextResponse } from "next/server";
import {
  computeAvgSentenceWords,
  countWords,
} from "@/lib/cover-letters/engine";
import { createWritingSampleSchema } from "@/lib/cover-letters/schemas";
import {
  extractVoiceDnaFromText,
  mapWritingSampleRow,
} from "@/lib/cover-letters/server";
import { requireAuthedSupabase } from "@/lib/resumes/server";

export const maxDuration = 30;

export async function GET() {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const { data, error } = await supabase
    .from("writing_samples")
    .select("*")
    .eq("user_id", user.id)
    .order("active", { ascending: false })
    .order("updated_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    samples: (data ?? []).map((row) =>
      mapWritingSampleRow(row as Record<string, unknown>)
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

  const parsed = createWritingSampleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const wordCount = countWords(input.fullText);
  const avgSentenceWords = computeAvgSentenceWords(input.fullText);
  const excerpt =
    input.fullText.length > 155
      ? `${input.fullText.slice(0, 155).trim()}...`
      : input.fullText;

  // Run OpenRouter `fast` Voice DNA extraction
  const dna = await extractVoiceDnaFromText(input.fullText, user.id);

  const { data, error } = await supabase
    .from("writing_samples")
    .insert({
      user_id: user.id,
      title: input.title,
      source_type: input.sourceType,
      active: input.active,
      excerpt,
      full_text: input.fullText,
      word_count: wordCount,
      avg_sentence_words: avgSentenceWords,
      directness_score: dna.directnessScore,
      detected_patterns: dna.detectedPatterns,
      voice_dna: dna.voiceDna,
      dna_extracted_at: dna.aiUsed ? new Date().toISOString() : null,
      source_storage_path: input.sourceStoragePath ?? null,
      source_file_name: input.sourceFileName ?? null,
    })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || "Failed to save writing sample" },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      sample: mapWritingSampleRow(data as Record<string, unknown>),
      aiUsed: dna.aiUsed,
    },
    { status: 201 }
  );
}
