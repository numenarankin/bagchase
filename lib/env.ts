/**
 * Typed, lazy environment variable accessors for BagChase.
 *
 * IMPORTANT: Never read or throw on missing env vars at module import time!
 * Every accessor evaluates `process.env` lazily at call time so `next build`
 * and local dev run cleanly before `.env.local` keys are populated.
 */

export class EnvNotConfiguredError extends Error {
  public readonly missingVars: string[];
  public readonly statusCode = 503;

  constructor(missingVars: string[], context?: string) {
    const label = context ? `${context}: ` : "";
    super(`${label}Missing required environment variable(s): ${missingVars.join(", ")}`);
    this.name = "EnvNotConfiguredError";
    this.missingVars = missingVars;
  }
}

export const CANONICAL_ENV_KEYS = [
  "NEXT_PUBLIC_APP_URL",
  "ALLOWED_SIGNUP_EMAILS",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "OPENROUTER_API_KEY",
  "EXA_API_KEY",
  "FIRECRAWL_API_KEY",
  "HUNTER_API_KEY",
  "COMPOSIO_API_KEY",
  "COMPOSIO_GMAIL_AUTH_CONFIG_ID",
  "LINKEDIN_JOBS_PROVIDER",
  "JSEARCH_API_KEY",
  "JSEARCH_API_HOST",
  "JSEARCH_COST_PER_REQUEST_USD",
  "JSEARCH_WEEKLY_SPEND_LIMIT_USD",
  "TOKEN_ENCRYPTION_KEY",
  "CRON_SECRET",
] as const;

export type CanonicalEnvKey = (typeof CANONICAL_ENV_KEYS)[number];

const ENV_KEY_FALLBACKS: Partial<Record<CanonicalEnvKey, readonly string[]>> = {
  NEXT_PUBLIC_SUPABASE_ANON_KEY: ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
  SUPABASE_SERVICE_ROLE_KEY: ["SUPABASE_SECRET_KEY"],
};

