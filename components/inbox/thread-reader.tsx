"use client";

import { useRef, useState, type RefObject } from "react";
import Link from "next/link";
import {
  ArchiveIcon,
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  CopyIcon,
  ForwardIcon,
  Link2Icon,
  Loader2Icon,
  MailIcon,
  MailOpenIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PrinterIcon,
  ReplyAllIcon,
  ReplyIcon,
  RotateCcwIcon,
  SendIcon,
  SparklesIcon,
  StarIcon,
  TagIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { SequenceStatusPill } from "@/components/inbox/sequence-status-pill";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  computeReminderPresetIso,
  computeSchedulePresetIso,
  computeSnoozePresetIso,
  customDateToUtcIso,
  formatInboxDateTime,
  REMINDER_PRESET_OPTIONS,
  SCHEDULE_PRESET_OPTIONS,
  SNOOZE_PRESET_OPTIONS,
} from "@/lib/gmail/time";
import type {
  GmailHealthView,
  InboxMessageView,
  InboxThreadView,
  InboxVoiceStyle,
  OpportunitySummaryOption,
  QuickAttachmentOption,
} from "@/lib/gmail/types";
import { PIPELINE_COLUMNS, type KanbanStage } from "@/lib/pipeline/data";
import { cn } from "@/lib/utils";

export type ReplyMode = "reply" | "reply-all" | "forward";

const VOICE_STYLES: InboxVoiceStyle[] = ["Crisp", "Warm", "Executive"];

