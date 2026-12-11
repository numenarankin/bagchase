"use client";

import type { RefObject } from "react";
import {
  ArchiveIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  MailIcon,
  MailOpenIcon,
  PaperclipIcon,
  RefreshCwIcon,
  SearchIcon,
  StarIcon,
  TagIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { SequenceStatusPill } from "@/components/inbox/sequence-status-pill";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  computeSnoozePresetIso,
  formatInboxListTimestamp,
  SNOOZE_PRESET_OPTIONS,
} from "@/lib/gmail/time";
import type { InboxThreadView } from "@/lib/gmail/types";
import { cn } from "@/lib/utils";

export type ListQuickFilter =
  | "all"
  | "unread"
  | "starred"
  | "attachments"
  | "needs-reply";

const QUICK_FILTERS: { value: ListQuickFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "starred", label: "Starred" },
  { value: "attachments", label: "Has attachment" },
  { value: "needs-reply", label: "Needs reply" },
];

function threadHasAttachment(t: InboxThreadView): boolean {
  return t.messages.some((m) => m.attachments.length > 0);
}

export function ThreadList({
  threads,
  selectedId,
  checkedIds,
  query,
  quickFilter,
  allLabels,
  timezone,
  isTrashFolder,
  syncing,
  lastSyncedLabel,
  searchInputRef,
  onQueryChange,
  onQuickFilterChange,
  onSync,
  onSelect,
  onToggleCheck,
  onToggleCheckAll,
  onClearChecked,
  onQuickStar,
  onQuickArchive,
  onQuickTrash,
  onBulkRead,
  onBulkArchive,
  onBulkSnooze,
  onBulkLabel,
  onBulkTrash,
  onBulkRestore,
  onEmptyTrash,
}: {
  threads: InboxThreadView[];
  selectedId: string | null;
  checkedIds: Set<string>;
  query: string;
  quickFilter: ListQuickFilter;
  allLabels: string[];
  timezone: string;
  isTrashFolder: boolean;
  syncing: boolean;
  lastSyncedLabel: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onQueryChange: (q: string) => void;
  onQuickFilterChange: (f: ListQuickFilter) => void;
  onSync: () => void;
  onSelect: (threadId: string) => void;
  onToggleCheck: (threadId: string) => void;
  onToggleCheckAll: () => void;
  onClearChecked: () => void;
  onQuickStar: (threadId: string) => void;
  onQuickArchive: (threadId: string) => void;
  onQuickTrash: (threadId: string) => void;
  onBulkRead: (unread: boolean) => void;
  onBulkArchive: () => void;
  onBulkSnooze: (untilIso: string, label: string) => void;
  onBulkLabel: (label: string) => void;
  onBulkTrash: () => void;
  onBulkRestore: () => void;
  onEmptyTrash: () => void;
}) {
  const selectedCount = checkedIds.size;
  const allChecked =
    threads.length > 0 && threads.every((t) => checkedIds.has(t.id));
  const filterLabel =
    QUICK_FILTERS.find((f) => f.value === quickFilter)?.label ?? "All";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Slim Top Bar: transforms cleanly into Bulk Action bar when items are checked */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3">
        {selectedCount > 0 ? (
          <div className="flex w-full items-center justify-between gap-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                role="checkbox"
                aria-checked={allChecked}
                aria-label="Toggle select all"
                onClick={onToggleCheckAll}
                className="flex size-3.5 cursor-pointer items-center justify-center rounded-[3px] border border-primary bg-primary text-primary-foreground"
              >
                <CheckIcon className="size-2.5 stroke-[2.75]" />
              </button>
              <span className="font-mono text-[11px] tabular-nums text-foreground">
                {selectedCount}
              </span>
            </div>

            <div className="flex items-center gap-0.5">
              {isTrashFolder ? (
                <button
                  type="button"
                  onClick={onBulkRestore}
                  className="cursor-pointer rounded-sm px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-primary hover:bg-muted"
                >
                  Restore
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    title="Mark read"
                    aria-label="Mark selected read"
                    onClick={() => onBulkRead(false)}
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <MailOpenIcon className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Mark unread"
                    aria-label="Mark selected unread"
                    onClick={() => onBulkRead(true)}
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <MailIcon className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Archive selected"
                    aria-label="Archive selected"
                    onClick={onBulkArchive}
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ArchiveIcon className="size-3.5" />
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      title="Snooze selected"
                      aria-label="Snooze selected"
                      className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <ClockIcon className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-44">
                      {SNOOZE_PRESET_OPTIONS.map((preset) => (
                        <DropdownMenuItem
                          key={preset.key}
                          className="cursor-pointer text-xs"
                          onClick={() =>
                            onBulkSnooze(
                              computeSnoozePresetIso(preset.key, timezone),
                              preset.label
                            )
                          }
                        >
                          {preset.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      title="Apply label"
                      aria-label="Apply label to selected"
                      className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <TagIcon className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-36">
                      {allLabels.map((lbl) => (
                        <DropdownMenuItem
                          key={lbl}
                          className="cursor-pointer text-xs"
                          onClick={() => onBulkLabel(lbl)}
                        >
                          {lbl}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
              <button
                type="button"
                title={isTrashFolder ? "Delete forever" : "Move to trash"}
                aria-label="Delete selected"
                onClick={onBulkTrash}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-destructive"
              >
                <Trash2Icon className="size-3.5" />
              </button>
              <button
                type="button"
                title="Clear selection"
                aria-label="Clear selection"
                onClick={onClearChecked}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              role="checkbox"
              aria-checked={allChecked}
              aria-label="Select all threads"
              onClick={onToggleCheckAll}
              className="flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border border-input bg-transparent transition-colors hover:border-primary"
            />

            <div className="relative flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-1.5 size-3 -translate-y-1/2 text-muted-foreground/60" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Search mail…"
                aria-label="Search mail"
                className="h-7 w-full bg-transparent pr-5 pl-6 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => onQueryChange("")}
                  className="absolute top-1/2 right-1 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                >
                  <XIcon className="size-3" />
                </button>
              ) : null}
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1.5 font-mono text-[10px] uppercase tracking-wider transition-colors outline-none hover:bg-muted",
                  quickFilter !== "all"
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span>{filterLabel}</span>
                <ChevronDownIcon className="size-3 opacity-60" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-36">
                <DropdownMenuRadioGroup
                  value={quickFilter}
                  onValueChange={(v) =>
                    onQuickFilterChange(v as ListQuickFilter)
                  }
                >
                  {QUICK_FILTERS.map((opt) => (
                    <DropdownMenuRadioItem
                      key={opt.value}
                      value={opt.value}
                      className="cursor-pointer text-xs"
                    >
                      {opt.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <button
              type="button"
              onClick={onSync}
              title={`Sync Gmail · ${lastSyncedLabel}`}
              aria-label="Sync Gmail"
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <RefreshCwIcon
                className={cn(
                  "size-3",
                  syncing && "animate-spin text-primary"
                )}
              />
            </button>
          </>
        )}
      </div>

      {/* Trash header strip */}
      {isTrashFolder && threads.length > 0 ? (
        <div className="flex items-center justify-between border-b border-border/50 px-3.5 py-2 text-[11px] text-muted-foreground">
          <span>Messages in Trash</span>
          <button
            type="button"
            onClick={onEmptyTrash}
            className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-destructive hover:underline"
          >
            Empty trash
          </button>
        </div>
      ) : null}

      {/* Threads */}
      {threads.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p className="text-xs text-muted-foreground">No messages here.</p>
        </div>
      ) : (
        <div
          role="listbox"
          aria-label="Email threads"
          className="quiet-scrollbar flex-1 divide-y divide-border/40 overflow-y-auto"
        >
          {threads.map((thread) => {
            const selected = thread.id === selectedId;
            const checked = checkedIds.has(thread.id);
            const hasAtt = threadHasAttachment(thread);
            const formattedTime = formatInboxListTimestamp(
              thread.lastMessageAt,
              timezone
            );

            return (
              <div
                key={thread.id}
                role="option"
                aria-selected={selected}
                onClick={() => onSelect(thread.id)}
                className={cn(
                  "group relative flex cursor-pointer items-start gap-2.5 px-3.5 py-3.5 transition-colors",
                  selected ? "bg-muted/50" : "hover:bg-muted/25"
                )}
              >
                {selected ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-2.5 left-0 w-0.5 rounded-r-full bg-primary"
                  />
                ) : null}

                {/* Checkbox */}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  aria-label={`Select ${thread.subject}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCheck(thread.id);
                  }}
                  className={cn(
                    "mt-0.5 flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border transition-all",
                    checked
                      ? "border-primary bg-primary text-primary-foreground opacity-100"
                      : "border-input bg-transparent opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:border-primary"
                  )}
                >
                  {checked ? (
                    <CheckIcon className="size-2.5 stroke-[2.75]" />
                  ) : null}
                </button>

                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  {/* Line 1: Unread dot + Sender + Timestamp / Hover actions */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {thread.unread ? (
                        <span
                          aria-label="Unread"
                          className="size-1.5 shrink-0 rounded-full bg-primary"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "truncate text-xs",
                          thread.unread
                            ? "font-semibold text-foreground"
                            : "font-medium text-muted-foreground"
                        )}
                      >
                        {thread.isDraft ? (
                          <span className="text-primary">Draft</span>
                        ) : (
                          thread.fromName
                        )}
                      </span>
                      {thread.company ? (
                        <span className="truncate text-[11px] text-muted-foreground/60">
                          · {thread.company}
                        </span>
                      ) : null}
                      {thread.messages.length > 1 ? (
                        <span className="font-mono text-[10px] tabular-nums text-muted-foreground/60">
                          ({thread.messages.length})
                        </span>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <div className="flex items-center gap-1.5 group-hover:hidden">
                        {hasAtt ? (
                          <PaperclipIcon className="size-3 text-muted-foreground/60" />
                        ) : null}
                        {thread.starred ? (
                          <StarIcon className="size-3 fill-primary text-primary" />
                        ) : null}
                        <span className="font-mono text-[10px] tabular-nums text-muted-foreground/75">
                          {formattedTime}
                        </span>
                      </div>

                      <div className="hidden items-center gap-0.5 group-hover:flex">
                        <button
                          type="button"
                          title={thread.starred ? "Unstar" : "Star"}
                          aria-label={thread.starred ? "Unstar" : "Star"}
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickStar(thread.id);
                          }}
                          className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <StarIcon
                            className={cn(
                              "size-3",
                              thread.starred && "fill-primary text-primary"
                            )}
                          />
                        </button>
                        {!isTrashFolder ? (
                          <button
                            type="button"
                            title={thread.archived ? "Move to inbox" : "Archive"}
                            aria-label="Archive"
                            onClick={(e) => {
                              e.stopPropagation();
                              onQuickArchive(thread.id);
                            }}
                            className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <ArchiveIcon className="size-3" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          title={isTrashFolder ? "Delete forever" : "Trash"}
                          aria-label="Trash"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickTrash(thread.id);
                          }}
                          className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2Icon className="size-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Line 2: Subject */}
                  <p
                    className={cn(
                      "truncate text-[13px] leading-snug",
                      thread.unread
                        ? "font-medium text-foreground"
                        : "text-foreground/85"
                    )}
                  >
                    {thread.subject || "(no subject)"}
                  </p>

                  {/* Line 3: Quiet snippet + sequence/snooze/schedule tag */}
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs text-muted-foreground/70">
                      {thread.snippet}
                    </p>
                    <div className="flex shrink-0 items-center gap-1">
                      {thread.enrollment ? (
                        <SequenceStatusPill
                          enrollment={thread.enrollment}
                          timezone={timezone}
                          compact
                        />
                      ) : null}
                      {thread.snoozedUntil ? (
                        <span className="shrink-0 font-mono text-[10px] text-primary">
                          {formatInboxListTimestamp(thread.snoozedUntil, timezone)}
                        </span>
                      ) : thread.scheduledFor ? (
                        <span className="shrink-0 font-mono text-[10px] text-primary">
                          Scheduled
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
