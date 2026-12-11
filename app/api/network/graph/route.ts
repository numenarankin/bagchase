import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireNetworkUser } from "@/lib/network/auth-helper";
import { computeInitials } from "@/lib/network/data";
import {
  loadGraphSubgraph,
  loadNetworkIntegrationHealth,
} from "@/lib/network/queries";

const graphQuerySchema = z.object({
  company: z.string().trim().max(120).optional(),
  tier: z
    .enum([
      "all",
      "direct_1st",
      "inferred_2nd_bridge",
      "shared_affinity",
      "cold",
    ])
    .optional(),
  role: z.string().trim().max(80).optional(),
  q: z.string().trim().max(120).optional(),
});

/**
 * GET /api/network/graph
 * Returns focused graph subgraph, relationships, opportunities, candidate node,
 * total contact count, and sanitized integration health.
 */
export async function GET(request: NextRequest) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  const sp = request.nextUrl.searchParams;
  const parsed = graphQuerySchema.safeParse({
    company: sp.get("company") ?? undefined,
    tier: sp.get("tier") ?? undefined,
    role: sp.get("role") ?? undefined,
    q: sp.get("q") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid query parameters." },
      { status: 400 }
    );
  }

  const [profileRes, graphData, integrations] = await Promise.all([
    auth.supabase
      .from("profiles")
      .select("full_name, headline, location, affiliations")
      .eq("id", auth.user.id)
      .maybeSingle(),
    loadGraphSubgraph(auth.supabase, auth.user.id, parsed.data),
    loadNetworkIntegrationHealth(auth.supabase, auth.user.id),
  ]);

  const fullName =
    profileRes.data?.full_name?.trim() ||
    auth.user.email?.split("@")[0] ||
    "You";

  return NextResponse.json({
    ok: true,
    candidateNode: {
      id: "you",
      name: fullName,
      initials: computeInitials(fullName),
      title: profileRes.data?.headline?.trim() || "Executive Assistant Search",
      location: profileRes.data?.location?.trim() || "",
    },
    ...graphData,
    integrations,
  });
}
