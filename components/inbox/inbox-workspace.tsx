"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArchiveIcon,
  CalendarClockIcon,
  ClockIcon,
  FileEditIcon,
  InboxIcon,
  KeyboardIcon,
  PlusIcon,
  SendIcon,
  StarIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatCompRange,
  type KanbanStage,
  type PipelineCard,
} from "@/lib/pipeline/data";
import {
  bagchaseHref,
  CANDIDATE_PROFILE,
  CANONICAL_OPPORTUNITIES,
} from "@/lib/bagchase/canonical";
import {
  DEFAULT_LABELS,
  INITIAL_INBOX_THREADS,
  type EmailAttachment,
  type EmailThread,
} from "@/lib/inbox/data";
import {
  ThreadList,
  type ListQuickFilter,
} from "@/components/inbox/thread-list";
import {
  ThreadReader,
  type ReplyMode,
} from "@/components/inbox/thread-reader";
import {
  ComposeDialog,
  type ComposePreset,
} from "@/components/inbox/compose-dialog";

type MailFolder =
  | "inbox"
  | "starred"
  | "snoozed"
  | "scheduled"
  | "sent"
  | "drafts"
  | "archive"
  | "trash";

interface UndoEntry {
  message: string;
  previous: EmailThread[];
}

const SHORTCUTS: [string, string][] = [
  ["J / K", "Next / previous thread"],
  ["C", "Compose new email"],
  ["R / A / F", "Reply / Reply all / Forward"],
  ["E", "Archive thread"],
  ["H", "Snooze until tomorrow 9 AM"],
  ["L", "Open labels menu"],
  ["S", "Star / unstar"],
  ["U", "Mark read / unread"],
  ["#", "Move to trash"],
  ["X", "Select / deselect thread"],
  ["/", "Focus search"],
  ["Z", "Undo last action"],
  ["⌘ ↵", "Send message"],
  ["?", "Toggle shortcuts"],
];

function folderForThread(thread: EmailThread): MailFolder {
  if (thread.trashed) return "trash";
  if (thread.isDraft) return "drafts";
  if (thread.scheduledFor) return "scheduled";
  if (thread.snoozedUntil) return "snoozed";
  if (thread.archived) return "archive";
  return "inbox";
}

function resolveInitialContext(
  threads: EmailThread[],
  params: {
    threadParam: string | null;
    opportunityParam: string | null;
    composeToParam: string | null;
    roleParam: string | null;
  }
): {
  initialFolder: MailFolder;
  initialSelectedId: string | null;
  initialComposeOpen: boolean;
  initialComposePreset: ComposePreset | null;
  initialMobileShowReader: boolean;
} {
  let matchedThread: EmailThread | undefined;

  if (params.threadParam) {
    matchedThread = threads.find((t) => t.id === params.threadParam);
  } else if (params.opportunityParam) {
    const oppMatches = threads.filter(
      (t) => !t.trashed && t.opportunityId === params.opportunityParam
    );
    matchedThread =
      oppMatches.find((t) => !t.archived && !t.snoozedUntil && !t.isDraft) ??
      oppMatches[0];
  }

  if (params.composeToParam) {
    return {
      initialFolder: matchedThread ? folderForThread(matchedThread) : "inbox",
      initialSelectedId: matchedThread?.id ?? threads[0]?.id ?? null,
      initialComposeOpen: true,
      initialComposePreset: {
        to: params.composeToParam,
        roleId: params.roleParam ?? undefined,
      },
      initialMobileShowReader: false,
    };
  }

  if (matchedThread) {
    return {
      initialFolder: folderForThread(matchedThread),
      initialSelectedId: matchedThread.id,
      initialComposeOpen: false,
      initialComposePreset: null,
      initialMobileShowReader: true,
    };
  }

  if (params.opportunityParam) {
    const opp = CANONICAL_OPPORTUNITIES.find(
      (o) => o.id === params.opportunityParam
    );
    if (opp) {
      return {
        initialFolder: "inbox",
        initialSelectedId: threads[0]?.id ?? null,
        initialComposeOpen: true,
        initialComposePreset: {
          to: opp.primaryEmail,
          roleId: opp.id,
        },
        initialMobileShowReader: false,
      };
    }
  }

  return {
    initialFolder: "inbox",
    initialSelectedId: threads[0]?.id ?? null,
    initialComposeOpen: false,
    initialComposePreset: null,
    initialMobileShowReader: false,
  };
}

