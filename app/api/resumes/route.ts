import { NextResponse } from "next/server";
import { createResumeVariantSchema } from "@/lib/resumes/schemas";
import {
  computeResumeContentHash,
  mapResumeVariantRow,
  requireAuthedSupabase,
} from "@/lib/resumes/server";

export async function GET() {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const { data, error } = await supabase
    .from("resume_variants")
    .select("*")
    .eq("user_id", user.id)
    .order("is_default", { ascending: false })
    .order("updated_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    variants: (data ?? []).map((row) =>
      mapResumeVariantRow(row as Record<string, unknown>)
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

  const parsed = createResumeVariantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;

  // Check if user has any existing variants so the first variant automatically becomes default
  const { count } = await supabase
    .from("resume_variants")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  const shouldBeDefault = input.isDefault ?? (count ?? 0) === 0;

  if (shouldBeDefault) {
    await supabase
      .from("resume_variants")
      .update({ is_default: false })
      .eq("user_id", user.id)
      .eq("is_default", true);
  }

  const contentHash = computeResumeContentHash({
    name: input.name,
    version: input.version,
    archetype: input.archetype,
    candidateName: input.candidateName,
    headline: input.headline,
    contactLine: input.contactLine,
    summary: input.summary,
    skills: input.skills,
    highlights: input.highlights,
    experience: input.experience,
    education: input.education,
  });

  const { data: inserted, error: insertError } = await supabase
    .from("resume_variants")
    .insert({
      user_id: user.id,
      name: input.name,
      short_name: input.shortName || input.name.slice(0, 32),
      version: input.version,
      archetype: input.archetype,
      candidate_name: input.candidateName,
      headline: input.headline,
      contact_line: input.contactLine,
      summary: input.summary,
      skills: input.skills,
      highlights: input.highlights,
      experience: input.experience,
      education: input.education,
      raw_text: input.rawText ?? null,
      source_storage_path: input.sourceStoragePath ?? null,
      source_file_name: input.sourceFileName ?? null,
      source_mime_type: input.sourceMimeType ?? null,
      parse_status: "ready",
      is_default: shouldBeDefault,
      content_hash: contentHash,
      revision_number: 1,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: insertError?.message || "Failed to create resume variant" },
      { status: 500 }
    );
  }

  // Write initial rev 1 snapshot
  await supabase.from("resume_variant_revisions").insert({
    user_id: user.id,
    variant_id: inserted.id,
    revision_number: 1,
    change_summary:
      input.changeSummary ||
      (input.sourceFileName
        ? `Imported from ${input.sourceFileName}`
        : "Initial draft"),
    snapshot: {
      name: input.name,
      version: input.version,
      archetype: input.archetype,
      candidateName: input.candidateName,
      headline: input.headline,
      contactLine: input.contactLine,
      summary: input.summary,
      skills: input.skills,
      highlights: input.highlights,
      experience: input.experience,
      education: input.education,
    },
  });

  if (shouldBeDefault) {
    await supabase
      .from("profiles")
      .update({ default_resume_variant_id: inserted.id })
      .eq("id", user.id);
  }

  return NextResponse.json(
    { variant: mapResumeVariantRow(inserted as Record<string, unknown>) },
    { status: 201 }
  );
}
