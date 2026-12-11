import { NextResponse } from "next/server";
import { applicationProfilePatchSchema } from "@/lib/applications/browser-prompt";
import { normalizeApplicationProfile } from "@/lib/applications/prompt-template";
import { requireAuthedSupabase } from "@/lib/resumes/server";
import { isHttpOrHttpsUrl } from "@/lib/security/url";

export async function PATCH(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = applicationProfilePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const patch = parsed.data;
  if (patch.linkedinUrl && !isHttpOrHttpsUrl(patch.linkedinUrl)) {
    return NextResponse.json(
      { error: "LinkedIn URL must start with http:// or https://" },
      { status: 400 }
    );
  }
  if (patch.portfolioUrl && !isHttpOrHttpsUrl(patch.portfolioUrl)) {
    return NextResponse.json(
      { error: "Portfolio URL must start with http:// or https://" },
      { status: 400 }
    );
  }

  const { data: existing } = await supabase
    .from("profiles")
    .select("application_profile")
    .eq("id", user.id)
    .maybeSingle();

  const current = normalizeApplicationProfile(
    existing?.application_profile as Record<string, unknown> | null
  );
  const merged = normalizeApplicationProfile({
    ...current,
    ...patch,
  });

  const { error } = await supabase
    .from("profiles")
    .update({ application_profile: merged })
    .eq("id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ applicationProfile: merged });
}
