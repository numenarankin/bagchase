import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isEncryptionConfigured } from "@/lib/env";
import { requireNetworkUser } from "@/lib/network/auth-helper";
import { loadNetworkIntegrationHealth } from "@/lib/network/queries";
import { encryptSecret } from "@/lib/security/encryption";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

const patchIntegrationsSchema = z.object({
  syncCadence: z.enum(["15m", "1h", "6h", "manual"]).optional(),
  autoMineGmail: z.boolean().optional(),
  autoDiscoverWarmPaths: z.boolean().optional(),
  crossReferenceAffiliations: z.boolean().optional(),
  autoVerifyEmails: z.boolean().optional(),
  /** Optional write-only BYOK keys; encrypted into server-only `integration_secrets` and never returned. */
  exaApiKey: z.string().trim().max(256).optional(),
  hunterApiKey: z.string().trim().max(256).optional(),
  clearExaByok: z.boolean().optional(),
  clearHunterByok: z.boolean().optional(),
});

/**
 * GET /api/integrations/network
 * Returns sanitized status for LinkedIn CSV, Gmail Correspondent Mining,
 * Exa Research, and Hunter.io (Direct or Composio fallback + monthly quota).
 * NEVER returns plaintext API keys or OAuth tokens.
 */
export async function GET() {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  const integrations = await loadNetworkIntegrationHealth(
    auth.supabase,
    auth.user.id
  );

  return NextResponse.json({
    ok: true,
    integrations,
  });
}

/**
 * PATCH /api/integrations/network
 * Updates network integration toggles & optionally encrypts user-supplied BYOK
 * Exa/Hunter keys into server-only `integration_secrets`.
 */
export async function PATCH(request: NextRequest) {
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

  const parsed = patchIntegrationsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Invalid integration configuration.",
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const userId = auth.user.id;

  // Helper to read existing config and upsert connected_integrations safely
  const upsertProviderConfig = async (
    provider: "gmail" | "exa_network" | "hunter",
    configPatch: Record<string, unknown>,
    extra?: { syncCadence?: string; status?: "connected" | "disconnected" }
  ): Promise<string | null> => {
    const { data: existing } = await auth.supabase
      .from("connected_integrations")
      .select("id, config, status, sync_cadence")
      .eq("user_id", userId)
      .eq("provider", provider)
      .maybeSingle();

    const mergedConfig = {
      ...((existing?.config as Record<string, unknown> | null) ?? {}),
      ...configPatch,
    };

    const { data: upserted } = await auth.supabase
      .from("connected_integrations")
      .upsert(
        {
          user_id: userId,
          provider,
          status: extra?.status ?? existing?.status ?? "disconnected",
          sync_cadence:
            extra?.syncCadence ?? existing?.sync_cadence ?? "1h",
          config: mergedConfig,
        },
        { onConflict: "user_id,provider" }
      )
      .select("id")
      .single();

    return upserted?.id ? String(upserted.id) : existing?.id ? String(existing.id) : null;
  };

  if (input.autoMineGmail !== undefined || input.syncCadence !== undefined) {
    await upsertProviderConfig(
      "gmail",
      input.autoMineGmail !== undefined
        ? { autoMineGmail: input.autoMineGmail }
        : {},
      { syncCadence: input.syncCadence }
    );
  }

  const exaConfigPatch: Record<string, unknown> = {};
  if (input.autoDiscoverWarmPaths !== undefined) {
    exaConfigPatch.autoDiscoverWarmPaths = input.autoDiscoverWarmPaths;
  }
  if (input.crossReferenceAffiliations !== undefined) {
    exaConfigPatch.crossReferenceAffiliations = input.crossReferenceAffiliations;
  }

  const exaIntegId = await upsertProviderConfig("exa_network", exaConfigPatch, {
    syncCadence: input.syncCadence,
    status: input.exaApiKey ? "connected" : undefined,
  });

  const hunterIntegId = await upsertProviderConfig(
    "hunter",
    input.autoVerifyEmails !== undefined
      ? { autoVerifyEmails: input.autoVerifyEmails }
      : {},
    {
      syncCadence: input.syncCadence,
      status: input.hunterApiKey ? "connected" : undefined,
    }
  );

  // Store optional BYOK API keys encrypted in server-only `integration_secrets`
  const wantsSecretWrite =
    Boolean(input.exaApiKey) ||
    Boolean(input.hunterApiKey) ||
    Boolean(input.clearExaByok) ||
    Boolean(input.clearHunterByok);

  if (wantsSecretWrite) {
    const admin = tryCreateAdminSupabaseClient();
    if (!admin || !isEncryptionConfigured()) {
      return NextResponse.json(
        {
          error:
            "Saving custom BYOK keys requires SUPABASE_SERVICE_ROLE_KEY and TOKEN_ENCRYPTION_KEY on the server.",
        },
        { status: 503 }
      );
    }

    if (input.clearExaByok && exaIntegId) {
      await admin
        .from("integration_secrets")
        .delete()
        .eq("integration_id", exaIntegId)
        .eq("user_id", userId);
    } else if (input.exaApiKey && exaIntegId) {
      await admin.from("integration_secrets").upsert(
        {
          integration_id: exaIntegId,
          user_id: userId,
          encrypted_api_key: encryptSecret(input.exaApiKey),
          key_last4: input.exaApiKey.slice(-4),
        },
        { onConflict: "integration_id" }
      );
    }

    if (input.clearHunterByok && hunterIntegId) {
      await admin
        .from("integration_secrets")
        .delete()
        .eq("integration_id", hunterIntegId)
        .eq("user_id", userId);
    } else if (input.hunterApiKey && hunterIntegId) {
      await admin.from("integration_secrets").upsert(
        {
          integration_id: hunterIntegId,
          user_id: userId,
          encrypted_api_key: encryptSecret(input.hunterApiKey),
          key_last4: input.hunterApiKey.slice(-4),
        },
        { onConflict: "integration_id" }
      );
    }
  }

  const integrations = await loadNetworkIntegrationHealth(auth.supabase, userId);
  return NextResponse.json({ ok: true, integrations });
}
