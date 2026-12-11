import { NextResponse } from "next/server";
import {
  browserPromptRequestSchema,
  generateBrowserApplicationPrompt,
  mapApplicationPromptRow,
  UnsafeUrlError,
} from "@/lib/applications/browser-prompt";
import { requireAuthedSupabase } from "@/lib/resumes/server";

export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const url = new URL(request.url);
  const opportunityId = url.searchParams.get("opportunityId");
  const discoveredJobId = url.searchParams.get("discoveredJobId");

  let query = supabase
    .from("application_prompts")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (opportunityId) {
    query = query.eq("opportunity_id", opportunityId);
  } else if (discoveredJobId) {
    query = query.eq("discovered_job_id", discoveredJobId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    prompts: (data ?? []).map((row) =>
      mapApplicationPromptRow(row as Record<string, unknown>)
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

  const parsed = browserPromptRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  if (
    !input.opportunityId &&
    !input.discoveredJobId &&
    !input.sourceUrl &&
    !input.rawJobDescription &&
    !input.company
  ) {
    return NextResponse.json(
      {
        error:
          "Provide an opportunityId, discoveredJobId, sourceUrl, rawJobDescription, or company.",
      },
      { status: 400 }
    );
  }

  try {
    const result = await generateBrowserApplicationPrompt({
      supabase,
      userId: user.id,
      userEmail: user.email,
      input,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      return NextResponse.json(
        { error: `Unsafe external URL blocked: ${err.message}` },
        { status: 400 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to generate browser application prompt",
      },
      { status: 500 }
    );
  }
}
