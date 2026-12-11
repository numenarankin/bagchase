import type { ModelChoice } from "@/lib/ai/model-choice";

export type OrionSurface = "orion" | "drawer";

export type OrionContextKind = "opportunity" | "resume";

export interface OrionContextItem {
  id: string;
  kind: OrionContextKind;
  label: string;
  shortLabel: string;
  meta: string;
}

export interface OrionContextRef {
  id: string;
  kind: OrionContextKind;
}

export type ProposalKind =
  | "pipeline"
  | "inbox"
  | "resume"
  | "memory"
  | "network";

export type ProposalStatus =
  | "pending"
  | "approved"
  | "auto_applied"
  | "dismissed"
  | "undone"
  | "failed";

export interface OrionActionProposal {
  id: string;
  kind: ProposalKind;
  actionType: string;
  label: string;
  detail: string;
  status: ProposalStatus;
  autoExecuted?: boolean;
  executionSummary?: string | null;
  errorMessage?: string | null;
  deepLinkLabel?: string | null;
  deepLinkHref?: string | null;
  resolvedAt?: string | null;
}

export interface OrionToolCallRecord {
  toolCallId: string;
  name: string;
  label: string;
  status: "running" | "ok" | "error";
  summary?: string;
}

export interface OrionDeepLink {
  label: string;
  href: string;
}

export interface OrionAttachmentDto {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  extractionStatus: "pending" | "ready" | "failed";
}

export interface OrionChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  modelChoice?: ModelChoice | null;
  modelId?: string | null;
  attachments?: OrionAttachmentDto[];
  contextItems?: OrionContextItem[];
  toolCalls?: OrionToolCallRecord[];
  proposals?: OrionActionProposal[];
  deepLink?: OrionDeepLink | null;
  status?: "streaming" | "complete" | "aborted" | "error";
  errorMessage?: string | null;
  createdAt: number;
}

export interface OrionConversation {
  id: string;
  title: string;
  surface: OrionSurface;
  routeContext?: string | null;
  modelChoice: ModelChoice;
  messages: OrionChatMessage[];
  messagesLoaded: boolean;
  messageCount?: number;
  isDraft?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface OrionStarterPrompt {
  tag: string;
  prompt: string;
}

export interface OrionContextOptions {
  opportunities: OrionContextItem[];
  resumes: OrionContextItem[];
}

export interface OrionWorkspaceStats {
  activeRoles: number;
  interviewing: number;
  offers: number;
  draftsReady: number;
  repliesWaiting: number;
  overnightMatches: number;
  resumeCount: number;
}

export interface DrawerContextPayload {
  configured: boolean;
  authenticated: boolean;
  routeLabel: string;
  summary: string;
  focusedEntity?: {
    kind: string;
    id: string;
    label: string;
    meta: string;
  } | null;
  prompts: [string, string, string];
  counts: {
    activeRoles: number;
    interviewing: number;
    offers: number;
    draftsReady: number;
    repliesWaiting: number;
    openTasks: number;
  };
  conversationId: string | null;
  modelChoice: ModelChoice;
  messages: OrionChatMessage[];
}

export interface OrionSendMessagePayload {
  text: string;
  modelChoice: ModelChoice;
  attachments: OrionAttachmentDto[];
  contextItems: OrionContextItem[];
}
