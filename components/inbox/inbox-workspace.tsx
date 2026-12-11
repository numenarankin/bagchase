"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  RocketIcon,
  SendIcon,
  StarIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import {
  ComposeDialog,
  type ComposeActionResult,
  type ComposePreset,
  type ComposeSendPayload,
} from "@/components/inbox/compose-dialog";
import {
  GmailStatusBanner,
  type GmailCallbackNotice,
} from "@/components/inbox/gmail-status-banner";
import { OutboundReviewQueue } from "@/components/inbox/outbound-review-queue";
import {
  ThreadList,
  type ListQuickFilter,
} from "@/components/inbox/thread-list";
import {
  ThreadReader,
  type ReplyMode,
} from "@/components/inbox/thread-reader";
import {
  computeSnoozePresetIso,
  formatRelativeSyncedAt,
} from "@/lib/gmail/time";
import type {
  GmailHealthView,
  InboxThreadView,
  InboxWorkspaceInitialData,
  MailFolder,
  OpportunitySummaryOption,
  OutboundQueueItem,
  QuickAttachmentOption,
} from "@/lib/gmail/types";
import type { KanbanStage } from "@/lib/pipeline/data";
import { cn } from "@/lib/utils";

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
  ["⌘ ↵", "Send message"],
  ["?", "Toggle shortcuts"],
];

const VALID_FOLDERS: MailFolder[] = [
  "outbound",
  "inbox",
  "starred",
  "snoozed",
  "scheduled",
  "sent",
  "drafts",
  "archive",
  "trash",
];

function folderForThread(thread: InboxThreadView): MailFolder {
  if (thread.trashed) return "trash";
  if (thread.isDraft) return "drafts";
  if (thread.scheduledFor) return "scheduled";
  if (thread.snoozedUntil) return "snoozed";
  if (thread.archived) return "archive";
  return "inbox";
}

