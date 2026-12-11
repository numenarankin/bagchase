import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeResumeContentHash,
  mapResumeVariantRow,
  mapRevisionRow,
  requireAuthedSupabase,
} from "@/lib/resumes/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const restoreSchema = z.object({
  revisionId: z.string().uuid(),
});

export async function GET(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { data, error } = await supabase
    .from("resume_variant_revisions")
    .select("*")
    .eq("variant_id", id)
    .eq("user_id", user.id)
    .order("revision_number", { ascending: false })
    .limit(30);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    revisions: (data ?? []).map((row) =>
      mapRevisionRow(row as Record<string, unknown>)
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

  const [{ data: variant }, { data: revision }] = await Promise.all([
    supabase
      .from("resume_variants")
      .select("id, revision_number")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("resume_variant_revisions")
      .select("*")
      .eq("id", parsed.data.revisionId)
      .eq("variant_id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (!variant || !revision) {
    return NextResponse.json(
      { error: "Variant or revision not found" },
      { status: 404 }
    );
  }

  const snap = (revision.snapshot as Record<string, unknown>) ?? {};
  const nextRev = Number(variant.revision_number ?? 1) + 1;
  const contentHash = computeResumeContentHash(snap);

  const { data: updated, error: updateError } = await supabase
    .from("resume_variants")
    .update({
      ...(snap.name !== undefined ? { name: String(snap.name) } : {}),
      ...(snap.version !== undefined ? { version: String(snap.version) } : {}),
      ...(snap.archetype !== undefined
        ? { archetype: String(snap.archetype) }
        : {}),
      ...(snap.candidateName !== undefined
        ? { candidate_name: String(snap.candidateName) }
        : {}),
      ...(snap.headline !== undefined
        ? { headline: String(snap.headline) }
        : {}),
      ...(snap.contactLine !== undefined
        ? { contact_line: String(snap.contactLine) }
        : {}),
      ...(snap.summary !== undefined ? { summary: String(snap.summary) } : {}),
      ...(Array.isArray(snap.skills) ? { skills: snap.skills } : {}),
      ...(Array.isArray(snap.highlights) ? { highlights: snap.highlights } : {}),
      ...(Array.isArray(snap.experience) ? { experience: snap.experience } : {}),
      ...(Array.isArray(snap.education) ? { education: snap.education } : {}),
      content_hash: contentHash,
      revision_number: nextRev,
      latest_export_pdf_path: null,
      latest_export_docx_path: null,
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: updateError?.message || "Failed to restore revision" },
      { status: 500 }
    );
  }

  await supabase.from("resume_variant_revisions").insert({
    user_id: user.id,
    variant_id: id,
    revision_number: nextRev,
    change_summary: `Restored revision #${revision.revision_number}`,
    snapshot: snap,
  });

  return NextResponse.json({
    variant: mapResumeVariantRow(updated as Record<string, unknown>),
  });
}
