import { getEnv } from "@/lib/env";

export const INVITE_ONLY_ACTION_ERROR =
  "This app is invite-only. Your email is not on the access list.";

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

export function getAllowedSignupEmailsFromEnv(): string[] {
  return getEnv().allowedSignupEmails;
}

export function isEnvWhitelistActive(): boolean {
  return getAllowedSignupEmailsFromEnv().length > 0;
}

/**
 * Synchronous email whitelist check against the `ALLOWED_SIGNUP_EMAILS` env var
 * (comma-separated, case-insensitive, whitespace-trimmed).
 *
 * Returns `true` when `email` matches an entry in `ALLOWED_SIGNUP_EMAILS`,
 * and `false` otherwise (including when the env var is unset or `email` is blank).
 */
export function isEmailWhitelistedSync(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;

  const allowed = getAllowedSignupEmailsFromEnv();
  if (allowed.length === 0) return false;

  return allowed.includes(normalized);
}
