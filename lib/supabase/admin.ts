import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { EnvNotConfiguredError, getEnv } from "@/lib/env";

let adminClient: SupabaseClient | null = null;

/**
 * Server-only `service_role` Supabase client (bypasses RLS).
 * Use strictly for `integration_secrets`, cron workers, and server-side caches
 * after authenticating the caller or verifying `CRON_SECRET`.
 *
 * Returns `null` when Supabase admin env vars are not yet configured.
 */
export function tryCreateAdminSupabaseClient(): SupabaseClient | null {
  const { supabaseUrl, supabaseServiceRoleKey } = getEnv();
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return null;
  }

  if (!adminClient) {
    adminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return adminClient;
}

/**
 * Server-only `service_role` Supabase client.
 * Throws a typed `EnvNotConfiguredError` (503) at call time if unconfigured.
 */
export function createAdminSupabaseClient(): SupabaseClient {
  const client = tryCreateAdminSupabaseClient();
  if (!client) {
    throw new EnvNotConfiguredError(
      ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"],
      "Supabase admin client"
    );
  }
  return client;
}

export { createAdminSupabaseClient as createAdminClient };
