import { NextResponse } from "next/server";
import { mapResumeVariantRow, requireAuthedSupabase } from "@/lib/resumes/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(_request: Request, { params }: RouteParams) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const { id } = await params;

  const { data: target, error: targetError } = await supabase
    .from("resume_variants")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (targetError) {
    return NextResponse.json({ error: targetError.message }, { status: 500 });
  }
  if (!target) {
    return NextResponse.json({ error: "Resume variant not found" }, { status: 404 });
  }

  // Clear previous default before setting new default (partial unique index on is_default=true)
  const { error: clearError } = await supabase
    .from("resume_variants")
    .update({ is_default: false })
    .eq("user_id", user.id)
    .eq("is_default", true)
    .neq("id", id);

  if (clearError) {
    return NextResponse.json({ error: clearError.message }, { status: 500 });
  }

  const { data: updated, error: setError } = await supabase
    .from("resume_variants")
    .update({ is_default: true })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (setError || !updated) {
    return NextResponse.json(
      { error: setError?.message || "Failed to set default resume" },
      { status: 500 }
    );
  }

  await supabase
    .from("profiles")
    .update({ default_resume_variant_id: id })
    .eq("id", user.id);

  return NextResponse.json({
    variant: mapResumeVariantRow(updated as Record<string, unknown>),
  });
}
