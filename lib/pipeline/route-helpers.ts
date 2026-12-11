import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/pipeline/schemas";

export type RouteAuthContext =
  | { ok: true; supabase: SupabaseClient; user: User }
  | { ok: false; response: NextResponse };

export async function requireAuthenticatedPipelineClient(): Promise<RouteAuthContext> {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Supabase is not configured yet. Add env vars to .env.local.",
          setupRequired: true,
        },
        { status: 503 }
      ),
    };
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  return { ok: true, supabase, user };
}

export function validateUuidParam(
  value: string,
  label = "id"
): { ok: true; value: string } | { ok: false; response: NextResponse } {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Invalid ${label}: expected UUID` },
        { status: 400 }
      ),
    };
  }
  return { ok: true, value: parsed.data };
}

export async function parseJsonBody(
  request: Request
): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  try {
    const body = await request.json();
    return { ok: true, body };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }),
    };
  }
}

export async function assertOpportunityOwnership(
  supabase: SupabaseClient,
  userId: string,
  opportunityId: string
): Promise<boolean> {
  const { data } = await supabase
    .from("opportunities")
    .select("id")
    .eq("id", opportunityId)
    .eq("user_id", userId)
    .maybeSingle();

  return Boolean(data?.id);
}

export function deriveDomainFromCompanyOrUrl(
  company: string,
  jobUrl?: string | null
): string {
  if (jobUrl) {
    try {
      const parsed = new URL(jobUrl);
      const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
      const atsHosts = [
        "greenhouse.io",
        "ashbyhq.com",
        "lever.co",
        "workable.com",
        "bamboohr.com",
        "rippling.com",
        "smartrecruiters.com",
        "myworkdayjobs.com",
        "linkedin.com",
        "indeed.com",
        "wellfound.com",
      ];
      if (!atsHosts.some((h) => host === h || host.endsWith(`.${h}`))) {
        return host;
      }
    } catch {
      // Fall through to company slug
    }
  }
  const slug = company.toLowerCase().replace(/[^a-z0-9]/g, "");
  return slug ? `${slug}.com` : "";
}
