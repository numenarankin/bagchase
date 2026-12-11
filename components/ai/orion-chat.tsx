"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Check,
  Copy01,
  Loading01,
  Paperclip,
  Plus,
  XClose,
} from "@untitledui/icons";
import {
  AlertCircle,
  ArrowRight,
  AtSign,
  Briefcase,
  FileText,
  RefreshCw,
  Square,
  Wrench,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ActionProposalCard } from "@/components/ai/action-proposal-card";
import {
  COMPOSER_RING,
  DropOverlay,
  SendButton,
} from "@/components/ai/composer";
import { ModelPicker } from "@/components/ai/model-picker";
import { OrionMarkdown } from "@/components/ai/orion-markdown";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { useTextareaAutoGrow } from "@/components/ai/use-composer-shape";
import type {
  OrionAttachmentDto,
  OrionChatMessage,
  OrionContextItem,
  OrionContextOptions,
  OrionConversation,
  OrionSendMessagePayload,
  OrionStarterPrompt,
  OrionToolCallRecord,
  OrionWorkspaceStats,
} from "@/components/ai/orion-types";
import {
  DEFAULT_MODEL_CHOICE,
  type ModelChoice,
} from "@/lib/ai/model-choice";

const MAX_ATTACHMENTS_PER_MESSAGE = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".md", ".txt"];

const ORION_COMPOSER_SHELL =
  "w-full rounded-lg border border-border/80 bg-background px-3 pt-3.5 pb-2 " +
  COMPOSER_RING;

const ORION_COMPOSER_TEXTAREA =
  "block max-h-60 min-h-[2.625rem] w-full resize-none bg-transparent " +
  "px-2 py-0 text-[0.9375rem]/[1.45] text-primary-text outline-none " +
  "placeholder:text-tertiary-text";

const ORION_SEND_BUTTON_CLASS =
  "size-9 [&_svg:not([class*='size-'])]:size-[18px]";

function timeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function subscribeNoop() {
  return () => {};
}

function useGreeting(): string {
  return useSyncExternalStore(
    subscribeNoop,
    timeOfDayGreeting,
    () => "Welcome"
  );
}

function formatMessageTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

interface StagedAttachmentItem {
  key: string;
  name: string;
  status: "uploading" | "ready" | "error";
  uploaded?: OrionAttachmentDto;
  error?: string;
}

interface OrionChatProps {
  conversation: OrionConversation;
  contextOptions: OrionContextOptions;
  starterPrompts: OrionStarterPrompt[];
  stats: OrionWorkspaceStats;
  streaming: boolean;
  loadingConversation?: boolean;
  openRouterConfigured?: boolean;
  resolvingProposalIds: Set<string>;
  onSendMessage: (payload: OrionSendMessagePayload) => Promise<void> | void;
  onStopStreaming: () => void;
  onRetryLast?: () => void;
  onResolveProposal: (
    messageId: string,
    proposalId: string,
    status: "approved" | "dismissed" | "pending"
  ) => void;
  firstName?: string;
}

