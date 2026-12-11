"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ClockIcon,
  LinkIcon,
  Loader2Icon,
  PaperclipIcon,
  SendIcon,
  XIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  computeSchedulePresetIso,
  SCHEDULE_PRESET_OPTIONS,
} from "@/lib/gmail/time";
import type {
  GmailHealthView,
  InboxThreadView,
  OpportunitySummaryOption,
  QuickAttachmentOption,
} from "@/lib/gmail/types";

export interface ComposeActionResult {
  ok: boolean;
  error?: string;
}

export interface ComposePreset {
  to?: string;
  roleId?: string;
  subject?: string;
}

export interface ComposeSendPayload {
  draftThreadId: string | null;
  opportunityId: string | null;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  attachments: QuickAttachmentOption[];
  scheduledFor: string | null;
}

function parseEmailList(raw: string): string[] {
  return raw
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function ComposeForm({
  initialDraft,
  initialPreset,
  gmail,
  opportunities,
  quickAttachments,
  timezone,
  onClose,
  onSend,
  onSaveDraft,
}: {
  initialDraft: InboxThreadView | null;
  initialPreset?: ComposePreset | null;
  gmail: GmailHealthView;
  opportunities: OpportunitySummaryOption[];
  quickAttachments: QuickAttachmentOption[];
  timezone: string;
  onClose: () => void;
  onSend: (payload: ComposeSendPayload) => Promise<ComposeActionResult>;
  onSaveDraft: (
    payload: Omit<ComposeSendPayload, "scheduledFor" | "attachments">
  ) => Promise<ComposeActionResult>;
}) {
  const matchedPresetOpp = initialPreset?.roleId
    ? opportunities.find((o) => o.id === initialPreset.roleId)
    : undefined;

  const [opportunityId, setOpportunityId] = useState<string>(
    initialDraft?.opportunityId ?? matchedPresetOpp?.id ?? "none"
  );
  const [toEmail, setToEmail] = useState(
    initialDraft?.fromEmail ?? initialPreset?.to ?? matchedPresetOpp?.primaryEmail ?? ""
  );
  const [ccRaw, setCcRaw] = useState((initialDraft?.cc ?? []).join(", "));
  const [bccRaw, setBccRaw] = useState((initialDraft?.bcc ?? []).join(", "));
  const [showCcBcc, setShowCcBcc] = useState(
    Boolean(initialDraft?.cc?.length || initialDraft?.bcc?.length)
  );
  const [subject, setSubject] = useState(
    initialDraft?.subject ??
      initialPreset?.subject ??
      (matchedPresetOpp
        ? `${matchedPresetOpp.role} at ${matchedPresetOpp.company}`
        : "")
  );
  const [body, setBody] = useState(initialDraft?.draftBody ?? "");
  const [attachments, setAttachments] = useState<QuickAttachmentOption[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const linkedOpp = opportunities.find((o) => o.id === opportunityId) ?? null;
  const canSendViaGmail =
    gmail.status === "connected" && gmail.permissionScope === "full-send";

  async function handleConnectGmail() {
    setConnectingGmail(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/gmail/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permissionScope: "full-send",
          dailySendLimit: gmail.dailySendLimit || 20,
          returnTo: "/inbox",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        redirectUrl?: string;
        authUrl?: string;
        error?: string;
      };
      const targetUrl = data.redirectUrl || data.authUrl;
      if (res.ok && targetUrl) {
        window.location.assign(targetUrl);
        return;
      }
      setError(
        data.error ||
          `Could not initiate Gmail OAuth (HTTP ${res.status}). Check COMPOSIO_API_KEY in .env.local.`
      );
    } catch {
      setError("Network error reaching /api/integrations/gmail/connect.");
    } finally {
      setConnectingGmail(false);
    }
  }

  async function handleSend(scheduledForIso?: string) {
    const toList = parseEmailList(toEmail);
    if (toList.length === 0) {
      setError("Enter at least one recipient email address.");
      return;
    }
    if (!body.trim() || busy) return;
    if (!scheduledForIso && !canSendViaGmail) {
      setError(
        gmail.status !== "connected"
          ? "Connect Gmail first to send immediately, or click Save draft."
          : "Upgrade Gmail permission to Full Send to send immediately, or click Save draft."
      );
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await onSend({
        draftThreadId: initialDraft?.id ?? null,
        opportunityId: opportunityId === "none" ? null : opportunityId,
        to: toList,
        cc: parseEmailList(ccRaw),
        bcc: parseEmailList(bccRaw),
        subject: subject.trim() || "(no subject)",
        body: body.trim(),
        attachments,
        scheduledFor: scheduledForIso ?? null,
      });
      if (result.ok) {
        onClose();
      } else if (result.error) {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDraftClick() {
    if (!toEmail.trim() && !subject.trim() && !body.trim()) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await onSaveDraft({
        draftThreadId: initialDraft?.id ?? null,
        opportunityId: opportunityId === "none" ? null : opportunityId,
        to: parseEmailList(toEmail),
        cc: parseEmailList(ccRaw),
        bcc: parseEmailList(bccRaw),
        subject: subject.trim() || "(no subject)",
        body: body.trim(),
      });
      if (result.ok) {
        onClose();
      } else if (result.error) {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploading(true);
    setError(null);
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
          setError(data.error || "Failed to upload file.");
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
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void handleSend();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          void handleSend();
        }
      }}
      className="flex flex-col"
    >
      {!canSendViaGmail ? (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangleIcon className="size-3.5 shrink-0" />
            <span>
              {gmail.status !== "connected"
                ? "Connect Gmail first to send emails. You can still save a draft."
                : `Gmail is in ${gmail.permissionScope} mode — upgrade to Full Send to send directly.`}
            </span>
          </span>
          <button
            type="button"
            disabled={connectingGmail}
            onClick={() => void handleConnectGmail()}
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-sm bg-primary px-2 font-mono text-[10px] font-medium uppercase tracking-wider text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {connectingGmail ? (
              <Loader2Icon className="size-3 animate-spin" />
            ) : (
              <LinkIcon className="size-3" />
            )}
            {gmail.status !== "connected" ? "Connect Gmail" : "Upgrade"}
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mb-2 rounded-sm border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
        >
          {error}
        </div>
      ) : null}

      {/* Recipients */}
      <div className="divide-y divide-border/50 border-b border-border/60">
        <div className="flex items-center gap-2 py-2">
          <span className="w-12 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            To
          </span>
          <input
            type="text"
            autoFocus
            value={toEmail}
            onChange={(e) => setToEmail(e.target.value)}
            placeholder="executive@company.com"
            className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/55 focus:outline-none"
          />
          {!showCcBcc ? (
            <button
              type="button"
              onClick={() => setShowCcBcc(true)}
              className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              Cc / Bcc
            </button>
          ) : null}
        </div>

        {showCcBcc ? (
          <>
            <div className="flex items-center gap-2 py-2">
              <span className="w-12 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Cc
              </span>
              <input
                type="text"
                value={ccRaw}
                onChange={(e) => setCcRaw(e.target.value)}
                placeholder="teammate@company.com"
                className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/55 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2 py-2">
              <span className="w-12 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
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
          </>
        ) : null}

        <div className="flex items-center gap-2 py-2">
          <span className="w-12 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Subject
          </span>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Executive Assistant at Company"
            className="flex-1 bg-transparent text-xs font-medium text-foreground placeholder:font-normal placeholder:text-muted-foreground/55 focus:outline-none"
          />
        </div>

        {opportunities.length > 0 ? (
          <div className="flex items-center gap-2 py-1.5">
            <span className="w-12 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Role
            </span>
            <Select
              value={opportunityId}
              onValueChange={(val) => {
                if (val) setOpportunityId(val);
              }}
            >
              <SelectTrigger
                size="sm"
                className="h-6 border-0 bg-transparent px-0 text-xs text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent"
              >
                <span className="truncate">
                  {linkedOpp
                    ? `${linkedOpp.company} · ${linkedOpp.role}`
                    : "Unlinked (general)"}
                </span>
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="none">Unlinked (general)</SelectItem>
                {opportunities.map((opp) => (
                  <SelectItem key={opp.id} value={opp.id}>
                    {opp.company} · {opp.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>

      {/* Body */}
      <textarea
        rows={8}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Write your plain-text message…"
        className="w-full resize-none bg-transparent py-3.5 text-[13px] leading-relaxed text-foreground placeholder:text-muted-foreground/55 focus:outline-none"
      />

      {/* Attachments */}
      {attachments.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pb-3">
          {attachments.map((att) => (
            <span
              key={att.id}
              className="inline-flex items-center gap-1.5 rounded-sm border border-border/70 px-2 py-1 font-mono text-[11px] text-muted-foreground"
            >
              <PaperclipIcon className="size-3" />
              <span className="max-w-44 truncate text-foreground">
                {att.name}
              </span>
              <span className="text-[10px]">{att.size}</span>
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() =>
                  setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                }
                className="cursor-pointer hover:text-foreground"
              >
                <XIcon className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3">
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFileChange}
          />
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm px-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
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
              {quickAttachments.length > 0 ? (
                quickAttachments.map((att) => (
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
                  </DropdownMenuItem>
                ))
              ) : (
                <div className="px-2 py-1.5 text-[11px] text-muted-foreground">
                  No saved resumes yet — upload from computer above.
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveDraftClick()}
            className="cursor-pointer px-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            Save draft
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={busy || !toEmail.trim() || !body.trim()}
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
                    void handleSend(computeSchedulePresetIso(opt.key, timezone))
                  }
                >
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="submit"
            disabled={busy || !canSendViaGmail || !toEmail.trim() || !body.trim()}
            title={!canSendViaGmail ? "Connect Gmail first to send" : undefined}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3 font-mono text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? (
              <Loader2Icon className="size-3 animate-spin" />
            ) : (
              <SendIcon className="size-3" />
            )}
            Send
          </button>
        </div>
      </div>
    </form>
  );
}

export function ComposeDialog({
  open,
  initialDraft,
  initialPreset,
  gmail,
  opportunities,
  quickAttachments,
  timezone,
  onClose,
  onSend,
  onSaveDraft,
}: {
  open: boolean;
  initialDraft: InboxThreadView | null;
  initialPreset?: ComposePreset | null;
  gmail: GmailHealthView;
  opportunities: OpportunitySummaryOption[];
  quickAttachments: QuickAttachmentOption[];
  timezone: string;
  onClose: () => void;
  onSend: (payload: ComposeSendPayload) => Promise<ComposeActionResult>;
  onSaveDraft: (
    payload: Omit<ComposeSendPayload, "scheduledFor" | "attachments">
  ) => Promise<ComposeActionResult>;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={initialDraft ? "Edit draft" : "Compose email"}
        className="w-full max-w-xl rounded-[0.25rem] border border-border bg-popover px-5 py-4 shadow-2xl"
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
            {initialDraft ? "Edit draft" : "New message"}
          </span>
          <button
            type="button"
            aria-label="Close composer"
            onClick={onClose}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>

        <ComposeForm
          key={
            initialDraft?.id ??
            (initialPreset
              ? `preset-${initialPreset.to ?? ""}-${initialPreset.roleId ?? ""}`
              : "new-compose")
          }
          initialDraft={initialDraft}
          initialPreset={initialPreset}
          gmail={gmail}
          opportunities={opportunities}
          quickAttachments={quickAttachments}
          timezone={timezone}
          onClose={onClose}
          onSend={onSend}
          onSaveDraft={onSaveDraft}
        />
      </div>
    </div>
  );
}
