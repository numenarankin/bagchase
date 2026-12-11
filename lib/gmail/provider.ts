import "server-only";

import type { GmailPermissionScope } from "@/lib/gmail/types";
import type { GmailPayloadPartLike } from "@/lib/gmail/mime";

export class GmailProviderError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 500, code = "gmail_provider_error") {
    super(message);
    this.name = "GmailProviderError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class GmailNotConfiguredError extends GmailProviderError {
  public readonly missingVars: string[];

  constructor(missingVars: string[], message?: string) {
    super(
      message ??
        `Gmail integration is not configured yet. Missing: ${missingVars.join(", ")}`,
      503,
      "gmail_not_configured"
    );
    this.name = "GmailNotConfiguredError";
    this.missingVars = missingVars;
  }
}

export class GmailAuthExpiredError extends GmailProviderError {
  constructor(message = "Gmail connection expired or was revoked. Please reconnect Gmail.") {
    super(message, 401, "gmail_auth_expired");
    this.name = "GmailAuthExpiredError";
  }
}

export interface GmailAccountContext {
  userId: string;
  connectedAccountId: string;
}

export interface InitiateConnectionInput {
  userId: string;
  permissionScope: GmailPermissionScope;
  callbackUrl: string;
}

export interface InitiateConnectionResult {
  redirectUrl: string;
  connectedAccountId?: string | null;
  expiresAt?: string | null;
}

export interface ProviderConnectionStatus {
  connected: boolean;
  status: "connected" | "disconnected" | "reauth_required" | "error";
  connectedAccountId: string | null;
  email: string | null;
  error?: string | null;
}

export interface GmailProfileResult {
  emailAddress: string;
  historyId: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

export interface RawGmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  historyId?: string;
  internalDate?: string;
  payload?: GmailPayloadPartLike;
}

export interface SyncMessagesInput {
  account: GmailAccountContext;
  startHistoryId?: string | null;
  maxResults?: number;
  fallbackDays?: number;
}

export interface SyncMessagesResult {
  messages: RawGmailMessage[];
  latestHistoryId: string | null;
  usedFallbackFullSync: boolean;
}

export interface SendMessageInput {
  account: GmailAccountContext;
  rawBase64Url: string;
  threadId?: string | null;
}

export interface SendMessageResult {
  gmailMessageId: string;
  gmailThreadId: string;
  labelIds?: string[];
}

export interface DraftMessageInput {
  account: GmailAccountContext;
  rawBase64Url: string;
  threadId?: string | null;
  draftId?: string | null;
}

export interface DraftMessageResult {
  gmailDraftId: string;
  gmailMessageId?: string | null;
  gmailThreadId?: string | null;
}

export interface ModifyThreadLabelsInput {
  account: GmailAccountContext;
  gmailThreadId: string;
  addLabelIds?: string[];
  removeLabelIds?: string[];
}

export interface GetAttachmentInput {
  account: GmailAccountContext;
  gmailMessageId: string;
  gmailAttachmentId: string;
}

export interface GetAttachmentResult {
  data: Buffer;
  size: number;
}

/**
 * Provider-agnostic Gmail adapter interface.
 * Default implementation: `ComposioGmailProvider` (managed Google-verified OAuth).
 * Swapping to direct Google OAuth 2.0 later only requires implementing this interface.
 */
export interface GmailProvider {
  readonly name: string;

  initiateConnection(
    input: InitiateConnectionInput
  ): Promise<InitiateConnectionResult>;

  getConnectionStatus(
    userId: string,
    connectedAccountId?: string | null
  ): Promise<ProviderConnectionStatus>;

  disconnect(account: GmailAccountContext): Promise<void>;

  getProfile(account: GmailAccountContext): Promise<GmailProfileResult>;

  syncMessages(input: SyncMessagesInput): Promise<SyncMessagesResult>;

  sendMessage(input: SendMessageInput): Promise<SendMessageResult>;

  createDraft(input: DraftMessageInput): Promise<DraftMessageResult>;

  updateDraft(
    input: DraftMessageInput & { draftId: string }
  ): Promise<DraftMessageResult>;

  deleteDraft(account: GmailAccountContext, draftId: string): Promise<void>;

  modifyThreadLabels(input: ModifyThreadLabelsInput): Promise<void>;

  trashThread(account: GmailAccountContext, gmailThreadId: string): Promise<void>;

  untrashThread(account: GmailAccountContext, gmailThreadId: string): Promise<void>;

  getAttachment(input: GetAttachmentInput): Promise<GetAttachmentResult>;
}
