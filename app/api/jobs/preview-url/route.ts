import { NextResponse } from "next/server";
import { extractJobFromExternalUrl } from "@/lib/jobs/exa-discovery";
import { previewUrlRequestSchema } from "@/lib/jobs/schemas";
import { extractDeterministicEaDetails } from "@/lib/jobs/scoring";
import {
  assertSafeExternalUrlResolved,
  UnsafeUrlError,
} from "@/lib/security/encryption";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = previewUrlRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide a valid external http(s) job URL.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    // Explicit SSRF validation before any external fetch
    await assertSafeExternalUrlResolved(parsed.data.url);
    const candidate = await extractJobFromExternalUrl(parsed.data.url, user.id);
    const ea = extractDeterministicEaDetails(candidate);

    return NextResponse.json({
      ok: true,
      preview: {
        canonicalUrl: candidate.canonicalUrl,
        applyUrl: candidate.applyUrl,
        source: candidate.source,
        title: ea.title,
        company: ea.company,
        companyDomain: candidate.companyDomain,
        location: ea.location,
        remoteStatus: ea.remoteStatus,
        remoteVerification: ea.remoteVerification,
        employmentType: ea.employmentType,
        healthcareStatus: ea.healthcareStatus,
        employerKind: ea.employerKind,
        salaryMinUsd: ea.salaryMinUsd ?? null,
        salaryMaxUsd: ea.salaryMaxUsd ?? null,
        compRawText: ea.compRawText ?? null,
        descriptionExcerpt: candidate.description.slice(0, 320),
      },
    });
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      return NextResponse.json(
        { error: `Blocked unsafe URL: ${err.message}` },
        { status: 400 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Unable to preview this job URL.",
      },
      { status: 500 }
    );
  }
}
