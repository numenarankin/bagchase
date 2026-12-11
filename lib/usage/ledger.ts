import "server-only";

import { getEnv } from "@/lib/env";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

export type ExternalApiProvider =
  | "jsearch"
  | "exa"
  | "hunter"
  | "openrouter"
  | "composio";

export interface RecordExternalApiUsageInput {
  userId?: string | null;
  provider: ExternalApiProvider;
  endpoint: string;
  requestUnits?: number;
  estimatedCostUsd: number;
  metadata?: Record<string, unknown>;
}

export interface RollingSpendSnapshot {
  provider: ExternalApiProvider;
  days: number;
  totalCostUsd: number;
  totalRequests: number;
  windowStart: string;
  ledgerAvailable: boolean;
}

export interface SpendCircuitCheckResult {
  allowed: boolean;
  provider: "jsearch";
  currentSpendUsd: number;
  projectedSpendUsd: number;
  limitUsd: number;
  remainingUsd: number;
  requestUnits: number;
  costPerRequestUsd: number;
  ledgerAvailable: boolean;
  reason?: string;
}

/**
 * Records a billable external API call in `external_api_usage`.
 * Non-fatal when Supabase admin credentials are not configured yet.
 */
export async function recordExternalApiUsage(
  input: RecordExternalApiUsageInput
): Promise<boolean> {
  const admin = tryCreateAdminSupabaseClient();
  if (!admin) return false;

  const units = Math.max(0, Math.floor(input.requestUnits ?? 1));
  const cost = Math.max(0, Number(input.estimatedCostUsd) || 0);

  const { error } = await admin.from("external_api_usage").insert({
    user_id: input.userId ?? null,
    provider: input.provider,
    endpoint: input.endpoint,
    request_units: units,
    estimated_cost_usd: Number(cost.toFixed(5)),
    metadata: input.metadata ?? {},
  });

  return !error;
}

/**
 * Reads rolling spend (default 7 days) for an external API provider from `external_api_usage`.
 * Uses the `get_rolling_api_spend` SQL RPC with a direct table query fallback.
 */
export async function getWeeklyApiSpend(
  provider: ExternalApiProvider,
  days = 7
): Promise<RollingSpendSnapshot> {
  const safeDays = Math.max(1, Math.floor(days));
  const fallbackWindowStart = new Date(
    Date.now() - safeDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return {
      provider,
      days: safeDays,
      totalCostUsd: 0,
      totalRequests: 0,
      windowStart: fallbackWindowStart,
      ledgerAvailable: false,
    };
  }

  const rpcRes = await admin.rpc("get_rolling_api_spend", {
    p_provider: provider,
    p_days: safeDays,
  });

  if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
    const row = rpcRes.data[0] as {
      total_cost_usd?: string | number;
      total_requests?: string | number;
      window_start?: string;
    };
    return {
      provider,
      days: safeDays,
      totalCostUsd: Number(row.total_cost_usd ?? 0),
      totalRequests: Number(row.total_requests ?? 0),
      windowStart: row.window_start ?? fallbackWindowStart,
      ledgerAvailable: true,
    };
  }

  // Paginated fallback aggregation if RPC is unavailable so we never truncate at 1,000 rows
  const PAGE_SIZE = 1000;
  let totalCostUsd = 0;
  let totalRequests = 0;
  let offset = 0;

  while (true) {
    const { data, error } = await admin
      .from("external_api_usage")
      .select("estimated_cost_usd, request_units")
      .eq("provider", provider)
      .gte("created_at", fallbackWindowStart)
      .order("created_at", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error || !Array.isArray(data)) {
      return {
        provider,
        days: safeDays,
        totalCostUsd: 0,
        totalRequests: 0,
        windowStart: fallbackWindowStart,
        ledgerAvailable: false,
      };
    }

    for (const row of data) {
      totalCostUsd += Number(row.estimated_cost_usd ?? 0);
      totalRequests += Number(row.request_units ?? 0);
    }

    if (data.length < PAGE_SIZE) {
      break;
    }
    offset += PAGE_SIZE;
  }

  return {
    provider,
    days: safeDays,
    totalCostUsd: Number(totalCostUsd.toFixed(5)),
    totalRequests,
    windowStart: fallbackWindowStart,
    ledgerAvailable: true,
  };
}

