import { NextResponse } from "next/server";
import { isComposioConfigured } from "@/lib/env";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

/**
 * POST /api/integrations/gmail/disconnect
 *
 * Disconnects the user's Composio Gmail connected account (best-effort),
 * clears any server-side secrets, marks `connected_integrations.status = 'disconnected'`,
 * and safely pauses any `active` `sequence_enrollments`.
 */
export async function POST() {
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

  const { data: integration } = await supabase
    .from("connected_integrations")
    .select("id, external_account_id")
    .eq("user_id", user.id)
    .eq("provider", "gmail")
    .maybeSingle();

  // Best-effort disconnect on Composio
  if (integration?.external_account_id && isComposioConfigured()) {
    try {
      const provider = getGmailProvider();
      await provider.disconnect({
        userId: user.id,
        connectedAccountId: integration.external_account_id,
      });
    } catch {
      // Proceed with local disconnect even if Composio revocation fails
    }
  }

  // Delete any row in server-only `integration_secrets`
  const admin = tryCreateAdminSupabaseClient();
  if (admin && integration?.id) {
    await admin
      .from("integration_secrets")
      .delete()
      .eq("integration_id", integration.id)
      .eq("user_id", user.id);
  }

  const nowIso = new Date().toISOString();

  await Promise.all([
    supabase
      .from("connected_integrations")
      .upsert(
        {
          user_id: user.id,
          provider: "gmail",
          status: "disconnected",
          external_account_id: null,
          external_email: null,
          sync_cursor: null,
          sync_lock_until: null,
          last_error: null,
        },
        { onConflict: "user_id,provider" }
      ),
    supabase
      .from("sequence_enrollments")
      .update({
        status: "paused",
        stopped_reason: "gmail_disconnected",
        stopped_at: nowIso,
      })
      .eq("user_id", user.id)
      .eq("status", "active"),
  ]);

  return NextResponse.json({ ok: true, status: "disconnected" });
}