export function OrionChat({
  conversation,
  contextOptions,
  starterPrompts,
  stats,
  streaming,
  loadingConversation = false,
  openRouterConfigured = true,
  resolvingProposalIds,
  onSendMessage,
  onStopStreaming,
  onRetryLast,
  onResolveProposal,
  firstName,
}: OrionChatProps) {
  const [modelChoice, setModelChoice] = useState<ModelChoice>(
    conversation.modelChoice ?? DEFAULT_MODEL_CHOICE
  );
  const [input, setInput] = useState("");
  const [stagedAttachments, setStagedAttachments] = useState<
    StagedAttachmentItem[]
  >([]);
  const [contextItems, setContextItems] = useState<OrionContextItem[]>([]);
  const [contextSearch, setContextSearch] = useState("");
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const greeting = useGreeting();
  const prefersReducedMotion = useReducedMotion();

  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const bottomSpacerRef = useRef<HTMLDivElement>(null);
  const pinnedUserIdRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const diskInputRef = useRef<HTMLInputElement>(null);
  const uploadSeqRef = useRef(0);
  const dragDepthRef = useRef(0);

  const messages = conversation.messages;
  const hasMessages = messages.length > 0;
  const hasUploadingAttachments = stagedAttachments.some(
    (a) => a.status === "uploading"
  );

  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    const spacer = bottomSpacerRef.current;
    if (!scroller || !content || !spacer) return;

    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser) {
      spacer.style.height = "0px";
      return;
    }
    const el = content.querySelector<HTMLElement>(
      `[data-mid="${lastUser.id}"]`
    );
    if (!el) return;

    const scrollerTop = scroller.getBoundingClientRect().top;
    const elTop = el.getBoundingClientRect().top;
    const contentBottom = content.getBoundingClientRect().bottom;
    const turnHeight = contentBottom - elTop;
    spacer.style.height = `${Math.max(
      0,
      scroller.clientHeight - turnHeight - 24
    )}px`;

    if (pinnedUserIdRef.current !== lastUser.id) {
      pinnedUserIdRef.current = lastUser.id;
      scroller.scrollTop += elTop - scrollerTop - 24;
    }
  }, [messages]);

  useTextareaAutoGrow({
    textareaRef,
    value: input,
    maxHeight: 240,
  });

  async function uploadFiles(fileList: FileList | File[] | null) {
    if (!fileList || fileList.length === 0) return;
    setUploadNotice(null);
    const incoming = Array.from(fileList);

    const remainingSlots = Math.max(
      0,
      MAX_ATTACHMENTS_PER_MESSAGE - stagedAttachments.length
    );
    if (remainingSlots === 0) {
      setUploadNotice(
        `Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} files per message. Remove one to attach another.`
      );
      return;
    }
    if (incoming.length > remainingSlots) {
      setUploadNotice(
        `Attached ${remainingSlots} of ${incoming.length} files (max ${MAX_ATTACHMENTS_PER_MESSAGE} per message).`
      );
    }
    const toProcess = incoming.slice(0, remainingSlots);

    for (const file of toProcess) {
      const key = `att-${uploadSeqRef.current++}`;
      const lower = file.name.toLowerCase();
      const validExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));

      if (!validExt) {
        setStagedAttachments((prev) => [
          ...prev,
          {
            key,
            name: file.name,
            status: "error",
            error: "Only .pdf, .docx, .md, and .txt files are supported.",
          },
        ]);
        continue;
      }

      if (file.size > MAX_FILE_BYTES) {
        setStagedAttachments((prev) => [
          ...prev,
          {
            key,
            name: file.name,
            status: "error",
            error: "File exceeds 10 MB limit.",
          },
        ]);
        continue;
      }

      setStagedAttachments((prev) => [
        ...prev,
        { key, name: file.name, status: "uploading" },
      ]);

      try {
        const formData = new FormData();
        formData.append("file", file);
        if (!conversation.isDraft) {
          formData.append("conversationId", conversation.id);
        }

        const res = await fetch("/api/ai/attachments/extract", {
          method: "POST",
          body: formData,
        });

        const data = (await res.json().catch(() => ({}))) as {
          attachment?: OrionAttachmentDto;
          error?: string;
        };

        if (!res.ok || !data.attachment) {
          setStagedAttachments((prev) =>
            prev.map((item) =>
              item.key === key
                ? {
                    ...item,
                    status: "error",
                    error: data.error ?? "Upload failed.",
                  }
                : item
            )
          );
          continue;
        }

        setStagedAttachments((prev) =>
          prev.map((item) =>
            item.key === key
              ? {
                  ...item,
                  status: "ready",
                  uploaded: data.attachment,
                }
              : item
          )
        );
      } catch {
        setStagedAttachments((prev) =>
          prev.map((item) =>
            item.key === key
              ? {
                  ...item,
                  status: "error",
                  error: "Network error while uploading.",
                }
              : item
          )
        );
      }
    }
  }

  function removeAttachment(key: string) {
    setStagedAttachments((prev) => prev.filter((a) => a.key !== key));
  }

  function toggleContextItem(item: OrionContextItem) {
    setContextItems((prev) =>
      prev.some((existing) => existing.id === item.id)
        ? prev.filter((existing) => existing.id !== item.id)
        : [...prev, item]
    );
  }

  function removeContextItem(id: string) {
    setContextItems((prev) => prev.filter((c) => c.id !== id));
  }

  function handleSend(overrideText?: string) {
    if (streaming || hasUploadingAttachments) return;
    const text = (overrideText ?? input).trim();
    const readyAttachments = stagedAttachments
      .filter((a) => a.status === "ready" && a.uploaded)
      .map((a) => a.uploaded!);

    if (!text && readyAttachments.length === 0 && contextItems.length === 0) {
      return;
    }

    void onSendMessage({
      text,
      modelChoice,
      attachments: readyAttachments,
      contextItems,
    });

    setInput("");
    setStagedAttachments([]);
    setContextItems([]);
    setUploadNotice(null);
  }

  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      dragDepthRef.current += 1;
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      dragDepthRef.current -= 1;
      if (dragDepthRef.current <= 0) {
        dragDepthRef.current = 0;
        setDragging(false);
      }
    },
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);
      void uploadFiles(e.dataTransfer.files);
    },
    onPaste: (e: React.ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length === 0) return;
      if (e.clipboardData.getData("text/plain").trim()) return;
      e.preventDefault();
      void uploadFiles(files);
    },
  };

  const readyAttachmentsCount = stagedAttachments.filter(
    (a) => a.status === "ready"
  ).length;
  const canSend =
    !streaming &&
    !hasUploadingAttachments &&
    (input.trim().length > 0 ||
      readyAttachmentsCount > 0 ||
      contextItems.length > 0);

  const hasComposerChips =
    contextItems.length > 0 || stagedAttachments.length > 0 || Boolean(uploadNotice);

  const totalContextItems =
    contextOptions.opportunities.length + contextOptions.resumes.length;
  const searchLower = contextSearch.trim().toLowerCase();
  const filteredOpps = searchLower
    ? contextOptions.opportunities.filter(
        (o) =>
          o.label.toLowerCase().includes(searchLower) ||
          o.meta.toLowerCase().includes(searchLower)
      )
    : contextOptions.opportunities;
  const filteredResumes = searchLower
    ? contextOptions.resumes.filter(
        (r) =>
          r.label.toLowerCase().includes(searchLower) ||
          r.meta.toLowerCase().includes(searchLower)
      )
    : contextOptions.resumes;

  const composerAttachments = hasComposerChips && (
    <div className="mb-2.5 flex flex-wrap gap-1.5 px-1">
      {contextItems.map((item) => (
        <span
          key={item.id}
          className="inline-flex items-center gap-1.5 rounded-sm border border-primary/30 bg-primary/[0.08] py-0.5 pr-1 pl-2 font-mono text-[11px] text-foreground"
        >
          <span className="text-primary" aria-hidden>
            @
          </span>
          <span className="max-w-[190px] truncate">{item.shortLabel}</span>
          <button
            type="button"
            aria-label={`Remove ${item.shortLabel} context`}
            onClick={() => removeContextItem(item.id)}
            className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-primary/15 hover:text-foreground"
          >
            <XClose className="size-3" strokeWidth={1.7} />
          </button>
        </span>
      ))}
      {stagedAttachments.map((a) => (
        <span
          key={a.key}
          title={a.error ?? a.name}
          className={cn(
            "ty-caption flex items-center gap-1 rounded-sm border py-0.5 pr-1 pl-2",
            a.status === "error"
              ? "border-destructive/45 bg-destructive/10 text-destructive"
              : "border-border/80 bg-background-subtle text-primary-text"
          )}
        >
          {a.status === "uploading" ? (
            <Loading01
              className="size-3.5 animate-spin text-primary"
              strokeWidth={1.8}
            />
          ) : a.status === "error" ? (
            <AlertCircle className="size-3.5 shrink-0" />
          ) : (
            <Paperclip
              className="size-3.5 text-tertiary-text"
              strokeWidth={1.6}
            />
          )}
          <span className="max-w-[220px] truncate">
            {a.error ? `${a.name} — ${a.error}` : a.name}
          </span>
          <button
            type="button"
            aria-label="Remove attachment"
            onClick={() => removeAttachment(a.key)}
            className="rounded-sm p-0.5 text-tertiary-text hover:bg-background-hover hover:text-primary-text"
          >
            <XClose className="size-3" strokeWidth={1.6} />
          </button>
        </span>
      ))}
      {uploadNotice ? (
        <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] text-foreground">
          <AlertCircle className="size-3 shrink-0 text-amber-500" />
          <span>{uploadNotice}</span>
          <button
            type="button"
            aria-label="Dismiss upload notice"
            onClick={() => setUploadNotice(null)}
            className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          >
            <XClose className="size-2.5" strokeWidth={1.7} />
          </button>
        </span>
      ) : null}
    </div>
  );

  const composerFooter = (
    <div className="mt-1 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={streaming || stagedAttachments.length >= MAX_ATTACHMENTS_PER_MESSAGE}
          aria-label="Upload file (.pdf, .docx, .md, .txt)"
          title="Upload .pdf, .docx, .md, or .txt"
          onClick={() => diskInputRef.current?.click()}
        >
          <Plus strokeWidth={1.6} />
        </Button>

        <DropdownMenu
          onOpenChange={(isOpen) => {
            if (!isOpen) setContextSearch("");
          }}
        >
          <DropdownMenuTrigger
            disabled={streaming}
            render={
              <button
                type="button"
                aria-label="Attach CRM context"
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border px-2 font-mono text-[11px] transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50",
                  contextItems.length > 0
                    ? "border-primary/35 bg-primary/[0.08] text-foreground hover:bg-primary/12"
                    : "border-border/70 bg-transparent text-muted-foreground hover:border-border hover:bg-accent/60 hover:text-foreground"
                )}
              />
            }
          >
            <AtSign className="size-3 text-primary" />
            <span>Context</span>
            {contextItems.length > 0 && (
              <span className="tabular-nums text-primary">
                · {contextItems.length}
              </span>
            )}
          </DropdownMenuTrigger>

          <DropdownMenuContent
            align="start"
            side="top"
            sideOffset={6}
            className="max-h-80 w-72 overflow-y-auto rounded-sm border border-border p-1"
          >
            {totalContextItems === 0 ? (
              <div className="space-y-2.5 p-2.5">
                <p className="text-xs font-medium text-foreground">
                  No pipeline roles or resumes yet
                </p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Orion is already grounded in your Dream Job rubric &amp;
                  profile. Add an opportunity or upload a resume to pin it with{" "}
                  <span className="font-mono text-foreground">@Context</span>.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Link
                    href="/pipeline"
                    className="rounded-sm border border-border/80 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                  >
                    Open Pipeline
                  </Link>
                  <Link
                    href="/resumes"
                    className="rounded-sm border border-border/80 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                  >
                    Upload Resume
                  </Link>
                </div>
              </div>
            ) : (
              <>
                {totalContextItems > 8 && (
                  <div className="px-1.5 pt-1 pb-1.5">
                    <input
                      type="text"
                      value={contextSearch}
                      onChange={(e) => setContextSearch(e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Filter opportunities or resumes…"
                      className="h-7 w-full rounded-sm border border-border bg-background px-2 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    />
                  </div>
                )}

                <DropdownMenuGroup>
                  <DropdownMenuLabel className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    <Briefcase className="size-3" />
                    Opportunities
                  </DropdownMenuLabel>
                  {filteredOpps.length === 0 ? (
                    <p className="px-2 py-1.5 text-xs text-muted-foreground">
                      {searchLower
                        ? "No matching opportunities."
                        : "No active opportunities yet."}
                    </p>
                  ) : (
                    filteredOpps.map((item) => {
                      const isSelected = contextItems.some(
                        (c) => c.id === item.id
                      );
                      return (
                        <DropdownMenuCheckboxItem
                          key={item.id}
                          checked={isSelected}
                          onCheckedChange={() => toggleContextItem(item)}
                          className="rounded-sm py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate font-medium text-foreground">
                              {item.shortLabel}
                            </span>
                            <span className="truncate font-mono text-[10px] text-muted-foreground">
                              {item.meta}
                            </span>
                          </div>
                        </DropdownMenuCheckboxItem>
                      );
                    })
                  )}
                </DropdownMenuGroup>

                <DropdownMenuSeparator />

                <DropdownMenuGroup>
                  <DropdownMenuLabel className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    <FileText className="size-3" />
                    Resume Variants
                  </DropdownMenuLabel>
                  {filteredResumes.length === 0 ? (
                    <p className="px-2 py-1.5 text-xs text-muted-foreground">
                      {searchLower
                        ? "No matching resume variants."
                        : "No resume variants uploaded yet."}
                    </p>
                  ) : (
                    filteredResumes.map((item) => {
                      const isSelected = contextItems.some(
                        (c) => c.id === item.id
                      );
                      return (
                        <DropdownMenuCheckboxItem
                          key={item.id}
                          checked={isSelected}
                          onCheckedChange={() => toggleContextItem(item)}
                          className="rounded-sm py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate font-medium text-foreground">
                              {item.label}
                            </span>
                            <span className="truncate font-mono text-[10px] text-muted-foreground">
                              {item.meta}
                            </span>
                          </div>
                        </DropdownMenuCheckboxItem>
                      );
                    })
                  )}
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex items-center gap-2.5">
        <ModelPicker
          value={modelChoice}
          onChange={setModelChoice}
          disabled={streaming}
          className="h-9"
        />
        {streaming ? (
          <Button
            type="button"
            size="icon"
            variant="destructive"
            aria-label="Stop generating"
            title="Stop generating"
            onClick={onStopStreaming}
            className="size-9 shrink-0 rounded-full"
          >
            <Square className="size-3.5 fill-current" />
          </Button>
        ) : (
          <SendButton
            onClick={() => handleSend()}
            disabled={!canSend}
            className={ORION_SEND_BUTTON_CLASS}
          />
        )}
      </div>
    </div>
  );

  const fileInput = (
    <input
      ref={diskInputRef}
      type="file"
      accept=".pdf,.docx,.md,.txt"
      multiple
      className="hidden"
      onChange={(e) => {
        void uploadFiles(e.target.files);
        e.target.value = "";
      }}
    />
  );

  const setupNotice = !openRouterConfigured && (
    <div className="mb-3 flex items-center gap-2 rounded-sm border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
      <AlertCircle className="size-3.5 shrink-0 text-amber-500" />
      <span>
        Add <code className="font-mono">OPENROUTER_API_KEY</code> in{" "}
        <code className="font-mono">.env.local</code> to enable live streaming
        Orion responses.
      </span>
    </div>
  );

  if (loadingConversation) {
    return (
      <div className="relative flex h-full min-h-0 flex-1 items-center justify-center bg-background-surface">
        <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
          <Loading01 className="size-4 animate-spin text-primary" strokeWidth={1.8} />
          Loading conversation…
        </div>
      </div>
    );
  }

  if (!hasMessages) {
    return (
      <div
        className="relative flex h-full min-h-0 flex-1 flex-col bg-background-surface"
        {...dropHandlers}
      >
        {dragging && <DropOverlay label="Drop .pdf, .docx, .md, or .txt to attach" />}
        <div className="relative flex flex-1 items-center justify-center overflow-y-auto py-10">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 [background-image:radial-gradient(circle,_color-mix(in_oklch,_var(--foreground)_22%,_transparent)_1.2px,_transparent_1.7px)] [background-size:18px_18px] [mask-image:radial-gradient(ellipse_58%_48%_at_50%_50%,_black,_transparent_78%)]"
          />
          <div className="relative flex w-full max-w-2xl flex-col items-center px-4">
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.35, ease: "easeOut" }
              }
              className="mb-6 flex w-full flex-col items-center text-center"
            >
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.06] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                <SparkleIcon className="size-3 text-primary" />
                Orion · BagChase Agent
              </span>
              <h1 className="font-heading text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
                {firstName ? `${greeting}, ${firstName}` : greeting}
              </h1>
              <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                {stats.activeRoles === 0 &&
                stats.resumeCount === 0 &&
                stats.draftsReady === 0
                  ? "Grounded in your Dream Job rubric & profile · attach roles or resumes anytime via @Context"
                  : `${stats.activeRoles} active role${stats.activeRoles === 1 ? "" : "s"} · ${stats.resumeCount} resume variant${stats.resumeCount === 1 ? "" : "s"} · ${stats.draftsReady} draft${stats.draftsReady === 1 ? "" : "s"} ready`}
              </p>
            </motion.div>

            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.35, ease: "easeOut", delay: 0.06 }
              }
              className="w-full"
            >
              {setupNotice}
              <div className={ORION_COMPOSER_SHELL}>
                {composerAttachments}
                <textarea
                  ref={textareaRef}
                  autoFocus
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  rows={2}
                  placeholder="Ask Orion to triage remote EA roles, prep an executive interview, or draft outbound…"
                  className={ORION_COMPOSER_TEXTAREA}
                />
                {composerFooter}
                {fileInput}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {starterPrompts.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    disabled={streaming}
                    onClick={() => handleSend(item.prompt)}
                    className="group flex flex-col items-start gap-1.5 rounded-sm border border-border/75 bg-card/60 px-3.5 py-3 text-left transition-colors hover:border-primary/40 hover:bg-accent/45 disabled:opacity-50"
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground group-hover:text-primary">
                        {item.tag}
                      </span>
                      <ArrowRight className="size-3.5 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </div>
                    <span className="text-[13px] leading-snug text-foreground">
                      {item.prompt}
                    </span>
                  </button>
                ))}
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative flex h-full min-h-0 flex-1 flex-col bg-background-surface"
      {...dropHandlers}
    >
      {dragging && <DropOverlay label="Drop .pdf, .docx, .md, or .txt to attach" />}
      <div
        ref={scrollerRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-48"
      >
        <div className="mx-auto w-full max-w-3xl">
          {setupNotice}
          <div ref={contentRef} className="relative flex flex-col gap-6">
            {messages.map((m, idx) => (
              <div key={m.id} data-mid={m.id} className="flex flex-col gap-2">
                <MessageBubble
                  message={m}
                  isLastAssistant={
                    m.role === "assistant" && idx === messages.length - 1
                  }
                  prefersReducedMotion={Boolean(prefersReducedMotion)}
                  resolvingProposalIds={resolvingProposalIds}
                  onResolveProposal={onResolveProposal}
                  onRetry={onRetryLast}
                />
              </div>
            ))}
          </div>
          <div ref={bottomSpacerRef} aria-hidden />
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 px-3 pb-4">
        <div
          className={`pointer-events-auto mx-auto max-w-3xl ${ORION_COMPOSER_SHELL}`}
        >
          {composerAttachments}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            rows={2}
            placeholder="Ask Orion…"
            className={ORION_COMPOSER_TEXTAREA}
          />
          {composerFooter}
          {fileInput}
        </div>
      </div>
    </div>
  );
}

