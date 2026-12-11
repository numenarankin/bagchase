import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { executeComposioSessionTool } from "@/lib/composio/session";
import { getEnv, isComposioConfigured } from "@/lib/env";
import { normalizeDomain } from "@/lib/network/data";
import type { EmailVerificationStatus } from "@/lib/network/types";
import { decryptSecret } from "@/lib/security/encryption";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { recordExternalApiUsage } from "@/lib/usage/ledger";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const HUNTER_BASE_URL = "https://api.hunter.io/v2";
const COMPOSIO_V31_BASE_URL = "https://backend.composio.dev/api/v3.1";

export interface HunterResolveResult {
  email: string | null;
  emailVerificationStatus: EmailVerificationStatus;
  hunterConfidence: number | null;
  hunterVerifiedAt: string | null;
  cached: boolean;
  providerUsed: "cache" | "internal_contacts" | "hunter_direct" | "composio_hunter" | "none";
  configured: boolean;
  note?: string;
}

export interface HunterAccountStatus {
  mode: "direct_env" | "direct_byok" | "composio" | "unconfigured";
  keyLast4: string | null;
  creditsRemaining: number | null;
  creditsLimit: number | null;
}

interface HunterCredentials {
  mode: "direct_env" | "direct_byok" | "composio" | "unconfigured";
  hunterApiKey: string | null;
  composioApiKey: string | null;
  keyLast4: string | null;
}

/**
 * Resolves Hunter credentials in priority order:
 * 1. User BYOK key from server-only `integration_secrets`
 * 2. Server `HUNTER_API_KEY` env var
 * 3. Composio fallback (`COMPOSIO_API_KEY` -> Composio `hunter` toolkit)
 */
async function resolveHunterCredentials(userId?: string): Promise<HunterCredentials> {
  const env = getEnv();

  // 1. Optional BYOK key stored encrypted in integration_secrets (service_role only)
  if (userId) {
    const admin = tryCreateAdminSupabaseClient();
    if (admin) {
      const { data: integ } = await admin
        .from("connected_integrations")
        .select("id")
        .eq("user_id", userId)
        .eq("provider", "hunter")
        .maybeSingle();

      if (integ?.id) {
        const { data: secretRow } = await admin
          .from("integration_secrets")
          .select("encrypted_api_key, key_last4")
          .eq("integration_id", integ.id)
          .maybeSingle();

        if (secretRow?.encrypted_api_key) {
          try {
            const decrypted = decryptSecret(secretRow.encrypted_api_key);
            if (decrypted.trim()) {
              return {
                mode: "direct_byok",
                hunterApiKey: decrypted.trim(),
                composioApiKey: env.composioApiKey ?? null,
                keyLast4: secretRow.key_last4 ?? decrypted.slice(-4),
              };
            }
          } catch {
            // Fall through to env key / Composio fallback if encryption key rotated
          }
        }
      }
    }
  }

  // 2. Direct HUNTER_API_KEY env var
  if (env.hunterApiKey) {
    return {
      mode: "direct_env",
      hunterApiKey: env.hunterApiKey,
      composioApiKey: env.composioApiKey ?? null,
      keyLast4: env.hunterApiKey.slice(-4),
    };
  }

  // 3. Composio Hunter toolkit fallback
  if (env.composioApiKey) {
    return {
      mode: "composio",
      hunterApiKey: null,
      composioApiKey: env.composioApiKey,
      keyLast4: null,
    };
  }

  return {
    mode: "unconfigured",
    hunterApiKey: null,
    composioApiKey: null,
    keyLast4: null,
  };
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return {
    firstName: parts[0],
    lastName: parts[parts.length - 1],
  };
}

function mapHunterStatus(raw?: string | null): EmailVerificationStatus {
  const s = (raw ?? "").toLowerCase().trim();
  if (s === "valid" || s === "deliverable") return "valid";
  if (s === "accept_all" || s === "accept-all" || s === "risky") return "accept_all";
  if (s === "invalid" || s === "undeliverable" || s === "disposable") return "invalid";
  return "unverified";
}

/**
 * Checks existing `contacts` and `email_messages` at `companyDomain` first (free!).
 * Returns an exact match if we already know this person's email, or a colleague email
 * pattern hint (not blindly trusted without verification).
 */
