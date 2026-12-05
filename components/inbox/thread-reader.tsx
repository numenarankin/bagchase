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
  MailIcon,
  MailOpenIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PrinterIcon,
  ReplyAllIcon,
  ReplyIcon,
  RotateCcwIcon,
  SendIcon,
  StarIcon,
  TagIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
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
  INITIAL_PIPELINE_CARDS,
  PIPELINE_COLUMNS,
  type KanbanStage,
  type PipelineCard,
} from "@/lib/pipeline/data";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import {
  buildVoiceDraft,
  QUICK_ATTACHMENTS,
  type EmailAttachment,
  type EmailMessage,
  type EmailThread,
  type InboxVoiceStyle,
} from "@/lib/inbox/data";
import { cn } from "@/lib/utils";

export type ReplyMode = "reply" | "reply-all" | "forward";

const SNOOZE_PRESETS = [
  "Later today, 4:00 PM",
  "Tomorrow, 9:00 AM",
  "Next Monday, 9:00 AM",
];

const SCHEDULE_PRESETS = [
  "In 2 hours",
  "Tomorrow, 8:00 AM",
  "Monday, 9:00 AM",
];

const REMINDER_PRESETS = ["Tomorrow", "In 2 days", "Next Monday"] as const;

const VOICE_STYLES: InboxVoiceStyle[] = ["Crisp", "Warm", "Technical"];

