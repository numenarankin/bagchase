import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { EnvNotConfiguredError, getEnv } from "@/lib/env";

/**
 * Creates a cookie-scoped server Supabase client, or returns `null` if
 * Supabase env vars are not configured yet.
 *
 * Next.js 16 rule: Always invoke inside a `<Suspense>` boundary in Server
 * Components (never in a static root layout or shared `"use cache"`).
 */
export async function tryCreateServerSupabaseClient(): Promise<SupabaseClient | null> {
  const { supabaseUrl, supabaseAnonKey } = getEnv();
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  const cookieStore = await cookies();

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component where setting cookies is disallowed;
          // session refresh cookies are persisted by root `proxy.ts`.
        }
      },
    },
  });
}

/**
 * Creates a cookie-scoped server Supabase client, throwing `EnvNotConfiguredError`
 * at request time when Supabase env vars are missing.
 */
export async function createServerSupabaseClient(): Promise<SupabaseClient> {
  const client = await tryCreateServerSupabaseClient();
  if (!client) {
    throw new EnvNotConfiguredError(
      ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
      "Supabase server client"
    );
  }
  return client;
}

/**
 * Authoritatively retrieves the authenticated Supabase user via `getUser()`.
 * Returns `null` when unauthenticated or when Supabase is not configured yet.
 */
export async function getCurrentUser(): Promise<User | null> {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) return null;

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

export { createServerSupabaseClient as createClient };