function ToolActivityStrip({ tools }: { tools: OrionToolCallRecord[] }) {
  const [expanded, setExpanded] = useState(false);
  if (tools.length === 0) return null;

  const runningTools = tools.filter((t) => t.status === "running");
  if (runningTools.length > 0) {
    return (
      <div className="mb-2 flex flex-wrap gap-1.5">
        {runningTools.map((t) => (
          <span
            key={t.toolCallId || t.name}
            className="inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.06] px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
          >
            <Loading01
              className="size-3 animate-spin text-primary"
              strokeWidth={1.8}
            />
            {t.label}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="mb-1.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-sm border border-border/70 bg-card/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
      >
        <Wrench className="size-2.5 text-primary" />
        Used {tools.length} tool{tools.length === 1 ? "" : "s"}
      </button>
      {expanded && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {tools.map((t) => (
            <span
              key={t.toolCallId || t.name}
              className="rounded-sm border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
            >
              {t.name}
              {t.status === "error" ? " (error)" : ""}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageBubble({
  message,
  isLastAssistant,
  prefersReducedMotion,
  resolvingProposalIds,
  onResolveProposal,
  onRetry,
}: {
  message: OrionChatMessage;
  isLastAssistant: boolean;
  prefersReducedMotion: boolean;
  resolvingProposalIds: Set<string>;
  onResolveProposal: (
    messageId: string,
    proposalId: string,
    status: "approved" | "dismissed" | "pending"
  ) => void;
  onRetry?: () => void;
}) {
  const isUser = message.role === "user";
  const attachments = message.attachments ?? [];
  const contextItems = message.contextItems ?? [];
  const toolCalls = message.toolCalls ?? [];
  const proposals = message.proposals ?? [];
  const isStreaming = message.status === "streaming";
  const isError = message.status === "error";

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5",
        isUser ? "items-end" : "items-start"
      )}
    >
      {(contextItems.length > 0 || attachments.length > 0) && (
        <div
          className={cn(
            "flex max-w-[85%] flex-wrap gap-1.5",
            isUser && "justify-end"
          )}
        >
          {contextItems.map((ctx) => (
            <span
              key={ctx.id}
              className="inline-flex items-center gap-1 rounded-sm border border-primary/30 bg-primary/[0.08] px-2 py-0.5 font-mono text-[11px] text-foreground"
            >
              <span className="text-primary" aria-hidden>
                @
              </span>
              <span className="max-w-[180px] truncate">{ctx.shortLabel}</span>
            </span>
          ))}
          {attachments.map((a) => (
            <span
              key={a.id}
              className="ty-caption flex items-center gap-1 rounded-sm border border-border bg-background px-2 py-0.5 text-primary-text"
            >
              <Paperclip
                className="size-3.5 text-tertiary-text"
                strokeWidth={1.6}
              />
              <span className="max-w-[180px] truncate">{a.name}</span>
            </span>
          ))}
        </div>
      )}

      {isUser ? (
        message.text && (
          <div className="max-w-[85%] rounded-lg border border-border/70 bg-background-subtle px-3.5 py-2 text-primary-text">
            <div className="text-[14.5px] leading-relaxed whitespace-pre-wrap">
              {message.text}
            </div>
          </div>
        )
      ) : (
        <motion.div
          className="w-full text-primary-text"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.2, ease: "easeOut" }
          }
        >
          {toolCalls.length > 0 && <ToolActivityStrip tools={toolCalls} />}

          {message.text ? (
            <OrionMarkdown content={message.text} />
          ) : isStreaming ? (
            <div className="flex items-center gap-2 py-1 font-mono text-xs text-muted-foreground">
              <Loading01
                className="size-3.5 animate-spin text-primary"
                strokeWidth={1.8}
              />
              Thinking…
            </div>
          ) : null}

          {isStreaming && message.text && (
            <span
              aria-hidden
              className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-xs bg-primary/70 align-middle"
            />
          )}

          {isError && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-sm border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <div className="flex items-center gap-1.5">
                <AlertCircle className="size-3.5 shrink-0" />
                <span>
                  {message.errorMessage || "Orion encountered an error responding."}
                </span>
              </div>
              {isLastAssistant && onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-destructive/30 px-2 py-0.5 font-mono text-[11px] hover:bg-destructive/15"
                >
                  <RefreshCw className="size-3" />
                  Retry
                </button>
              )}
            </div>
          )}

          {proposals.map((proposal) => (
            <ActionProposalCard
              key={proposal.id}
              proposal={proposal}
              resolving={resolvingProposalIds.has(proposal.id)}
              onResolve={(status) =>
                onResolveProposal(message.id, proposal.id, status)
              }
            />
          ))}

          {message.deepLink && (
            <div className="mt-2.5">
              <Link
                href={message.deepLink.href}
                className="inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.06] px-2.5 py-1 font-mono text-[11px] text-primary transition-colors hover:border-primary/45 hover:bg-primary/12"
              >
                {message.deepLink.label}
                <span aria-hidden>→</span>
              </Link>
            </div>
          )}
        </motion.div>
      )}

      <time
        dateTime={new Date(message.createdAt).toISOString()}
        className="px-0.5 font-mono text-[10px] text-muted-foreground/60 tabular-nums"
      >
        {formatMessageTime(message.createdAt)}
      </time>

      {!isUser && message.text && !isStreaming && (
        <div className="flex items-center gap-0.5">
          <CopyButton text={message.text} />
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable.
    }
  }

  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      aria-label={copied ? "Copied" : "Copy message"}
      title={copied ? "Copied" : "Copy"}
      onClick={handleCopy}
      className="size-7 text-muted-foreground hover:text-foreground"
    >
      {copied ? (
        <Check className="size-3.5 text-primary" strokeWidth={1.8} />
      ) : (
        <Copy01 className="size-3.5" strokeWidth={1.6} />
      )}
    </Button>
  );
}
