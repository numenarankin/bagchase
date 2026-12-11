"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { OrionConversationList } from "@/components/ai/orion-conversation-list";
import { OrionChat } from "@/components/ai/orion-chat";
import { consumeOrionSseStream } from "@/components/ai/orion-sse";
import type {
  OrionActionProposal,
  OrionChatMessage,
  OrionContextOptions,
  OrionConversation,
  OrionSendMessagePayload,
  OrionStarterPrompt,
  OrionWorkspaceStats,
} from "@/components/ai/orion-types";
import { DEFAULT_MODEL_CHOICE } from "@/lib/ai/model-choice";

const NEW_CHAT_TITLE = "New chat";

function makeDraft(id: string, ts = 0): OrionConversation {
  return {
    id,
    title: NEW_CHAT_TITLE,
    surface: "orion",
    modelChoice: DEFAULT_MODEL_CHOICE,
    messages: [],
    messagesLoaded: true,
    messageCount: 0,
    isDraft: true,
    createdAt: ts,
    updatedAt: ts,
  };
}

export interface OrionWorkspaceProps {
  firstName?: string;
  initialConversations: OrionConversation[];
  initialActiveId?: string | null;
  contextOptions: OrionContextOptions;
  starterPrompts: OrionStarterPrompt[];
  stats: OrionWorkspaceStats;
  openRouterConfigured?: boolean;
}

