"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ClockIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PaperclipIcon,
  RefreshCwIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SkipForwardIcon,
  SparklesIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { LinkedInDmDrafter } from "@/components/linkedin/linkedin-dm-drafter";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  computeSchedulePresetIso,
  SCHEDULE_PRESET_OPTIONS,
} from "@/lib/gmail/time";
import type {
  ConnectionTier,
  EmailVerificationStatus,
  FollowupDraft,
  GmailHealthView,
  OutboundQueueItem,
  QuickAttachmentOption,
} from "@/lib/gmail/types";
import { sanitizeLinkedInUrl } from "@/lib/linkedin/types";
import { cn } from "@/lib/utils";

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

/**
 * Lightweight client-side word overlap ratio matching server edit-learning trigger (>= 10%).
 */
function estimateEditRatio(original: string, current: string): number {
  const toWords = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\w']+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

  const a = toWords(original);
  const b = toWords(current);
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0 || b.length === 0) return 1;

  const counts = new Map<string, number>();
  for (const w of a) counts.set(w, (counts.get(w) ?? 0) + 1);
  let matched = 0;
  for (const w of b) {
    const c = counts.get(w) ?? 0;
    if (c > 0) {
      matched += 1;
      counts.set(w, c - 1);
    }
  }
  return 1 - matched / Math.max(a.length, b.length);
}

function tierBadgeMeta(tier: ConnectionTier): {
  label: string;
  className: string;
} {
  switch (tier) {
    case "direct_1st":
      return {
        label: "1st-Degree Connection",
        className:
          "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
      };
    case "inferred_2nd_bridge":
      return {
        label: "2nd-Degree Bridge",
        className:
          "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-400",
      };
    case "shared_affinity":
      return {
        label: "Shared Affinity",
        className:
          "border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-400",
      };
    default:
      return {
        label: "Cold Outbound",
        className: "border-border/70 bg-muted/50 text-muted-foreground",
      };
  }
}

function hunterBadgeMeta(
  status: EmailVerificationStatus,
  confidence: number | null
): {
  label: string;
  blocked: boolean;
  className: string;
} {
  switch (status) {
    case "valid":
      return {
        label: confidence ? `Verified ${confidence}%` : "Verified",
        blocked: false,
        className:
          "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
      };
    case "accept_all":
      return {
        label: confidence ? `Accept-All ${confidence}%` : "Accept-All",
        blocked: false,
        className:
          "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400",
      };
    case "invalid":
      return {
        label: "Invalid — Send Blocked",
        blocked: true,
        className: "border-destructive/40 bg-destructive/10 text-destructive",
      };
    case "bounced":
      return {
        label: "Bounced — Send Blocked",
        blocked: true,
        className: "border-destructive/40 bg-destructive/10 text-destructive",
      };
    default:
      return {
        label: "Unverified",
        blocked: false,
        className: "border-border/70 bg-muted/50 text-muted-foreground",
      };
  }
}

function formatRemoteBadge(status: string): { label: string; warn: boolean } {
  switch (status) {
    case "true_remote":
      return { label: "True Remote", warn: false };
    case "state_restricted":
      return { label: "State-Restricted Remote", warn: true };
    case "hybrid_disguised":
      return { label: "Hybrid / Disguised", warn: true };
    case "onsite":
      return { label: "On-site", warn: true };
    default:
      return { label: "Remote Unverified", warn: false };
  }
}

function formatEmploymentBadge(type: string, healthcare: string): string {
  const emp =
    type === "w2_full_time"
      ? "W-2"
      : type === "w2_part_time"
        ? "W-2 PT"
        : type === "contract_1099"
          ? "1099"
          : type === "fractional"
            ? "Fractional"
            : "Role";
  if (healthcare === "confirmed") return `${emp} + Healthcare`;
  if (healthcare === "none") return `${emp} · No Healthcare`;
  return emp;
}

