"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDownIcon,
  ClockIcon,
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
import { INITIAL_PIPELINE_CARDS } from "@/lib/pipeline/data";
import { CANDIDATE_PROFILE } from "@/lib/bagchase/canonical";
import {
  QUICK_ATTACHMENTS,
  type EmailAttachment,
  type EmailThread,
} from "@/lib/inbox/data";

export interface ComposePreset {
  to?: string;
  roleId?: string;
  subject?: string;
}

const SCHEDULE_OPTIONS = [
  "In 2 hours",
  "Tomorrow, 8:00 AM",
  "Monday, 9:00 AM",
];

let composeIdCounter = 1;
function nextComposeId(prefix: string): string {
  composeIdCounter += 1;
  return `${prefix}-${composeIdCounter}`;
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
  onClose,
  onSend,
  onSaveDraft,
}: {
  initialDraft: EmailThread | null;
  initialPreset?: ComposePreset | null;
  onClose: () => void;
  onSend: (thread: EmailThread, scheduledFor?: string | null) => void;
  onSaveDraft: (draft: EmailThread) => void;
}) {
  const matchedPresetOpp = initialPreset?.roleId
    ? INITIAL_PIPELINE_CARDS.find((c) => c.id === initialPreset.roleId)
    : undefined;

  const [opportunityId, setOpportunityId] = useState(
    initialDraft?.opportunityId ??
      matchedPresetOpp?.id ??
      INITIAL_PIPELINE_CARDS[0]?.id ??
      "opp-stripe"
  );
  const [toEmail, setToEmail] = useState(
    initialDraft?.fromEmail ?? initialPreset?.to ?? ""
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
  const [attachments, setAttachments] = useState<EmailAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const linkedOpp =
    INITIAL_PIPELINE_CARDS.find((c) => c.id === opportunityId) ??
    INITIAL_PIPELINE_CARDS[0];

  function buildThread(opts: {
    isDraft: boolean;
    scheduledFor?: string | null;
  }): EmailThread {
    const cleanTo = toEmail.trim() || "recipient@company.com";
    const cleanSubject = subject.trim() || "(no subject)";
    const cleanBody = body.trim();
    const cc = parseEmailList(ccRaw);
    const bcc = parseEmailList(bccRaw);

    const namePart = cleanTo.split("@")[0]?.replace(/[._-]/g, " ") || cleanTo;
    const displayName = namePart
      .split(" ")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");

    return {
      id: initialDraft?.id ?? nextComposeId("thr"),
      opportunityId: linkedOpp.id,
      opportunityCode: linkedOpp.code,
      company: linkedOpp.company,
      role: linkedOpp.role,
      stage: linkedOpp.stage,
      trackKey: linkedOpp.trackKey,
      matchScore: linkedOpp.matchScore,
      compRange: `$${Math.round(linkedOpp.salaryMin / 1000)}k–$${Math.round(linkedOpp.salaryMax / 1000)}k`,
      subject: cleanSubject,
      snippet: cleanBody.replace(/\s+/g, " ").slice(0, 110) || "Draft",
      fromName: displayName,
      fromEmail: cleanTo,
      fromRole: "Contact",
      cc: cc.length > 0 ? cc : undefined,
      bcc: bcc.length > 0 ? bcc : undefined,
      timestamp: opts.isDraft
        ? "Just now"
        : opts.scheduledFor
          ? "Scheduled"
          : "Just now",
      unread: false,
      starred: false,
      archived: false,
      isDraft: opts.isDraft,
      draftBody: opts.isDraft ? cleanBody : undefined,
      scheduledFor: opts.scheduledFor ?? null,
      labels: initialDraft?.labels ?? ["Follow-up"],
      needsReply: false,
      detectedSignal: null,
      suggestedDraft: `Hi ${displayName.split(" ")[0]} — just bumping this to the top of your inbox in case it got buried this week.`,
      messages: opts.isDraft
        ? []
        : [
            {
              id: nextComposeId("msg"),
              senderName: "You",
              senderEmail: CANDIDATE_PROFILE.email,
              to: [cleanTo],
              cc: cc.length > 0 ? cc : undefined,
              bcc: bcc.length > 0 ? bcc : undefined,
              direction: "outbound",
              timestamp: opts.scheduledFor
                ? `Scheduled · ${opts.scheduledFor}`
                : "Just now",
              body: cleanBody,
              attachments: attachments.length > 0 ? attachments : undefined,
            },
          ],
    };
  }

  function handleSend(scheduledFor?: string) {
    if (!toEmail.trim() || !body.trim()) return;
    onSend(buildThread({ isDraft: false, scheduledFor }), scheduledFor ?? null);
    onClose();
  }

  function handleSaveDraftClick() {
    if (!toEmail.trim() && !subject.trim() && !body.trim()) {
      onClose();
      return;
    }
    onSaveDraft(buildThread({ isDraft: true }));
    onClose();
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
    <form
      onSubmit={(e) => {
        e.preventDefault();
        handleSend();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          handleSend();
        }
      }}
      className="flex flex-col"
    >
      {/* Recipients */}
      <div className="divide-y divide-border/50 border-b border-border/60">
        <div className="flex items-center gap-2 py-2">
          <span className="w-12 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            To
          </span>
          <input
            type="email"
            autoFocus
            value={toEmail}
            onChange={(e) => setToEmail(e.target.value)}
            placeholder="recruiter@company.com"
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
            placeholder="Following up on Staff Product Engineer"
            className="flex-1 bg-transparent text-xs font-medium text-foreground placeholder:font-normal placeholder:text-muted-foreground/55 focus:outline-none"
          />
        </div>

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
                {linkedOpp.company} · {linkedOpp.role}
              </span>
            </SelectTrigger>
            <SelectContent align="start">
              {INITIAL_PIPELINE_CARDS.map((opp) => (
                <SelectItem key={opp.id} value={opp.id}>
                  {opp.company} · {opp.role}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Body */}
      <textarea
        rows={8}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Write your message…"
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
                      prev.some((a) => a.id === att.id) ? prev : [...prev, att]
                    )
                  }
                >
                  <span className="truncate">{att.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            onClick={handleSaveDraftClick}
            className="cursor-pointer px-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground"
          >
            Save draft
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={!toEmail.trim() || !body.trim()}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border/70 px-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ClockIcon className="size-3" />
              Schedule
              <ChevronDownIcon className="size-3 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              {SCHEDULE_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt}
                  className="cursor-pointer text-xs"
                  onClick={() => handleSend(opt)}
                >
                  {opt}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="submit"
            disabled={!toEmail.trim() || !body.trim()}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3 font-mono text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <SendIcon className="size-3" />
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
  onClose,
  onSend,
  onSaveDraft,
}: {
  open: boolean;
  initialDraft: EmailThread | null;
  initialPreset?: ComposePreset | null;
  onClose: () => void;
  onSend: (thread: EmailThread, scheduledFor?: string | null) => void;
  onSaveDraft: (draft: EmailThread) => void;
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
          onClose={onClose}
          onSend={onSend}
          onSaveDraft={onSaveDraft}
        />
      </div>
    </div>
  );
}