async function checkInternalEmailCache(
  supabase: SupabaseClient,
  userId: string,
  fullName: string,
  companyDomain: string
): Promise<{ exactEmail: string | null; exactVerified: boolean; domainSampleEmail: string | null }> {
  const domain = normalizeDomain(companyDomain);
  if (!domain) {
    return { exactEmail: null, exactVerified: false, domainSampleEmail: null };
  }

  const nameLower = fullName.trim().toLowerCase();
  const { firstName, lastName } = splitName(fullName);

  // 1. Check existing contacts at same domain
  const { data: domainContacts } = await supabase
    .from("contacts")
    .select("name, email, email_verification_status")
    .eq("user_id", userId)
    .eq("company_domain", domain)
    .not("email", "is", null)
    .limit(50);

  let domainSampleEmail: string | null = null;
  for (const row of domainContacts ?? []) {
    const email = typeof row.email === "string" ? row.email.trim().toLowerCase() : "";
    if (!email) continue;
    if (!domainSampleEmail) domainSampleEmail = email;
    if (String(row.name ?? "").trim().toLowerCase() === nameLower) {
      return {
        exactEmail: email,
        exactVerified:
          row.email_verification_status === "valid" ||
          row.email_verification_status === "accept_all",
        domainSampleEmail,
      };
    }
  }

  // 2. Check synced Gmail messages at this domain
  const { data: messages } = await supabase
    .from("email_messages")
    .select("sender_name, sender_email, to_emails")
    .eq("user_id", userId)
    .ilike("sender_email", `%@${domain}`)
    .limit(50);

  for (const msg of messages ?? []) {
    const senderEmail = String(msg.sender_email ?? "").trim().toLowerCase();
    const senderName = String(msg.sender_name ?? "").trim().toLowerCase();
    if (!senderEmail) continue;
    if (!domainSampleEmail) domainSampleEmail = senderEmail;

    if (
      senderName === nameLower ||
      (firstName &&
        lastName &&
        senderEmail.includes(firstName.toLowerCase()) &&
        senderEmail.includes(lastName.toLowerCase()))
    ) {
      return {
        exactEmail: senderEmail,
        exactVerified: true, // Real inbound/outbound Gmail correspondent
        domainSampleEmail,
      };
    }
  }

  return { exactEmail: null, exactVerified: false, domainSampleEmail };
}

/**
 * Direct Hunter.io v2 Email Finder
 */
async function callDirectHunterFinder(
  apiKey: string,
  domain: string,
  firstName: string,
  lastName: string,
  userId: string
): Promise<{ email: string | null; score: number | null }> {
  const url = new URL(`${HUNTER_BASE_URL}/email-finder`);
  url.searchParams.set("domain", domain);
  url.searchParams.set("first_name", firstName);
  url.searchParams.set("last_name", lastName);
  url.searchParams.set("api_key", apiKey);

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  await recordExternalApiUsage({
    userId,
    provider: "hunter",
    endpoint: "/v2/email-finder",
    requestUnits: 1,
    estimatedCostUsd: 0.01,
    metadata: { domain, status: res.status },
  });

  if (!res.ok) {
    return { email: null, score: null };
  }

  const json = (await res.json()) as {
    data?: { email?: string | null; score?: number | null };
  };
  return {
    email: json.data?.email ? json.data.email.trim().toLowerCase() : null,
    score: typeof json.data?.score === "number" ? Math.round(json.data.score) : null,
  };
}

/**
 * Direct Hunter.io v2 Email Verifier
 */
async function callDirectHunterVerifier(
  apiKey: string,
  email: string,
  userId: string
): Promise<{ status: EmailVerificationStatus; score: number | null }> {
  const url = new URL(`${HUNTER_BASE_URL}/email-verifier`);
  url.searchParams.set("email", email);
  url.searchParams.set("api_key", apiKey);

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  await recordExternalApiUsage({
    userId,
    provider: "hunter",
    endpoint: "/v2/email-verifier",
    requestUnits: 1,
    estimatedCostUsd: 0.005,
    metadata: { status: res.status },
  });

  if (!res.ok) {
    return { status: "unverified", score: null };
  }

  const json = (await res.json()) as {
    data?: { status?: string; result?: string; score?: number };
  };
  const status = mapHunterStatus(json.data?.status ?? json.data?.result);
  const score =
    typeof json.data?.score === "number" ? Math.round(json.data.score) : null;

  return { status, score };
}

