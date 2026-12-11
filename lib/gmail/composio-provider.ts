import "server-only";

import { getEnv } from "@/lib/env";
import { decodeBase64Url } from "@/lib/gmail/mime";
import {
  GmailAuthExpiredError,
  GmailNotConfiguredError,
  GmailProviderError,
  type DraftMessageInput,
  type DraftMessageResult,
  type GetAttachmentInput,
  type GetAttachmentResult,
  type GmailAccountContext,
  type GmailProfileResult,
  type GmailProvider,
  type InitiateConnectionInput,
  type InitiateConnectionResult,
  type ModifyThreadLabelsInput,
  type ProviderConnectionStatus,
  type RawGmailMessage,
  type SendMessageInput,
  type SendMessageResult,
  type SyncMessagesInput,
  type SyncMessagesResult,
} from "@/lib/gmail/provider";

const COMPOSIO_BASE_V3 = "https://backend.composio.dev/api/v3";
const COMPOSIO_BASE_V31 = "https://backend.composio.dev/api/v3.1";
const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1";

interface ComposioProxyParameter {
  name: string;
  value: string;
  type: "header" | "query";
}

interface ComposioConnectedAccountRecord {
  id: string;
  status?: string;
  toolkit?: { slug?: string };
  state?: Record<string, unknown>;
  data?: Record<string, unknown>;
  user_id?: string;
}

interface ComposioAuthConfigRecord {
  id: string;
  toolkit?: { slug?: string } | string;
  status?: string;
}

/**
 * Builds the canonical Gmail OAuth/Composio callback URL strictly from `NEXT_PUBLIC_APP_URL`
 * (`getEnv().appUrl`) — NEVER hardcodes localhost.
 */
export function buildGmailCallbackUrl(stateToken: string): string {
  const baseUrl = getEnv().appUrl.replace(/\/$/, "");
  return `${baseUrl}/api/integrations/gmail/callback?state=${encodeURIComponent(stateToken)}`;
}

/**
 * Composio Platform Gmail Provider using Managed Authentication:
 * - Connect Link (`POST /api/v3/connected_accounts/link` or auth config auto-lookup)
 * - Authenticated Gmail REST v1 Proxy Execute (`POST /api/v3.1/tools/execute/proxy`)
 *
 * Keeps tokens entirely isolated inside Composio (zero Google Cloud Console setup,
 * no 7-day Testing-mode expiry) while giving BagChase full RFC 2822 MIME control.
 */
export class ComposioGmailProvider implements GmailProvider {
  public readonly name = "composio";

  private requireApiKey(): string {
    const apiKey = getEnv().composioApiKey;
    if (!apiKey) {
      throw new GmailNotConfiguredError(
        ["COMPOSIO_API_KEY"],
        "Composio Gmail integration is not configured yet. Add COMPOSIO_API_KEY in .env.local."
      );
    }
    return apiKey;
  }

