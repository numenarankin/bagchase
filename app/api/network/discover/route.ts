import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireNetworkUser } from "@/lib/network/auth-helper";
import { discoverDecisionMakers } from "@/lib/network/enrichment";

const discoverSchema = z.object({
  company: z.string().trim().min(1, "Company name is required.").max(140),
  companyDomain: z.string().trim().max(140).optional().nullable(),
  role: z.string().trim().max(140).optional(),
  opportunityId: z.string().uuid().optional().nullable(),
  maxContacts: z.coerce.number().int().min(1).max(6).optional().default(3),
  verifyEmails: z.boolean().optional().default(true),
});

/**
 * POST /api/network/discover
 * Runs the Clay-style Company & Decision-Maker Enrichment waterfall:
 * Exa company dossier (10d cache) -> Exa LinkedIn decision-maker discovery ->
 * 4-tier Affinity Engine (1st-deg + 2nd-deg bridges + SMU-style shared affinities) ->
 * Hunter.io (+ Composio fallback) email resolution & verification.
 */
export async function POST(request: NextRequest) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = discoverSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid discover payload." },
      { status: 400 }
    );
  }

  try {
    const result = await discoverDecisionMakers(
      auth.supabase,
      auth.user.id,
      parsed.data
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Decision-maker enrichment failed.",
      },
      { status: 500 }
    );
  }
}