/**
 * Executes a Hunter tool via Composio's v3.1 Tool Router Session API
 * (required for Composio Instant Toolkits as well as connected accounts).
 */
async function executeComposioHunterTool(
  composioApiKey: string,
  preferredSlug: "HUNTER_EMAIL_FINDER" | "HUNTER_EMAIL_VERIFIER",
  args: Record<string, unknown>,
  userId: string
): Promise<{
  payload: Record<string, unknown> | null;
  errorMessage?: string;
  needsConnectionOrInstant?: boolean;
}> {
  const exec = await executeComposioSessionTool({
    composioApiKey,
    userId,
    toolkitSlug: "hunter",
    toolSlug: preferredSlug,
    arguments: args,
    estimatedCostUsd: 0.01,
  });

  if (exec.ok && exec.data) {
    return { payload: exec.data };
  }

  // If the error is NOT a missing connection/Instant toggle, try runtime slug discovery
  if (!exec.needsConnectionOrInstant) {
    try {
      const listRes = await fetch(
        `${COMPOSIO_V31_BASE_URL}/tools?toolkit_slug=hunter&limit=50`,
        {
          headers: { "x-api-key": composioApiKey },
          cache: "no-store",
        }
      );
      if (listRes.ok) {
        const listJson = (await listRes.json()) as {
          items?: Array<{ slug?: string }>;
        };
        const keyword =
          preferredSlug === "HUNTER_EMAIL_FINDER" ? "finder" : "verif";
        const discovered = listJson.items?.find((item) =>
          String(item.slug ?? "").toLowerCase().includes(keyword)
        )?.slug;

        if (discovered && discovered !== preferredSlug) {
          const retry = await executeComposioSessionTool({
            composioApiKey,
            userId,
            toolkitSlug: "hunter",
            toolSlug: discovered,
            arguments: args,
            estimatedCostUsd: 0.01,
          });
          if (retry.ok && retry.data) {
            return { payload: retry.data };
          }
          return {
            payload: null,
            errorMessage: retry.errorMessage,
            needsConnectionOrInstant: retry.needsConnectionOrInstant,
          };
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return {
    payload: null,
    errorMessage: exec.errorMessage,
    needsConnectionOrInstant: exec.needsConnectionOrInstant,
  };
}

function extractComposioData(
  payload: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!payload) return null;
  const level1 = (payload.data ?? payload.response_data ?? payload) as Record<
    string,
    unknown
  >;
  if (level1 && typeof level1 === "object" && "data" in level1) {
    const level2 = level1.data;
    if (level2 && typeof level2 === "object") {
      return level2 as Record<string, unknown>;
    }
  }
  return level1 && typeof level1 === "object" ? level1 : null;
}

/**
 * Full Hunter.io + Composio Fallback Email Finder & Verifier waterfall.
 *
 * 1. 30-day verification cache check on `contacts.hunter_verified_at`
 * 2. Free internal check against user's `contacts` & `email_messages` at `companyDomain`
 * 3. Direct Hunter.io API (BYOK or `HUNTER_API_KEY`) OR Composio Hunter toolkit fallback
 * 4. Persists `email`, `email_verification_status`, `hunter_confidence`, `hunter_verified_at`
 */
export async function findAndVerifyContactEmail(
  supabase: SupabaseClient,
  userId: string,
  input: {
    contactId?: string;
    name: string;
    companyDomain?: string | null;
    existingEmail?: string | null;
    existingStatus?: EmailVerificationStatus;
    existingConfidence?: number | null;
    existingVerifiedAt?: string | null;
    force?: boolean;
  }
): Promise<HunterResolveResult> {
  const now = Date.now();
  const domain = normalizeDomain(input.companyDomain);
  let currentEmail = input.existingEmail?.trim().toLowerCase() || null;

  // 1. Check 30-day cache unless forced
  if (
    !input.force &&
    currentEmail &&
    input.existingVerifiedAt &&
    input.existingStatus &&
    input.existingStatus !== "unverified"
  ) {
    const verifiedMs = Date.parse(input.existingVerifiedAt);
    if (!Number.isNaN(verifiedMs) && now - verifiedMs < THIRTY_DAYS_MS) {
      return {
        email: currentEmail,
        emailVerificationStatus: input.existingStatus,
        hunterConfidence: input.existingConfidence ?? null,
        hunterVerifiedAt: input.existingVerifiedAt,
        cached: true,
        providerUsed: "cache",
        configured: true,
        note: "Returned cached verification (<30 days old).",
      };
    }
  }

  // 2. Free internal contacts / Gmail correspondent check at company_domain
  if (domain && (!currentEmail || input.existingStatus === "unverified")) {
    const internal = await checkInternalEmailCache(
      supabase,
      userId,
      input.name,
      domain
    );
    if (internal.exactEmail) {
      currentEmail = internal.exactEmail;
      if (internal.exactVerified) {
        const verifiedAt = new Date().toISOString();
        if (input.contactId) {
          await persistVerificationOnContact(supabase, userId, input.contactId, {
            email: currentEmail,
            status: "valid",
            confidence: 95,
            verifiedAt,
            addHunterSource: false,
          });
        }
        return {
          email: currentEmail,
          emailVerificationStatus: "valid",
          hunterConfidence: 95,
          hunterVerifiedAt: verifiedAt,
          cached: false,
          providerUsed: "internal_contacts",
          configured: true,
          note: "Matched from your existing Gmail / contacts graph (0 credits used).",
        };
      }
    }
  }

  // 3. Resolve Hunter credentials (Direct BYOK -> HUNTER_API_KEY -> Composio fallback)
  const creds = await resolveHunterCredentials(userId);
  if (creds.mode === "unconfigured") {
    return {
      email: currentEmail,
      emailVerificationStatus: input.existingStatus ?? "unverified",
      hunterConfidence: input.existingConfidence ?? null,
      hunterVerifiedAt: input.existingVerifiedAt ?? null,
      cached: false,
      providerUsed: "none",
      configured: false,
      note: "Configure HUNTER_API_KEY or COMPOSIO_API_KEY to find and verify emails.",
    };
  }

  const { firstName, lastName } = splitName(input.name);
  let foundConfidence: number | null = input.existingConfidence ?? null;
  let verifiedStatus: EmailVerificationStatus = input.existingStatus ?? "unverified";
  let providerUsed: HunterResolveResult["providerUsed"] =
    creds.mode === "composio" ? "composio_hunter" : "hunter_direct";

  let composioErrorNote: string | null = null;

  // 4a. Direct Hunter.io flow
  if (creds.hunterApiKey) {
    if (!currentEmail && domain && firstName && lastName) {
      const found = await callDirectHunterFinder(
        creds.hunterApiKey,
        domain,
        firstName,
        lastName,
        userId
      );
      if (found.email) {
        currentEmail = found.email;
        foundConfidence = found.score;
      }
    }

    if (currentEmail) {
      const verified = await callDirectHunterVerifier(
        creds.hunterApiKey,
        currentEmail,
        userId
      );
      verifiedStatus = verified.status;
      if (verified.score !== null) {
        foundConfidence = verified.score;
      }
    }
  } else if (creds.composioApiKey) {
    // 4b. Composio Hunter toolkit via v3.1 Tool Router Session (supports Instant Toolkits)
    providerUsed = "composio_hunter";
    if (!currentEmail && domain && firstName && lastName) {
      const rawFinder = await executeComposioHunterTool(
        creds.composioApiKey,
        "HUNTER_EMAIL_FINDER",
        {
          domain,
          first_name: firstName,
          last_name: lastName,
        },
        userId
      );
      if (rawFinder.errorMessage) {
        composioErrorNote = rawFinder.errorMessage;
      }
      const data = extractComposioData(rawFinder.payload);
      if (data && typeof data.email === "string" && data.email.includes("@")) {
        currentEmail = data.email.trim().toLowerCase();
        if (typeof data.score === "number") {
          foundConfidence = Math.round(data.score);
        }
      }
    }

    if (currentEmail) {
      const rawVerify = await executeComposioHunterTool(
        creds.composioApiKey,
        "HUNTER_EMAIL_VERIFIER",
        { email: currentEmail },
        userId
      );
      if (rawVerify.errorMessage) {
        composioErrorNote = rawVerify.errorMessage;
      }
      const data = extractComposioData(rawVerify.payload);
      if (data) {
        verifiedStatus = mapHunterStatus(
          String(data.status ?? data.result ?? "")
        );
        if (typeof data.score === "number") {
          foundConfidence = Math.round(data.score);
        }
      }
    }
  }

  const verifiedAt = currentEmail ? new Date().toISOString() : null;

  if (input.contactId && currentEmail) {
    await persistVerificationOnContact(supabase, userId, input.contactId, {
      email: currentEmail,
      status: verifiedStatus,
      confidence: foundConfidence,
      verifiedAt,
      addHunterSource: true,
    });
  }

  return {
    email: currentEmail,
    emailVerificationStatus: verifiedStatus,
    hunterConfidence: foundConfidence,
    hunterVerifiedAt: verifiedAt,
    cached: false,
    providerUsed,
    configured: true,
    note: currentEmail
      ? verifiedStatus === "invalid"
        ? "Email marked invalid by Hunter — outbound sending is blocked."
        : composioErrorNote
          ? composioErrorNote
          : `Verified via ${providerUsed === "composio_hunter" ? "Hunter (Composio)" : "Hunter.io"}.`
      : composioErrorNote ??
        "No matching work email found for this contact and domain.",
  };
}

async function persistVerificationOnContact(
  supabase: SupabaseClient,
  userId: string,
  contactId: string,
  update: {
    email: string;
    status: EmailVerificationStatus;
    confidence: number | null;
    verifiedAt: string | null;
    addHunterSource: boolean;
  }
) {
  const { data: existing } = await supabase
    .from("contacts")
    .select("sources")
    .eq("id", contactId)
    .eq("user_id", userId)
    .maybeSingle();

  const existingSources = Array.isArray(existing?.sources)
    ? (existing.sources as string[])
    : [];
  const mergedSources = update.addHunterSource
    ? Array.from(new Set([...existingSources, "hunter"]))
    : existingSources;

  await supabase
    .from("contacts")
    .update({
      email: update.email,
      company_domain: normalizeDomain(update.email) ?? undefined,
      email_verification_status: update.status,
      hunter_confidence: update.confidence,
      hunter_verified_at: update.verifiedAt,
      sources: mergedSources,
    })
    .eq("id", contactId)
    .eq("user_id", userId);
}

/**
 * Fetches sanitized Hunter.io status + monthly search/verification quota (never exposes raw keys).
 */
export async function getHunterAccountStatus(
  userId?: string
): Promise<HunterAccountStatus> {
  const creds = await resolveHunterCredentials(userId);

  if (creds.mode === "unconfigured") {
    return {
      mode: "unconfigured",
      keyLast4: null,
      creditsRemaining: null,
      creditsLimit: null,
    };
  }

  if (creds.mode === "composio") {
    return {
      mode: isComposioConfigured() ? "composio" : "unconfigured",
      keyLast4: null,
      creditsRemaining: null,
      creditsLimit: null,
    };
  }

  // Direct Hunter key — query /v2/account with short timeout
  let creditsRemaining: number | null = null;
  let creditsLimit: number | null = null;

  if (creds.hunterApiKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(
        `${HUNTER_BASE_URL}/account?api_key=${encodeURIComponent(creds.hunterApiKey)}`,
        { signal: controller.signal, cache: "no-store" }
      );
      clearTimeout(timer);

      if (res.ok) {
        const json = (await res.json()) as {
          data?: {
            requests?: {
              verifications?: { available?: number; used?: number };
              searches?: { available?: number; used?: number };
            };
          };
        };
        const searches = json.data?.requests?.searches;
        const verifications = json.data?.requests?.verifications;
        const avail =
          (searches?.available ?? 0) + (verifications?.available ?? 0);
        const used = (searches?.used ?? 0) + (verifications?.used ?? 0);
        if (avail > 0) {
          creditsLimit = avail;
          creditsRemaining = Math.max(0, avail - used);
        }
      }
    } catch {
      // Non-fatal: quota lookup is informational
    }
  }

  return {
    mode: creds.mode,
    keyLast4: creds.keyLast4,
    creditsRemaining,
    creditsLimit,
  };
}
