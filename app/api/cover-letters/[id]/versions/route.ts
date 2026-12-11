import { NextResponse } from "next/server";
import { z } from "zod";
import { countWords } from "@/lib/cover-letters/engine";
import {
  computeCoverLetterHash,
  mapCoverLetterRow,
  mapCoverLetterVersionRow,
} from "@/lib/cover-letters/server";
import { requireAuthedSupabase } from "@/lib/resumes/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const restoreSchema = z.object({
  versionId: z.string().uuid(),
});

export async function GET(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { data, error } = await supabase
    .from("cover_letter_versions")
    .select("*")
    .eq("cover_letter_id", id)
    .eq("user_id", user.id)
    .order("version_number", { ascending: false })
    .limit(30);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    versions: (data ?? []).map((row) =>
      mapCoverLetterVersionRow(row as Record<string, unknown>)
    ),
  });
}

export async function POST(request: Request, { params }: RouteParams) {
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

  const parsed = restoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const [{ data: letter }, { data: version }] = await Promise.all([
    supabase
      .from("cover_letters")
      .select("id, version_number")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("cover_letter_versions")
      .select("*")
      .eq("id", parsed.data.versionId)
      .eq("cover_letter_id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (!letter || !version) {
    return NextResponse.json(
      { error: "Cover letter or version not found" },
      { status: 404 }
    );
  }

  const nextVersion = Number(letter.version_number ?? 1) + 1;
  const restoredContent = String(version.content ?? "");
  const wordCount = countWords(restoredContent);
  const contentHash = computeCoverLetterHash(restoredContent);

  const { data: updated, error: updateError } = await supabase
    .from("cover_letters")
    .update({
      content: restoredContent,
      word_count: wordCount,
      voice_match_pct: Number(version.voice_match_pct ?? 0),
      content_hash: contentHash,
      version_number: nextVersion,
      latest_export_pdf_path: null,
      latest_export_docx_path: null,
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: updateError?.message || "Failed to restore version" },
      { status: 500 }
    );
  }

  await supabase.from("cover_letter_versions").insert({
    user_id: user.id,
    cover_letter_id: id,
    version_number: nextVersion,
    source_kind: "restored",
    content: restoredContent,
    word_count: wordCount,
    voice_match_pct: Number(version.voice_match_pct ?? 0),
  });

  return NextResponse.json({
    draft: mapCoverLetterRow(updated as Record<string, unknown>),
  });
}
