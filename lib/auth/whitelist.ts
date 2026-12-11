import { isSupabaseAdminConfigured } from "@/lib/env";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  getAllowedSignupEmailsFromEnv,
  INVITE_ONLY_ACTION_ERROR,
  isEmailWhitelistedSync,
  isEnvWhitelistActive,
  normalizeEmail,
} from "@/lib/auth/whitelist-sync";

export {
  getAllowedSignupEmailsFromEnv,
  INVITE_ONLY_ACTION_ERROR,
  isEmailWhitelistedSync,
  isEnvWhitelistActive,
  normalizeEmail,
};

/**
 * Authoritative async email whitelist check combining:
 * 1. `ALLOWED_SIGNUP_EMAILS` env var (fast-path match)
 * 2. `public.allowed_emails` Supabase table via `service_role` (when admin is configured)
 *
 * Fail-closed when a whitelist is active: if `ALLOWED_SIGNUP_EMAILS` is configured
 * OR `public.allowed_emails` has rows, any unlisted email returns `false`.
 * Only when neither source has any entries does this allow open signup (`true`).
 */
export async function isEmailWhitelisted(
  email: string | null | undefined
): Promise<boolean> {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    return false;
  }

  const envWhitelistActive = isEnvWhitelistActive();
  if (envWhitelistActive && isEmailWhitelistedSync(normalized)) {
    return true;
  }

  let tableHasEntries = false;

  if (isSupabaseAdminConfigured()) {
    const admin = tryCreateAdminSupabaseClient();
    if (admin) {
      const { data: match, error: matchError } = await admin
        .from("allowed_emails")
        .select("email")
        .eq("email", normalized)
        .maybeSingle();

      if (!matchError && match) {
        return true;
      }

      // Env whitelist is active and email was not in env or DB table -> fail closed.
      if (envWhitelistActive) {
        return false;
      }

      // Env whitelist is empty: check whether the allowed_emails table has any entries.
      const { count, error: countError } = await admin
        .from("allowed_emails")
        .select("email", { count: "exact", head: true });

      if (!countError) {
        tableHasEntries = (count ?? 0) > 0;
      } else {
        const errorCode = (countError as { code?: string }).code;
        const isMissingTable = errorCode === "42P01" || errorCode === "PGRST205";
        if (!isMissingTable) {
          // Unexpected DB error while checking whitelist: fail closed.
          return false;
        }
      }
    }
  }

  if (envWhitelistActive || tableHasEntries) {
    return false;
  }

  return true;
}
