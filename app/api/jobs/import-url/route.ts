import { NextResponse } from "next/server";
import { importAndScoreSingleJob } from "@/lib/jobs/discover-runner";
import { importUrlRequestSchema } from "@/lib/jobs/schemas";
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

  const parsed = importUrlRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.url && parsed.data.url.trim()) {
      // Explicit SSRF validation before any external fetch
      await assertSafeExternalUrlResolved(parsed.data.url.trim());
    }

    const result = await importAndScoreSingleJob({
      supabase,
      userId: user.id,
      url: parsed.data.url?.trim() || undefined,
      rawJd: parsed.data.rawJd?.trim() || undefined,
      company: parsed.data.company?.trim() || undefined,
      title: parsed.data.title?.trim() || undefined,
    });

    return NextResponse.json({
      ok: true,
      job: result.job,
      isDuplicate: result.isDuplicate,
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
            : "Failed to import and score job.",
      },
      { status: 500 }
    );
  }
}