  private async composioFetch<T>(
    url: string,
    init: RequestInit = {}
  ): Promise<{ status: number; data: T }> {
    const apiKey = this.requireApiKey();
    const res = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        ...(init.headers ?? {}),
      },
      cache: "no-store",
    });

    const text = await res.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }

    if (!res.ok) {
      const parsedObj = parsed as {
        message?: unknown;
        detail?: unknown;
        error?: { message?: unknown; slug?: unknown } | string;
        raw?: unknown;
      };
      const errMsg =
        typeof parsedObj?.message === "string" && parsedObj.message.trim()
          ? parsedObj.message.trim()
          : typeof parsedObj?.error === "object" &&
              parsedObj.error !== null &&
              typeof parsedObj.error.message === "string" &&
              parsedObj.error.message.trim()
            ? parsedObj.error.message.trim()
            : typeof parsedObj?.error === "string" && parsedObj.error.trim()
              ? parsedObj.error.trim()
              : typeof parsedObj?.detail === "string" && parsedObj.detail.trim()
                ? parsedObj.detail.trim()
                : typeof parsedObj?.raw === "string" && parsedObj.raw.trim()
                  ? parsedObj.raw.trim().slice(0, 240)
                  : `Composio request failed (HTTP ${res.status})`;

      if (res.status === 401) {
        if (/connected.?account|token|expired|revoked|invalid_grant|noactiveconnection/i.test(errMsg)) {
          throw new GmailAuthExpiredError(errMsg);
        }
        throw new GmailProviderError(
          `Composio authentication failed (check COMPOSIO_API_KEY): ${errMsg}`,
          401,
          "composio_unauthorized"
        );
      }

      throw new GmailProviderError(errMsg, res.status, "composio_api_error");
    }

    return { status: res.status, data: parsed as T };
  }

  private async resolveGmailAuthConfigId(): Promise<string> {
    const configured = getEnv().composioGmailAuthConfigId;
    if (configured) return configured;

    // Look up existing Gmail auth config in the Composio project
    const { data } = await this.composioFetch<{
      items?: ComposioAuthConfigRecord[];
    }>(`${COMPOSIO_BASE_V3}/auth_configs?toolkit_slug=gmail`);

    const active = data.items?.find(
      (item) => !item.status || item.status.toUpperCase() === "ENABLED"
    );
    if (active?.id) {
      return active.id;
    }

    // Create a Composio-managed Gmail auth config on demand
    const created = await this.composioFetch<{
      auth_config?: { id?: string };
      id?: string;
    }>(`${COMPOSIO_BASE_V3}/auth_configs`, {
      method: "POST",
      body: JSON.stringify({
        toolkit: { slug: "gmail" },
        auth_config: {
          type: "use_composio_managed_auth",
          name: "BagChase Gmail",
        },
      }),
    });

    const resolvedId = created.data.auth_config?.id || created.data.id;
    if (!resolvedId) {
      throw new GmailNotConfiguredError(
        ["COMPOSIO_GMAIL_AUTH_CONFIG_ID"],
        "Could not auto-resolve a Gmail Auth Config in Composio. Set COMPOSIO_GMAIL_AUTH_CONFIG_ID in .env.local."
      );
    }
    return resolvedId;
  }

  /**
   * Executes an authenticated Gmail REST API request via Composio Proxy Execute.
   */
  private async gmailProxy<T>(
    account: GmailAccountContext,
    options: {
      method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
      path: string; // e.g. /users/me/profile
      query?: Record<string, string | number | undefined>;
      body?: Record<string, unknown>;
    }
  ): Promise<T> {
    const endpoint = `${GMAIL_API_BASE}${options.path}`;
    const parameters: ComposioProxyParameter[] = [];
    if (options.query) {
      for (const [name, value] of Object.entries(options.query)) {
        if (value !== undefined && value !== "") {
          parameters.push({ name, value: String(value), type: "query" });
        }
      }
    }

    const payload: Record<string, unknown> = {
      connected_account_id: account.connectedAccountId,
      user_id: account.userId,
      endpoint,
      method: options.method,
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(options.body ? { body: options.body } : {}),
    };

    let responseData: {
      status?: number;
      data?: T;
      successful?: boolean;
      error?: unknown;
    };

    try {
      const res = await this.composioFetch<typeof responseData>(
        `${COMPOSIO_BASE_V31}/tools/execute/proxy`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      responseData = res.data;
    } catch (err) {
      // Fallback to /api/v3/tools/execute/proxy if v3.1 path returns 404
      if (err instanceof GmailProviderError && err.statusCode === 404) {
        const res = await this.composioFetch<typeof responseData>(
          `${COMPOSIO_BASE_V3}/tools/execute/proxy`,
          {
            method: "POST",
            body: JSON.stringify(payload),
          }
        );
        responseData = res.data;
      } else {
        throw err;
      }
    }

    const innerStatus =
      typeof responseData?.status === "number" ? responseData.status : 200;

    if (innerStatus === 401 || innerStatus === 403) {
      const errText =
        typeof responseData?.error === "string"
          ? responseData.error
          : JSON.stringify(responseData?.data ?? responseData?.error ?? "");
      if (
        innerStatus === 401 ||
        /invalid_grant|expired|revoked|insufficient|unauthorized/i.test(errText)
      ) {
        throw new GmailAuthExpiredError(
          `Gmail returned ${innerStatus}: ${errText || "Reauthentication required."}`
        );
      }
      throw new GmailProviderError(
        `Gmail API error (${innerStatus}): ${errText}`,
        innerStatus,
        "gmail_forbidden"
      );
    }

    if (innerStatus >= 400) {
      const errDetail =
        typeof (responseData?.data as { error?: { message?: string } })?.error
          ?.message === "string"
          ? (responseData.data as { error: { message: string } }).error.message
          : typeof responseData?.error === "string"
            ? responseData.error
            : `Gmail API request failed (${innerStatus})`;
      throw new GmailProviderError(errDetail, innerStatus, "gmail_api_error");
    }

    // Composio proxy wraps provider response inside `.data`
    if (responseData && typeof responseData === "object" && "data" in responseData) {
      return responseData.data as T;
    }
    return responseData as unknown as T;
  }

  public async initiateConnection(
    input: InitiateConnectionInput
  ): Promise<InitiateConnectionResult> {
    const authConfigId = await this.resolveGmailAuthConfigId();

    const { data } = await this.composioFetch<{
      redirect_url?: string;
      redirectUrl?: string;
      connected_account_id?: string;
      connectedAccountId?: string;
      expires_at?: string;
    }>(`${COMPOSIO_BASE_V3}/connected_accounts/link`, {
      method: "POST",
      body: JSON.stringify({
        auth_config_id: authConfigId,
        user_id: input.userId,
        callback_url: input.callbackUrl,
      }),
    });

    const redirectUrl = (data.redirect_url || data.redirectUrl || "").trim();
    if (!redirectUrl || !/^https?:\/\//i.test(redirectUrl)) {
      throw new GmailProviderError(
        "Composio did not return a valid Connect Link redirect URL.",
        502,
        "composio_missing_redirect"
      );
    }

    return {
      redirectUrl,
      connectedAccountId:
        data.connected_account_id || data.connectedAccountId || null,
      expiresAt: data.expires_at ?? null,
    };
  }

  public async getConnectionStatus(
    userId: string,
    connectedAccountId?: string | null
  ): Promise<ProviderConnectionStatus> {
    try {
      // ALWAYS resolve via user-scoped & toolkit-scoped listing so an arbitrary
      // connectedAccountId can never be bound across users or non-Gmail toolkits.
      const qs = new URLSearchParams({
        user_ids: userId,
        toolkit_slugs: "gmail",
      });
      const { data } = await this.composioFetch<{
        items?: ComposioConnectedAccountRecord[];
      }>(`${COMPOSIO_BASE_V3}/connected_accounts?${qs.toString()}`);

      // Fail closed unless BOTH record.user_id === userId AND toolkit.slug === "gmail"
      const ownedGmailAccounts = (data.items ?? []).filter(
        (item) =>
          Boolean(item?.id) &&
          typeof item.user_id === "string" &&
          item.user_id === userId &&
          typeof item.toolkit?.slug === "string" &&
          item.toolkit.slug.toLowerCase() === "gmail"
      );

      let record: ComposioConnectedAccountRecord | undefined;
      if (connectedAccountId) {
        record = ownedGmailAccounts.find((a) => a.id === connectedAccountId);
        if (!record) {
          return {
            connected: false,
            status: "disconnected",
            connectedAccountId: null,
            email: null,
            error:
              "Connected account ownership verification failed for this user and Gmail toolkit.",
          };
        }
      } else {
        record =
          ownedGmailAccounts.find(
            (a) => (a.status ?? "").toUpperCase() === "ACTIVE"
          ) ?? ownedGmailAccounts[0];
      }

      if (!record?.id) {
        return {
          connected: false,
          status: "disconnected",
          connectedAccountId: null,
          email: null,
        };
      }

      const upper = (record.status ?? "").toUpperCase();
      if (upper === "ACTIVE") {
        let email: string | null = null;
        try {
          const profile = await this.getProfile({
            userId,
            connectedAccountId: record.id,
          });
          email = profile.emailAddress || null;
        } catch (err) {
          if (err instanceof GmailAuthExpiredError) {
            return {
              connected: false,
              status: "reauth_required",
              connectedAccountId: record.id,
              email: null,
              error: err.message,
            };
          }
        }

        return {
          connected: true,
          status: "connected",
          connectedAccountId: record.id,
          email,
        };
      }

      if (upper === "EXPIRED" || upper === "FAILED") {
        return {
          connected: false,
          status: "reauth_required",
          connectedAccountId: record.id,
          email: null,
          error: `Composio connection status: ${record.status}`,
        };
      }

      return {
        connected: false,
        status: "disconnected",
        connectedAccountId: record.id,
        email: null,
      };
    } catch (err) {
      if (err instanceof GmailNotConfiguredError) {
        throw err;
      }
      return {
        connected: false,
        status: "error",
        connectedAccountId: null,
        email: null,
        error: err instanceof Error ? err.message : "Failed to inspect Composio connection",
      };
    }
  }

  public async disconnect(account: GmailAccountContext): Promise<void> {
    if (!account.connectedAccountId) return;
    try {
      await this.composioFetch(
        `${COMPOSIO_BASE_V3}/connected_accounts/${encodeURIComponent(account.connectedAccountId)}`,
        { method: "DELETE" }
      );
    } catch (err) {
      // Ignore 404 (already deleted in Composio)
      if (err instanceof GmailProviderError && err.statusCode === 404) {
        return;
      }
      throw err;
    }
  }

  public async getProfile(
    account: GmailAccountContext
  ): Promise<GmailProfileResult> {
    const data = await this.gmailProxy<{
      emailAddress?: string;
      historyId?: string | number;
      messagesTotal?: number;
      threadsTotal?: number;
    }>(account, {
      method: "GET",
      path: "/users/me/profile",
    });

    return {
      emailAddress: data.emailAddress ?? "",
      historyId: data.historyId ? String(data.historyId) : "",
      messagesTotal: data.messagesTotal,
      threadsTotal: data.threadsTotal,
    };
  }

  public async syncMessages(
    input: SyncMessagesInput
  ): Promise<SyncMessagesResult> {
    const maxResults = Math.min(Math.max(input.maxResults ?? 35, 1), 100);
    const fallbackDays = input.fallbackDays ?? 14;
    let messageIds: string[] = [];
    let latestHistoryId: string | null = null;
    let usedFallbackFullSync = false;

    if (input.startHistoryId) {
      try {
        const hist = await this.gmailProxy<{
          history?: Array<{
            messagesAdded?: Array<{ message?: { id?: string } }>;
            messages?: Array<{ id?: string }>;
          }>;
          historyId?: string | number;
        }>(input.account, {
          method: "GET",
          path: "/users/me/history",
          query: {
            startHistoryId: input.startHistoryId,
            historyTypes: "messageAdded",
            maxResults,
          },
        });

        latestHistoryId = hist.historyId ? String(hist.historyId) : input.startHistoryId;
        const idSet = new Set<string>();
        for (const item of hist.history ?? []) {
          for (const added of item.messagesAdded ?? []) {
            if (added.message?.id) idSet.add(added.message.id);
          }
          for (const msg of item.messages ?? []) {
            if (msg.id) idSet.add(msg.id);
          }
        }
        messageIds = Array.from(idSet).slice(0, maxResults);
      } catch (err) {
        // Gmail returns 404 when startHistoryId is expired -> fallback bounded list
        if (err instanceof GmailProviderError && err.statusCode === 404) {
          usedFallbackFullSync = true;
        } else {
          throw err;
        }
      }
    } else {
      usedFallbackFullSync = true;
    }

    if (usedFallbackFullSync) {
      const profile = await this.getProfile(input.account);
      latestHistoryId = profile.historyId || null;

      const list = await this.gmailProxy<{
        messages?: Array<{ id?: string }>;
      }>(input.account, {
        method: "GET",
        path: "/users/me/messages",
        query: {
          q: `newer_than:${fallbackDays}d`,
          maxResults,
        },
      });

      messageIds = (list.messages ?? [])
        .map((m) => m.id)
        .filter((id): id is string => Boolean(id));
    }

    // Hydrate messages in controlled batches of 5 to respect provider rate limits
    const messages: RawGmailMessage[] = [];
    for (let i = 0; i < messageIds.length; i += 5) {
      const batch = messageIds.slice(i, i + 5);
      const settled = await Promise.allSettled(
        batch.map((id) =>
          this.gmailProxy<RawGmailMessage>(input.account, {
            method: "GET",
            path: `/users/me/messages/${encodeURIComponent(id)}`,
            query: { format: "full" },
          })
        )
      );
      for (const res of settled) {
        if (res.status === "fulfilled" && res.value?.id) {
          messages.push(res.value);
          if (
            res.value.historyId &&
            (!latestHistoryId ||
              BigInt(res.value.historyId) > BigInt(latestHistoryId))
          ) {
            latestHistoryId = String(res.value.historyId);
          }
        }
      }
    }

    return {
      messages,
      latestHistoryId,
      usedFallbackFullSync,
    };
  }

  public async sendMessage(
    input: SendMessageInput
  ): Promise<SendMessageResult> {
    const body: Record<string, unknown> = {
      raw: input.rawBase64Url,
    };
    if (input.threadId) {
      body.threadId = input.threadId;
    }

    const res = await this.gmailProxy<{
      id?: string;
      threadId?: string;
      labelIds?: string[];
    }>(input.account, {
      method: "POST",
      path: "/users/me/messages/send",
      body,
    });

    if (!res.id) {
      throw new GmailProviderError(
        "Gmail send did not return a message ID.",
        502,
        "gmail_send_missing_id"
      );
    }

    return {
      gmailMessageId: res.id,
      gmailThreadId: res.threadId ?? input.threadId ?? res.id,
      labelIds: res.labelIds,
    };
  }

  public async createDraft(
    input: DraftMessageInput
  ): Promise<DraftMessageResult> {
    const message: Record<string, unknown> = {
      raw: input.rawBase64Url,
    };
    if (input.threadId) {
      message.threadId = input.threadId;
    }

    const res = await this.gmailProxy<{
      id?: string;
      message?: { id?: string; threadId?: string };
    }>(input.account, {
      method: "POST",
      path: "/users/me/drafts",
      body: { message },
    });

    if (!res.id) {
      throw new GmailProviderError("Gmail createDraft did not return an ID.", 502);
    }

    return {
      gmailDraftId: res.id,
      gmailMessageId: res.message?.id ?? null,
      gmailThreadId: res.message?.threadId ?? input.threadId ?? null,
    };
  }

  public async updateDraft(
    input: DraftMessageInput & { draftId: string }
  ): Promise<DraftMessageResult> {
    const message: Record<string, unknown> = {
      raw: input.rawBase64Url,
    };
    if (input.threadId) {
      message.threadId = input.threadId;
    }

    const res = await this.gmailProxy<{
      id?: string;
      message?: { id?: string; threadId?: string };
    }>(input.account, {
      method: "PUT",
      path: `/users/me/drafts/${encodeURIComponent(input.draftId)}`,
      body: { id: input.draftId, message },
    });

    return {
      gmailDraftId: res.id ?? input.draftId,
      gmailMessageId: res.message?.id ?? null,
      gmailThreadId: res.message?.threadId ?? input.threadId ?? null,
    };
  }

  public async deleteDraft(
    account: GmailAccountContext,
    draftId: string
  ): Promise<void> {
    await this.gmailProxy(account, {
      method: "DELETE",
      path: `/users/me/drafts/${encodeURIComponent(draftId)}`,
    });
  }

  public async modifyThreadLabels(
    input: ModifyThreadLabelsInput
  ): Promise<void> {
    const body: Record<string, unknown> = {};
    if (input.addLabelIds?.length) body.addLabelIds = input.addLabelIds;
    if (input.removeLabelIds?.length) body.removeLabelIds = input.removeLabelIds;
    if (Object.keys(body).length === 0) return;

    await this.gmailProxy(input.account, {
      method: "POST",
      path: `/users/me/threads/${encodeURIComponent(input.gmailThreadId)}/modify`,
      body,
    });
  }

  public async trashThread(
    account: GmailAccountContext,
    gmailThreadId: string
  ): Promise<void> {
    await this.gmailProxy(account, {
      method: "POST",
      path: `/users/me/threads/${encodeURIComponent(gmailThreadId)}/trash`,
    });
  }

  public async untrashThread(
    account: GmailAccountContext,
    gmailThreadId: string
  ): Promise<void> {
    await this.gmailProxy(account, {
      method: "POST",
      path: `/users/me/threads/${encodeURIComponent(gmailThreadId)}/untrash`,
    });
  }

  public async getAttachment(
    input: GetAttachmentInput
  ): Promise<GetAttachmentResult> {
    const res = await this.gmailProxy<{
      data?: string;
      size?: number;
    }>(input.account, {
      method: "GET",
      path: `/users/me/messages/${encodeURIComponent(input.gmailMessageId)}/attachments/${encodeURIComponent(input.gmailAttachmentId)}`,
    });

    const buf = res.data ? decodeBase64Url(res.data) : Buffer.alloc(0);
    return {
      data: buf,
      size: res.size ?? buf.length,
    };
  }
}

let cachedProvider: GmailProvider | null = null;

/**
 * Returns the active `GmailProvider` implementation (Composio by default).
 */
export function getGmailProvider(): GmailProvider {
  if (!cachedProvider) {
    cachedProvider = new ComposioGmailProvider();
  }
  return cachedProvider;
}