function readRawEnv(name: string): string | undefined {
  const raw = process.env[name];
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readEnv(key: CanonicalEnvKey): string | undefined {
  const primary = readRawEnv(key);
  if (primary) return primary;
  const fallbacks = ENV_KEY_FALLBACKS[key];
  if (fallbacks) {
    for (const alias of fallbacks) {
      const value = readRawEnv(alias);
      if (value) return value;
    }
  }
  return undefined;
}

function readNumberEnv(key: CanonicalEnvKey, fallback: number): number {
  const raw = readEnv(key);
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function readCommaSeparatedEmailsEnv(key: CanonicalEnvKey): string[] {
  const raw = readEnv(key);
  if (!raw) return [];
  const unique = new Set<string>();
  for (const part of raw.split(",")) {
    const normalized = part.trim().toLowerCase();
    if (normalized.length > 0) {
      unique.add(normalized);
    }
  }
  return Array.from(unique);
}

export function getEnv() {
  return {
    appUrl: readEnv("NEXT_PUBLIC_APP_URL") ?? "https://bagchase.vercel.app",
    allowedSignupEmails: readCommaSeparatedEmailsEnv("ALLOWED_SIGNUP_EMAILS"),

    supabaseUrl: readEnv("NEXT_PUBLIC_SUPABASE_URL"),
    supabaseAnonKey: readEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    supabaseServiceRoleKey: readEnv("SUPABASE_SERVICE_ROLE_KEY"),

    openrouterApiKey: readEnv("OPENROUTER_API_KEY"),
    openrouterModelFast: "z-ai/glm-5.3",
    openrouterModelBalanced: "google/gemini-4-hydrogen",
    openrouterModelDeep: "google/gemini-4-neon",
    openrouterEmbeddingModel: "openai/text-embedding-3-small",

    exaApiKey: readEnv("EXA_API_KEY"),
    firecrawlApiKey: readEnv("FIRECRAWL_API_KEY"),
    hunterApiKey: readEnv("HUNTER_API_KEY"),

    composioApiKey: readEnv("COMPOSIO_API_KEY"),
    composioGmailAuthConfigId: readEnv("COMPOSIO_GMAIL_AUTH_CONFIG_ID"),

    linkedinJobsProvider: readEnv("LINKEDIN_JOBS_PROVIDER") ?? "jsearch",
    jsearchApiKey: readEnv("JSEARCH_API_KEY"),
    jsearchApiHost: readEnv("JSEARCH_API_HOST") ?? "jsearch.p.rapidapi.com",
    jsearchCostPerRequestUsd: readNumberEnv("JSEARCH_COST_PER_REQUEST_USD", 0.005),
    jsearchWeeklySpendLimitUsd: readNumberEnv("JSEARCH_WEEKLY_SPEND_LIMIT_USD", 50),

    tokenEncryptionKey: readEnv("TOKEN_ENCRYPTION_KEY"),
    cronSecret: readEnv("CRON_SECRET"),
  };
}

export function requireEnvKeys(
  keys: CanonicalEnvKey[],
  context?: string
): Record<string, string> {
  const missing: string[] = [];
  const result: Record<string, string> = {};

  for (const key of keys) {
    const val = readEnv(key);
    if (!val) {
      missing.push(key);
    } else {
      result[key] = val;
    }
  }

  if (missing.length > 0) {
    throw new EnvNotConfiguredError(missing, context);
  }
  return result;
}

export function isSupabaseConfigured(): boolean {
  const { supabaseUrl, supabaseAnonKey } = getEnv();
  return Boolean(supabaseUrl && supabaseAnonKey);
}

export function isSupabaseAdminConfigured(): boolean {
  const { supabaseUrl, supabaseServiceRoleKey } = getEnv();
  return Boolean(supabaseUrl && supabaseServiceRoleKey);
}

export function isOpenRouterConfigured(): boolean {
  return Boolean(getEnv().openrouterApiKey);
}

export function isExaConfigured(): boolean {
  return Boolean(getEnv().exaApiKey);
}

export function getFirecrawlApiKey(): string | undefined {
  return getEnv().firecrawlApiKey;
}

export function isFirecrawlConfigured(): boolean {
  return Boolean(getEnv().firecrawlApiKey);
}

export function isHunterConfigured(): boolean {
  return Boolean(getEnv().hunterApiKey);
}

export function isComposioConfigured(): boolean {
  return Boolean(getEnv().composioApiKey);
}

export function isJSearchConfigured(): boolean {
  return Boolean(getEnv().jsearchApiKey);
}

export function isEncryptionConfigured(): boolean {
  return Boolean(getEnv().tokenEncryptionKey);
}

export function isCronConfigured(): boolean {
  return Boolean(getEnv().cronSecret);
}

export interface EnvServiceStatus {
  supabase: boolean;
  supabaseAdmin: boolean;
  openrouter: boolean;
  exa: boolean;
  firecrawl: boolean;
  hunter: boolean;
  composio: boolean;
  jsearch: boolean;
  encryption: boolean;
  cron: boolean;
  appUrl: string;
}

export function getEnvStatus(): EnvServiceStatus {
  const env = getEnv();
  return {
    supabase: Boolean(env.supabaseUrl && env.supabaseAnonKey),
    supabaseAdmin: Boolean(env.supabaseUrl && env.supabaseServiceRoleKey),
    openrouter: Boolean(env.openrouterApiKey),
    exa: Boolean(env.exaApiKey),
    firecrawl: Boolean(env.firecrawlApiKey),
    hunter: Boolean(env.hunterApiKey),
    composio: Boolean(env.composioApiKey),
    jsearch: Boolean(env.jsearchApiKey),
    encryption: Boolean(env.tokenEncryptionKey),
    cron: Boolean(env.cronSecret),
    appUrl: env.appUrl,
  };
}