export function OutboundReviewQueue({
  items,
  gmail,
  timezone,
  quickAttachments,
  initialOutboundId,
  initialOpportunityId,
  initialContactId,
  onItemSent,
  onItemSkipped,
  onItemUpdated,
  onRefreshQueue,
}: {
  items: OutboundQueueItem[];
  gmail: GmailHealthView;
  timezone: string;
  quickAttachments: QuickAttachmentOption[];
  initialOutboundId?: string | null;
  initialOpportunityId?: string | null;
  initialContactId?: string | null;
  onItemSent: (id: string, sentToday?: number) => void;
  onItemSkipped: (id: string) => void;
  onItemUpdated: (item: OutboundQueueItem) => void;
  onRefreshQueue: () => Promise<boolean>;
}) {
  const initialIndex = useMemo(() => {
    if (items.length === 0) return 0;
    if (initialOutboundId) {
      const exactIdx = items.findIndex((it) => it.id === initialOutboundId);
      if (exactIdx >= 0) return exactIdx;
    }
    if (initialOpportunityId || initialContactId) {
      const idx = items.findIndex(
        (it) =>
          (initialOpportunityId && it.opportunityId === initialOpportunityId) ||
          (initialContactId &&
            (it.targetContactId === initialContactId ||
              it.recipientContactId === initialContactId))
      );
      if (idx >= 0) return idx;
    }
    return 0;
  }, [items, initialOutboundId, initialOpportunityId, initialContactId]);

  const targetParamKey = `${initialOutboundId ?? ""}|${initialOpportunityId ?? ""}|${initialContactId ?? ""}`;
  const [idxState, setIdxState] = useState<{
    paramKey: string;
    idx: number;
  }>(() => ({ paramKey: targetParamKey, idx: initialIndex }));
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const activeRawIdx =
    idxState.paramKey === targetParamKey ? idxState.idx : initialIndex;
  const safeIdx =
    items.length === 0 ? 0 : Math.min(Math.max(0, activeRawIdx), items.length - 1);
  const currentItem = items[safeIdx] ?? null;

  async function handleRefreshClick() {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const ok = await onRefreshQueue();
      if (!ok) {
        setRefreshError("Could not refresh outbound queue. Please try again.");
      }
    } catch {
      setRefreshError("Network error refreshing outbound queue.");
    } finally {
      setRefreshing(false);
    }
  }

  if (!currentItem) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-border/60 px-5">
          <span className="font-mono text-[11px] font-medium uppercase tracking-widest text-foreground">
            Outbound Queue · 0 ready
          </span>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefreshClick()}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-border/70 px-2.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <RefreshCwIcon className={cn("size-3", refreshing && "animate-spin")} />
            Refresh
          </button>
        </div>

        {refreshError ? (
          <div
            role="alert"
            className="border-b border-destructive/30 bg-destructive/10 px-5 py-2 text-xs text-destructive"
          >
            {refreshError}
          </div>
        ) : null}

        <div className="flex flex-1 flex-col items-center justify-center gap-3.5 px-6 text-center">
          <div className="flex size-10 items-center justify-center rounded-sm border border-border/70 bg-muted/40 text-primary">
            <CheckCircle2Icon className="size-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-heading text-base font-semibold text-foreground">
              Outbound queue is clear
            </h2>
            <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
              Promote high-fit roles from Jobs or draft warm outreach from Network —
              BagChase researches Exa company hooks, verifies emails with Hunter.io,
              and stages Touch 1–3 drafts + LinkedIn DMs here for 1-click send.
            </p>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <Link
              href="/jobs"
              className="inline-flex h-8 items-center rounded-sm bg-primary px-3.5 font-mono text-[11px] font-medium uppercase tracking-wider text-primary-foreground transition-opacity hover:opacity-90"
            >
              Discover Jobs
            </Link>
            <Link
              href="/network"
              className="inline-flex h-8 items-center rounded-sm border border-border/70 px-3.5 font-mono text-[11px] uppercase tracking-wider text-foreground transition-colors hover:bg-muted"
            >
              Browse Network
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Slim Queue Navigation Strip */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4 md:px-6">
        <div className="flex items-center gap-3">
          <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-foreground">
            Outbound Queue
          </span>
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
            Item {safeIdx + 1} of {items.length}
          </span>
          <span className="hidden text-border sm:inline">·</span>
          <span className="hidden font-mono text-[10px] uppercase tracking-wider text-muted-foreground sm:inline">
            Sent today:{" "}
            <strong
              className={cn(
                "tabular-nums",
                gmail.sentToday >= gmail.dailySendLimit
                  ? "text-destructive"
                  : "text-foreground"
              )}
            >
              {gmail.sentToday}/{gmail.dailySendLimit}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safeIdx <= 0}
            onClick={() =>
              setIdxState({
                paramKey: targetParamKey,
                idx: Math.max(0, safeIdx - 1),
              })
            }
            title="Previous draft"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm border border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeftIcon className="size-3.5" />
          </button>
          <button
            type="button"
            disabled={safeIdx >= items.length - 1}
            onClick={() =>
              setIdxState({
                paramKey: targetParamKey,
                idx: Math.min(items.length - 1, safeIdx + 1),
              })
            }
            title="Next draft"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm border border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRightIcon className="size-3.5" />
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefreshClick()}
            title="Refresh outbound queue"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <RefreshCwIcon className={cn("size-3.5", refreshing && "animate-spin")} />
          </button>
        </div>
      </div>

      {refreshError ? (
        <div
          role="alert"
          className="border-b border-destructive/30 bg-destructive/10 px-5 py-2 text-xs text-destructive"
        >
          {refreshError}
        </div>
      ) : null}

      {/* Split-Pane Review Workspace */}
      <OutboundReviewSplitItem
        key={currentItem.id}
        item={currentItem}
        gmail={gmail}
        timezone={timezone}
        quickAttachments={quickAttachments}
        onSent={(sentToday) => onItemSent(currentItem.id, sentToday)}
        onSkipped={() => onItemSkipped(currentItem.id)}
        onUpdated={onItemUpdated}
      />
    </div>
  );
}

