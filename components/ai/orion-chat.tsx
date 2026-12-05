"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Check,
  Copy01,
  Paperclip,
  Plus,
  XClose,
} from "@untitledui/icons";
import { ArrowRight, AtSign, Briefcase, FileText } from "lucide-react";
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
import { COMPOSER_RING, SendButton } from "@/components/ai/composer";
import { ModelPicker } from "@/components/ai/model-picker";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { useTextareaAutoGrow } from "@/components/ai/use-composer-shape";
import type {
  UiChatMessage,
  UiConversation,
} from "@/components/ai/orion-conversation-list";
import {
  DEFAULT_MODEL_CHOICE,
  type ModelChoice,
} from "@/lib/ai/model-choice";
import {
  CANONICAL_OPPORTUNITIES,
  CANONICAL_RESUME_VARIANTS,
} from "@/lib/bagchase/canonical";

export interface OrionContextItem {
  id: string;
  kind: "opportunity" | "resume";
  label: string;
  shortLabel: string;
  meta: string;
}

export type ProposalStatus = "pending" | "approved" | "dismissed";

export interface OrionActionProposal {
  id: string;
  kind: "pipeline" | "inbox" | "resume" | "memory" | "network";
  label: string;
  detail: string;
  status: ProposalStatus;
  deepLinkLabel?: string;
  deepLinkHref?: string;
}

export interface OrionChatMessage extends UiChatMessage {
  contextItems?: OrionContextItem[];
  proposal?: OrionActionProposal;
}

export interface OrionConversation extends UiConversation {
  messages: OrionChatMessage[];
}

const OPPORTUNITY_CONTEXT_ITEMS: OrionContextItem[] =
  CANONICAL_OPPORTUNITIES.map((opp) => ({
    id: opp.id,
    kind: "opportunity",
    label: `${opp.company} · ${opp.role}`,
    shortLabel: opp.company,
    meta: `${opp.stage} · ${opp.matchScore}%`,
  }));

const RESUME_CONTEXT_ITEMS: OrionContextItem[] = CANONICAL_RESUME_VARIANTS.map(
  (variant) => ({
    id: variant.id,
    kind: "resume",
    label: `${variant.name} (${variant.version})`,
    shortLabel: `${variant.shortName} ${variant.version}`,
    meta: variant.isDefault ? "Default" : variant.version,
  })
);

const STARTER_PROMPTS = [
  {
    tag: "Jobs",
    prompt: "Triage my overnight high-match jobs",
  },
  {
    tag: "Interview",
    prompt: "Prep me for Friday's Anthropic final loop",
  },
  {
    tag: "Offer",
    prompt: "Draft a negotiation reply to Stripe's offer",
  },
  {
    tag: "Network",
    prompt: "Find warm LinkedIn intro paths at Cursor",
  },
] as const;

const PROPOSAL_KIND_LABEL: Record<OrionActionProposal["kind"], string> = {
  pipeline: "Pipeline",
  inbox: "Inbox",
  resume: "Resumes",
  memory: "Memory",
  network: "Network",
};

const ORION_COMPOSER_SHELL =
  "w-full rounded-lg border border-border/80 bg-background px-3 pt-3.5 pb-2 " +
  COMPOSER_RING;

const ORION_COMPOSER_TEXTAREA =
  "block max-h-60 min-h-[2.625rem] w-full resize-none bg-transparent " +
  "px-2 py-0 text-[0.9375rem]/[1.45] text-primary-text outline-none " +
  "placeholder:text-tertiary-text";

const ORION_SEND_BUTTON_CLASS =
  "size-9 [&_svg:not([class*='size-'])]:size-[18px]";

const CHAT_BODY_CLASS = "text-[14.5px] leading-relaxed whitespace-pre-wrap";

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

interface Attachment {
  key: string;
  file: File;
}

interface OrionChatProps {
  conversation: OrionConversation;
  onSendMessage: (
    text: string,
    attachmentNames: string[],
    contextItems: OrionContextItem[]
  ) => void;
  onResolveProposal: (messageId: string, status: ProposalStatus) => void;
  firstName?: string;
}

