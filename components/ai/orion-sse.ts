"use client";

import type {
  OrionActionProposal,
  OrionContextItem,
  OrionDeepLink,
} from "@/components/ai/orion-types";
import type { ModelChoice } from "@/lib/ai/model-choice";

export interface OrionSseHandlers {
  onMeta?: (payload: {
    conversationId: string;
    userMessageId: string;
    assistantMessageId: string;
    title: string;
    modelChoice: ModelChoice;
    modelId: string;
    contextItems?: OrionContextItem[];
  }) => void;
  onTextDelta?: (delta: string) => void;
  onToolStart?: (payload: {
    toolCallId: string;
    name: string;
    label: string;
  }) => void;
  onToolEnd?: (payload: {
    toolCallId: string;
    name: string;
    status: "ok" | "error";
  }) => void;
  onProposalCreated?: (proposal: OrionActionProposal) => void;
  onDeepLink?: (link: OrionDeepLink) => void;
  onUsage?: (payload: {
    promptTokens: number | null;
    completionTokens: number | null;
    modelChoice: ModelChoice;
    modelId: string;
  }) => void;
  onDone?: (payload: {
    messageId: string;
    conversationId: string;
    title: string;
    status: "complete" | "aborted" | "error";
  }) => void;
  onError?: (payload: { code: string; message: string }) => void;
}

/**
 * Parses a standard SSE (`event:` + `data:`) response stream emitted by Orion routes.
 */
export async function consumeOrionSseStream(
  response: Response,
  handlers: OrionSseHandlers
): Promise<void> {
  if (!response.body) {
    throw new Error("Empty response stream from Orion.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawJson = dataLines.join("\n");

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      return;
    }

    switch (eventName) {
      case "meta":
        handlers.onMeta?.(
          parsed as Parameters<NonNullable<OrionSseHandlers["onMeta"]>>[0]
        );
        break;
      case "text_delta":
        if (typeof parsed.delta === "string") {
          handlers.onTextDelta?.(parsed.delta);
        }
        break;
      case "tool_call_start":
        handlers.onToolStart?.({
          toolCallId: String(parsed.toolCallId ?? ""),
          name: String(parsed.name ?? ""),
          label: String(parsed.label ?? "Running tool…"),
        });
        break;
      case "tool_call_end":
        handlers.onToolEnd?.({
          toolCallId: String(parsed.toolCallId ?? ""),
          name: String(parsed.name ?? ""),
          status: parsed.status === "error" ? "error" : "ok",
        });
        break;
      case "proposal_created":
        if (parsed.proposal && typeof parsed.proposal === "object") {
          handlers.onProposalCreated?.(parsed.proposal as OrionActionProposal);
        }
        break;
      case "deep_link":
        if (typeof parsed.href === "string" && typeof parsed.label === "string") {
          handlers.onDeepLink?.({ label: parsed.label, href: parsed.href });
        }
        break;
      case "usage":
        handlers.onUsage?.(
          parsed as Parameters<NonNullable<OrionSseHandlers["onUsage"]>>[0]
        );
        break;
      case "done":
        handlers.onDone?.(
          parsed as Parameters<NonNullable<OrionSseHandlers["onDone"]>>[0]
        );
        break;
      case "error":
        handlers.onError?.({
          code: String(parsed.code ?? "STREAM_ERROR"),
          message: String(parsed.message ?? "An unexpected error occurred."),
        });
        break;
      default:
        break;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf("\n\n");
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      if (block.trim()) {
        processBlock(block);
      }
      sepIdx = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim()) {
    processBlock(buffer);
  }
}