function formatCustomDate(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return iso;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function downloadAttachmentStub(att: EmailAttachment) {
  const blob = new Blob([`Attachment: ${att.name} (${att.size})\n`], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = att.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function MessageItem({
  message,
  defaultOpen,
}: {
  message: EmailMessage;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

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
          {message.timestamp}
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
            <span className="font-mono text-[11px] text-muted-foreground/80">
              {message.senderEmail}
            </span>
          </div>
          {message.to?.length || message.cc?.length ? (
            <div className="font-mono text-[10px] text-muted-foreground/70">
              {message.to?.length ? `to ${message.to.join(", ")}` : null}
              {message.cc?.length ? ` · cc ${message.cc.join(", ")}` : null}
            </div>
          ) : null}
        </button>

        <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
          {message.timestamp}
        </span>
      </div>

      <div className="mt-4 whitespace-pre-wrap text-[13.5px] leading-[1.72] text-foreground/90">
        {message.body}
      </div>

      {message.attachments && message.attachments.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {message.attachments.map((att) => (
            <button
              key={att.id}
              type="button"
              onClick={() => downloadAttachmentStub(att)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-border/70 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <PaperclipIcon className="size-3 text-primary" />
              <span className="text-foreground">{att.name}</span>
              <span className="text-[10px]">{att.size}</span>
            </button>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function ThreadReaderBody({
  thread,
  allLabels,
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
  thread: EmailThread;
  allLabels: string[];
  replyMode: ReplyMode;
  onReplyModeChange: (mode: ReplyMode) => void;
  replyInputRef: RefObject<HTMLTextAreaElement | null>;
  labelsMenuOpen: boolean;
  onLabelsMenuOpenChange: (open: boolean) => void;
  onBack: () => void;
  onToggleStar: () => void;
  onToggleUnread: () => void;
  onToggleArchive: () => void;
  onSnooze: (until: string) => void;
  onUnsnooze: () => void;
  onCancelSchedule: () => void;
  onToggleLabel: (label: string) => void;
  onCreateLabel: (label: string) => void;
  onTrash: () => void;
  onRestore: () => void;
  onDeleteForever: () => void;
  onToggleNeedsReply: () => void;
  onStageChange: (stage: KanbanStage) => void;
  onLinkOpportunity: (card: PipelineCard) => void;
  onApplyDetectedStage: () => void;
  onSendReply: (params: {
    body: string;
    mode: ReplyMode;
    to: string[];
    cc: string[];
    bcc: string[];
    attachments: EmailAttachment[];
    followUpReminder: string | null;
    scheduledFor?: string | null;
  }) => void;
  onSaveReplyDraft: (body: string) => void;
  onOpenDraftEditor: (draft: EmailThread) => void;
  onOpenShortcuts: () => void;
}) {
  const [replyDraft, setReplyDraft] = useState("");
  const [forwardTo, setForwardTo] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(
    replyMode === "reply-all" && Boolean(thread.cc?.length)
  );
  const [ccRaw, setCcRaw] = useState((thread.cc ?? []).join(", "));
  const [bccRaw, setBccRaw] = useState("");
  const [attachments, setAttachments] = useState<EmailAttachment[]>([]);
  const [followUpReminder, setFollowUpReminder] = useState<string | null>(null);
  const [customReminderDate, setCustomReminderDate] = useState("");
  const [voiceStyle, setVoiceStyle] = useState<InboxVoiceStyle>("Crisp");
  const [newLabelDraft, setNewLabelDraft] = useState("");
  const [copiedEmail, setCopiedEmail] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const threadLabels = thread.labels ?? [];

  function switchMode(mode: ReplyMode) {
    onReplyModeChange(mode);
    if (mode === "reply-all" && thread.cc?.length) {
      setShowCcBcc(true);
      setCcRaw(thread.cc.join(", "));
    }
    if (mode === "forward" && !replyDraft.trim() && thread.messages.length > 0) {
      const latest = thread.messages[thread.messages.length - 1];
      setReplyDraft(
        `\n\n---------- Forwarded message ----------\nFrom: ${latest.senderName} <${latest.senderEmail}>\nDate: ${latest.timestamp}\nSubject: ${thread.subject}\n\n${latest.body}`
      );
    }
    replyInputRef.current?.focus();
  }

  function submit(scheduledFor?: string) {
    const trimmed = replyDraft.trim();
    if (!trimmed) return;
    const recipients =
      replyMode === "forward"
        ? forwardTo
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [thread.fromEmail];
    if (replyMode === "forward" && recipients.length === 0) return;

    const cc = showCcBcc
      ? ccRaw
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : replyMode === "reply-all"
        ? (thread.cc ?? [])
        : [];
    const bcc = showCcBcc
      ? bccRaw
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    onSendReply({
      body: trimmed,
      mode: replyMode,
      to: recipients,
      cc,
      bcc,
      attachments,
      followUpReminder,
      scheduledFor: scheduledFor ?? null,
    });
    setReplyDraft("");
    setForwardTo("");
    setAttachments([]);
    setFollowUpReminder(null);
    setCustomReminderDate("");
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const added: EmailAttachment[] = files.map((f) => ({
      id: `att-${Date.now()}-${f.name}`,
      name: f.name,
      size: `${Math.max(1, Math.round(f.size / 1024))} KB`,
      kind: f.name.endsWith(".pdf") ? "pdf" : "file",
    }));
    setAttachments((prev) => [...prev, ...added]);
    e.target.value = "";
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

          <Link
            href={bagchaseHref.pipeline(thread.opportunityId)}
            className="truncate text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <span className="font-medium text-foreground">{thread.company}</span>
            <span className="hidden sm:inline"> · {thread.role}</span>
          </Link>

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

          <DropdownMenu>
            <DropdownMenuTrigger
              title="Link thread to another role"
              aria-label="Link role"
              className="hidden h-6 shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground sm:inline-flex"
            >
              <Link2Icon className="size-3" />
              <span>Link role</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-64 min-w-60">
              {INITIAL_PIPELINE_CARDS.map((card) => {
                const isLinked = card.id === thread.opportunityId;
                return (
                  <DropdownMenuItem
                    key={card.id}
                    className="flex cursor-pointer items-center justify-between gap-2 text-xs"
                    onClick={() => onLinkOpportunity(card)}
                  >
                    <span className="truncate">
                      <span className="font-medium text-foreground">
                        {card.company}
                      </span>{" "}
                      <span className="text-muted-foreground">· {card.role}</span>
                    </span>
                    {isLinked ? (
                      <CheckIcon className="size-3 shrink-0 text-primary" />
                    ) : null}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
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

          {/* Snooze menu */}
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
              {SNOOZE_PRESETS.map((preset) => (
                <DropdownMenuItem
                  key={preset}
                  className="cursor-pointer text-xs"
                  onClick={() => onSnooze(preset)}
                >
                  {preset}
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

          {/* Labels menu */}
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
          {/* Subject & quiet labels */}
          <div className="mb-4 space-y-2">
            <h1 className="font-heading text-lg font-semibold tracking-tight text-foreground">
              {thread.subject}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              <span>{thread.compRange}</span>
              <span className="opacity-40">·</span>
              <span className="text-primary">{thread.matchScore}% match</span>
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
                  {thread.snoozedUntil}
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
                  {thread.scheduledFor}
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
                    {thread.fromEmail}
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
                  defaultOpen={idx === thread.messages.length - 1}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Minimalist Full-Featured Reply / Reply All / Forward Composer */}
      {!thread.isDraft && !thread.trashed ? (
        <div className="shrink-0 border-t border-border/60 bg-background px-5 py-3 md:px-10">
          <div className="mx-auto max-w-2xl">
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
                {thread.suggestedDraft ? (
                  <div className="flex items-center gap-2">
                    <div
                      role="group"
                      aria-label="Mirror voice style"
                      className="inline-flex items-center gap-0.5 rounded-sm border border-border/60 p-0.5"
                    >
                      {VOICE_STYLES.map((style) => (
                        <button
                          key={style}
                          type="button"
                          onClick={() => {
                            setVoiceStyle(style);
                            if (replyDraft.trim()) {
                              setReplyDraft(buildVoiceDraft(thread, style));
                            }
                          }}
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
                      onClick={() => {
                        setReplyDraft(buildVoiceDraft(thread, voiceStyle));
                        replyInputRef.current?.focus();
                      }}
                      className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-primary hover:underline"
                    >
                      Use AI draft
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Optional Forward To / Cc / Bcc lines */}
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
                  submit();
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
                    <PaperclipIcon className="size-3" />
                    Attach
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-56">
                    <DropdownMenuItem
                      className="cursor-pointer text-xs"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Upload from computer…
                    </DropdownMenuItem>
                    {QUICK_ATTACHMENTS.map((att) => (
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
                      followUpReminder
                        ? "text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {followUpReminder ? (
                      <CheckIcon className="size-3" />
                    ) : (
                      <ClockIcon className="size-3" />
                    )}
                    <span>
                      {followUpReminder
                        ? `Remind · ${followUpReminder}`
                        : "Remind"}
                    </span>
                    <ChevronDownIcon className="size-2.5 opacity-60" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-52">
                    <DropdownMenuItem
                      className="flex cursor-pointer items-center justify-between text-xs"
                      onClick={() => {
                        setFollowUpReminder(null);
                        setCustomReminderDate("");
                      }}
                    >
                      <span>Off</span>
                      {followUpReminder === null ? (
                        <CheckIcon className="size-3 text-primary" />
                      ) : null}
                    </DropdownMenuItem>
                    {REMINDER_PRESETS.map((preset) => (
                      <DropdownMenuItem
                        key={preset}
                        className="flex cursor-pointer items-center justify-between text-xs"
                        onClick={() => {
                          setFollowUpReminder(preset);
                          setCustomReminderDate("");
                        }}
                      >
                        <span>{preset}</span>
                        {followUpReminder === preset ? (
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
                          if (val) {
                            setFollowUpReminder(formatCustomDate(val));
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
                    onClick={() => {
                      onSaveReplyDraft(replyDraft.trim());
                      setReplyDraft("");
                    }}
                    className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                  >
                    Save draft
                  </button>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    disabled={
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
                    {SCHEDULE_PRESETS.map((opt) => (
                      <DropdownMenuItem
                        key={opt}
                        className="cursor-pointer text-xs"
                        onClick={() => submit(opt)}
                      >
                        {opt}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>

                <button
                  type="button"
                  disabled={
                    !replyDraft.trim() ||
                    (replyMode === "forward" && !forwardTo.trim())
                  }
                  onClick={() => submit()}
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3 font-mono text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <SendIcon className="size-3" />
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
  thread: EmailThread | null;
  allLabels: string[];
  replyMode: ReplyMode;
  onReplyModeChange: (mode: ReplyMode) => void;
  replyInputRef: RefObject<HTMLTextAreaElement | null>;
  labelsMenuOpen: boolean;
  onLabelsMenuOpenChange: (open: boolean) => void;
  onBack: () => void;
  onToggleStar: () => void;
  onToggleUnread: () => void;
  onToggleArchive: () => void;
  onSnooze: (until: string) => void;
  onUnsnooze: () => void;
  onCancelSchedule: () => void;
  onToggleLabel: (label: string) => void;
  onCreateLabel: (label: string) => void;
  onTrash: () => void;
  onRestore: () => void;
  onDeleteForever: () => void;
  onToggleNeedsReply: () => void;
  onStageChange: (stage: KanbanStage) => void;
  onLinkOpportunity: (card: PipelineCard) => void;
  onApplyDetectedStage: () => void;
  onSendReply: (params: {
    body: string;
    mode: ReplyMode;
    to: string[];
    cc: string[];
    bcc: string[];
    attachments: EmailAttachment[];
    followUpReminder: string | null;
    scheduledFor?: string | null;
  }) => void;
  onSaveReplyDraft: (body: string) => void;
  onOpenDraftEditor: (draft: EmailThread) => void;
  onOpenShortcuts: () => void;
}) {
  if (!props.thread) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="text-xs text-muted-foreground">Select a conversation.</p>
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
