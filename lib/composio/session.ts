import "server-only";

import { recordExternalApiUsage } from "@/lib/usage/ledger";

const COMPOSIO_V31_BASE = "https://backend.composio.dev/api/v3.1";

interface CachedSession {
  sessionId: string;
  expiresAtMs: number;
}

const sessionCache = new Map<string, CachedSession>();
const SESSION_TTL_MS = 10 * 60 * 1000;

export interface ComposioSessionExecResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown> | null;
  errorMessage?: string;
  needsConnectionOrInstant?: boolean;
}

async function getOrCreateToolRouterSession(
  composioApiKey: string,
  userId: string,
  toolkitSlug: string
): Promise<{ sessionId: string | null; errorMessage?: string }> {
  const cacheKey = `${userId}:${toolkitSlug.toLowerCase()}`;
  const cached = sessionCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    return { sessionId: cached.sessionId };
  }

  const res = await fetch(`${COMPOSIO_V31_BASE}/tool_router/session`, {
    method: "POST",
    headers: {
      "x-api-key": composioApiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      toolkits: { enable: [toolkitSlug.toLowerCase()] },
    }),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return {
      sessionId: null,
      errorMessage: `Composio session creation failed (HTTP ${res.status}): ${text.slice(0, 200)}`,
    };
  }

  const payload = (await res.json()) as { session_id?: string };
  if (!payload.session_id) {
    return {
      sessionId: null,
      errorMessage: "Composio session creation returned no session_id.",
    };
  }

  sessionCache.set(cacheKey, {
    sessionId: payload.session_id,
    expiresAtMs: Date.now() + SESSION_TTL_MS,
  });

  return { sessionId: payload.session_id };
}

/**
 * Executes a Composio tool through the current **v3.1 Tool Router Session API**
 * (`POST /api/v3.1/tool_router/session` -> `POST /api/v3.1/tool_router/session/{id}/execute`).
 *
 * This is required for Composio Instant Toolkits (Hunter, Firecrawl, Job Search) as well
 * as user/shared connected accounts — Composio automatically resolves:
 * 1) user connection -> 2) shared project connection -> 3) Instant account.
 */
export async function executeComposioSessionTool(params: {
  composioApiKey: string;
  userId: string;
  toolkitSlug: string;
  toolSlug: string;
  arguments: Record<string, unknown>;
  estimatedCostUsd?: number;
  timeoutMs?: number;
}): Promise<ComposioSessionExecResult> {
  const {
    composioApiKey,
    userId,
    toolkitSlug,
    toolSlug,
    arguments: args,
    estimatedCostUsd = 0.01,
    timeoutMs = 15_000,
  } = params;

  try {
    const session = await getOrCreateToolRouterSession(
      composioApiKey,
      userId,
      toolkitSlug
    );
    if (!session.sessionId) {
      return {
        ok: false,
        status: 502,
        data: null,
        errorMessage: session.errorMessage ?? "Could not start Composio session.",
      };
    }

    const res = await fetch(
      `${COMPOSIO_V31_BASE}/tool_router/session/${encodeURIComponent(session.sessionId)}/execute`,
      {
        method: "POST",
        headers: {
          "x-api-key": composioApiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          tool_slug: toolSlug,
          arguments: args,
        }),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      }
    );

    void recordExternalApiUsage({
      userId,
      provider: "composio",
      endpoint: `/v3.1/tool_router/session/execute/${toolSlug}`,
      requestUnits: 1,
      estimatedCostUsd: res.ok ? estimatedCostUsd : 0,
      metadata: { toolkit: toolkitSlug, status: res.status },
    });

    const rawText = await res.text().catch(() => "");
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      // Clear cached session if it expired or errored out
      if (res.status === 404 || res.status === 410) {
        sessionCache.delete(`${userId}:${toolkitSlug.toLowerCase()}`);
      }
      const errObj =
        parsed && typeof parsed.error === "object" && parsed.error
          ? (parsed.error as Record<string, unknown>)
          : null;
      const slug = typeof errObj?.slug === "string" ? errObj.slug : "";
      const msg =
        (typeof errObj?.message === "string" ? errObj.message : null) ??
        (typeof parsed?.message === "string" ? parsed.message : null) ??
        `Composio tool ${toolSlug} returned HTTP ${res.status}.`;
      const needsConnectionOrInstant =
        slug.includes("NoActiveConnection") ||
        slug.includes("ConnectedAccountNotFound") ||
        slug.includes("ManagedCredential_NotEnabled") ||
        /no active connection|instant accounts are not enabled/i.test(msg);

      return {
        ok: false,
        status: res.status,
        data: parsed,
        errorMessage: needsConnectionOrInstant
          ? `Composio ${toolkitSlug} needs Instant Toolkits enabled in Composio Project Settings (General) or an active ${toolkitSlug} connection.`
          : msg,
        needsConnectionOrInstant,
      };
    }

    if (parsed && parsed.successful === false) {
      const errMsg =
        typeof parsed.error === "string"
          ? parsed.error
          : `Composio tool ${toolSlug} reported failure.`;
      return {
        ok: false,
        status: res.status,
        data: parsed,
        errorMessage: errMsg,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed,
    };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      data: null,
      errorMessage:
        err instanceof Error ? err.message : "Composio session execution failed.",
    };
  }
}