function MessageItem({
  message,
  timezone,
  defaultOpen,
}: {
  message: InboxMessageView;
  timezone: string;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const formattedTime = message.isScheduled
    ? `Scheduled · ${formatInboxDateTime(message.sentAt, timezone)}`
    : formatInboxDateTime(message.sentAt, timezone);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full cursor-pointer items-center justify-between gap-4 border-b border-border/50 py-3 text-left transition-colors hover:bg-muted/20"
      >
        <div className="flex min-w-0 items-baseline gap-2.5">
          <span className="shrink-0 text-xs font-medium text-foreground">
            {message.senderName}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {message.body.replace(/\s+/g, " ").slice(0, 90)}
          </span>
        </div>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
          {formattedTime}
        </span>
      </button>
    );
  }

  return (
    <article className="border-b border-border/50 py-5 last:border-b-0">
      <div className="flex items-start justify-between gap-4">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="flex min-w-0 cursor-pointer flex-col gap-0.5 text-left"
        >
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-[13px] font-medium text-foreground">
              {message.senderName}
            </span>
            {message.senderEmail ? (
              <span className="font-mono text-[11px] text-muted-foreground/80">
                {message.senderEmail}
              </span>
            ) : null}
            {message.isBounce ? (
              <span className="rounded-sm border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-destructive">
                Bounce / DSN
              </span>
            ) : null}
          </div>
          {message.to.length || message.cc.length ? (
            <div className="font-mono text-[10px] text-muted-foreground/70">
              {message.to.length ? `to ${message.to.join(", ")}` : null}
              {message.cc.length ? ` · cc ${message.cc.join(", ")}` : null}
            </div>
          ) : null}
        </button>

        <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
          {formattedTime}
        </span>
      </div>

      {/* Plain-text safe rendering (zero dangerouslySetInnerHTML XSS risk) */}
      <div className="mt-4 whitespace-pre-wrap break-words text-[13.5px] leading-[1.72] text-foreground/90">
        {message.body}
      </div>

      {message.attachments.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {message.attachments.map((att) => (
            <a
              key={att.id}
              href={`/api/inbox/attachments/${encodeURIComponent(att.id)}`}
              download={att.name}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-border/70 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <PaperclipIcon className="size-3 text-primary" />
              <span className="text-foreground">{att.name}</span>
              <span className="text-[10px]">{att.size}</span>
            </a>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function ThreadReaderBody({
  thread,
  allLabels,
  opportunities,
  quickAttachments,
  timezone,
  replyMode,
  onReplyModeChange,
  replyInputRef,
  labelsMenuOpen,
  onLabelsMenuOpenChange,
  onBack,
  onToggleStar,
  onToggleUnread,
  onToggleArchive,
  onSnooze,
  onUnsnooze,
  onCancelSchedule,
  onSequenceAction,
  onToggleLabel,
  onCreateLabel,
  onTrash,
  onRestore,
  onDeleteForever,
  onToggleNeedsReply,
  onStageChange,
  onLinkOpportunity,
  onApplyDetectedStage,
  onSendReply,
  onSaveReplyDraft,
  onOpenDraftEditor,
  onOpenShortcuts,
}: {
  thread: InboxThreadView;
  allLabels: string[];
  opportunities: OpportunitySummaryOption[];
  quickAttachments: QuickAttachmentOption[];
  timezone: string;
  replyMode: ReplyMode;
  onReplyModeChange: (mode: ReplyMode) => void;
  replyInputRef: RefObject<HTMLTextAreaElement | null>;
  labelsMenuOpen: boolean;
  onLabelsMenuOpenChange: (open: boolean) => void;
  onBack: () => void;
  onToggleStar: () => void;
  onToggleUnread: () => void;
  onToggleArchive: () => void;
  onSnooze: (untilIso: string, label: string) => void;
  onUnsnooze: () => void;
  onCancelSchedule: () => void;
  onSequenceAction: (action: "pause" | "resume" | "cancel") => void;
  onToggleLabel: (label: string) => void;
  onCreateLabel: (label: string) => void;
  onTrash: () => void;
  onRestore: () => void;
  onDeleteForever: () => void;
  onToggleNeedsReply: () => void;
  onStageChange: (stage: KanbanStage) => void;
  onLinkOpportunity: (opp: OpportunitySummaryOption) => void;
  onApplyDetectedStage: () => void;
  onSendReply: (params: {
    body: string;
    mode: ReplyMode;
    to: string[];
    cc: string[];
    bcc: string[];
    attachments: QuickAttachmentOption[];
    followUpRemindAt: string | null;
    scheduledFor: string | null;
  }) => Promise<boolean>;
  onSaveReplyDraft: (body: string) => Promise<boolean>;
  onOpenDraftEditor: (draft: InboxThreadView) => void;
  onOpenShortcuts: () => void;
}) {
  const [replyDraft, setReplyDraft] = useState("");
  const [forwardTo, setForwardTo] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(
    replyMode === "reply-all" && thread.cc.length > 0
  );
  const [ccRaw, setCcRaw] = useState(thread.cc.join(", "));
  const [bccRaw, setBccRaw] = useState("");
  const [attachments, setAttachments] = useState<QuickAttachmentOption[]>([]);
  const [followUpRemindAt, setFollowUpRemindAt] = useState<string | null>(null);
  const [followUpLabel, setFollowUpLabel] = useState<string | null>(null);
  const [customReminderDate, setCustomReminderDate] = useState("");
  const [voiceStyle, setVoiceStyle] = useState<InboxVoiceStyle>("Crisp");
  const [aiDrafting, setAiDrafting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [newLabelDraft, setNewLabelDraft] = useState("");
  const [copiedEmail, setCopiedEmail] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const threadLabels = thread.labels ?? [];

  function switchMode(mode: ReplyMode) {
    onReplyModeChange(mode);
    if (mode === "reply-all" && thread.cc.length > 0) {
      setShowCcBcc(true);
      setCcRaw(thread.cc.join(", "));
    }
    if (mode === "forward" && !replyDraft.trim() && thread.messages.length > 0) {
      const latest = thread.messages[thread.messages.length - 1];
      setReplyDraft(
        `\n\n---------- Forwarded message ----------\nFrom: ${latest.senderName} <${latest.senderEmail}>\nDate: ${formatInboxDateTime(latest.sentAt, timezone)}\nSubject: ${thread.subject}\n\n${latest.body}`
      );
    }
    replyInputRef.current?.focus();
  }

  async function requestAiDraft(style: InboxVoiceStyle) {
    setVoiceStyle(style);
    setAiDrafting(true);
    setReplyError(null);
    try {
      const res = await fetch("/api/inbox/ai-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: thread.id,
          voiceStyle: style,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        draft?: string;
        error?: string;
      };
      if (res.ok && data.draft) {
        setReplyDraft(data.draft);
        replyInputRef.current?.focus();
      } else if (thread.suggestedDraft) {
        setReplyDraft(thread.suggestedDraft);
        if (data.error) setReplyError(data.error);
      } else {
        setReplyError(data.error || "Could not generate AI reply.");
      }
    } catch {
      if (thread.suggestedDraft) {
        setReplyDraft(thread.suggestedDraft);
      } else {
        setReplyError("Network error requesting AI draft.");
      }
    } finally {
      setAiDrafting(false);
    }
  }

  async function submit(scheduledForIso?: string) {
    const trimmed = replyDraft.trim();
    if (!trimmed || sending) return;
    const recipients =
      replyMode === "forward"
        ? forwardTo
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [thread.fromEmail].filter(Boolean);
    if (recipients.length === 0) {
      setReplyError("Recipient email is required.");
      return;
    }

    const cc = showCcBcc
      ? ccRaw
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : replyMode === "reply-all"
        ? thread.cc
        : [];
    const bcc = showCcBcc
      ? bccRaw
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    setSending(true);
    setReplyError(null);
    try {
      const ok = await onSendReply({
        body: trimmed,
        mode: replyMode,
        to: recipients,
        cc,
        bcc,
        attachments,
        followUpRemindAt,
        scheduledFor: scheduledForIso ?? null,
      });
      if (ok) {
        setReplyDraft("");
        setForwardTo("");
        setAttachments([]);
        setFollowUpRemindAt(null);
        setFollowUpLabel(null);
        setCustomReminderDate("");
      }
    } finally {
      setSending(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploading(true);
    setReplyError(null);
    try {
      for (const file of files) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/inbox/attachments/upload", {
          method: "POST",
          body: fd,
        });
        const data = (await res.json().catch(() => ({}))) as {
          id?: string;
          bucket?: string;
          path?: string;
          filename?: string;
          mimeType?: string;
          sizeBytes?: number;
          size?: string;
          kind?: "pdf" | "doc" | "md" | "file";
          error?: string;
        };
        if (!res.ok || !data.path) {
          setReplyError(data.error || "Failed to upload attachment.");
          continue;
        }
        const uploadedPath = data.path;
        setAttachments((prev) => [
          ...prev,
          {
            id: data.id ?? `att-${Date.now()}`,
            name: data.filename ?? file.name,
            size: data.size ?? "File",
            sizeBytes: data.sizeBytes ?? file.size,
            mimeType: data.mimeType ?? file.type,
            kind: data.kind ?? "file",
            storageBucket: data.bucket ?? "document-uploads",
            storagePath: uploadedPath,
            sourceLabel: "Uploaded",
          },
        ]);
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Slim Reader Action Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to list"
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
          >
            <ArrowLeftIcon className="size-3.5" />
          </button>

          {thread.opportunityId ? (
            <Link
              href={`/pipeline?card=${encodeURIComponent(thread.opportunityId)}`}
              className="truncate text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <span className="font-medium text-foreground">{thread.company}</span>
              {thread.role ? (
                <span className="hidden sm:inline"> · {thread.role}</span>
              ) : null}
            </Link>
          ) : (
            <span className="truncate text-xs font-medium text-foreground">
              {thread.company}
            </span>
          )}

          {thread.stage ? (
            <>
              <span className="text-border">·</span>
              <Select
                value={thread.stage}
                onValueChange={(val) => {
                  if (val) onStageChange(val as KanbanStage);
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="h-6 border-0 bg-transparent px-1 font-mono text-[11px] text-primary shadow-none hover:bg-muted/60 dark:bg-transparent"
                >
                  <span>{thread.stage}</span>
                </SelectTrigger>
                <SelectContent align="start">
                  {PIPELINE_COLUMNS.map((col) => (
                    <SelectItem key={col.id} value={col.id}>
                      {col.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          ) : null}

          {opportunities.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                title="Link thread to an opportunity"
                aria-label="Link role"
                className="hidden h-6 shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground sm:inline-flex"
              >
                <Link2Icon className="size-3" />
                <span>Link role</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-64 min-w-60">
                {opportunities.map((opp) => {
                  const isLinked = opp.id === thread.opportunityId;
                  return (
                    <DropdownMenuItem
                      key={opp.id}
                      className="flex cursor-pointer items-center justify-between gap-2 text-xs"
                      onClick={() => onLinkOpportunity(opp)}
                    >
                      <span className="truncate">
                        <span className="font-medium text-foreground">
                          {opp.company}
                        </span>{" "}
                        <span className="text-muted-foreground">· {opp.role}</span>
                      </span>
                      {isLinked ? (
                        <CheckIcon className="size-3 shrink-0 text-primary" />
                      ) : null}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>

        {/* Standard Email Action Icons */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title={thread.starred ? "Unstar (S)" : "Star (S)"}
            aria-label={thread.starred ? "Unstar" : "Star"}
            onClick={onToggleStar}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <StarIcon
              className={cn(
                "size-3.5",
                thread.starred && "fill-primary text-primary"
              )}
            />
          </button>

          <button
            type="button"
            title={thread.unread ? "Mark read (U)" : "Mark unread (U)"}
            aria-label={thread.unread ? "Mark read" : "Mark unread"}
            onClick={onToggleUnread}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {thread.unread ? (
              <MailOpenIcon className="size-3.5" />
            ) : (
              <MailIcon className="size-3.5" />
            )}
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger
              title="Snooze (H)"
              aria-label="Snooze thread"
              className={cn(
                "inline-flex size-7 cursor-pointer items-center justify-center rounded-sm transition-colors hover:bg-muted",
                thread.snoozedUntil
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <ClockIcon className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              {SNOOZE_PRESET_OPTIONS.map((preset) => (
                <DropdownMenuItem
                  key={preset.key}
                  className="cursor-pointer text-xs"
                  onClick={() =>
                    onSnooze(
                      computeSnoozePresetIso(preset.key, timezone),
                      preset.label
                    )
                  }
                >
                  {preset.label}
                </DropdownMenuItem>
              ))}
              {thread.snoozedUntil ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="cursor-pointer text-xs text-primary"
                    onClick={onUnsnooze}
                  >
                    Unsnooze
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu
            open={labelsMenuOpen}
            onOpenChange={onLabelsMenuOpenChange}
          >
            <DropdownMenuTrigger
              title="Labels (L)"
              aria-label="Manage labels"
              className={cn(
                "inline-flex size-7 cursor-pointer items-center justify-center rounded-sm transition-colors hover:bg-muted",
                threadLabels.length > 0
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <TagIcon className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {allLabels.map((lbl) => (
                <DropdownMenuCheckboxItem
                  key={lbl}
                  checked={threadLabels.includes(lbl)}
                  onCheckedChange={() => onToggleLabel(lbl)}
                  className="cursor-pointer text-xs"
                >
                  {lbl}
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newLabelDraft.trim();
                  if (!clean) return;
                  onCreateLabel(clean);
                  setNewLabelDraft("");
                }}
                className="flex items-center gap-1 px-1.5 py-1"
              >
                <input
                  type="text"
                  value={newLabelDraft}
                  onChange={(e) => setNewLabelDraft(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="New label…"
                  className="h-6 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newLabelDraft.trim()}
                  className="cursor-pointer font-mono text-[10px] uppercase text-primary disabled:opacity-40"
                >
                  Add
                </button>
              </form>
            </DropdownMenuContent>
          </DropdownMenu>

          {!thread.trashed ? (
            <button
              type="button"
              title={thread.archived ? "Move to inbox (E)" : "Archive (E)"}
              aria-label={thread.archived ? "Move to inbox" : "Archive"}
              onClick={onToggleArchive}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArchiveIcon className="size-3.5" />
            </button>
          ) : (
            <button
              type="button"
              title="Restore to inbox"
              aria-label="Restore to inbox"
              onClick={onRestore}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm text-primary transition-colors hover:bg-muted"
            >
              <RotateCcwIcon className="size-3.5" />
            </button>
          )}

          <button
            type="button"
            title={thread.trashed ? "Delete forever" : "Move to trash (#)"}
            aria-label={thread.trashed ? "Delete forever" : "Move to trash"}
            onClick={thread.trashed ? onDeleteForever : onTrash}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
          >
            <Trash2Icon className="size-3.5" />
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="More actions"
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <MoreHorizontalIcon className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuItem
                className="cursor-pointer text-xs"
                onClick={onToggleNeedsReply}
              >
                {thread.needsReply ? "Clear reply flag" : "Flag as needs reply"}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer text-xs"
                onClick={() => {
                  if (typeof navigator !== "undefined" && navigator.clipboard) {
                    void navigator.clipboard.writeText(thread.fromEmail);
                  }
                  setCopiedEmail(true);
                  window.setTimeout(() => setCopiedEmail(false), 1500);
                }}
              >
                <CopyIcon className="size-3.5" />
                {copiedEmail ? "Email copied" : "Copy sender email"}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer text-xs"
                onClick={() => window.print()}
              >
                <PrinterIcon className="size-3.5" />
                Print thread
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="cursor-pointer text-xs"
                onClick={onOpenShortcuts}
              >
                Keyboard shortcuts (?)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Scrollable Thread Content */}
      <div className="quiet-scrollbar flex-1 overflow-y-auto px-5 py-6 md:px-10">
        <div className="mx-auto max-w-2xl">
          {/* Subject & quiet labels + sequence pill */}
          <div className="mb-4 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-heading text-lg font-semibold tracking-tight text-foreground">
                {thread.subject}
              </h1>
              <SequenceStatusPill
                enrollment={thread.enrollment}
                timezone={timezone}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              {thread.compRange ? <span>{thread.compRange}</span> : null}
              {thread.fitScore !== null ? (
                <>
                  {thread.compRange ? <span className="opacity-40">·</span> : null}
                  <span className="text-primary">Fit {thread.fitScore}</span>
                </>
              ) : null}
              {thread.conversionScore !== null ? (
                <>
                  <span className="opacity-40">·</span>
                  <span>Convert {thread.conversionScore}</span>
                </>
              ) : null}
              {threadLabels.map((lbl) => (
                <span
                  key={lbl}
                  className="inline-flex items-center gap-1 text-foreground/80"
                >
                  <span className="opacity-40">·</span>
                  <span>#{lbl}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Inline Sequence Controls Strip */}
          {thread.enrollment &&
          ["active", "paused", "replied", "bounced"].includes(
            thread.enrollment.status
          ) ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-y border-border/60 py-2 text-xs">
              <span className="text-muted-foreground">
                {thread.enrollment.status === "active"
                  ? thread.enrollment.nextSendAt
                    ? `Active sequence · next touch ${formatInboxDateTime(thread.enrollment.nextSendAt, timezone)}`
                    : "Active multi-touch sequence (auto-stops on reply)"
                  : thread.enrollment.status === "replied"
                    ? "Reply detected — remaining follow-up touches were automatically canceled."
                    : thread.enrollment.status === "bounced"
                      ? "Bounce detected — sequence stopped and contact marked Bounced."
                      : "Sequence is currently paused."}
              </span>
              <div className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-wider">
                {thread.enrollment.status === "active" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onSequenceAction("pause")}
                      className="cursor-pointer text-primary hover:underline"
                    >
                      Pause Sequence
                    </button>
                    <button
                      type="button"
                      onClick={() => onSequenceAction("cancel")}
                      className="cursor-pointer text-destructive hover:underline"
                    >
                      Cancel Touches
                    </button>
                  </>
                ) : thread.enrollment.status === "paused" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onSequenceAction("resume")}
                      className="cursor-pointer text-primary hover:underline"
                    >
                      Resume
                    </button>
                    <button
                      type="button"
                      onClick={() => onSequenceAction("cancel")}
                      className="cursor-pointer text-destructive hover:underline"
                    >
                      Cancel Touches
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Quiet Contextual Status Strips */}
          {thread.trashed ? (
            <div className="mb-4 flex items-center justify-between border-y border-border/60 py-2 text-xs text-muted-foreground">
              <span>This conversation is in Trash.</span>
              <div className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-wider">
                <button
                  type="button"
                  onClick={onRestore}
                  className="cursor-pointer text-primary hover:underline"
                >
                  Restore
                </button>
                <button
                  type="button"
                  onClick={onDeleteForever}
                  className="cursor-pointer text-destructive hover:underline"
                >
                  Delete forever
                </button>
              </div>
            </div>
          ) : null}

          {thread.snoozedUntil ? (
            <div className="mb-4 flex items-center justify-between border-y border-primary/30 py-2 text-xs">
              <span className="text-muted-foreground">
                Snoozed until{" "}
                <strong className="font-medium text-foreground">
                  {formatInboxDateTime(thread.snoozedUntil, timezone)}
                </strong>
              </span>
              <button
                type="button"
                onClick={onUnsnooze}
                className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-primary hover:underline"
              >
                Unsnooze
              </button>
            </div>
          ) : null}

          {thread.scheduledFor ? (
            <div className="mb-4 flex items-center justify-between border-y border-primary/30 py-2 text-xs">
              <span className="text-muted-foreground">
                Scheduled to send{" "}
                <strong className="font-medium text-foreground">
                  {formatInboxDateTime(thread.scheduledFor, timezone)}
                </strong>
              </span>
              <button
                type="button"
                onClick={onCancelSchedule}
                className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-primary hover:underline"
              >
                Cancel schedule
              </button>
            </div>
          ) : null}

          {thread.detectedSignal &&
          !thread.detectedSignal.applied &&
          thread.detectedSignal.suggestedStage ? (
            <div className="mb-4 flex items-center justify-between border-y border-primary/30 py-2 text-xs">
              <span className="text-muted-foreground">
                {thread.detectedSignal.summary}
              </span>
              <button
                type="button"
                onClick={onApplyDetectedStage}
                className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-primary hover:underline"
              >
                Move to {thread.detectedSignal.suggestedStage}
              </button>
            </div>
          ) : null}

          {/* Draft preview or Message stack */}
          {thread.isDraft ? (
            <div className="space-y-4 border-t border-border/50 pt-5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Draft to{" "}
                  <strong className="font-medium text-foreground">
                    {thread.fromEmail || "(no recipient)"}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => onOpenDraftEditor(thread)}
                  className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline"
                >
                  Resume draft
                </button>
              </div>
              <p className="whitespace-pre-wrap text-[13.5px] leading-[1.72] text-foreground/85">
                {thread.draftBody || thread.snippet}
              </p>
            </div>
          ) : (
            <div>
              {thread.messages.map((msg, idx) => (
                <MessageItem
                  key={msg.id}
                  message={msg}
                  timezone={timezone}
                  defaultOpen={idx === thread.messages.length - 1}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Reply / Reply All / Forward Composer */}
      {!thread.isDraft && !thread.trashed ? (
        <div className="shrink-0 border-t border-border/60 bg-background px-5 py-3 md:px-10">
          <div className="mx-auto max-w-2xl">
            {replyError ? (
              <div className="mb-2 rounded-sm border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                {replyError}
              </div>
            ) : null}

            {/* Mode bar */}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                {(
                  [
                    { id: "reply", label: "Reply", Icon: ReplyIcon },
                    { id: "reply-all", label: "Reply all", Icon: ReplyAllIcon },
                    { id: "forward", label: "Forward", Icon: ForwardIcon },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => switchMode(id)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] uppercase tracking-wider transition-colors",
                      replyMode === id
                        ? "font-medium text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="size-3" />
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowCcBcc((s) => !s)}
                  className={cn(
                    "cursor-pointer font-mono text-[10px] uppercase tracking-wider transition-colors",
                    showCcBcc
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Cc / Bcc
                </button>
                <div className="flex items-center gap-2">
                  <div
                    role="group"
                    aria-label="AI voice style"
                    className="inline-flex items-center gap-0.5 rounded-sm border border-border/60 p-0.5"
                  >
                    {VOICE_STYLES.map((style) => (
                      <button
                        key={style}
                        type="button"
                        disabled={aiDrafting}
                        onClick={() => void requestAiDraft(style)}
                        className={cn(
                          "cursor-pointer rounded-[2px] px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider transition-colors",
                          voiceStyle === style
                            ? "bg-muted font-medium text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {style}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={aiDrafting}
                    onClick={() => void requestAiDraft(voiceStyle)}
                    className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-primary hover:underline disabled:opacity-50"
                  >
                    {aiDrafting ? (
                      <Loader2Icon className="size-3 animate-spin" />
                    ) : (
                      <SparklesIcon className="size-3" />
                    )}
                    AI draft
                  </button>
                </div>
              </div>
            </div>

            {replyMode === "forward" ? (
              <div className="mb-2 flex items-center gap-2 border-b border-border/50 pb-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  To
                </span>
                <input
                  type="text"
                  value={forwardTo}
                  onChange={(e) => setForwardTo(e.target.value)}
                  placeholder="forward@company.com"
                  className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/55 focus:outline-none"
                />
              </div>
            ) : null}

            {showCcBcc ? (
              <div className="mb-2 grid grid-cols-2 gap-3 border-b border-border/50 pb-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Cc
                  </span>
                  <input
                    type="text"
                    value={ccRaw}
                    onChange={(e) => setCcRaw(e.target.value)}
                    placeholder="cc@company.com"
                    className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/55 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Bcc
                  </span>
                  <input
                    type="text"
                    value={bccRaw}
                    onChange={(e) => setBccRaw(e.target.value)}
                    placeholder="bcc@company.com"
                    className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/55 focus:outline-none"
                  />
                </div>
              </div>
            ) : null}

            <textarea
              ref={replyInputRef}
              rows={3}
              value={replyDraft}
              onChange={(e) => setReplyDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder={
                replyMode === "forward"
                  ? "Add a note to your forwarded message…"
                  : `Reply to ${thread.fromName}…`
              }
              className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-foreground placeholder:text-muted-foreground/55 focus:outline-none"
            />

            {attachments.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pb-2">
                {attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 rounded-sm border border-border/70 px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
                  >
                    <PaperclipIcon className="size-2.5" />
                    <span className="max-w-40 truncate text-foreground">
                      {att.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((a) => a.id !== att.id)
                        )
                      }
                      className="cursor-pointer hover:text-foreground"
                    >
                      <XIcon className="size-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            {/* Composer Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
              <div className="flex items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleFileChange}
                />
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground">
                    {uploading ? (
                      <Loader2Icon className="size-3 animate-spin" />
                    ) : (
                      <PaperclipIcon className="size-3" />
                    )}
                    Attach
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-56">
                    <DropdownMenuItem
                      className="cursor-pointer text-xs"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Upload from computer…
                    </DropdownMenuItem>
                    {quickAttachments.map((att) => (
                      <DropdownMenuItem
                        key={att.id}
                        className="cursor-pointer text-xs"
                        onClick={() =>
                          setAttachments((prev) =>
                            prev.some((a) => a.id === att.id)
                              ? prev
                              : [...prev, att]
                          )
                        }
                      >
                        <span className="truncate">{att.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] uppercase tracking-wider transition-colors",
                      followUpLabel
                        ? "text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {followUpLabel ? (
                      <CheckIcon className="size-3" />
                    ) : (
                      <ClockIcon className="size-3" />
                    )}
                    <span>
                      {followUpLabel ? `Remind · ${followUpLabel}` : "Remind"}
                    </span>
                    <ChevronDownIcon className="size-2.5 opacity-60" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-52">
                    <DropdownMenuItem
                      className="flex cursor-pointer items-center justify-between text-xs"
                      onClick={() => {
                        setFollowUpRemindAt(null);
                        setFollowUpLabel(null);
                        setCustomReminderDate("");
                      }}
                    >
                      <span>Off</span>
                      {followUpLabel === null ? (
                        <CheckIcon className="size-3 text-primary" />
                      ) : null}
                    </DropdownMenuItem>
                    {REMINDER_PRESET_OPTIONS.map((preset) => (
                      <DropdownMenuItem
                        key={preset.key}
                        className="flex cursor-pointer items-center justify-between text-xs"
                        onClick={() => {
                          setFollowUpRemindAt(
                            computeReminderPresetIso(preset.key, timezone)
                          );
                          setFollowUpLabel(preset.label);
                          setCustomReminderDate("");
                        }}
                      >
                        <span>{preset.label}</span>
                        {followUpLabel === preset.label ? (
                          <CheckIcon className="size-3 text-primary" />
                        ) : null}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <div className="space-y-1 px-1.5 py-1">
                      <span className="block font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
                        Custom date
                      </span>
                      <input
                        type="date"
                        value={customReminderDate}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomReminderDate(val);
                          const iso = customDateToUtcIso(val, timezone);
                          if (iso) {
                            setFollowUpRemindAt(iso);
                            setFollowUpLabel(val);
                          }
                        }}
                        className="h-7 w-full rounded-sm border border-border/70 bg-transparent px-2 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>

                {replyDraft.trim() ? (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={async () => {
                      const saved = await onSaveReplyDraft(replyDraft.trim());
                      if (saved) setReplyDraft("");
                    }}
                    className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    Save draft
                  </button>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    disabled={
                      sending ||
                      !replyDraft.trim() ||
                      (replyMode === "forward" && !forwardTo.trim())
                    }
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border/70 px-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ClockIcon className="size-3" />
                    Schedule
                    <ChevronDownIcon className="size-3 opacity-60" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-44">
                    {SCHEDULE_PRESET_OPTIONS.map((opt) => (
                      <DropdownMenuItem
                        key={opt.key}
                        className="cursor-pointer text-xs"
                        onClick={() =>
                          void submit(computeSchedulePresetIso(opt.key, timezone))
                        }
                      >
                        {opt.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>

                <button
                  type="button"
                  disabled={
                    sending ||
                    !replyDraft.trim() ||
                    (replyMode === "forward" && !forwardTo.trim())
                  }
                  onClick={() => void submit()}
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3 font-mono text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {sending ? (
                    <Loader2Icon className="size-3 animate-spin" />
                  ) : (
                    <SendIcon className="size-3" />
                  )}
                  Send
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ThreadReader(props: {
  thread: InboxThreadView | null;
  gmail: GmailHealthView;
  hasAnyThreads: boolean;
  allLabels: string[];
  opportunities: OpportunitySummaryOption[];
  quickAttachments: QuickAttachmentOption[];
  timezone: string;
  replyMode: ReplyMode;
  onReplyModeChange: (mode: ReplyMode) => void;
  replyInputRef: RefObject<HTMLTextAreaElement | null>;
  labelsMenuOpen: boolean;
  onLabelsMenuOpenChange: (open: boolean) => void;
  onBack: () => void;
  onToggleStar: () => void;
  onToggleUnread: () => void;
  onToggleArchive: () => void;
  onSnooze: (untilIso: string, label: string) => void;
  onUnsnooze: () => void;
  onCancelSchedule: () => void;
  onSequenceAction: (action: "pause" | "resume" | "cancel") => void;
  onToggleLabel: (label: string) => void;
  onCreateLabel: (label: string) => void;
  onTrash: () => void;
  onRestore: () => void;
  onDeleteForever: () => void;
  onToggleNeedsReply: () => void;
  onStageChange: (stage: KanbanStage) => void;
  onLinkOpportunity: (opp: OpportunitySummaryOption) => void;
  onApplyDetectedStage: () => void;
  onSendReply: (params: {
    body: string;
    mode: ReplyMode;
    to: string[];
    cc: string[];
    bcc: string[];
    attachments: QuickAttachmentOption[];
    followUpRemindAt: string | null;
    scheduledFor: string | null;
  }) => Promise<boolean>;
  onSaveReplyDraft: (body: string) => Promise<boolean>;
  onOpenDraftEditor: (draft: InboxThreadView) => void;
  onOpenShortcuts: () => void;
  onOpenCompose: () => void;
  onOpenOutboundQueue: () => void;
}) {
  if (!props.thread) {
    const gmailConnected = props.gmail.status === "connected";
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="flex size-10 items-center justify-center rounded-sm border border-border/70 bg-muted/40 text-primary">
          <MailIcon className="size-4" />
        </div>
        <div className="space-y-1">
          <p className="font-heading text-sm font-semibold text-foreground">
            {props.hasAnyThreads
              ? "Select a conversation"
              : gmailConnected
                ? "Your inbox is all clear"
                : "No synced conversations yet"}
          </p>
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
            {props.hasAnyThreads
              ? "Pick a thread on the left to read messages, apply stage moves, or draft a ZDR AI reply."
              : gmailConnected
                ? "Recruiter replies and outbound threads will appear here as they sync. Review ready-to-send drafts in your Outbound Queue."
                : "Connect Gmail in the banner above to sync recruiter replies and auto-stop sequences, or stage warm outreach from Jobs and Network."}
          </p>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={props.onOpenOutboundQueue}
            className="inline-flex h-8 cursor-pointer items-center rounded-sm bg-primary px-3 font-mono text-[10.5px] font-medium uppercase tracking-wider text-primary-foreground hover:opacity-90"
          >
            Open Outbound Queue
          </button>
          <button
            type="button"
            onClick={props.onOpenCompose}
            className="inline-flex h-8 cursor-pointer items-center rounded-sm border border-border/70 px-3 font-mono text-[10.5px] uppercase tracking-wider text-foreground hover:bg-muted"
          >
            Compose
          </button>
        </div>
      </div>
    );
  }

  return (
    <ThreadReaderBody
      key={props.thread.id}
      {...props}
      thread={props.thread}
    />
  );
}
