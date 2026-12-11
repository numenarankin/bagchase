import { NextResponse } from "next/server";
import { refreshOpportunityConnectionTiers } from "@/lib/network/affinity";
import { requireNetworkUser } from "@/lib/network/auth-helper";
import { mineGmailCorrespondents } from "@/lib/network/gmail-miner";
import { loadNetworkIntegrationHealth } from "@/lib/network/queries";

/**
 * POST /api/network/sync
 * Mines synced Gmail correspondents & CC bridges into 1st-degree contacts,
 * refreshes opportunity & discovered-job connection tiers, and returns
 * updated sanitized integration health.
 */
export async function POST() {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  try {
    const mineResult = await mineGmailCorrespondents(
      auth.supabase,
      auth.user.id
    );
    const tierRefresh = await refreshOpportunityConnectionTiers(
      auth.supabase,
      auth.user.id
    );
    const integrations = await loadNetworkIntegrationHealth(
      auth.supabase,
      auth.user.id
    );

    return NextResponse.json({
      ok: true,
      syncedAt: new Date().toISOString(),
      gmailMining: mineResult,
      refreshed: tierRefresh,
      integrations,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Network sync failed.",
      },
      { status: 500 }
    );
  }
}