export function InboxWorkspace() {
  const searchParams = useSearchParams();
  const [threads, setThreads] = useState<EmailThread[]>(INITIAL_INBOX_THREADS);
  const [labels, setLabels] = useState<string[]>(DEFAULT_LABELS);

  const threadParam = searchParams.get("thread");
  const opportunityParam = searchParams.get("opportunity");
  const composeToParam = searchParams.get("composeTo");
  const roleParam = searchParams.get("role");
  const searchKey = `${threadParam ?? ""}|${opportunityParam ?? ""}|${composeToParam ?? ""}|${roleParam ?? ""}`;

  return (
    <InboxWorkspaceView
      key={searchKey}
      threads={threads}
      setThreads={setThreads}
      labels={labels}
      setLabels={setLabels}
      threadParam={threadParam}
      opportunityParam={opportunityParam}
      composeToParam={composeToParam}
      roleParam={roleParam}
    />
  );
}

function InboxWorkspaceView({
  threads,
  setThreads,
  labels,
  setLabels,
  threadParam,
  opportunityParam,
  composeToParam,
  roleParam,
}: {
  threads: EmailThread[];
  setThreads: Dispatch<SetStateAction<EmailThread[]>>;
  labels: string[];
  setLabels: Dispatch<SetStateAction<string[]>>;
  threadParam: string | null;
  opportunityParam: string | null;
  composeToParam: string | null;
  roleParam: string | null;
}) {
  const initialCtx = resolveInitialContext(threads, {
    threadParam,
    opportunityParam,
    composeToParam,
    roleParam,
  });

  const [folder, setFolder] = useState<MailFolder>(initialCtx.initialFolder);
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<ListQuickFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(
    initialCtx.initialSelectedId
  );
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [mobileShowReader, setMobileShowReader] = useState(
    initialCtx.initialMobileShowReader
  );

  const [composeOpen, setComposeOpen] = useState(initialCtx.initialComposeOpen);
  const [composePreset, setComposePreset] = useState<ComposePreset | null>(
    initialCtx.initialComposePreset
  );
  const [editingDraft, setEditingDraft] = useState<EmailThread | null>(null);
  const [replyMode, setReplyMode] = useState<ReplyMode>("reply");
  const [labelsMenuOpen, setLabelsMenuOpen] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [lastSyncedLabel, setLastSyncedLabel] = useState("2m ago");
  const [undoEntry, setUndoEntry] = useState<UndoEntry | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [addingLabel, setAddingLabel] = useState(false);
  const [newLabelInput, setNewLabelInput] = useState("");

  const searchInputRef = useRef<HTMLInputElement>(null);
  const replyInputRef = useRef<HTMLTextAreaElement>(null);
  const undoTimerRef = useRef<number | null>(null);

  const pushUndo = useCallback((message: string, previous: EmailThread[]) => {
    setUndoEntry({ message, previous });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoEntry(null), 5000);
  }, []);

  const handleUndo = useCallback(() => {
    if (!undoEntry) return;
    setThreads(undoEntry.previous);
    setUndoEntry(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
  }, [undoEntry, setThreads]);

  // Folder counts
  const counts = useMemo(() => {
    const inboxUnread = threads.filter(
      (t) =>
        !t.trashed &&
        !t.archived &&
        !t.isDraft &&
        !t.snoozedUntil &&
        !t.scheduledFor &&
        t.unread
    ).length;
    const starred = threads.filter((t) => !t.trashed && t.starred).length;
    const snoozed = threads.filter(
      (t) => !t.trashed && Boolean(t.snoozedUntil)
    ).length;
    const scheduled = threads.filter(
      (t) => !t.trashed && Boolean(t.scheduledFor)
    ).length;
    const drafts = threads.filter((t) => !t.trashed && t.isDraft).length;
    const trash = threads.filter((t) => t.trashed).length;
    return { inboxUnread, starred, snoozed, scheduled, drafts, trash };
  }, [threads]);

  // Filtered list for active folder / label / search / quick filter
  const visibleThreads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return threads.filter((t) => {
      if (activeLabel) {
        if (t.trashed || !(t.labels ?? []).includes(activeLabel)) return false;
      } else {
        switch (folder) {
          case "inbox":
            if (
              t.trashed ||
              t.archived ||
              t.isDraft ||
              t.snoozedUntil ||
              t.scheduledFor
            )
              return false;
            break;
          case "starred":
            if (t.trashed || !t.starred) return false;
            break;
          case "snoozed":
            if (t.trashed || !t.snoozedUntil) return false;
            break;
          case "scheduled":
            if (t.trashed || !t.scheduledFor) return false;
            break;
          case "sent":
            if (
              t.trashed ||
              t.isDraft ||
              !t.messages.some(
                (m) =>
                  m.direction === "outbound" &&
                  !m.timestamp.startsWith("Scheduled")
              )
            )
              return false;
            break;
          case "drafts":
            if (t.trashed || !t.isDraft) return false;
            break;
          case "archive":
            if (t.trashed || !t.archived) return false;
            break;
          case "trash":
            if (!t.trashed) return false;
            break;
        }
      }

      if (quickFilter === "unread" && !t.unread) return false;
      if (quickFilter === "starred" && !t.starred) return false;
      if (quickFilter === "needs-reply" && !t.needsReply) return false;
      if (
        quickFilter === "attachments" &&
        !t.messages.some((m) => (m.attachments?.length ?? 0) > 0)
      ) {
        return false;
      }

      if (q) {
        const hay =
          `${t.company} ${t.role} ${t.fromName} ${t.fromEmail} ${t.subject} ${t.snippet} ${(t.labels ?? []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [threads, folder, activeLabel, quickFilter, query]);

  const effectiveSelectedId = useMemo(() => {
    if (visibleThreads.length === 0) return null;
    if (selectedId && visibleThreads.some((t) => t.id === selectedId)) {
      return selectedId;
    }
    return visibleThreads[0].id;
  }, [visibleThreads, selectedId]);

  const selectedThread = useMemo(
    () => visibleThreads.find((t) => t.id === effectiveSelectedId) ?? null,
    [visibleThreads, effectiveSelectedId]
  );

  const handleSelectThread = useCallback(
    (threadId: string) => {
      setSelectedId(threadId);
      setMobileShowReader(true);
      setReplyMode("reply");
      setLabelsMenuOpen(false);
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId && t.unread ? { ...t, unread: false } : t
        )
      );
    },
    [setThreads]
  );

  const mutateWithUndo = useCallback(
    (label: string, updater: (prev: EmailThread[]) => EmailThread[]) => {
      setThreads((prev) => {
        pushUndo(label, prev);
        return updater(prev);
      });
    },
    [pushUndo, setThreads]
  );

  const updateOne = useCallback(
    (id: string, fn: (t: EmailThread) => EmailThread) => {
      setThreads((prev) => prev.map((t) => (t.id === id ? fn(t) : t)));
    },
    [setThreads]
  );

  const handleToggleArchive = useCallback(
    (id?: string) => {
      const targetId = id ?? effectiveSelectedId;
      const target = threads.find((t) => t.id === targetId);
      if (!target) return;
      const nextArchived = !target.archived;
      mutateWithUndo(
        nextArchived ? "Archived conversation" : "Moved to inbox",
        (prev) =>
          prev.map((t) =>
            t.id === target.id
              ? {
                  ...t,
                  archived: nextArchived,
                  snoozedUntil: null,
                  unread: false,
                }
              : t
          )
      );
      setMobileShowReader(false);
    },
    [effectiveSelectedId, threads, mutateWithUndo]
  );

  const handleTrash = useCallback(
    (id?: string) => {
      const targetId = id ?? effectiveSelectedId;
      const target = threads.find((t) => t.id === targetId);
      if (!target) return;
      if (target.trashed) {
        mutateWithUndo("Deleted permanently", (prev) =>
          prev.filter((t) => t.id !== target.id)
        );
      } else {
        mutateWithUndo("Moved to trash", (prev) =>
          prev.map((t) =>
            t.id === target.id ? { ...t, trashed: true, unread: false } : t
          )
        );
      }
      setMobileShowReader(false);
    },
    [effectiveSelectedId, threads, mutateWithUndo]
  );

  const handleSnooze = useCallback(
    (until: string) => {
      if (!effectiveSelectedId) return;
      mutateWithUndo(`Snoozed until ${until}`, (prev) =>
        prev.map((t) =>
          t.id === effectiveSelectedId
            ? { ...t, snoozedUntil: until, archived: false, unread: false }
            : t
        )
      );
      setMobileShowReader(false);
    },
    [effectiveSelectedId, mutateWithUndo]
  );

  const handleUnsnooze = useCallback(() => {
    if (!effectiveSelectedId) return;
    mutateWithUndo("Moved back to inbox", (prev) =>
      prev.map((t) =>
        t.id === effectiveSelectedId ? { ...t, snoozedUntil: null } : t
      )
    );
  }, [effectiveSelectedId, mutateWithUndo]);

  const handleCancelSchedule = useCallback(() => {
    if (!selectedThread || !selectedThread.scheduledFor) return;
    const keptMessages = selectedThread.messages.filter(
      (m) => !m.timestamp.startsWith("Scheduled")
    );
    const queuedMsg = [...selectedThread.messages]
      .reverse()
      .find((m) => m.timestamp.startsWith("Scheduled"));

    if (keptMessages.length === 0) {
      mutateWithUndo("Schedule canceled · moved to Drafts", (prev) =>
        prev.map((t) =>
          t.id === selectedThread.id
            ? {
                ...t,
                isDraft: true,
                scheduledFor: null,
                draftBody: queuedMsg?.body ?? t.snippet,
                messages: [],
                timestamp: "Just now",
              }
            : t
        )
      );
      setActiveLabel(null);
      setFolder("drafts");
      setSelectedId(selectedThread.id);
    } else {
      const draftId = `thr-draft-${Date.now()}`;
      const canceledBody = queuedMsg?.body ?? selectedThread.snippet;
      const lastKept = keptMessages[keptMessages.length - 1];
      const draft: EmailThread = {
        ...selectedThread,
        id: draftId,
        subject: selectedThread.subject.startsWith("Re:")
          ? selectedThread.subject
          : `Re: ${selectedThread.subject}`,
        snippet: canceledBody.replace(/\s+/g, " ").slice(0, 110),
        timestamp: "Just now",
        unread: false,
        archived: false,
        trashed: false,
        scheduledFor: null,
        isDraft: true,
        draftBody: canceledBody,
        messages: [],
      };
      mutateWithUndo("Schedule canceled · moved to Drafts", (prev) => [
        draft,
        ...prev.map((t) =>
          t.id === selectedThread.id
            ? {
                ...t,
                scheduledFor: null,
                messages: keptMessages,
                timestamp: lastKept?.timestamp ?? "Just now",
                snippet: lastKept
                  ? lastKept.body.replace(/\s+/g, " ").slice(0, 110)
                  : t.snippet,
              }
            : t
        ),
      ]);
      setActiveLabel(null);
      setFolder("drafts");
      setSelectedId(draftId);
    }
  }, [selectedThread, mutateWithUndo]);

  const handleLinkOpportunity = useCallback(
    (card: PipelineCard) => {
      if (!effectiveSelectedId) return;
      mutateWithUndo(`Linked to ${card.company} · ${card.role}`, (prev) =>
        prev.map((t) =>
          t.id === effectiveSelectedId
            ? {
                ...t,
                opportunityId: card.id,
                opportunityCode: card.code,
                company: card.company,
                role: card.role,
                stage: card.stage,
                trackKey: card.trackKey,
                matchScore: card.matchScore,
                compRange: formatCompRange(card.salaryMin, card.salaryMax),
              }
            : t
        )
      );
    },
    [effectiveSelectedId, mutateWithUndo]
  );

  const handleToggleStar = useCallback(
    (id?: string) => {
      const targetId = id ?? effectiveSelectedId;
      if (!targetId) return;
      updateOne(targetId, (t) => ({ ...t, starred: !t.starred }));
    },
    [effectiveSelectedId, updateOne]
  );

  const handleToggleUnread = useCallback(() => {
    if (!effectiveSelectedId) return;
    updateOne(effectiveSelectedId, (t) => ({ ...t, unread: !t.unread }));
  }, [effectiveSelectedId, updateOne]);

  const handleToggleLabel = useCallback(
    (label: string) => {
      if (!effectiveSelectedId) return;
      updateOne(effectiveSelectedId, (t) => {
        const current = t.labels ?? [];
        const next = current.includes(label)
          ? current.filter((l) => l !== label)
          : [...current, label];
        return { ...t, labels: next };
      });
    },
    [effectiveSelectedId, updateOne]
  );

  const handleCreateLabel = useCallback(
    (label: string, applyToSelected = true) => {
      setLabels((prev) => (prev.includes(label) ? prev : [...prev, label]));
      if (applyToSelected && effectiveSelectedId) {
        updateOne(effectiveSelectedId, (t) => ({
          ...t,
          labels: Array.from(new Set([...(t.labels ?? []), label])),
        }));
      }
    },
    [effectiveSelectedId, updateOne, setLabels]
  );

  const handleSendReply = useCallback(
    (params: {
      body: string;
      mode: ReplyMode;
      to: string[];
      cc: string[];
      bcc: string[];
      attachments: EmailAttachment[];
      followUpReminder: string | null;
      scheduledFor?: string | null;
    }) => {
      if (!selectedThread) return;
      mutateWithUndo(
        params.scheduledFor
          ? `Scheduled for ${params.scheduledFor}`
          : params.mode === "forward"
            ? `Forwarded to ${params.to[0]}`
            : `Sent to ${selectedThread.fromName}`,
        (prev) =>
          prev.map((t) =>
            t.id === selectedThread.id
              ? {
                  ...t,
                  unread: false,
                  needsReply: false,
                  scheduledFor: params.scheduledFor ?? t.scheduledFor,
                  timestamp: params.scheduledFor ? "Scheduled" : "Just now",
                  snippet: params.body.replace(/\s+/g, " ").slice(0, 110),
                  detectedSignal: params.followUpReminder
                    ? {
                        summary: `Follow-up reminder set · ${params.followUpReminder}`,
                        applied: true,
                      }
                    : t.detectedSignal,
                  messages: [
                    ...t.messages,
                    {
                      id: `m-${Date.now()}`,
                      senderName: "You",
                      senderEmail: CANDIDATE_PROFILE.email,
                      to: params.to,
                      cc: params.cc.length > 0 ? params.cc : undefined,
                      bcc: params.bcc.length > 0 ? params.bcc : undefined,
                      direction: "outbound",
                      timestamp: params.scheduledFor
                        ? `Scheduled · ${params.scheduledFor}`
                        : "Just now",
                      body: params.body,
                      attachments:
                        params.attachments.length > 0
                          ? params.attachments
                          : undefined,
                    },
                  ],
                }
              : t
          )
      );
      if (params.scheduledFor) {
        setActiveLabel(null);
        setFolder("scheduled");
        setSelectedId(selectedThread.id);
      }
    },
    [selectedThread, mutateWithUndo]
  );

  const handleSaveReplyDraft = useCallback(
    (body: string) => {
      if (!selectedThread) return;
      const draft: EmailThread = {
        ...selectedThread,
        id: `thr-draft-${Date.now()}`,
        subject: selectedThread.subject.startsWith("Re:")
          ? selectedThread.subject
          : `Re: ${selectedThread.subject}`,
        snippet: body.replace(/\s+/g, " ").slice(0, 110),
        timestamp: "Just now",
        unread: false,
        archived: false,
        trashed: false,
        isDraft: true,
        draftBody: body,
        messages: [],
      };
      mutateWithUndo("Saved reply to Drafts", (prev) => [draft, ...prev]);
    },
    [selectedThread, mutateWithUndo]
  );

  const handleComposeSend = useCallback(
    (newThread: EmailThread, scheduledFor?: string | null) => {
      mutateWithUndo(
        scheduledFor
          ? `Scheduled for ${scheduledFor}`
          : `Sent to ${newThread.fromEmail}`,
        (prev) => {
          const withoutOldDraft = prev.filter((t) => t.id !== newThread.id);
          return [newThread, ...withoutOldDraft];
        }
      );
      setActiveLabel(null);
      setFolder(scheduledFor ? "scheduled" : "sent");
      setSelectedId(newThread.id);
      setMobileShowReader(true);
    },
    [mutateWithUndo]
  );

  const handleSaveDraft = useCallback(
    (draft: EmailThread) => {
      mutateWithUndo("Saved to Drafts", (prev) => {
        const exists = prev.some((t) => t.id === draft.id);
        return exists
          ? prev.map((t) => (t.id === draft.id ? draft : t))
          : [draft, ...prev];
      });
    },
    [mutateWithUndo]
  );

  // Bulk handlers
  function toggleCheck(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleCheckAll() {
    const allChecked =
      visibleThreads.length > 0 &&
      visibleThreads.every((t) => checkedIds.has(t.id));
    if (allChecked) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(visibleThreads.map((t) => t.id)));
    }
  }

  function runBulk(
    label: string,
    fn: (t: EmailThread) => EmailThread | null
  ) {
    const ids = new Set(checkedIds);
    if (ids.size === 0) return;
    mutateWithUndo(`${label} (${ids.size})`, (prev) =>
      prev.flatMap((t) => {
        if (!ids.has(t.id)) return [t];
        const res = fn(t);
        return res ? [res] : [];
      })
    );
    setCheckedIds(new Set());
  }

  const handleSync = useCallback(() => {
    if (syncing) return;
    setSyncing(true);
    window.setTimeout(() => {
      setSyncing(false);
      setLastSyncedLabel("just now");
    }, 550);
  }, [syncing]);

  // Complete keyboard shortcut handling
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (e.key === "Escape") {
        if (shortcutsOpen) setShortcutsOpen(false);
        if (labelsMenuOpen) setLabelsMenuOpen(false);
        return;
      }

      if (isEditing || composeOpen) return;

      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if ((e.key === "z" || e.key === "Z") && !e.metaKey && !e.ctrlKey) {
        if (undoEntry) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }
      if ((e.key === "c" || e.key === "C") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setEditingDraft(null);
        setComposePreset(null);
        setComposeOpen(true);
        return;
      }
      if ((e.key === "h" || e.key === "H") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread) {
          e.preventDefault();
          handleSnooze("Tomorrow, 9:00 AM");
        }
        return;
      }
      if ((e.key === "l" || e.key === "L") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread) {
          e.preventDefault();
          setLabelsMenuOpen((v) => !v);
        }
        return;
      }
      if ((e.key === "r" || e.key === "R") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread && !selectedThread.isDraft) {
          e.preventDefault();
          setReplyMode("reply");
          replyInputRef.current?.focus();
        }
        return;
      }
      if ((e.key === "a" || e.key === "A") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread && !selectedThread.isDraft) {
          e.preventDefault();
          setReplyMode("reply-all");
          replyInputRef.current?.focus();
        }
        return;
      }
      if ((e.key === "f" || e.key === "F") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread && !selectedThread.isDraft) {
          e.preventDefault();
          setReplyMode("forward");
          replyInputRef.current?.focus();
        }
        return;
      }
      if ((e.key === "e" || e.key === "E") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread) {
          e.preventDefault();
          handleToggleArchive();
        }
        return;
      }
      if (e.key === "#") {
        if (selectedThread) {
          e.preventDefault();
          handleTrash();
        }
        return;
      }
      if ((e.key === "s" || e.key === "S") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread) {
          e.preventDefault();
          handleToggleStar();
        }
        return;
      }
      if ((e.key === "u" || e.key === "U") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread) {
          e.preventDefault();
          handleToggleUnread();
        }
        return;
      }
      if ((e.key === "x" || e.key === "X") && !e.metaKey && !e.ctrlKey) {
        if (effectiveSelectedId) {
          e.preventDefault();
          toggleCheck(effectiveSelectedId);
        }
        return;
      }

      if (
        e.key === "j" ||
        e.key === "J" ||
        e.key === "k" ||
        e.key === "K" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowUp"
      ) {
        if (visibleThreads.length === 0) return;
        e.preventDefault();
        const idx = visibleThreads.findIndex(
          (t) => t.id === effectiveSelectedId
        );
        const dir =
          e.key === "j" || e.key === "J" || e.key === "ArrowDown" ? 1 : -1;
        const nextIdx = Math.max(
          0,
          Math.min(visibleThreads.length - 1, idx + dir)
        );
        const next = visibleThreads[nextIdx];
        if (next) handleSelectThread(next.id);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    composeOpen,
    shortcutsOpen,
    labelsMenuOpen,
    undoEntry,
    handleUndo,
    effectiveSelectedId,
    handleSelectThread,
    handleToggleArchive,
    handleSnooze,
    handleTrash,
    handleToggleStar,
    handleToggleUnread,
    selectedThread,
    visibleThreads,
  ]);

  const FOLDERS: {
    id: MailFolder;
    label: string;
    Icon: typeof InboxIcon;
    count?: number;
  }[] = [
    { id: "inbox", label: "Inbox", Icon: InboxIcon, count: counts.inboxUnread },
    { id: "starred", label: "Starred", Icon: StarIcon, count: counts.starred },
    { id: "snoozed", label: "Snoozed", Icon: ClockIcon, count: counts.snoozed },
    {
      id: "scheduled",
      label: "Scheduled",
      Icon: CalendarClockIcon,
      count: counts.scheduled,
    },
    { id: "sent", label: "Sent", Icon: SendIcon },
    {
      id: "drafts",
      label: "Drafts",
      Icon: FileEditIcon,
      count: counts.drafts,
    },
    { id: "archive", label: "Archive", Icon: ArchiveIcon },
    { id: "trash", label: "Trash", Icon: Trash2Icon, count: counts.trash },
  ];

  return (
    <div className="relative flex h-full min-h-0 flex-1 overflow-hidden bg-background">
      {/* Pane 1: Whisper-Quiet Slim Folder & Label Rail */}
      <aside
        aria-label="Mail folders"
        className="hidden w-44 shrink-0 flex-col border-r border-border/60 py-3 lg:flex"
      >
        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={() => {
              setEditingDraft(null);
              setComposePreset(null);
              setComposeOpen(true);
            }}
            className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-sm bg-primary font-mono text-[11px] font-medium uppercase tracking-wider text-primary-foreground transition-opacity hover:opacity-90"
          >
            <PlusIcon className="size-3.5" />
            Compose
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 quiet-scrollbar">
          {FOLDERS.map(({ id, label, Icon, count }) => {
            const active = !activeLabel && folder === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveLabel(null);
                  setFolder(id);
                  setCheckedIds(new Set());
                  setMobileShowReader(false);
                }}
                className={cn(
                  "flex h-8 w-full cursor-pointer items-center justify-between rounded-sm px-2 text-xs transition-colors",
                  active
                    ? "bg-muted/70 font-medium text-foreground"
                    : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                )}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon
                    className={cn(
                      "size-3.5",
                      active ? "text-primary" : "opacity-70"
                    )}
                  />
                  <span>{label}</span>
                </span>
                {count && count > 0 ? (
                  <span
                    className={cn(
                      "font-mono text-[10px] tabular-nums",
                      id === "inbox" ? "font-medium text-primary" : "text-muted-foreground"
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}

          {/* Labels */}
          <div className="mt-5 px-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground/70">
                Labels
              </span>
              <button
                type="button"
                aria-label="Create label"
                onClick={() => setAddingLabel((v) => !v)}
                className="cursor-pointer text-muted-foreground/70 hover:text-foreground"
              >
                <PlusIcon className="size-3" />
              </button>
            </div>

            {addingLabel ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newLabelInput.trim();
                  if (clean) {
                    handleCreateLabel(clean, false);
                    setNewLabelInput("");
                    setAddingLabel(false);
                  }
                }}
                className="mb-1.5 flex items-center gap-1"
              >
                <input
                  autoFocus
                  type="text"
                  value={newLabelInput}
                  onChange={(e) => setNewLabelInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setAddingLabel(false);
                  }}
                  placeholder="Label name…"
                  className="h-6 w-full border-b border-border bg-transparent text-xs text-foreground placeholder:text-muted-foreground/55 focus:border-primary focus:outline-none"
                />
              </form>
            ) : null}
          </div>

          {labels.map((lbl) => {
            const active = activeLabel === lbl;
            return (
              <button
                key={lbl}
                type="button"
                onClick={() => {
                  setActiveLabel(active ? null : lbl);
                  setCheckedIds(new Set());
                  setMobileShowReader(false);
                }}
                className={cn(
                  "flex h-7 w-full cursor-pointer items-center gap-2 rounded-sm px-2 text-xs transition-colors",
                  active
                    ? "bg-muted/70 font-medium text-foreground"
                    : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    active ? "bg-primary" : "bg-muted-foreground/45"
                  )}
                />
                <span className="truncate">{lbl}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center justify-between border-t border-border/50 px-3 pt-2.5 text-[10px] text-muted-foreground/75">
          <Link
            href={bagchaseHref.settings("gmail")}
            className="font-mono transition-colors hover:text-foreground"
          >
            Gmail · {lastSyncedLabel}
          </Link>
          <button
            type="button"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            onClick={() => setShortcutsOpen(true)}
            className="cursor-pointer hover:text-foreground"
          >
            <KeyboardIcon className="size-3.5" />
          </button>
        </div>
      </aside>

      {/* Pane 2: Minimalist Thread List */}
      <section
        aria-label="Threads"
        className={cn(
          "flex min-h-0 w-full shrink-0 flex-col border-r border-border/60 md:w-[340px] lg:w-[360px]",
          mobileShowReader && "hidden md:flex"
        )}
      >
        {/* Compact mobile/tablet folder strip when left rail is hidden */}
        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2 lg:hidden">
          <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
            {(
              [
                "inbox",
                "starred",
                "snoozed",
                "scheduled",
                "sent",
                "drafts",
                "archive",
                "trash",
              ] as const
            ).map(
              (f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    setActiveLabel(null);
                    setFolder(f);
                  }}
                  className={cn(
                    "cursor-pointer font-mono text-[10px] uppercase tracking-wider",
                    !activeLabel && folder === f
                      ? "font-medium text-primary"
                      : "text-muted-foreground"
                  )}
                >
                  {f}
                </button>
              )
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingDraft(null);
              setComposePreset(null);
              setComposeOpen(true);
            }}
            className="shrink-0 cursor-pointer font-mono text-[10px] font-medium uppercase tracking-wider text-primary"
          >
            + New
          </button>
        </div>

        <ThreadList
          threads={visibleThreads}
          selectedId={effectiveSelectedId}
          checkedIds={checkedIds}
          query={query}
          quickFilter={quickFilter}
          allLabels={labels}
          isTrashFolder={!activeLabel && folder === "trash"}
          syncing={syncing}
          lastSyncedLabel={lastSyncedLabel}
          searchInputRef={searchInputRef}
          onQueryChange={setQuery}
          onQuickFilterChange={setQuickFilter}
          onSync={handleSync}
          onSelect={handleSelectThread}
          onToggleCheck={toggleCheck}
          onToggleCheckAll={toggleCheckAll}
          onClearChecked={() => setCheckedIds(new Set())}
          onQuickStar={(id) => handleToggleStar(id)}
          onQuickArchive={(id) => handleToggleArchive(id)}
          onQuickTrash={(id) => handleTrash(id)}
          onBulkRead={(unread) =>
            runBulk(unread ? "Marked unread" : "Marked read", (t) => ({
              ...t,
              unread,
            }))
          }
          onBulkArchive={() =>
            runBulk("Archived", (t) => ({
              ...t,
              archived: true,
              snoozedUntil: null,
              unread: false,
            }))
          }
          onBulkSnooze={(until) =>
            runBulk(`Snoozed until ${until}`, (t) => ({
              ...t,
              snoozedUntil: until,
              archived: false,
            }))
          }
          onBulkLabel={(lbl) =>
            runBulk(`Labeled #${lbl}`, (t) => ({
              ...t,
              labels: Array.from(new Set([...(t.labels ?? []), lbl])),
            }))
          }
          onBulkTrash={() =>
            runBulk(
              folder === "trash" ? "Deleted permanently" : "Moved to trash",
              (t) => (t.trashed ? null : { ...t, trashed: true, unread: false })
            )
          }
          onBulkRestore={() =>
            runBulk("Restored to inbox", (t) => ({ ...t, trashed: false }))
          }
          onEmptyTrash={() =>
            mutateWithUndo("Emptied trash", (prev) =>
              prev.filter((t) => !t.trashed)
            )
          }
        />
      </section>

      {/* Pane 3: Distraction-Free Thread Reader & Composer */}
      <section
        aria-label="Message reader"
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col",
          !mobileShowReader && "hidden md:flex"
        )}
      >
        <ThreadReader
          thread={selectedThread}
          allLabels={labels}
          replyMode={replyMode}
          onReplyModeChange={setReplyMode}
          replyInputRef={replyInputRef}
          labelsMenuOpen={labelsMenuOpen}
          onLabelsMenuOpenChange={setLabelsMenuOpen}
          onBack={() => setMobileShowReader(false)}
          onToggleStar={() => handleToggleStar()}
          onToggleUnread={handleToggleUnread}
          onToggleArchive={() => handleToggleArchive()}
          onSnooze={handleSnooze}
          onUnsnooze={handleUnsnooze}
          onCancelSchedule={handleCancelSchedule}
          onToggleLabel={handleToggleLabel}
          onCreateLabel={(lbl) => handleCreateLabel(lbl, true)}
          onTrash={() => handleTrash()}
          onRestore={() => {
            if (!effectiveSelectedId) return;
            mutateWithUndo("Restored to inbox", (prev) =>
              prev.map((t) =>
                t.id === effectiveSelectedId ? { ...t, trashed: false } : t
              )
            );
          }}
          onDeleteForever={() => handleTrash()}
          onToggleNeedsReply={() => {
            if (!effectiveSelectedId) return;
            updateOne(effectiveSelectedId, (t) => ({
              ...t,
              needsReply: !t.needsReply,
            }));
          }}
          onStageChange={(nextStage: KanbanStage) => {
            if (!effectiveSelectedId) return;
            updateOne(effectiveSelectedId, (t) => ({
              ...t,
              stage: nextStage,
              detectedSignal: t.detectedSignal
                ? { ...t.detectedSignal, applied: true }
                : null,
            }));
          }}
          onLinkOpportunity={handleLinkOpportunity}
          onApplyDetectedStage={() => {
            if (!selectedThread?.detectedSignal?.suggestedStage) return;
            const stage = selectedThread.detectedSignal.suggestedStage;
            updateOne(selectedThread.id, (t) => ({
              ...t,
              stage,
              detectedSignal: t.detectedSignal
                ? { ...t.detectedSignal, applied: true }
                : null,
            }));
          }}
          onSendReply={handleSendReply}
          onSaveReplyDraft={handleSaveReplyDraft}
          onOpenDraftEditor={(draft) => {
            setEditingDraft(draft);
            setComposePreset(null);
            setComposeOpen(true);
          }}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />
      </section>

      {/* Compose / Edit Draft Modal */}
      <ComposeDialog
        open={composeOpen}
        initialDraft={editingDraft}
        initialPreset={composePreset}
        onClose={() => {
          setComposeOpen(false);
          setEditingDraft(null);
          setComposePreset(null);
        }}
        onSend={handleComposeSend}
        onSaveDraft={handleSaveDraft}
      />

      {/* Quiet Undo Toast */}
      {undoEntry ? (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-40 flex items-center gap-3 rounded-sm border border-border bg-popover px-3.5 py-2 text-xs shadow-lg"
        >
          <span className="text-foreground">{undoEntry.message}</span>
          <button
            type="button"
            onClick={handleUndo}
            className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline"
          >
            Undo (Z)
          </button>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setUndoEntry(null)}
            className="cursor-pointer text-muted-foreground hover:text-foreground"
          >
            <XIcon className="size-3" />
          </button>
        </div>
      ) : null}

      {/* Minimalist Keyboard Shortcuts Sheet */}
      {shortcutsOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShortcutsOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            className="w-full max-w-md rounded-[0.25rem] border border-border bg-popover p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="font-mono text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
                Keyboard shortcuts
              </span>
              <button
                type="button"
                aria-label="Close shortcuts"
                onClick={() => setShortcutsOpen(false)}
                className="cursor-pointer text-muted-foreground hover:text-foreground"
              >
                <XIcon className="size-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 divide-y divide-border/40 text-xs">
              {SHORTCUTS.map(([keys, desc]) => (
                <div
                  key={keys}
                  className="flex items-center justify-between py-2"
                >
                  <span className="text-muted-foreground">{desc}</span>
                  <kbd className="font-mono text-[11px] text-foreground">
                    {keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