function OutboundReviewSplitItem({
  item,
  gmail,
  timezone,
  quickAttachments,
  onSent,
  onSkipped,
  onUpdated,
}: {
  item: OutboundQueueItem;
  gmail: GmailHealthView;
  timezone: string;
  quickAttachments: QuickAttachmentOption[];
  onSent: (sentToday?: number) => void;
  onSkipped: () => void;
  onUpdated: (item: OutboundQueueItem) => void;
}) {
  const [toEmail, setToEmail] = useState(
    item.bridgeContact?.email ?? item.contact.email ?? ""
  );
  const [subject, setSubject] = useState(
    item.finalSubject ?? item.originalAiSubject
  );
  const [body, setBody] = useState(item.finalBody ?? item.originalAiBody);
  const [attachments, setAttachments] = useState<QuickAttachmentOption[]>(
    item.opportunity?.recommendedAttachment
      ? [item.opportunity.recommendedAttachment]
      : []
  );
  const [enrollFollowUps, setEnrollFollowUps] = useState(true);
  const [followups, setFollowups] = useState<FollowupDraft[]>(
    item.followupDrafts.length > 0
      ? item.followupDrafts
      : [
          {
            stepIndex: 1,
            delayDays: 3,
            kind: "in_thread_bump",
            body: `Hi ${item.contact.name.split(" ")[0] || "there"},\n\nBumping this in case it got buried this week — would love to connect if the role is still open.`,
          },
          {
            stepIndex: 2,
            delayDays: 7,
            kind: "close_loop",
            body: `Hi ${item.contact.name.split(" ")[0] || "there"},\n\nLast quick note from me so I don't crowd your inbox. Happy to connect with whoever is running the search—wishing the team a great quarter!`,
          },
        ]
  );
  const [followupsOpen, setFollowupsOpen] = useState(false);

  const [regenOpen, setRegenOpen] = useState(false);
  const [regenHint, setRegenHint] = useState("");
  const [regenVersion, setRegenVersion] = useState(0);
  const [regenerating, setRegenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [dmSent, setDmSent] = useState(Boolean(item.linkedinDmSentAt));
  const fileInputRef = useRef<HTMLInputElement>(null);

  const safeLinkedinUrl = sanitizeLinkedInUrl(item.contact.linkedinUrl);

  const editRatio = useMemo(
    () => estimateEditRatio(item.originalAiBody, body),
    [item.originalAiBody, body]
  );
  const willLearnStyle = editRatio >= 0.1;
  const wordCount = useMemo(() => countWords(body), [body]);

  const hunterMeta = hunterBadgeMeta(
    item.contact.emailVerificationStatus,
    item.contact.hunterConfidence
  );
  const storedRecipientEmail = (
    item.bridgeContact?.email ??
    item.contact.email ??
    ""
  )
    .trim()
    .toLowerCase();
  const isCurrentEmailBlocked =
    hunterMeta.blocked &&
    (!toEmail.trim() ||
      toEmail.trim().toLowerCase() === storedRecipientEmail);
  const canSendNowViaGmail =
    gmail.status === "connected" && gmail.permissionScope === "full-send";
  const tierMeta = tierBadgeMeta(item.contact.connectionTier);
  const remoteMeta = item.opportunity
    ? formatRemoteBadge(item.opportunity.remoteVerification)
    : null;

  function handleLinkedInDmLogged() {
    setDmSent(true);
    void fetch(`/api/outbound/${item.id}/dm-status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ copied: true, sent: true }),
    }).catch(() => undefined);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploading(true);
    setErrorMsg(null);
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
          setErrorMsg(data.error || "Attachment upload failed.");
          continue;
        }
        const uploadedPath = data.path;
        setAttachments((prev) => [
          ...prev,
          {
            id: data.id ?? `up-${Date.now()}`,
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

  async function handleRegenerate() {
    setRegenerating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/outbound/${item.id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hint: regenHint.trim() || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        subject?: string;
        body?: string;
        followupDrafts?: FollowupDraft[];
        companionLinkedinDm?: string;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || "Could not regenerate draft.");
        return;
      }
      if (data.subject) setSubject(data.subject);
      if (data.body) setBody(data.body);
      if (Array.isArray(data.followupDrafts)) setFollowups(data.followupDrafts);
      onUpdated({
        ...item,
        originalAiSubject: data.subject ?? item.originalAiSubject,
        originalAiBody: data.body ?? item.originalAiBody,
        finalSubject: null,
        finalBody: null,
        followupDrafts: data.followupDrafts ?? item.followupDrafts,
        companionLinkedinDm: data.companionLinkedinDm ?? item.companionLinkedinDm,
      });
      setRegenVersion((v) => v + 1);
      setRegenHint("");
      setRegenOpen(false);
      setStatusMsg("Draft regenerated with your voice rules.");
    } catch {
      setErrorMsg("Network error regenerating draft.");
    } finally {
      setRegenerating(false);
    }
  }

  async function handleSend(
    sendMode: "now" | "staggered" | "scheduled",
    scheduledAt?: string
  ) {
    if (isCurrentEmailBlocked) {
      setErrorMsg(
        "Send blocked because Hunter.io marked this email invalid/bounced. Enter a verified alternate email, use the LinkedIn DM drafter, or Skip."
      );
      return;
    }
    if (!toEmail.trim() || !subject.trim() || !body.trim()) {
      setErrorMsg("Recipient, subject, and body are required.");
      return;
    }
    if (sendMode === "now" && !canSendNowViaGmail) {
      setErrorMsg(
        gmail.status !== "connected"
          ? "Connect Gmail in the top banner first to send immediately, or choose Queue / Schedule."
          : "Upgrade Gmail to Full Send in the top banner to send immediately, or choose Queue / Schedule."
      );
      return;
    }

    setSending(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const res = await fetch(`/api/outbound/${item.id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toEmail: toEmail.trim(),
          finalSubject: subject.trim(),
          finalBody: body.trim(),
          attachments: attachments.map((a) => ({
            bucket: a.storageBucket,
            path: a.storagePath,
            filename: a.name,
            mimeType: a.mimeType,
          })),
          sendMode,
          scheduledAt,
          enrollFollowUps,
          followupDrafts: enrollFollowUps ? followups : [],
          companionDmSent: dmSent,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sentToday?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to send outbound draft.");
        return;
      }
      onSent(data.sentToday);
    } catch {
      setErrorMsg("Network error sending outbound draft.");
    } finally {
      setSending(false);
    }
  }

  async function handleSkip() {
    setSkipping(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/outbound/${item.id}/skip`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(data.error || "Could not skip draft.");
        return;
      }
      onSkipped();
    } catch {
      setErrorMsg("Network error skipping draft.");
    } finally {
      setSkipping(false);
    }
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border/60 overflow-y-auto lg:grid-cols-[minmax(0,45%)_minmax(0,55%)] lg:divide-x lg:divide-y-0 lg:overflow-hidden">
      {/* LEFT PANE: Account & Contact Dossier */}
      <div className="quiet-scrollbar flex min-h-0 flex-col gap-5 p-5 lg:overflow-y-auto">
        {/* Opportunity Header + Dual-Axis Scores + EA Verification Badges */}
        {item.opportunity ? (
          <div className="space-y-3 border-b border-border/50 pb-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {item.opportunity.code}
                  </span>
                  {item.companyStage ? (
                    <span className="font-mono text-[10px] text-muted-foreground">
                      · {item.companyStage}
                    </span>
                  ) : null}
                </div>
                <h2 className="mt-0.5 truncate font-heading text-base font-semibold text-foreground">
                  {item.opportunity.company}
                </h2>
                <p className="truncate text-xs text-muted-foreground">
                  {item.opportunity.role}
                </p>
              </div>

              <Link
                href={`/pipeline?card=${encodeURIComponent(item.opportunity.id)}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border/70 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Pipeline
                <ExternalLinkIcon className="size-2.5" />
              </Link>
            </div>

            {/* Dual-Axis Fit x Conversion Scores */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center rounded-sm border border-primary/35 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                Fit {item.opportunity.fitScore}
              </span>
              <span className="inline-flex items-center rounded-sm border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Convert {item.opportunity.conversionScore}
              </span>
              <span className="inline-flex items-center rounded-sm border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-[10px] text-foreground">
                {item.opportunity.compRange}
              </span>
            </div>

            {/* EA Verification Badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              {remoteMeta ? (
                <span
                  className={cn(
                    "inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider",
                    remoteMeta.warn
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                      : "border-border/70 bg-muted/40 text-foreground/85"
                  )}
                >
                  {remoteMeta.label}
                </span>
              ) : null}
              <span className="inline-flex items-center rounded-sm border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider text-foreground/85">
                {formatEmploymentBadge(
                  item.opportunity.employmentType,
                  item.opportunity.healthcareStatus
                )}
              </span>
              <span
                className={cn(
                  "inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider",
                  item.opportunity.employerKind === "direct_hire"
                    ? "border-border/70 bg-muted/40 text-foreground/85"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                )}
              >
                {item.opportunity.employerKind === "direct_hire"
                  ? "Direct Hire"
                  : item.opportunity.employerKind === "va_agency"
                    ? "VA Agency"
                    : "Staffing Agency"}
              </span>
            </div>
          </div>
        ) : null}

        {/* 4-Tier Connection & Shared Affinity Card */}
        <div className="space-y-2 rounded-sm border border-border/70 bg-muted/20 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              <UsersIcon className="size-3" />
              Connection &amp; Affinity
            </span>
            <span
              className={cn(
                "inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase tracking-wider",
                tierMeta.className
              )}
            >
              {tierMeta.label}
            </span>
          </div>

          {item.bridgeContact ? (
            <p className="text-xs leading-relaxed text-foreground">
              Intro path via{" "}
              <strong className="font-medium">{item.bridgeContact.name}</strong>{" "}
              ({item.bridgeContact.title || item.bridgeContact.company})
              {item.bridgeContact.relationLabel
                ? ` · ${item.bridgeContact.relationLabel}`
                : ""}
            </p>
          ) : null}

          {item.contact.affinityReasons.length > 0 ? (
            <ul className="space-y-1 text-xs text-foreground/90">
              {item.contact.affinityReasons.map((reason, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-violet-500" />
                  <span>
                    <strong className="font-medium">{reason.label}</strong>
                    {reason.detail ? ` — ${reason.detail}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : item.contact.sharedContext || item.opportunity?.connectionSummary ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {item.contact.sharedContext || item.opportunity?.connectionSummary}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              No direct overlap detected — relying on tailored Exa hooks &amp; verified
              direct email.
            </p>
          )}
        </div>

        {/* Contact & Hunter Verification Strip */}
        <div className="space-y-2.5 border-b border-border/50 pb-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-sm border border-border/70 bg-muted font-mono text-[10px] font-semibold text-foreground">
                  {item.contact.initials}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">
                    {item.contact.name}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {item.contact.title || "Decision Maker"}
                    {item.contact.persona
                      ? ` · ${item.contact.persona.replace(/_/g, " ")}`
                      : ""}
                  </p>
                </div>
              </div>
            </div>

            {safeLinkedinUrl ? (
              <a
                href={safeLinkedinUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border/70 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                LinkedIn
                <ExternalLinkIcon className="size-2.5" />
              </a>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider",
                hunterMeta.className
              )}
            >
              {hunterMeta.blocked ? (
                <ShieldAlertIcon className="size-3" />
              ) : (
                <ShieldCheckIcon className="size-3" />
              )}
              Hunter: {hunterMeta.label}
            </span>
            {item.contact.email ? (
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {item.contact.email}
              </span>
            ) : (
              <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                No email on file yet
              </span>
            )}
          </div>
        </div>

        {/* Exa Research Hooks & Contact Signals */}
        {item.companyHooks.length > 0 || item.contact.signals.length > 0 ? (
          <div className="space-y-2 border-b border-border/50 pb-4">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Exa Research Hooks
            </span>
            <ul className="space-y-1.5 text-xs leading-relaxed text-foreground/85">
              {item.companyHooks.map((hook, i) => (
                <li key={`h-${i}`} className="flex items-start gap-2">
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />
                  <span>{hook}</span>
                </li>
              ))}
              {item.contact.signals.slice(0, 2).map((sig, i) => (
                <li key={`s-${i}`} className="flex items-start gap-2">
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground" />
                  <span>{sig}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Companion LinkedIn Message Drafter (Edit-to-Learn) */}
        <LinkedInDmDrafter
          key={`${item.id}-${regenVersion}`}
          contactId={item.contact.id}
          contactName={item.contact.name}
          contactTitle={item.contact.title}
          contactCompany={item.contact.company || item.opportunity?.company}
          linkedinUrl={safeLinkedinUrl}
          opportunityId={item.opportunityId}
          bridgeContactId={item.bridgeContact?.id ?? null}
          bridgeContactName={item.bridgeContact?.name ?? null}
          defaultKind={
            item.mode === "warm-intro" && item.bridgeContact
              ? "warm_intro_ask"
              : "dm"
          }
          initialDraft={item.companionLinkedinDm}
          autoDraft={false}
          compact
          onSent={handleLinkedInDmLogged}
        />
      </div>

      {/* RIGHT PANE: Pre-Drafted Editable Email & 1-Click Send */}
      <div className="flex min-h-0 flex-col bg-background">
        <div className="quiet-scrollbar flex-1 overflow-y-auto px-5 py-5 md:px-7">
          <div className="mx-auto max-w-2xl space-y-4">
            {/* Gmail Disconnected / Scope Notice */}
            {!canSendNowViaGmail ? (
              <div className="flex items-start gap-2.5 rounded-sm border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-0.5">
                  <p className="font-medium">
                    {gmail.status !== "connected"
                      ? "Gmail is not connected yet."
                      : `Gmail is connected in ${gmail.permissionScope} mode.`}
                  </p>
                  <p className="opacity-90">
                    Connect Gmail with Full Send in the banner above to send now — or
                    use <strong>Queue / Schedule</strong> or the LinkedIn DM drafter on
                    the left.
                  </p>
                </div>
              </div>
            ) : null}

            {/* Hunter Invalid / Bounced Guardrail Alert */}
            {isCurrentEmailBlocked ? (
              <div className="flex items-start gap-2.5 rounded-sm border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-1">
                  <p className="font-medium">
                    Send blocked — Hunter.io flagged this email as{" "}
                    {item.contact.emailVerificationStatus}.
                  </p>
                  <p className="text-foreground/80">
                    To protect your personal Gmail sender reputation, automated sends are
                    disabled for this address. Enter a verified alternate email below, use
                    the Companion LinkedIn DM on the left, or Skip.
                  </p>
                </div>
              </div>
            ) : null}

            {/* Error / Status banners */}
            {errorMsg ? (
              <div className="rounded-sm border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {errorMsg}
              </div>
            ) : null}
            {statusMsg ? (
              <div className="rounded-sm border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-primary">
                {statusMsg}
              </div>
            ) : null}

            {/* Editable To & Subject */}
            <div className="divide-y divide-border/50 border-y border-border/60">
              <div className="flex items-center gap-3 py-2.5">
                <span className="w-16 shrink-0 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  To
                </span>
                <input
                  type="email"
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="executive@company.com"
                  className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/55 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3 py-2.5">
                <span className="w-16 shrink-0 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Subject
                </span>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Subject line…"
                  className="flex-1 bg-transparent text-xs font-medium text-foreground placeholder:font-normal placeholder:text-muted-foreground/55 focus:outline-none"
                />
              </div>
            </div>

            {/* Editable Plain-Text Body + Edit-to-Learn Cue */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Touch 1 · Plain-text Gmail
                </span>
                <div className="flex items-center gap-2.5">
                  {willLearnStyle ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-primary">
                      <SparklesIcon className="size-3" />
                      Edited · Agent will learn your style
                    </span>
                  ) : null}
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {wordCount} words
                  </span>
                </div>
              </div>

              <textarea
                rows={11}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !sending) {
                    e.preventDefault();
                    void handleSend("now");
                  }
                }}
                placeholder="Write your message…"
                className="w-full resize-y rounded-sm border border-border/60 bg-transparent p-3.5 text-[13.5px] leading-[1.7] text-foreground placeholder:text-muted-foreground/55 focus:border-primary/60 focus:outline-none"
              />
            </div>

            {/* Attachments Picker */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFileUpload}
              />
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-border/70 px-2.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground">
                  {uploading ? (
                    <Loader2Icon className="size-3 animate-spin" />
                  ) : (
                    <PaperclipIcon className="size-3" />
                  )}
                  Attach
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-60">
                  <DropdownMenuItem
                    className="cursor-pointer text-xs"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Upload file from computer…
                  </DropdownMenuItem>
                  {quickAttachments.map((att) => (
                    <DropdownMenuItem
                      key={att.id}
                      className="cursor-pointer text-xs"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.some((a) => a.id === att.id) ? prev : [...prev, att]
                        )
                      }
                    >
                      <span className="truncate">{att.name}</span>
                      <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                        {att.sourceLabel}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-border/70 bg-muted/30 px-2 py-1 font-mono text-[10.5px] text-foreground"
                >
                  <PaperclipIcon className="size-3 text-primary" />
                  <span className="max-w-44 truncate">{att.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    onClick={() =>
                      setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                    }
                    className="cursor-pointer text-muted-foreground hover:text-foreground"
                  >
                    <XIcon className="size-3" />
                  </button>
                </span>
              ))}
            </div>

            {/* Expandable Touch 2 & 3 Multi-Touch Sequence Drawer */}
            <div className="rounded-sm border border-border/70 bg-muted/15">
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={enrollFollowUps}
                    onChange={(e) => setEnrollFollowUps(e.target.checked)}
                    className="size-3.5 accent-primary"
                  />
                  <span>
                    Enroll Touch 2 &amp; 3 ({followups.length} follow-ups · auto-stops on
                    reply or bounce)
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => setFollowupsOpen((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                >
                  {followupsOpen ? "Hide" : "Preview"}
                  {followupsOpen ? (
                    <ChevronUpIcon className="size-3" />
                  ) : (
                    <ChevronDownIcon className="size-3" />
                  )}
                </button>
              </div>

              {followupsOpen ? (
                <div className="space-y-3 border-t border-border/60 p-3.5">
                  {followups.map((touch, idx) => (
                    <div key={touch.stepIndex} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                          Touch {idx + 2} ·{" "}
                          {touch.kind === "in_thread_bump"
                            ? "In-Thread Bump"
                            : "Close the Loop"}
                        </span>
                        <label className="inline-flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
                          Day +
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={touch.delayDays}
                            onChange={(e) => {
                              const val = Math.max(1, Number(e.target.value) || 3);
                              setFollowups((prev) =>
                                prev.map((f, i) =>
                                  i === idx ? { ...f, delayDays: val } : f
                                )
                              );
                            }}
                            className="h-5 w-12 rounded-sm border border-border/70 bg-background px-1.5 text-center font-mono text-[10px] text-foreground"
                          />
                        </label>
                      </div>
                      <textarea
                        rows={3}
                        value={touch.body}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFollowups((prev) =>
                            prev.map((f, i) => (i === idx ? { ...f, body: val } : f))
                          );
                        }}
                        className="w-full resize-none rounded-sm border border-border/60 bg-background p-2.5 text-xs leading-relaxed text-foreground focus:border-primary/60 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Optional Regenerate Steering Box */}
            {regenOpen ? (
              <div className="flex items-center gap-2 rounded-sm border border-border/70 bg-muted/20 p-2.5">
                <input
                  type="text"
                  value={regenHint}
                  onChange={(e) => setRegenHint(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleRegenerate();
                    }
                  }}
                  placeholder='Steering note (e.g. "shorter", "lead with SMU", "warmer tone")…'
                  className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={regenerating}
                  onClick={() => void handleRegenerate()}
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-2.5 font-mono text-[10px] font-medium uppercase tracking-wider text-primary-foreground disabled:opacity-50"
                >
                  {regenerating ? (
                    <Loader2Icon className="size-3 animate-spin" />
                  ) : (
                    <SparklesIcon className="size-3" />
                  )}
                  Rewrite
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {/* Sticky Action Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-background px-5 py-3 md:px-7">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={skipping || sending}
              onClick={() => void handleSkip()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border border-border/70 px-3 font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              {skipping ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <SkipForwardIcon className="size-3.5" />
              )}
              {skipping ? "Skipping…" : "Skip / Next"}
            </button>

            <button
              type="button"
              disabled={regenerating || sending}
              onClick={() => setRegenOpen((v) => !v)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              {regenerating ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <SparklesIcon className="size-3.5" />
              )}
              {regenerating ? "Rewriting…" : "Regenerate"}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                disabled={
                  sending ||
                  isCurrentEmailBlocked ||
                  !toEmail.trim() ||
                  !body.trim()
                }
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-sm border border-border/70 px-2.5 font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ClockIcon className="size-3.5" />
                Queue / Schedule
                <ChevronDownIcon className="size-3 opacity-60" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuItem
                  className="cursor-pointer text-xs"
                  onClick={() => void handleSend("staggered")}
                >
                  Staggered business-hour slot (5–15m jitter)
                </DropdownMenuItem>
                {SCHEDULE_PRESET_OPTIONS.map((opt) => (
                  <DropdownMenuItem
                    key={opt.key}
                    className="cursor-pointer text-xs"
                    onClick={() =>
                      void handleSend(
                        "scheduled",
                        computeSchedulePresetIso(opt.key, timezone)
                      )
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
                isCurrentEmailBlocked ||
                !canSendNowViaGmail ||
                !toEmail.trim() ||
                !body.trim()
              }
              title={
                !canSendNowViaGmail
                  ? "Connect Gmail with Full Send first, or use Queue / Schedule"
                  : undefined
              }
              onClick={() => void handleSend("now")}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 font-mono text-[11px] font-medium uppercase tracking-wider text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {sending ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <SendIcon className="size-3.5" />
              )}
              {sending
                ? "Sending…"
                : enrollFollowUps
                  ? "Send & Start Sequence"
                  : "Send & Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