export function OrionChat({
  conversation,
  onSendMessage,
  onResolveProposal,
  firstName,
}: OrionChatProps) {
  const [modelChoice, setModelChoice] =
    useState<ModelChoice>(DEFAULT_MODEL_CHOICE);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [contextItems, setContextItems] = useState<OrionContextItem[]>([]);
  const greeting = useGreeting();
  const prefersReducedMotion = useReducedMotion();

  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const bottomSpacerRef = useRef<HTMLDivElement>(null);
  const pinnedUserIdRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const diskInputRef = useRef<HTMLInputElement>(null);
  const diskIdRef = useRef(0);

  const messages = conversation.messages;
  const hasMessages = messages.length > 0;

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

  function addDiskFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const next = Array.from(list).map((file) => ({
      key: `disk-${diskIdRef.current++}`,
      file,
    }));
    setAttachments((prev) => [...prev, ...next]);
  }

  function removeAttachment(key: string) {
    setAttachments((prev) => prev.filter((a) => a.key !== key));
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
    const text = (overrideText ?? input).trim();
    if (!text && attachments.length === 0 && contextItems.length === 0) return;
    onSendMessage(
      text,
      attachments.map((a) => a.file.name),
      contextItems
    );
    setInput("");
    setAttachments([]);
    setContextItems([]);
  }

  const canSend =
    input.trim().length > 0 ||
    attachments.length > 0 ||
    contextItems.length > 0;

  const hasComposerChips = contextItems.length > 0 || attachments.length > 0;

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
      {attachments.map((a) => (
        <span
          key={a.key}
          className="ty-caption flex items-center gap-1 rounded-sm border border-border/80 bg-background-subtle py-0.5 pr-1 pl-2 text-primary-text"
        >
          <Paperclip className="size-3.5 text-tertiary-text" strokeWidth={1.6} />
          <span className="max-w-[180px] truncate">{a.file.name}</span>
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
    </div>
  );

  const composerFooter = (
    <div className="mt-1 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Upload from disk"
          title="Upload file"
          onClick={() => diskInputRef.current?.click()}
        >
          <Plus strokeWidth={1.6} />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label="Attach CRM context"
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-sm border px-2 font-mono text-[11px] transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring",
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
            className="w-72 rounded-sm border border-border p-1"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                <Briefcase className="size-3" />
                Opportunities
              </DropdownMenuLabel>
              {OPPORTUNITY_CONTEXT_ITEMS.map((item) => {
                const isSelected = contextItems.some((c) => c.id === item.id);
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
              })}
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                <FileText className="size-3" />
                Resume Variants
              </DropdownMenuLabel>
              {RESUME_CONTEXT_ITEMS.map((item) => {
                const isSelected = contextItems.some((c) => c.id === item.id);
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
              })}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex items-center gap-2.5">
        <ModelPicker
          value={modelChoice}
          onChange={setModelChoice}
          className="h-9"
        />
        <SendButton
          onClick={() => handleSend()}
          disabled={!canSend}
          className={ORION_SEND_BUTTON_CLASS}
        />
      </div>
    </div>
  );

  const fileInput = (
    <input
      ref={diskInputRef}
      type="file"
      multiple
      className="hidden"
      onChange={(e) => {
        addDiskFiles(e.target.files);
        e.target.value = "";
      }}
    />
  );

  if (!hasMessages) {
    return (
      <div className="relative flex h-full min-h-0 flex-1 flex-col bg-background-surface">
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
                {CANONICAL_OPPORTUNITIES.length} active roles ·{" "}
                {CANONICAL_RESUME_VARIANTS.length} resume variants · attach any
                entity with @ Context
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
                  placeholder="Ask Orion to triage jobs, prep an interview, or draft a follow-up…"
                  className={ORION_COMPOSER_TEXTAREA}
                />
                {composerFooter}
                {fileInput}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    onClick={() => handleSend(item.prompt)}
                    className="group flex flex-col items-start gap-1.5 rounded-sm border border-border/75 bg-card/60 px-3.5 py-3 text-left transition-colors hover:border-primary/40 hover:bg-accent/45"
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
    <div className="relative flex h-full min-h-0 flex-1 flex-col bg-background-surface">
      <div
        ref={scrollerRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-48"
      >
        <div className="mx-auto w-full max-w-3xl">
          <div ref={contentRef} className="relative flex flex-col gap-6">
            {messages.map((m) => (
              <div key={m.id} data-mid={m.id} className="flex flex-col gap-2">
                <MessageBubble
                  message={m}
                  prefersReducedMotion={Boolean(prefersReducedMotion)}
                  onResolveProposal={onResolveProposal}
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

function ActionProposalCard({
  proposal,
  onResolve,
}: {
  proposal: OrionActionProposal;
  onResolve: (status: ProposalStatus) => void;
}) {
  const isApproved = proposal.status === "approved";
  const isDismissed = proposal.status === "dismissed";

  return (
    <div
      className={cn(
        "mt-2.5 w-full rounded-sm border px-3.5 py-3 transition-colors",
        isApproved && "border-primary/35 bg-primary/[0.06]",
        isDismissed && "border-border/55 bg-muted/30 opacity-75",
        !isApproved && !isDismissed && "border-border/80 bg-card/70"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          <span
            className={cn(
              "size-1.5 rounded-full",
              isApproved
                ? "bg-primary"
                : isDismissed
                  ? "bg-muted-foreground/50"
                  : "bg-primary/80"
            )}
            aria-hidden
          />
          <span>Proposed action</span>
          <span className="text-border">·</span>
          <span>{PROPOSAL_KIND_LABEL[proposal.kind]}</span>
        </div>

        {isApproved && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-primary">
            <Check className="size-3" strokeWidth={2.2} />
            Approved
          </span>
        )}
        {isDismissed && (
          <span className="font-mono text-[11px] text-muted-foreground">
            Dismissed
          </span>
        )}
      </div>

      <p className="mt-1.5 text-[13.5px] font-medium text-foreground">
        {proposal.label}
      </p>
      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
        {proposal.detail}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {proposal.status === "pending" ? (
          <>
            <button
              type="button"
              onClick={() => onResolve("approved")}
              className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <Check className="size-3.5" strokeWidth={2} />
              Approve
            </button>
            <button
              type="button"
              onClick={() => onResolve("dismissed")}
              className="inline-flex items-center rounded-sm border border-border bg-transparent px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              Dismiss
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => onResolve("pending")}
            className="font-mono text-[11px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
          >
            Undo
          </button>
        )}

        {proposal.deepLinkHref && proposal.deepLinkLabel && (
          <Link
            href={proposal.deepLinkHref}
            className="ml-auto inline-flex items-center gap-1 font-mono text-[11px] text-primary transition-colors hover:underline"
          >
            {proposal.deepLinkLabel}
            <span aria-hidden>→</span>
          </Link>
        )}
      </div>
    </div>
  );
}

function MessageBubble({
  message,
  prefersReducedMotion,
  onResolveProposal,
}: {
  message: OrionChatMessage;
  prefersReducedMotion: boolean;
  onResolveProposal: (messageId: string, status: ProposalStatus) => void;
}) {
  const isUser = message.role === "user";
  const attachments = message.attachments ?? [];
  const contextItems = message.contextItems ?? [];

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
          {attachments.map((a, i) => (
            <span
              key={i}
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

      {isUser
        ? message.text && (
            <div className="max-w-[85%] rounded-lg border border-border/70 bg-background-subtle px-3.5 py-2 text-primary-text">
              <div className={CHAT_BODY_CLASS}>{message.text}</div>
            </div>
          )
        : message.text && (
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
              <div className={CHAT_BODY_CLASS}>{message.text}</div>
              {message.proposal && (
                <ActionProposalCard
                  proposal={message.proposal}
                  onResolve={(status) => onResolveProposal(message.id, status)}
                />
              )}
            </motion.div>
          )}

      <time
        dateTime={new Date(message.createdAt).toISOString()}
        className="px-0.5 font-mono text-[10px] text-muted-foreground/60 tabular-nums"
      >
        {formatMessageTime(message.createdAt)}
      </time>

      {!isUser && message.text && (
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

  const label = copied ? "Copied" : "Copy";
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={label}
      title={label}
      className="flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-tertiary-text transition-colors hover:bg-background-hover hover:text-primary-text"
    >
      {copied ? (
        <Check className="size-3.5 text-data-accent" strokeWidth={1.8} />
      ) : (
        <Copy01 className="size-3.5" strokeWidth={1.6} />
      )}
    </button>
  );
}
