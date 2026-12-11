"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUp, Loading01, XClose } from "@untitledui/icons";
import {
  AlertCircle,
  ArrowRight,
  RotateCcw,
  Square,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ActionProposalCard } from "@/components/ai/action-proposal-card";
import { ModelPicker } from "@/components/ai/model-picker";
import { OrionMarkdown } from "@/components/ai/orion-markdown";
import { consumeOrionSseStream } from "@/components/ai/orion-sse";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { useAiDrawer } from "@/components/ai/ai-drawer-context";
import { useTextareaAutoGrow } from "@/components/ai/use-composer-shape";
import type {
  DrawerContextPayload,
  OrionActionProposal,
  OrionChatMessage,
} from "@/components/ai/orion-types";
import {
  DEFAULT_MODEL_CHOICE,
  type ModelChoice,
} from "@/lib/ai/model-choice";

function fallbackRouteLabel(pathname: string): string {
  if (pathname === "/") return "Dashboard";
  if (pathname.startsWith("/pipeline")) return "Pipeline";
  if (pathname.startsWith("/inbox")) return "Inbox";
  if (pathname.startsWith("/jobs")) return "Jobs";
  if (pathname.startsWith("/resumes")) return "Resumes";
  if (pathname.startsWith("/network")) return "Network";
  if (pathname.startsWith("/goals")) return "Goals";
  if (pathname.startsWith("/cover-letters")) return "Cover Letters";
  if (pathname.startsWith("/config")) return "Config";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/orion")) return "Orion";
  return "Workspace";
}

const DEFAULT_FALLBACK_PROMPTS: [string, string, string] = [
  "Triage my overnight remote EA matches",
  "Draft outreach for my highest-conversion role",
  "Review my Dream Job rubric & memory rules",
];

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function DrawerSearchParamsReader({
  onChange,
}: {
  onChange: (queryString: string) => void;
}) {
  const searchParams = useSearchParams();
  const key = useMemo(() => {
    const picked = new URLSearchParams();
    for (const param of ["card", "job", "thread", "contact", "variant"]) {
      const v = searchParams.get(param);
      if (v) picked.set(param, v);
    }
    return picked.toString();
  }, [searchParams]);

  useEffect(() => {
    onChange(key);
  }, [key, onChange]);

  return null;
}

function OrionSidekickPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname() || "/";
  const prefersReducedMotion = useReducedMotion();

  const [entityQuery, setEntityQuery] = useState("");
  const [contextData, setContextData] = useState<DrawerContextPayload | null>(
    null
  );
  const [contextStatus, setContextStatus] = useState<
    "idle" | "loading" | "ready" | "unauthenticated" | "unconfigured" | "error"
  >("idle");
  const [messages, setMessages] = useState<OrionChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [modelChoice, setModelChoice] =
    useState<ModelChoice>(DEFAULT_MODEL_CHOICE);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [drawerNotice, setDrawerNotice] = useState<string | null>(null);
  const [resolvingProposalIds, setResolvingProposalIds] = useState<Set<string>>(
    () => new Set()
  );

  const seqRef = useRef(1);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hydratedMessagesOnceRef = useRef(false);

  useTextareaAutoGrow({
    textareaRef,
    value: input,
    maxHeight: 112,
  });

  // Lazily fetch live drawer context only when drawer is open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const loadContext = async () => {
      setContextStatus("loading");
      try {
        const params = new URLSearchParams(entityQuery);
        params.set("pathname", pathname);
        const res = await fetch(
          `/api/ai/drawer/context?${params.toString()}`,
          { cache: "no-store" }
        );

        if (cancelled) return;

        if (res.status === 503) {
          setContextStatus("unconfigured");
          return;
        }
        if (res.status === 401) {
          setContextStatus("unauthenticated");
          return;
        }
        if (!res.ok) {
          setContextStatus("error");
          return;
        }

        const payload = (await res.json()) as DrawerContextPayload;
        if (cancelled) return;

        setContextData(payload);
        setContextStatus("ready");

        if (!hydratedMessagesOnceRef.current) {
          hydratedMessagesOnceRef.current = true;
          setConversationId(payload.conversationId);
          setModelChoice(payload.modelChoice ?? DEFAULT_MODEL_CHOICE);
          setMessages(payload.messages ?? []);
        }
      } catch {
        if (!cancelled) setContextStatus("error");
      }
    };

    void loadContext();
    return () => {
      cancelled = true;
    };
  }, [open, pathname, entityQuery]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const routeLabel = contextData?.routeLabel ?? fallbackRouteLabel(pathname);
  const routeSummary =
    contextData?.summary ??
    (contextStatus === "unconfigured"
      ? "Connect Supabase & OpenRouter keys in .env.local to activate live workspace grounding."
      : contextStatus === "unauthenticated"
        ? "Sign in to ground Orion in your live pipeline, inbox, and Dream Job rubric."
        : "Grounded in your live BagChase pipeline, inbox, and Dream Job rubric.");
  const quickPrompts = contextData?.prompts ?? DEFAULT_FALLBACK_PROMPTS;

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    setStreaming(false);
  }, []);

  const handleReset = useCallback(async () => {
    if (streaming) {
      abortRef.current?.abort();
      setStreaming(false);
    }
    setDrawerNotice(null);
    setResetting(true);
    try {
      const res = await fetch("/api/ai/drawer/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pathname, modelChoice }),
      });
      if (res.ok) {
        const data = (await res.json()) as { conversationId?: string };
        setConversationId(data.conversationId ?? null);
        setMessages([]);
      } else {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setConversationId(null);
        setMessages([]);
        if (res.status !== 401 && res.status !== 503) {
          setDrawerNotice(
            errData.error ?? "Started a fresh local session (server reset failed)."
          );
        }
      }
    } catch {
      setConversationId(null);
      setMessages([]);
      setDrawerNotice("Started a fresh local session (network offline).");
    } finally {
      setResetting(false);
    }
  }, [modelChoice, pathname, streaming]);

  const submitPrompt = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || streaming) return;

      const now = Date.now();
      const tempUserId = `sidekick-u-${seqRef.current++}`;
      const tempAsstId = `sidekick-a-${seqRef.current++}`;
      let currentAsstId = tempAsstId;

      const userMsg: OrionChatMessage = {
        id: tempUserId,
        role: "user",
        text,
        modelChoice,
        status: "complete",
        createdAt: now,
      };
      const asstMsg: OrionChatMessage = {
        id: tempAsstId,
        role: "assistant",
        text: "",
        modelChoice,
        toolCalls: [],
        proposals: [],
        status: "streaming",
        createdAt: now + 1,
      };

      setMessages((prev) => [...prev, userMsg, asstMsg]);
      setInput("");

      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);

      const updateAssistant = (
        updater: (m: OrionChatMessage) => OrionChatMessage
      ) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === currentAsstId ? updater(m) : m))
        );
      };

      const fullRouteContext = entityQuery
        ? `${pathname}?${entityQuery}`
        : pathname;

      const focusedContextItems =
        contextData?.focusedEntity &&
        (contextData.focusedEntity.kind === "opportunity" ||
          contextData.focusedEntity.kind === "resume")
          ? [
              {
                id: contextData.focusedEntity.id,
                kind: contextData.focusedEntity.kind as "opportunity" | "resume",
              },
            ]
          : [];

      try {
        const res = await fetch("/api/ai/drawer/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            text,
            pathname,
            routeContext: fullRouteContext,
            conversationId,
            modelChoice,
            contextItems: focusedContextItems,
          }),
        });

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
            setConversationId(meta.conversationId);
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id === tempUserId) return { ...m, id: meta.userMessageId };
                if (m.id === prevAsstId) {
                  return {
                    ...m,
                    id: meta.assistantMessageId,
                    modelId: meta.modelId,
                  };
                }
                return m;
              })
            );
          },
          onTextDelta: (delta) => {
            updateAssistant((m) => ({ ...m, text: m.text + delta }));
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
            updateAssistant((m) => ({
              ...m,
              status: m.status === "error" ? "error" : done.status,
            }));
          },
        });
      } catch (err) {
        if (controller.signal.aborted) {
          updateAssistant((m) => ({ ...m, status: "aborted" }));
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
        if (abortRef.current === controller) abortRef.current = null;
        setStreaming(false);
      }
    },
    [
      contextData?.focusedEntity,
      conversationId,
      entityQuery,
      modelChoice,
      pathname,
      streaming,
    ]
  );

  const handleResolveProposal = useCallback(
    async (
      messageId: string,
      proposalId: string,
      targetStatus: "approved" | "dismissed" | "pending"
    ) => {
      setResolvingProposalIds((prev) => {
        const next = new Set(prev);
        next.add(proposalId);
        return next;
      });

      const patchProposal = (
        updater: (p: OrionActionProposal) => OrionActionProposal
      ) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  proposals: (m.proposals ?? []).map((p) =>
                    p.id === proposalId ? updater(p) : p
                  ),
                }
              : m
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
    []
  );

  const canSend = input.trim().length > 0 && !streaming;
  const fullOrionHref = conversationId
    ? `/orion?conversation=${conversationId}`
    : "/orion";

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <Suspense fallback={null}>
        <DrawerSearchParamsReader onChange={setEntityQuery} />
      </Suspense>

      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <SparkleIcon className="size-3.5 shrink-0 text-primary" />
          <span className="text-[13px] font-medium tracking-tight text-foreground">
            Orion
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={fullOrionHref}
            onClick={onClose}
            className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground transition-colors hover:text-primary"
          >
            Open full Orion
            <span aria-hidden>→</span>
          </Link>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Close Orion"
            onClick={onClose}
            className="size-7 text-muted-foreground hover:text-foreground"
          >
            <XClose className="size-3.5" strokeWidth={1.7} />
          </Button>
        </div>
      </header>

      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-card/40 px-3.5 py-2">
        <span className="inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.07] px-2 py-0.5 font-mono text-[10px] tracking-wide text-foreground">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden />
          Context · {routeLabel}
        </span>

        {messages.length > 0 && (
          <button
            type="button"
            disabled={resetting}
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            {resetting ? (
              <Loading01 className="size-2.5 animate-spin" />
            ) : (
              <RotateCcw className="size-2.5" />
            )}
            Reset
          </button>
        )}
      </div>

      {drawerNotice ? (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/10 px-3.5 py-1.5 text-[11px] text-foreground"
        >
          <span>{drawerNotice}</span>
          <button
            type="button"
            onClick={() => setDrawerNotice(null)}
            className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div
        ref={scrollerRef}
        className="quiet-scrollbar min-h-0 flex-1 overflow-y-auto px-3.5 py-4"
      >
        {messages.length === 0 ? (
          <div className="flex flex-col gap-5">
            <div className="space-y-1.5">
              <p className="text-[13px] leading-relaxed text-foreground">
                Sidekick synced to{" "}
                <span className="font-medium">{routeLabel}</span>.
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {contextStatus === "loading" && !contextData
                  ? "Syncing live workspace context…"
                  : routeSummary}
              </p>
            </div>

            {contextStatus === "unauthenticated" && (
              <Link
                href="/auth"
                onClick={onClose}
                className="inline-flex w-fit items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Sign in to BagChase
                <span aria-hidden>→</span>
              </Link>
            )}

            <div className="space-y-2">
              <div className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Quick actions
              </div>
              <div className="flex flex-col gap-1.5">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={streaming || contextStatus === "unauthenticated"}
                    onClick={() => void submitPrompt(prompt)}
                    className="group flex items-center justify-between gap-2 rounded-sm border border-border/75 bg-card/50 px-3 py-2.5 text-left text-[12.5px] text-foreground transition-colors hover:border-primary/40 hover:bg-accent/50 disabled:opacity-50"
                  >
                    <span className="leading-snug">{prompt}</span>
                    <ArrowRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </button>
                ))}
              </div>
            </div>

            {contextData && (
              <div className="flex items-center justify-between border-t border-border/60 pt-3 font-mono text-[10px] tabular-nums text-muted-foreground/80">
                <span>
                  {contextData.counts.activeRoles} active role
                  {contextData.counts.activeRoles === 1 ? "" : "s"}
                </span>
                <span>
                  {contextData.counts.draftsReady} draft
                  {contextData.counts.draftsReady === 1 ? "" : "s"} ·{" "}
                  {contextData.counts.repliesWaiting}{" "}
                  {contextData.counts.repliesWaiting === 1
                    ? "reply"
                    : "replies"}{" "}
                  waiting
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((m) => {
              const isStreamingMsg = m.status === "streaming";
              const runningTools = (m.toolCalls ?? []).filter(
                (t) => t.status === "running"
              );
              const doneTools = (m.toolCalls ?? []).filter(
                (t) => t.status !== "running"
              );
              return (
                <div
                  key={m.id}
                  className={cn(
                    "flex flex-col gap-1.5",
                    m.role === "user" ? "items-end" : "items-start"
                  )}
                >
                  {m.role === "user" ? (
                    <div className="max-w-[88%] rounded-sm border border-border/70 bg-muted/70 px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground">
                      {m.text}
                    </div>
                  ) : (
                    <motion.div
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 4 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: 0.18, ease: "easeOut" }
                      }
                      className="flex w-full flex-col items-start gap-2"
                    >
                      {runningTools.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {runningTools.map((t) => (
                            <span
                              key={t.toolCallId || t.name}
                              className="inline-flex items-center gap-1 rounded-sm border border-primary/25 bg-primary/[0.06] px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
                            >
                              <Loading01 className="size-2.5 animate-spin text-primary" />
                              {t.label}
                            </span>
                          ))}
                        </div>
                      )}

                      {runningTools.length === 0 && doneTools.length > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-sm border border-border/60 bg-card/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          <Wrench className="size-2.5 text-primary" />
                          Used {doneTools.length} tool
                          {doneTools.length === 1 ? "" : "s"}
                        </span>
                      )}

                      {m.text ? (
                        <OrionMarkdown content={m.text} compact />
                      ) : isStreamingMsg ? (
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                          <Loading01 className="size-3 animate-spin text-primary" />
                          Thinking…
                        </div>
                      ) : null}

                      {m.status === "error" && (
                        <div className="flex w-full items-center gap-1.5 rounded-sm border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                          <AlertCircle className="size-3 shrink-0" />
                          <span>
                            {m.errorMessage || "Unable to complete response."}
                          </span>
                        </div>
                      )}

                      {(m.proposals ?? []).map((proposal) => (
                        <ActionProposalCard
                          key={proposal.id}
                          proposal={proposal}
                          compact
                          resolving={resolvingProposalIds.has(proposal.id)}
                          onResolve={(status) =>
                            void handleResolveProposal(
                              m.id,
                              proposal.id,
                              status
                            )
                          }
                        />
                      ))}

                      {m.deepLink && (
                        <Link
                          href={m.deepLink.href}
                          onClick={onClose}
                          className="inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.06] px-2.5 py-1 font-mono text-[11px] text-primary transition-colors hover:border-primary/45 hover:bg-primary/12"
                        >
                          {m.deepLink.label}
                          <span aria-hidden>→</span>
                        </Link>
                      )}
                    </motion.div>
                  )}

                  <time
                    dateTime={new Date(m.createdAt).toISOString()}
                    className="px-0.5 font-mono text-[10px] tabular-nums text-muted-foreground/60"
                  >
                    {formatTime(m.createdAt)}
                  </time>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border/70 bg-background p-3">
        <div className="flex flex-col gap-1.5 rounded-sm border border-border bg-card px-2.5 py-2 transition-colors focus-within:border-primary/50">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submitPrompt(input);
              }
            }}
            rows={1}
            placeholder={`Ask Orion about ${routeLabel.toLowerCase()}…`}
            className="max-h-28 min-h-[1.5rem] w-full resize-none bg-transparent py-0.5 text-[13px] leading-snug text-foreground outline-none placeholder:text-muted-foreground/75"
          />
          <div className="flex items-center justify-between gap-2">
            <ModelPicker
              value={modelChoice}
              onChange={setModelChoice}
              dense
              disabled={streaming}
            />
            {streaming ? (
              <Button
                type="button"
                size="icon-sm"
                variant="destructive"
                aria-label="Stop generating"
                onClick={handleStop}
                className="size-7 shrink-0 rounded-sm"
              >
                <Square className="size-3 fill-current" />
              </Button>
            ) : (
              <Button
                type="button"
                size="icon-sm"
                disabled={!canSend}
                aria-label="Send message"
                onClick={() => void submitPrompt(input)}
                className="size-7 shrink-0 rounded-sm"
              >
                <ArrowUp className="size-3.5" strokeWidth={2} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Global Orion chat drawer. Rendered as a flex sibling of the main content in
 * the app shell, so opening it animates its width and horizontally compresses
 * the page rather than overlaying it. Pinned to the viewport while the page
 * scrolls, and resizable by dragging its left edge.
 */
export function AiDrawer() {
  const { open, setOpen, width, setWidth } = useAiDrawer();
  const [resizing, setResizing] = useState(false);

  useEffect(() => {
    if (!resizing) return;

    function onMove(event: PointerEvent) {
      setWidth(window.innerWidth - event.clientX);
    }
    function onUp() {
      setResizing(false);
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [resizing, setWidth]);

  return (
    <aside
      aria-hidden={!open}
      aria-label="Orion assistant"
      style={{ width: open ? width : 0 }}
      className={cn(
        "sticky top-0 h-svh shrink-0 self-start overflow-hidden",
        open && "border-l border-border",
        !resizing && "transition-[width] duration-300 ease-in-out"
      )}
    >
      {open && (
        <div
          onPointerDown={(e) => {
            e.preventDefault();
            setResizing(true);
          }}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Orion drawer"
          className={cn(
            "absolute top-0 left-0 z-10 h-full w-1.5 cursor-col-resize transition-colors hover:bg-data-accent/40",
            resizing && "bg-data-accent/60"
          )}
        />
      )}
      <div className="h-full" style={{ width }}>
        <OrionSidekickPanel open={open} onClose={() => setOpen(false)} />
      </div>
    </aside>
  );
}