function resolveInitialContext(
  threads: InboxThreadView[],
  opportunities: OpportunitySummaryOption[],
  params: {
    folderParam: string | null;
    viewParam: string | null;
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
  const effectiveFolderParam =
    params.folderParam ??
    (params.viewParam === "outbound-queue" ? "outbound" : null);

  if (
    effectiveFolderParam &&
    VALID_FOLDERS.includes(effectiveFolderParam as MailFolder)
  ) {
    return {
      initialFolder: effectiveFolderParam as MailFolder,
      initialSelectedId: threads[0]?.id ?? null,
      initialComposeOpen: false,
      initialComposePreset: null,
      initialMobileShowReader: false,
    };
  }

  let matchedThread: InboxThreadView | undefined;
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
    const opp = opportunities.find((o) => o.id === params.opportunityParam);
    if (opp) {
      return {
        initialFolder: "inbox",
        initialSelectedId: threads[0]?.id ?? null,
        initialComposeOpen: true,
        initialComposePreset: {
          to: opp.primaryEmail ?? undefined,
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

export function InboxWorkspace({
  initialData,
}: {
  initialData: InboxWorkspaceInitialData;
}) {
  const searchParams = useSearchParams();
  const folderParam = searchParams.get("folder");
  const viewParam = searchParams.get("view");
  const threadParam = searchParams.get("thread");
  const opportunityParam = searchParams.get("opportunity");
  const contactParam = searchParams.get("contact");
  const outboundParam = searchParams.get("outbound");
  const gmailCallbackParam = searchParams.get("gmail");
  const composeToParam = searchParams.get("composeTo");
  const roleParam = searchParams.get("role");

  const [dismissedGmailParam, setDismissedGmailParam] = useState<string | null>(null);
  const gmailCallbackNotice = useMemo<GmailCallbackNotice | null>(() => {
    if (!gmailCallbackParam || gmailCallbackParam === dismissedGmailParam) {
      return null;
    }
    switch (gmailCallbackParam) {
      case "connected":
        return {
          tone: "success",
          message:
            "Gmail connected via Composio. Initial 14-day sync is running in the background.",
        };
      case "failed":
        return {
          tone: "error",
          message:
            "Gmail authorization failed or was canceled. Click Connect Gmail to try again.",
        };
      case "invalid_state":
        return {
          tone: "error",
          message:
            "Gmail OAuth state expired or did not match. Please click Connect Gmail again.",
        };
      case "incomplete":
        return {
          tone: "error",
          message:
            "Gmail connection did not finish activating in Composio. Please try connecting again.",
        };
      case "unauthorized":
        return {
          tone: "error",
          message:
            "Please sign in to your BagChase account before completing Gmail OAuth.",
        };
      case "setup_required":
        return {
          tone: "error",
          message:
            "Supabase is not configured yet. Check .env.local before connecting Gmail.",
        };
      case "error":
      default:
        return {
          tone: "error",
          message:
            "Could not finalize Gmail connection. Please try Connect Gmail again or check Settings.",
        };
    }
  }, [gmailCallbackParam, dismissedGmailParam]);

  const [threads, setThreads] = useState<InboxThreadView[]>(initialData.threads);
  const [outboundQueue, setOutboundQueue] = useState<OutboundQueueItem[]>(
    initialData.outboundQueue
  );
  const [labels, setLabels] = useState<string[]>(initialData.labels);
  const [gmail, setGmail] = useState<GmailHealthView>(initialData.gmail);
  const [opportunities] = useState<OpportunitySummaryOption[]>(
    initialData.opportunities
  );
  const [quickAttachments] = useState<QuickAttachmentOption[]>(
    initialData.quickAttachments
  );

  const initialCtx = useMemo(
    () =>
      resolveInitialContext(threads, opportunities, {
        folderParam,
        viewParam,
        threadParam,
        opportunityParam,
        composeToParam,
        roleParam,
      }),
    // Only evaluate on search param changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [folderParam, viewParam, threadParam, opportunityParam, composeToParam, roleParam]
  );

  const searchParamsKey = `${folderParam ?? ""}|${viewParam ?? ""}|${threadParam ?? ""}|${opportunityParam ?? ""}|${composeToParam ?? ""}|${roleParam ?? ""}`;

  const [folderState, setFolderState] = useState<{
    paramKey: string;
    value: MailFolder;
  }>(() => ({ paramKey: searchParamsKey, value: initialCtx.initialFolder }));
  const folder =
    folderState.paramKey === searchParamsKey
      ? folderState.value
      : initialCtx.initialFolder;
  const setFolder = useCallback(
    (next: MailFolder) => {
      setFolderState({ paramKey: searchParamsKey, value: next });
    },
    [searchParamsKey]
  );

  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<ListQuickFilter>("all");

  const [selectedIdState, setSelectedIdState] = useState<{
    paramKey: string;
    value: string | null;
  }>(() => ({
    paramKey: searchParamsKey,
    value: initialCtx.initialSelectedId,
  }));
  const selectedId =
    selectedIdState.paramKey === searchParamsKey
      ? selectedIdState.value
      : (initialCtx.initialSelectedId ?? selectedIdState.value);
  const setSelectedId = useCallback(
    (next: string | null) => {
      setSelectedIdState({ paramKey: searchParamsKey, value: next });
    },
    [searchParamsKey]
  );

  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [mobileShowReader, setMobileShowReader] = useState(
    initialCtx.initialMobileShowReader
  );

  const [composeState, setComposeState] = useState<{
    paramKey: string;
    open: boolean;
    preset: ComposePreset | null;
  }>(() => ({
    paramKey: searchParamsKey,
    open: initialCtx.initialComposeOpen,
    preset: initialCtx.initialComposePreset,
  }));
  const composeOpen =
    composeState.paramKey === searchParamsKey
      ? composeState.open
      : initialCtx.initialComposeOpen;
  const composePreset =
    composeState.paramKey === searchParamsKey
      ? composeState.preset
      : initialCtx.initialComposePreset;
  const setComposeOpen = useCallback(
    (next: boolean) => {
      setComposeState((prev) => ({
        paramKey: searchParamsKey,
        open: next,
        preset:
          prev.paramKey === searchParamsKey
            ? prev.preset
            : initialCtx.initialComposePreset,
      }));
    },
    [searchParamsKey, initialCtx.initialComposePreset]
  );
  const setComposePreset = useCallback(
    (next: ComposePreset | null) => {
      setComposeState((prev) => ({
        paramKey: searchParamsKey,
        open:
          prev.paramKey === searchParamsKey
            ? prev.open
            : initialCtx.initialComposeOpen,
        preset: next,
      }));
    },
    [searchParamsKey, initialCtx.initialComposeOpen]
  );

  const [editingDraft, setEditingDraft] = useState<InboxThreadView | null>(null);
  const [replyMode, setReplyMode] = useState<ReplyMode>("reply");
  const [labelsMenuOpen, setLabelsMenuOpen] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [addingLabel, setAddingLabel] = useState(false);
  const [newLabelInput, setNewLabelInput] = useState("");

  const searchInputRef = useRef<HTMLInputElement>(null);
  const replyInputRef = useRef<HTMLTextAreaElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 4500);
  }, []);

  const refreshThreadsFromServer = useCallback(async () => {
    const res = await fetch("/api/inbox/threads", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      threads?: InboxThreadView[];
      gmail?: GmailHealthView;
      labels?: string[];
    };
    if (data.threads) setThreads(data.threads);
    if (data.gmail) setGmail(data.gmail);
    if (data.labels && data.labels.length > 0) {
      setLabels((prev) => Array.from(new Set([...prev, ...data.labels!])));
    }
  }, []);

  const refreshOutboundQueue = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/outbound/queue", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(err.error || "Could not refresh outbound queue.");
        return false;
      }
      const data = (await res.json()) as {
        queue?: OutboundQueueItem[];
        gmail?: GmailHealthView;
      };
      if (data.queue) setOutboundQueue(data.queue);
      if (data.gmail) setGmail(data.gmail);
      return true;
    } catch {
      showToast("Network error refreshing outbound queue.");
      return false;
    }
  }, [showToast]);

  const lastSyncedLabel = formatRelativeSyncedAt(gmail.lastSyncedAt);

  // Folder counts
  const counts = useMemo(() => {
    const outbound = outboundQueue.length;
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
    return { outbound, inboxUnread, starred, snoozed, scheduled, drafts, trash };
  }, [threads, outboundQueue]);

  // Filtered thread list
  const visibleThreads = useMemo(() => {
    if (folder === "outbound" && !activeLabel) return [];
    const q = query.trim().toLowerCase();
    return threads.filter((t) => {
      if (activeLabel) {
        if (t.trashed || !t.labels.includes(activeLabel)) return false;
      } else {
        switch (folder) {
          case "inbox":
            if (
              t.trashed ||
              t.archived ||
              t.isDraft ||
              t.snoozedUntil ||
              t.scheduledFor
            ) {
              return false;
            }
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
                (m) => m.direction === "outbound" && !m.isScheduled
              )
            ) {
              return false;
            }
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
        !t.messages.some((m) => m.attachments.length > 0)
      ) {
        return false;
      }

      if (q) {
        const hay =
          `${t.company} ${t.role} ${t.fromName} ${t.fromEmail} ${t.subject} ${t.snippet} ${t.labels.join(" ")}`.toLowerCase();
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

  const patchThreadRemote = useCallback(
    async (threadId: string, body: Record<string, unknown>) => {
      const res = await fetch(`/api/inbox/threads/${encodeURIComponent(threadId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(err.error || "Could not update conversation.");
        await refreshThreadsFromServer();
      }
    },
    [refreshThreadsFromServer, showToast]
  );

  const updateOne = useCallback(
    (id: string, fn: (t: InboxThreadView) => InboxThreadView) => {
      setThreads((prev) => prev.map((t) => (t.id === id ? fn(t) : t)));
    },
    []
  );

  const handleSelectThread = useCallback(
    (threadId: string) => {
      setSelectedId(threadId);
      setMobileShowReader(true);
      setReplyMode("reply");
      setLabelsMenuOpen(false);
      const target = threads.find((t) => t.id === threadId);
      if (target?.unread) {
        updateOne(threadId, (t) => ({ ...t, unread: false }));
        void patchThreadRemote(threadId, { unread: false });
      }
    },
    [threads, updateOne, patchThreadRemote, setSelectedId]
  );

  const handleToggleArchive = useCallback(
    (id?: string) => {
      const targetId = id ?? effectiveSelectedId;
      const target = threads.find((t) => t.id === targetId);
      if (!target) return;
      const nextArchived = !target.archived;
      updateOne(target.id, (t) => ({
        ...t,
        archived: nextArchived,
        snoozedUntil: null,
        unread: false,
      }));
      setMobileShowReader(false);
      showToast(nextArchived ? "Archived conversation" : "Moved to inbox");
      void patchThreadRemote(target.id, {
        archived: nextArchived,
        snoozedUntil: null,
        unread: false,
      });
    },
    [effectiveSelectedId, threads, updateOne, showToast, patchThreadRemote]
  );

  const handleTrash = useCallback(
    (id?: string) => {
      const targetId = id ?? effectiveSelectedId;
      const target = threads.find((t) => t.id === targetId);
      if (!target) return;
      if (target.trashed) {
        setThreads((prev) => prev.filter((t) => t.id !== target.id));
        showToast("Deleted permanently");
        void fetch(`/api/inbox/threads/${encodeURIComponent(target.id)}`, {
          method: "DELETE",
        }).then(async (res) => {
          if (!res.ok) {
            const err = (await res.json().catch(() => ({}))) as { error?: string };
            showToast(err.error || "Could not permanently delete conversation.");
            await refreshThreadsFromServer();
          }
        });
      } else {
        updateOne(target.id, (t) => ({ ...t, trashed: true, unread: false }));
        showToast("Moved to trash");
        void patchThreadRemote(target.id, { trashed: true, unread: false });
      }
      setMobileShowReader(false);
    },
    [effectiveSelectedId, threads, updateOne, showToast, patchThreadRemote, refreshThreadsFromServer]
  );

  const handleSnooze = useCallback(
    (untilIso: string, label: string) => {
      if (!effectiveSelectedId) return;
      updateOne(effectiveSelectedId, (t) => ({
        ...t,
        snoozedUntil: untilIso,
        archived: false,
        unread: false,
      }));
      setMobileShowReader(false);
      showToast(`Snoozed until ${label}`);
      void patchThreadRemote(effectiveSelectedId, { snoozedUntil: untilIso });
    },
    [effectiveSelectedId, updateOne, showToast, patchThreadRemote]
  );

  const handleUnsnooze = useCallback(() => {
    if (!effectiveSelectedId) return;
    updateOne(effectiveSelectedId, (t) => ({ ...t, snoozedUntil: null }));
    showToast("Moved back to inbox");
    void patchThreadRemote(effectiveSelectedId, { snoozedUntil: null });
  }, [effectiveSelectedId, updateOne, showToast, patchThreadRemote]);

  const handleCancelSchedule = useCallback(() => {
    if (!selectedThread) return;
    updateOne(selectedThread.id, (t) => ({
      ...t,
      scheduledFor: null,
      scheduledEmailId: null,
      messages: t.messages.filter((m) => !m.isScheduled),
    }));
    showToast("Scheduled send canceled");
    void patchThreadRemote(selectedThread.id, { cancelSchedule: true });
  }, [selectedThread, updateOne, showToast, patchThreadRemote]);

  const handleSequenceAction = useCallback(
    (action: "pause" | "resume" | "cancel") => {
      if (!selectedThread?.enrollment) return;
      const nextStatus =
        action === "pause"
          ? "paused"
          : action === "resume"
            ? "active"
            : "canceled";
      updateOne(selectedThread.id, (t) => ({
        ...t,
        enrollment: t.enrollment
          ? { ...t.enrollment, status: nextStatus }
          : null,
      }));
      showToast(
        action === "pause"
          ? "Sequence paused"
          : action === "resume"
            ? "Sequence resumed"
            : "Remaining sequence touches canceled"
      );
      void patchThreadRemote(selectedThread.id, { sequenceAction: action });
    },
    [selectedThread, updateOne, showToast, patchThreadRemote]
  );

  const handleLinkOpportunity = useCallback(
    (opp: OpportunitySummaryOption) => {
      if (!effectiveSelectedId) return;
      updateOne(effectiveSelectedId, (t) => ({
        ...t,
        opportunityId: opp.id,
        opportunityCode: opp.code,
        company: opp.company,
        role: opp.role,
        stage: opp.stage,
        fitScore: opp.fitScore,
        conversionScore: opp.conversionScore,
        compRange: opp.compRange,
      }));
      showToast(`Linked to ${opp.company} · ${opp.role}`);
      void patchThreadRemote(effectiveSelectedId, { opportunityId: opp.id });
    },
    [effectiveSelectedId, updateOne, showToast, patchThreadRemote]
  );

  const handleToggleStar = useCallback(
    (id?: string) => {
      const targetId = id ?? effectiveSelectedId;
      const target = threads.find((t) => t.id === targetId);
      if (!target) return;
      const nextStar = !target.starred;
      updateOne(target.id, (t) => ({ ...t, starred: nextStar }));
      void patchThreadRemote(target.id, { starred: nextStar });
    },
    [effectiveSelectedId, threads, updateOne, patchThreadRemote]
  );

  const handleToggleUnread = useCallback(() => {
    if (!selectedThread) return;
    const nextUnread = !selectedThread.unread;
    updateOne(selectedThread.id, (t) => ({ ...t, unread: nextUnread }));
    void patchThreadRemote(selectedThread.id, { unread: nextUnread });
  }, [selectedThread, updateOne, patchThreadRemote]);

  const handleToggleLabel = useCallback(
    (label: string) => {
      if (!selectedThread) return;
      const current = selectedThread.labels;
      const next = current.includes(label)
        ? current.filter((l) => l !== label)
        : [...current, label];
      updateOne(selectedThread.id, (t) => ({ ...t, labels: next }));
      void patchThreadRemote(selectedThread.id, { labels: next });
    },
    [selectedThread, updateOne, patchThreadRemote]
  );

  const handleCreateLabel = useCallback(
    (label: string, applyToSelected = true) => {
      setLabels((prev) => (prev.includes(label) ? prev : [...prev, label]));
      void fetch("/api/inbox/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: label }),
      }).then(async (res) => {
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          showToast(err.error || "Could not save label.");
        }
      });
      if (applyToSelected && selectedThread) {
        const next = Array.from(new Set([...selectedThread.labels, label]));
        updateOne(selectedThread.id, (t) => ({ ...t, labels: next }));
        void patchThreadRemote(selectedThread.id, { labels: next });
      }
    },
    [selectedThread, updateOne, patchThreadRemote, showToast]
  );

  const handleSendReply = useCallback(
    async (params: {
      body: string;
      mode: ReplyMode;
      to: string[];
      cc: string[];
      bcc: string[];
      attachments: QuickAttachmentOption[];
      followUpRemindAt: string | null;
      scheduledFor: string | null;
    }): Promise<boolean> => {
      if (!selectedThread) return false;
      const res = await fetch("/api/inbox/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: selectedThread.id,
          opportunityId: selectedThread.opportunityId,
          mode: params.mode,
          to: params.to,
          cc: params.cc,
          bcc: params.bcc,
          subject: selectedThread.subject,
          body: params.body,
          attachments: params.attachments.map((a) => ({
            bucket: a.storageBucket,
            path: a.storagePath,
            filename: a.name,
            mimeType: a.mimeType,
          })),
          followUpRemindAt: params.followUpRemindAt,
          scheduledFor: params.scheduledFor,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        sentToday?: number;
      };
      if (!res.ok) {
        showToast(data.error || "Failed to send message.");
        return false;
      }
      if (typeof data.sentToday === "number") {
        setGmail((prev) => ({ ...prev, sentToday: data.sentToday! }));
      }
      showToast(params.scheduledFor ? "Reply scheduled" : "Reply sent");
      await refreshThreadsFromServer();
      if (params.scheduledFor) {
        setActiveLabel(null);
        setFolder("scheduled");
      }
      return true;
    },
    [selectedThread, refreshThreadsFromServer, showToast, setFolder]
  );

  const handleSaveReplyDraft = useCallback(
    async (body: string): Promise<boolean> => {
      if (!selectedThread) return false;
      try {
        const res = await fetch("/api/inbox/drafts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            opportunityId: selectedThread.opportunityId,
            to: [selectedThread.fromEmail].filter(Boolean),
            subject: selectedThread.subject.startsWith("Re:")
              ? selectedThread.subject
              : `Re: ${selectedThread.subject}`,
            body,
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          showToast(err.error || "Could not save reply draft.");
          return false;
        }
        showToast("Saved reply to Drafts");
        await refreshThreadsFromServer();
        return true;
      } catch {
        showToast("Network error saving reply draft.");
        return false;
      }
    },
    [selectedThread, refreshThreadsFromServer, showToast]
  );

  const handleComposeSend = useCallback(
    async (payload: ComposeSendPayload): Promise<ComposeActionResult> => {
      try {
        const res = await fetch("/api/inbox/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            draftThreadId: payload.draftThreadId,
            opportunityId: payload.opportunityId,
            mode: "new",
            to: payload.to,
            cc: payload.cc,
            bcc: payload.bcc,
            subject: payload.subject,
            body: payload.body,
            attachments: payload.attachments.map((a) => ({
              bucket: a.storageBucket,
              path: a.storagePath,
              filename: a.name,
              mimeType: a.mimeType,
            })),
            scheduledFor: payload.scheduledFor,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          threadId?: string;
          sentToday?: number;
          error?: string;
        };
        if (!res.ok) {
          const msg = data.error || `Could not send email (HTTP ${res.status}).`;
          showToast(msg);
          return { ok: false, error: msg };
        }
        if (typeof data.sentToday === "number") {
          setGmail((prev) => ({ ...prev, sentToday: data.sentToday! }));
        }
        showToast(payload.scheduledFor ? "Email scheduled" : "Email sent via Gmail");
        await refreshThreadsFromServer();
        setActiveLabel(null);
        setFolder(payload.scheduledFor ? "scheduled" : "sent");
        if (data.threadId) setSelectedId(data.threadId);
        setMobileShowReader(true);
        return { ok: true };
      } catch {
        const msg = "Network error sending email.";
        showToast(msg);
        return { ok: false, error: msg };
      }
    },
    [refreshThreadsFromServer, showToast, setFolder, setSelectedId]
  );

  const handleSaveDraft = useCallback(
    async (
      payload: Omit<ComposeSendPayload, "scheduledFor" | "attachments">
    ): Promise<ComposeActionResult> => {
      try {
        const res = await fetch("/api/inbox/drafts", {
          method: payload.draftThreadId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: payload.draftThreadId ?? undefined,
            opportunityId: payload.opportunityId,
            to: payload.to,
            cc: payload.cc,
            bcc: payload.bcc,
            subject: payload.subject,
            body: payload.body,
          }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          const msg = data.error || `Could not save draft (HTTP ${res.status}).`;
          showToast(msg);
          return { ok: false, error: msg };
        }
        showToast("Saved to Drafts");
        await refreshThreadsFromServer();
        return { ok: true };
      } catch {
        const msg = "Network error saving draft.";
        showToast(msg);
        return { ok: false, error: msg };
      }
    },
    [refreshThreadsFromServer, showToast]
  );

  // Bulk helpers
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

  async function runBulkRemote(
    action:
      | "read"
      | "unread"
      | "archive"
      | "snooze"
      | "label"
      | "trash"
      | "restore"
      | "delete_forever"
      | "empty_trash",
    toastLabel: string,
    extra: { snoozedUntil?: string; label?: string } = {}
  ) {
    const ids = Array.from(checkedIds);
    if (action !== "empty_trash" && ids.length === 0) return;

    setCheckedIds(new Set());
    showToast(
      action === "empty_trash" ? toastLabel : `${toastLabel} (${ids.length})`
    );

    const res = await fetch("/api/inbox/threads/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        threadIds: ids,
        ...extra,
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(err.error || "Bulk update failed.");
    }
    await refreshThreadsFromServer();
  }

  const handleSync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await fetch("/api/inbox/sync", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        syncedCount?: number;
        autoStoppedSequences?: number;
        lastSyncedAt?: string | null;
        status?: string;
        error?: string;
      };
      if (!res.ok) {
        showToast(data.error || "Gmail sync unavailable.");
        return;
      }
      if (data.lastSyncedAt) {
        setGmail((prev) => ({ ...prev, lastSyncedAt: data.lastSyncedAt! }));
      }
      if (data.autoStoppedSequences && data.autoStoppedSequences > 0) {
        showToast(
          `Synced ${data.syncedCount ?? 0} messages · Auto-stopped ${data.autoStoppedSequences} sequence(s) on reply`
        );
      } else {
        showToast(`Synced Gmail (${data.syncedCount ?? 0} messages)`);
      }
      await Promise.all([refreshThreadsFromServer(), refreshOutboundQueue()]);
    } catch {
      showToast("Could not reach /api/inbox/sync.");
    } finally {
      setSyncing(false);
    }
  }, [syncing, refreshThreadsFromServer, refreshOutboundQueue, showToast]);

  // Keyboard shortcuts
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
      if ((e.key === "c" || e.key === "C") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setEditingDraft(null);
        setComposePreset(null);
        setComposeOpen(true);
        return;
      }

      if (folder === "outbound" && !activeLabel) return;

      if ((e.key === "h" || e.key === "H") && !e.metaKey && !e.ctrlKey) {
        if (selectedThread) {
          e.preventDefault();
          handleSnooze(
            computeSnoozePresetIso("tomorrow-9am", initialData.timezone),
            "Tomorrow, 9:00 AM"
          );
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
    folder,
    activeLabel,
    effectiveSelectedId,
    handleSelectThread,
    handleToggleArchive,
    handleSnooze,
    handleTrash,
    handleToggleStar,
    handleToggleUnread,
    selectedThread,
    visibleThreads,
    initialData.timezone,
    setComposeOpen,
    setComposePreset,
  ]);

  const FOLDERS: {
    id: MailFolder;
    label: string;
    Icon: typeof InboxIcon;
    count?: number;
  }[] = [
    {
      id: "outbound",
      label: "Outbound Queue",
      Icon: RocketIcon,
      count: counts.outbound,
    },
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

  const isOutboundMode = !activeLabel && folder === "outbound";

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Gmail Connection / Scope / Setup Banner */}
      <GmailStatusBanner
        gmail={gmail}
        authenticated={initialData.authenticated}
        setupReason={initialData.setupReason}
        callbackNotice={gmailCallbackNotice}
        onDismissCallbackNotice={() => setDismissedGmailParam(gmailCallbackParam)}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Pane 1: Slim Folder & Label Rail */}
        <aside
          aria-label="Mail folders"
          className="hidden w-48 shrink-0 flex-col border-r border-border/60 py-3 lg:flex"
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

          <nav className="quiet-scrollbar flex flex-1 flex-col gap-0.5 overflow-y-auto px-2">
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
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <Icon
                      className={cn(
                        "size-3.5 shrink-0",
                        active ? "text-primary" : "opacity-70"
                      )}
                    />
                    <span className="truncate">{label}</span>
                  </span>
                  {count && count > 0 ? (
                    <span
                      className={cn(
                        "font-mono text-[10px] tabular-nums",
                        id === "inbox" || id === "outbound"
                          ? "font-medium text-primary"
                          : "text-muted-foreground"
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

          <div className="space-y-1 border-t border-border/50 px-3 pt-2.5 text-[10px] text-muted-foreground/75">
            <div className="flex items-center justify-between">
              <Link
                href="/settings?tab=gmail"
                className="truncate font-mono transition-colors hover:text-foreground"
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
            <div className="font-mono text-[9.5px] tabular-nums text-muted-foreground/70">
              Quota: {gmail.sentToday}/{gmail.dailySendLimit} today
            </div>
          </div>
        </aside>

        {/* Mobile/Tablet Folder Strip + Main Content */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2 lg:hidden">
            <div className="no-scrollbar flex items-center gap-3 overflow-x-auto">
              {VALID_FOLDERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    setActiveLabel(null);
                    setFolder(f);
                    setMobileShowReader(false);
                  }}
                  className={cn(
                    "shrink-0 cursor-pointer font-mono text-[10px] uppercase tracking-wider",
                    !activeLabel && folder === f
                      ? "font-medium text-primary"
                      : "text-muted-foreground"
                  )}
                >
                  {f === "outbound"
                    ? `Outbound (${counts.outbound})`
                    : f}
                </button>
              ))}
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

          {isOutboundMode ? (
            <OutboundReviewQueue
              items={outboundQueue}
              gmail={gmail}
              timezone={initialData.timezone}
              quickAttachments={quickAttachments}
              initialOutboundId={outboundParam}
              initialOpportunityId={opportunityParam}
              initialContactId={contactParam}
              onItemSent={(id, sentToday) => {
                setOutboundQueue((prev) => prev.filter((it) => it.id !== id));
                if (typeof sentToday === "number") {
                  setGmail((prev) => ({ ...prev, sentToday }));
                }
                showToast("Outbound sent & sequence started");
                void refreshThreadsFromServer();
              }}
              onItemSkipped={(id) => {
                setOutboundQueue((prev) => prev.filter((it) => it.id !== id));
                showToast("Skipped outbound draft");
              }}
              onItemUpdated={(updated) => {
                setOutboundQueue((prev) =>
                  prev.map((it) => (it.id === updated.id ? updated : it))
                );
              }}
              onRefreshQueue={refreshOutboundQueue}
            />
          ) : (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {/* Pane 2: Minimalist Thread List */}
              <section
                aria-label="Threads"
                className={cn(
                  "flex min-h-0 w-full shrink-0 flex-col border-r border-border/60 md:w-[340px] lg:w-[360px]",
                  mobileShowReader && "hidden md:flex"
                )}
              >
                <ThreadList
                  threads={visibleThreads}
                  selectedId={effectiveSelectedId}
                  checkedIds={checkedIds}
                  query={query}
                  quickFilter={quickFilter}
                  allLabels={labels}
                  timezone={initialData.timezone}
                  isTrashFolder={!activeLabel && folder === "trash"}
                  syncing={syncing}
                  lastSyncedLabel={lastSyncedLabel}
                  searchInputRef={searchInputRef}
                  onQueryChange={setQuery}
                  onQuickFilterChange={setQuickFilter}
                  onSync={() => void handleSync()}
                  onSelect={handleSelectThread}
                  onToggleCheck={toggleCheck}
                  onToggleCheckAll={toggleCheckAll}
                  onClearChecked={() => setCheckedIds(new Set())}
                  onQuickStar={(id) => handleToggleStar(id)}
                  onQuickArchive={(id) => handleToggleArchive(id)}
                  onQuickTrash={(id) => handleTrash(id)}
                  onBulkRead={(unread) =>
                    void runBulkRemote(
                      unread ? "unread" : "read",
                      unread ? "Marked unread" : "Marked read"
                    )
                  }
                  onBulkArchive={() =>
                    void runBulkRemote("archive", "Archived")
                  }
                  onBulkSnooze={(untilIso, lbl) =>
                    void runBulkRemote("snooze", `Snoozed until ${lbl}`, {
                      snoozedUntil: untilIso,
                    })
                  }
                  onBulkLabel={(lbl) =>
                    void runBulkRemote("label", `Labeled #${lbl}`, {
                      label: lbl,
                    })
                  }
                  onBulkTrash={() =>
                    void runBulkRemote(
                      folder === "trash" ? "delete_forever" : "trash",
                      folder === "trash"
                        ? "Deleted permanently"
                        : "Moved to trash"
                    )
                  }
                  onBulkRestore={() =>
                    void runBulkRemote("restore", "Restored to inbox")
                  }
                  onEmptyTrash={() =>
                    void runBulkRemote("empty_trash", "Emptied trash")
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
                  gmail={gmail}
                  hasAnyThreads={visibleThreads.length > 0}
                  allLabels={labels}
                  opportunities={opportunities}
                  quickAttachments={quickAttachments}
                  timezone={initialData.timezone}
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
                  onSequenceAction={handleSequenceAction}
                  onToggleLabel={handleToggleLabel}
                  onCreateLabel={(lbl) => handleCreateLabel(lbl, true)}
                  onTrash={() => handleTrash()}
                  onRestore={() => {
                    if (!effectiveSelectedId) return;
                    updateOne(effectiveSelectedId, (t) => ({
                      ...t,
                      trashed: false,
                    }));
                    showToast("Restored to inbox");
                    void patchThreadRemote(effectiveSelectedId, {
                      trashed: false,
                    });
                  }}
                  onDeleteForever={() => handleTrash()}
                  onToggleNeedsReply={() => {
                    if (!selectedThread) return;
                    const next = !selectedThread.needsReply;
                    updateOne(selectedThread.id, (t) => ({
                      ...t,
                      needsReply: next,
                    }));
                    void patchThreadRemote(selectedThread.id, {
                      needsReply: next,
                    });
                  }}
                  onStageChange={(nextStage: KanbanStage) => {
                    if (!selectedThread) return;
                    updateOne(selectedThread.id, (t) => ({
                      ...t,
                      stage: nextStage,
                      detectedSignal: t.detectedSignal
                        ? { ...t.detectedSignal, applied: true }
                        : null,
                    }));
                    showToast(`Moved to ${nextStage}`);
                    void patchThreadRemote(selectedThread.id, {
                      stage: nextStage,
                    });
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
                    showToast(`Moved to ${stage}`);
                    void patchThreadRemote(selectedThread.id, {
                      applyDetectedSignal: true,
                    });
                  }}
                  onSendReply={handleSendReply}
                  onSaveReplyDraft={handleSaveReplyDraft}
                  onOpenDraftEditor={(draft) => {
                    setEditingDraft(draft);
                    setComposePreset(null);
                    setComposeOpen(true);
                  }}
                  onOpenShortcuts={() => setShortcutsOpen(true)}
                  onOpenCompose={() => {
                    setEditingDraft(null);
                    setComposePreset(null);
                    setComposeOpen(true);
                  }}
                  onOpenOutboundQueue={() => {
                    setActiveLabel(null);
                    setFolder("outbound");
                    setMobileShowReader(false);
                  }}
                />
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Compose / Edit Draft Modal */}
      <ComposeDialog
        open={composeOpen}
        initialDraft={editingDraft}
        initialPreset={composePreset}
        gmail={gmail}
        opportunities={opportunities}
        quickAttachments={quickAttachments}
        timezone={initialData.timezone}
        onClose={() => {
          setComposeOpen(false);
          setEditingDraft(null);
          setComposePreset(null);
        }}
        onSend={handleComposeSend}
        onSaveDraft={handleSaveDraft}
      />

      {/* Quiet Status Toast */}
      {toastMsg ? (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-40 flex items-center gap-3 rounded-sm border border-border bg-popover px-3.5 py-2 text-xs shadow-lg"
        >
          <span className="text-foreground">{toastMsg}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToastMsg(null)}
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
