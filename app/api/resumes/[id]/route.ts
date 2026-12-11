import { NextResponse } from "next/server";
import { updateResumeVariantSchema } from "@/lib/resumes/schemas";
import {
  computeResumeContentHash,
  mapResumeVariantRow,
  requireAuthedSupabase,
} from "@/lib/resumes/server";
import type { ResumeEducation, ResumeExperience } from "@/lib/resumes/types";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { data, error } = await supabase
    .from("resume_variants")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Resume variant not found" }, { status: 404 });
  }

  return NextResponse.json({
    variant: mapResumeVariantRow(data as Record<string, unknown>),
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

  const parsed = updateResumeVariantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("resume_variants")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Resume variant not found" }, { status: 404 });
  }

  const patch = parsed.data;
  const merged = {
    name: patch.name ?? String(existing.name ?? ""),
    version: patch.version ?? String(existing.version ?? "v1.0"),
    archetype: patch.archetype ?? String(existing.archetype ?? "Generalist"),
    candidateName:
      patch.candidateName ?? String(existing.candidate_name ?? ""),
    headline: patch.headline ?? String(existing.headline ?? ""),
    contactLine: patch.contactLine ?? String(existing.contact_line ?? ""),
    summary: patch.summary ?? String(existing.summary ?? ""),
    skills:
      patch.skills ??
      (Array.isArray(existing.skills) ? existing.skills.map(String) : []),
    highlights:
      patch.highlights ??
      (Array.isArray(existing.highlights)
        ? existing.highlights.map(String)
        : []),
    experience:
      patch.experience ??
      (Array.isArray(existing.experience)
        ? (existing.experience as ResumeExperience[])
        : []),
    education:
      patch.education ??
      (Array.isArray(existing.education)
        ? (existing.education as ResumeEducation[])
        : []),
  };

  const nextHash = computeResumeContentHash(merged);
  const contentChanged = nextHash !== String(existing.content_hash ?? "");
  const currentRev = Number(existing.revision_number ?? 1);
  const shouldCreateRevision = Boolean(patch.createRevision);
  const nextRevision = shouldCreateRevision ? currentRev + 1 : currentRev;

  if (patch.isDefault === true) {
    await supabase
      .from("resume_variants")
      .update({ is_default: false })
      .eq("user_id", user.id)
      .eq("is_default", true)
      .neq("id", id);
  }

  const dbUpdate: Record<string, unknown> = {
    name: merged.name,
    short_name: patch.shortName ?? existing.short_name,
    version: merged.version,
    archetype: merged.archetype,
    candidate_name: merged.candidateName,
    headline: merged.headline,
    contact_line: merged.contactLine,
    summary: merged.summary,
    skills: merged.skills,
    highlights: merged.highlights,
    experience: merged.experience,
    education: merged.education,
    content_hash: nextHash,
    revision_number: nextRevision,
    ...(patch.isDefault !== undefined ? { is_default: patch.isDefault } : {}),
    ...(contentChanged
      ? { latest_export_pdf_path: null, latest_export_docx_path: null }
      : {}),
  };

  const { data: updated, error: updateError } = await supabase
    .from("resume_variants")
    .update(dbUpdate)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: updateError?.message || "Failed to update resume variant" },
      { status: 500 }
    );
  }

  if (shouldCreateRevision) {
    await supabase.from("resume_variant_revisions").insert({
      user_id: user.id,
      variant_id: id,
      revision_number: nextRevision,
      change_summary: patch.changeSummary || "Saved revision",
      snapshot: merged,
    });
  }

  if (patch.isDefault === true) {
    await supabase
      .from("profiles")
      .update({ default_resume_variant_id: id })
      .eq("id", user.id);
  }

  return NextResponse.json({
    variant: mapResumeVariantRow(updated as Record<string, unknown>),
  });
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { data: existing, error: fetchError } = await supabase
    .from("resume_variants")
    .select("id, is_default, source_storage_path")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Resume variant not found" }, { status: 404 });
  }

  const { error: deleteError } = await supabase
    .from("resume_variants")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (deleteError) {
    return NextResponse.json({ error: deleteError.message }, { status: 500 });
  }

  // Clean up original uploaded file best-effort
  if (existing.source_storage_path) {
    await supabase.storage
      .from("resume-uploads")
      .remove([String(existing.source_storage_path)])
      .catch(() => {});
  }

  // Reassign default if the deleted variant was default
  if (existing.is_default) {
    const { data: replacement } = await supabase
      .from("resume_variants")
      .select("id")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (replacement) {
      await supabase
        .from("resume_variants")
        .update({ is_default: true })
        .eq("id", replacement.id)
        .eq("user_id", user.id);
      await supabase
        .from("profiles")
        .update({ default_resume_variant_id: replacement.id })
        .eq("id", user.id);
    } else {
      await supabase
        .from("profiles")
        .update({ default_resume_variant_id: null })
        .eq("id", user.id);
    }
  }

  return NextResponse.json({ deleted: true, id });
}
