"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EnvNotConfiguredError } from "@/lib/env";

let browserClient: SupabaseClient | null = null;

function readPublicSupabaseConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

/**
 * Returns a browser Supabase client, or `null` when Supabase env vars
 * are not configured yet (allows UI components to render setup states cleanly).
 */
export function tryCreateBrowserSupabaseClient(): SupabaseClient | null {
  const config = readPublicSupabaseConfig();
  if (!config) return null;

  if (!browserClient) {
    browserClient = createBrowserClient(config.url, config.anonKey);
  }
  return browserClient;
}

/**
 * Returns a browser Supabase client, throwing a typed `EnvNotConfiguredError`
 * at call time if Supabase public env vars are missing.
 */
export function createBrowserSupabaseClient(): SupabaseClient {
  const client = tryCreateBrowserSupabaseClient();
  if (!client) {
    throw new EnvNotConfiguredError(
      ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
      "Supabase browser client"
    );
  }
  return client;
}

export { createBrowserSupabaseClient as createClient };