export function OrionWorkspace({
  firstName = "",
  initialConversations,
  initialActiveId = null,
  contextOptions,
  starterPrompts,
  stats,
  openRouterConfigured = true,
}: OrionWorkspaceProps) {
  const seqRef = useRef(1);
  const nextId = useCallback(
    (prefix: string) => `${prefix}-${seqRef.current++}`,
    []
  );

  const [conversations, setConversations] = useState<OrionConversation[]>(() => {
    if (initialActiveId && initialConversations.some((c) => c.id === initialActiveId)) {
      return initialConversations;
    }
    return [makeDraft("draft-0", 0), ...initialConversations];
  });

  const [activeId, setActiveId] = useState<string>(() => {
    if (initialActiveId && initialConversations.some((c) => c.id === initialActiveId)) {
      return initialActiveId;
    }
    return "draft-0";
  });

  const [loadingConversationId, setLoadingConversationId] = useState<string | null>(
    null
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [searchingHistory, setSearchingHistory] = useState(false);
  const [searchResults, setSearchResults] = useState<OrionConversation[] | null>(
    null
  );
  const [resolvingProposalIds, setResolvingProposalIds] = useState<Set<string>>(
    () => new Set()
  );

  // Maps conversation IDs to stable React keys so promoting a draft conversation
  // to a persisted DB UUID never unmounts OrionChat mid-stream.
  const uiKeyMapRef = useRef<Map<string, string>>(new Map());
  const getUiKey = useCallback((convId: string) => {
    const existing = uiKeyMapRef.current.get(convId);
    if (existing) return existing;
    uiKeyMapRef.current.set(convId, convId);
    return convId;
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const lastSendPayloadRef = useRef<OrionSendMessagePayload | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const active =
    conversations.find((c) => c.id === activeId) ??
    searchResults?.find((c) => c.id === activeId) ??
    null;

  const loadConversationMessages = useCallback(async (id: string) => {
    setLoadingConversationId(id);
    try {
      const res = await fetch(`/api/ai/conversations/${id}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { conversation?: OrionConversation };
      if (!data.conversation) return;
      const loaded = data.conversation;
      setConversations((prev) => {
        const exists = prev.some((c) => c.id === loaded.id);
        if (exists) {
          return prev.map((c) => (c.id === loaded.id ? loaded : c));
        }
        return [loaded, ...prev];
      });
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingConversationId((curr) => (curr === id ? null : curr));
    }
  }, []);

  const handleSelect = useCallback(
    (id: string) => {
      if (streaming) {
        abortRef.current?.abort();
        setStreaming(false);
      }
      setActiveId(id);
      const found =
        conversations.find((c) => c.id === id) ??
        searchResults?.find((c) => c.id === id);
      if (found && !found.isDraft && !found.messagesLoaded) {
        void loadConversationMessages(id);
      }
    },
    [conversations, searchResults, streaming, loadConversationMessages]
  );

  const handleCreate = useCallback(() => {
    if (streaming) {
      abortRef.current?.abort();
      setStreaming(false);
    }
    const existingDraft = conversations.find((c) => c.isDraft);
    if (existingDraft) {
      setActiveId(existingDraft.id);
      return;
    }
    const draft = makeDraft(nextId("draft"), Date.now());
    setConversations((prev) => [draft, ...prev]);
    setActiveId(draft.id);
  }, [conversations, nextId, streaming]);

  const handleDelete = useCallback(
    async (id: string) => {
      const target =
        conversations.find((c) => c.id === id) ??
        searchResults?.find((c) => c.id === id);

      if (activeId === id && streaming) {
        abortRef.current?.abort();
        setStreaming(false);
      }

      if (target && !target.isDraft) {
        setWorkspaceError(null);
        setDeletingId(id);
        try {
          const res = await fetch(`/api/ai/conversations/${id}`, {
            method: "DELETE",
          });
          if (!res.ok) {
            const data = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            setWorkspaceError(
              data.error ?? "Failed to delete conversation. Please try again."
            );
            return;
          }
        } catch {
          setWorkspaceError(
            "Network error while deleting conversation. Please try again."
          );
          return;
        } finally {
          setDeletingId((curr) => (curr === id ? null : curr));
        }
      }

      setSearchResults((prev) =>
        prev ? prev.filter((c) => c.id !== id) : null
      );

      setConversations((prev) => {
        const remaining = prev.filter((c) => c.id !== id);
        if (activeId === id) {
          const existingDraft = remaining.find((c) => c.isDraft);
          if (existingDraft) {
            setActiveId(existingDraft.id);
            return remaining;
          }
          const draft = makeDraft(nextId("draft"), Date.now());
          setActiveId(draft.id);
          return [draft, ...remaining];
        }
        return remaining;
      });
    },
    [activeId, conversations, searchResults, nextId, streaming]
  );

  const handleSearchQueryChange = useCallback((query: string) => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults(null);
      setSearchingHistory(false);
      return;
    }

    setSearchingHistory(true);
    searchTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/ai/conversations?q=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            conversations?: OrionConversation[];
          };
          setSearchResults(data.conversations ?? []);
        }
      } catch {
        // Keep previous state
      } finally {
        setSearchingHistory(false);
      }
    }, 220);
  }, []);

  const handleStopStreaming = useCallback(() => {
    abortRef.current?.abort();
    setStreaming(false);
  }, []);

  const handleSendMessage = useCallback(
    async (payload: OrionSendMessagePayload) => {
      if (!active || streaming) return;
      lastSendPayloadRef.current = payload;

      const now = Date.now();
      let targetConversationId = active.id;

      // Step 1: Persist draft conversation to DB before streaming turn 1
      if (active.isDraft) {
        try {
          const createRes = await fetch("/api/ai/conversations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              surface: "orion",
              modelChoice: payload.modelChoice,
            }),
          });
          const createData = (await createRes.json().catch(() => ({}))) as {
            conversation?: OrionConversation;
            error?: string;
          };

          if (!createRes.ok || !createData.conversation) {
            const errMsg =
              createData.error ?? "Failed to start conversation.";
            const tempUserId = nextId("user");
            const tempAsstId = nextId("asst");
            setConversations((prev) =>
              prev.map((c) =>
                c.id === active.id
                  ? {
                      ...c,
                      messages: [
                        ...c.messages,
                        {
                          id: tempUserId,
                          role: "user",
                          text: payload.text,
                          attachments: payload.attachments,
                          contextItems: payload.contextItems,
                          createdAt: now,
                        },
                        {
                          id: tempAsstId,
                          role: "assistant",
                          text: "",
                          status: "error",
                          errorMessage: errMsg,
                          createdAt: now + 1,
                        },
                      ],
                    }
                  : c
              )
            );
            return;
          }

          const createdConv = createData.conversation;
          targetConversationId = createdConv.id;
          const oldDraftId = active.id;
          // Preserve the same React component instance key across draft -> UUID promotion
          const stableKey = getUiKey(oldDraftId);
          uiKeyMapRef.current.set(targetConversationId, stableKey);
          setConversations((prev) =>
            prev.map((c) =>
              c.id === oldDraftId
                ? {
                    ...createdConv,
                    messages: [],
                    messagesLoaded: true,
                    isDraft: false,
                  }
                : c
            )
          );
          setActiveId(targetConversationId);
        } catch (err) {
          const errMsg =
            err instanceof Error
              ? err.message
              : "Network error while starting conversation.";
          const tempUserId = nextId("user");
          const tempAsstId = nextId("asst");
          setConversations((prev) =>
            prev.map((c) =>
              c.id === active.id
                ? {
                    ...c,
                    messages: [
                      ...c.messages,
                      {
                        id: tempUserId,
                        role: "user",
                        text: payload.text,
                        attachments: payload.attachments,
                        contextItems: payload.contextItems,
                        createdAt: now,
                      },
                      {
                        id: tempAsstId,
                        role: "assistant",
                        text: "",
                        status: "error",
                        errorMessage: errMsg,
                        createdAt: now + 1,
                      },
                    ],
                  }
                : c
            )
          );
          return;
        }
      }

      // Step 2: Append optimistic user bubble + streaming assistant bubble
      const tempUserId = nextId("user");
      const tempAsstId = nextId("asst");
      let currentAsstId = tempAsstId;

      const userMsg: OrionChatMessage = {
        id: tempUserId,
        role: "user",
        text: payload.text,
        modelChoice: payload.modelChoice,
        attachments:
          payload.attachments.length > 0 ? payload.attachments : undefined,
        contextItems:
          payload.contextItems.length > 0 ? payload.contextItems : undefined,
        status: "complete",
        createdAt: now,
      };

      const streamingAsstMsg: OrionChatMessage = {
        id: tempAsstId,
        role: "assistant",
        text: "",
        modelChoice: payload.modelChoice,
        toolCalls: [],
        proposals: [],
        status: "streaming",
        createdAt: now + 1,
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConversationId
            ? {
                ...c,
                modelChoice: payload.modelChoice,
                messages: [...c.messages, userMsg, streamingAsstMsg],
                messageCount: (c.messageCount ?? c.messages.length) + 2,
                updatedAt: now,
              }
            : c
        )
      );

      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);

      const updateAssistant = (
        updater: (msg: OrionChatMessage) => OrionChatMessage
      ) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConversationId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === currentAsstId ? updater(m) : m
                  ),
                }
              : c
          )
        );
      };

      try {
        const res = await fetch(
          `/api/ai/conversations/${targetConversationId}/messages`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              text: payload.text,
              modelChoice: payload.modelChoice,
              contextItems: payload.contextItems.map(({ id, kind }) => ({
                id,
                kind,
              })),
              attachmentIds: payload.attachments.map((a) => a.id),
            }),
          }
        );

        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          updateAssistant((m) => ({
            ...m,
            status: "error",
            errorMessage:
              errBody.error ??
              `Request failed (${res.status}). Check your configuration.`,
          }));
          return;
        }

        await consumeOrionSseStream(res, {
          onMeta: (meta) => {
            const prevAsstId = currentAsstId;
            currentAsstId = meta.assistantMessageId;
            setConversations((prev) =>
              prev.map((c) =>
                c.id === targetConversationId
                  ? {
                      ...c,
                      messages: c.messages.map((m) => {
                        if (m.id === tempUserId) {
                          return {
                            ...m,
                            id: meta.userMessageId,
                            contextItems:
                              meta.contextItems && meta.contextItems.length > 0
                                ? meta.contextItems
                                : m.contextItems,
                          };
                        }
                        if (m.id === prevAsstId) {
                          return {
                            ...m,
                            id: meta.assistantMessageId,
                            modelId: meta.modelId,
                          };
                        }
                        return m;
                      }),
                    }
                  : c
              )
            );
          },
          onTextDelta: (delta) => {
            updateAssistant((m) => ({
              ...m,
              text: m.text + delta,
            }));
          },
          onToolStart: (tool) => {
            updateAssistant((m) => ({
              ...m,
              toolCalls: [
                ...(m.toolCalls ?? []),
                {
                  toolCallId: tool.toolCallId,
                  name: tool.name,
                  label: tool.label,
                  status: "running",
                },
              ],
            }));
          },
          onToolEnd: (tool) => {
            updateAssistant((m) => ({
              ...m,
              toolCalls: (m.toolCalls ?? []).map((t) =>
                t.toolCallId === tool.toolCallId
                  ? { ...t, status: tool.status }
                  : t
              ),
            }));
          },
          onProposalCreated: (proposal) => {
            updateAssistant((m) => {
              const existing = m.proposals ?? [];
              if (existing.some((p) => p.id === proposal.id)) return m;
              return { ...m, proposals: [...existing, proposal] };
            });
          },
          onDeepLink: (link) => {
            updateAssistant((m) => ({ ...m, deepLink: link }));
          },
          onError: (err) => {
            updateAssistant((m) => ({
              ...m,
              status: "error",
              errorMessage: err.message,
            }));
          },
          onDone: (done) => {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === targetConversationId
                  ? {
                      ...c,
                      title: done.title || c.title,
                      updatedAt: Date.now(),
                      messages: c.messages.map((m) =>
                        m.id === currentAsstId
                          ? {
                              ...m,
                              status:
                                m.status === "error" ? "error" : done.status,
                            }
                          : m
                      ),
                    }
                  : c
              )
            );
          },
        });
      } catch (err) {
        if (controller.signal.aborted) {
          updateAssistant((m) => ({
            ...m,
            status: "aborted",
          }));
        } else {
          updateAssistant((m) => ({
            ...m,
            status: "error",
            errorMessage:
              err instanceof Error
                ? err.message
                : "Connection interrupted while streaming.",
          }));
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setStreaming(false);
      }
    },
    [active, getUiKey, nextId, streaming]
  );

  const handleRetryLast = useCallback(() => {
    const last = lastSendPayloadRef.current;
    if (!last || streaming) return;
    void handleSendMessage(last);
  }, [handleSendMessage, streaming]);

  const handleResolveProposal = useCallback(
    async (
      messageId: string,
      proposalId: string,
      targetStatus: "approved" | "dismissed" | "pending"
    ) => {
      const targetConvId = activeId;
      setResolvingProposalIds((prev) => {
        const next = new Set(prev);
        next.add(proposalId);
        return next;
      });

      const patchProposal = (
        updater: (p: OrionActionProposal) => OrionActionProposal
      ) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === messageId
                      ? {
                          ...m,
                          proposals: (m.proposals ?? []).map((p) =>
                            p.id === proposalId ? updater(p) : p
                          ),
                        }
                      : m
                  ),
                }
              : c
          )
        );
      };

      try {
        const res = await fetch(`/api/ai/proposals/${proposalId}/resolve`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: targetStatus }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          proposal?: OrionActionProposal;
          error?: string;
        };

        if (data.proposal) {
          const updatedProposal = data.proposal;
          patchProposal(() => updatedProposal);
        } else if (!res.ok) {
          patchProposal((p) => ({
            ...p,
            status: "failed",
            errorMessage: data.error ?? "Failed to resolve proposal.",
          }));
        }
      } catch {
        patchProposal((p) => ({
          ...p,
          status: "failed",
          errorMessage: "Network error while resolving proposal.",
        }));
      } finally {
        setResolvingProposalIds((prev) => {
          const next = new Set(prev);
          next.delete(proposalId);
          return next;
        });
      }
    },
    [activeId]
  );

  const handlePrint = useCallback(() => {
    if (typeof window !== "undefined") window.print();
  }, []);

  const displayedConversations = searchResults ?? conversations;

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-background">
      <OrionConversationList
        conversations={displayedConversations}
        activeId={activeId}
        onSelect={handleSelect}
        onCreate={handleCreate}
        onDelete={(id) => void handleDelete(id)}
        onPrint={handlePrint}
        onSearchQueryChange={handleSearchQueryChange}
        canPrint={(active?.messages.length ?? 0) > 0}
        loading={searchingHistory}
        deletingId={deletingId}
      />
      <div className="relative flex min-w-0 flex-1 flex-col">
        {workspaceError ? (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-between gap-3 border-b border-destructive/40 bg-destructive/10 px-4 py-2 text-xs text-foreground"
          >
            <span>{workspaceError}</span>
            <button
              type="button"
              onClick={() => setWorkspaceError(null)}
              className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        ) : null}
        {active && (
          <OrionChat
            key={getUiKey(active.id)}
            conversation={active}
            contextOptions={contextOptions}
            starterPrompts={starterPrompts}
            stats={stats}
            streaming={streaming}
            loadingConversation={loadingConversationId === active.id}
            openRouterConfigured={openRouterConfigured}
            resolvingProposalIds={resolvingProposalIds}
            onSendMessage={handleSendMessage}
            onStopStreaming={handleStopStreaming}
            onRetryLast={handleRetryLast}
            onResolveProposal={(msgId, propId, status) =>
              void handleResolveProposal(msgId, propId, status)
            }
            firstName={firstName}
          />
        )}
      </div>
    </div>
  );
}