/**
 * Checks whether dispatching `requestUnits` JSearch calls stays within the
 * hard rolling 7-day circuit breaker (`JSEARCH_WEEKLY_SPEND_LIMIT_USD`, default $50).
 * Fails CLOSED whenever the spend ledger is unavailable.
 */
export async function checkJSearchSpendLimit(
  requestUnits = 1
): Promise<SpendCircuitCheckResult> {
  const env = getEnv();
  const units = Math.max(1, Math.floor(requestUnits));
  const costPerRequestUsd = env.jsearchCostPerRequestUsd;
  const limitUsd = env.jsearchWeeklySpendLimitUsd;

  const spend = await getWeeklyApiSpend("jsearch", 7);
  const additionalCostUsd = units * costPerRequestUsd;
  const projectedSpendUsd = Number(
    (spend.totalCostUsd + additionalCostUsd).toFixed(5)
  );

  if (!spend.ledgerAvailable) {
    return {
      allowed: false,
      provider: "jsearch",
      currentSpendUsd: spend.totalCostUsd,
      projectedSpendUsd,
      limitUsd,
      remainingUsd: 0,
      requestUnits: units,
      costPerRequestUsd,
      ledgerAvailable: false,
      reason:
        "Spend ledger unavailable — JSearch calls blocked to protect weekly cap.",
    };
  }

  const remainingUsd = Number(
    Math.max(0, limitUsd - spend.totalCostUsd).toFixed(5)
  );

  if (projectedSpendUsd > limitUsd) {
    return {
      allowed: false,
      provider: "jsearch",
      currentSpendUsd: spend.totalCostUsd,
      projectedSpendUsd,
      limitUsd,
      remainingUsd,
      requestUnits: units,
      costPerRequestUsd,
      ledgerAvailable: spend.ledgerAvailable,
      reason: `JSearch weekly spend circuit breaker triggered: $${spend.totalCostUsd.toFixed(2)} spent + $${additionalCostUsd.toFixed(3)} exceeds $${limitUsd.toFixed(2)}/wk cap.`,
    };
  }

  return {
    allowed: true,
    provider: "jsearch",
    currentSpendUsd: spend.totalCostUsd,
    projectedSpendUsd,
    limitUsd,
    remainingUsd,
    requestUnits: units,
    costPerRequestUsd,
    ledgerAvailable: spend.ledgerAvailable,
  };
}

export interface CheckAndRecordJSearchSpendOptions {
  userId?: string | null;
  endpoint?: string;
  requestUnits?: number;
  metadata?: Record<string, unknown>;
}

/**
 * Hard weekly spend circuit breaker for JSearch (RapidAPI).
 * Verifies rolling 7-day spend against `JSEARCH_WEEKLY_SPEND_LIMIT_USD`
 * (default $50 at $0.005/request) and records usage immediately if allowed.
 * Fails closed if the ledger cannot be queried or written.
 */
export async function checkAndRecordJSearchSpend(
  options: CheckAndRecordJSearchSpendOptions = {}
): Promise<SpendCircuitCheckResult> {
  const units = Math.max(1, Math.floor(options.requestUnits ?? 1));
  const check = await checkJSearchSpendLimit(units);

  if (!check.allowed) {
    return check;
  }

  const recorded = await recordExternalApiUsage({
    userId: options.userId ?? null,
    provider: "jsearch",
    endpoint: options.endpoint ?? "/search",
    requestUnits: units,
    estimatedCostUsd: units * check.costPerRequestUsd,
    metadata: options.metadata,
  });

  if (!recorded) {
    return {
      ...check,
      allowed: false,
      reason: "Failed to record spend in ledger.",
    };
  }

  return check;
}
