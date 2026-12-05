"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Bell01,
  Check,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy01,
  Edit03,
  File02,
  LinkExternal01,
  Mail01,
  Plus,
  Send01,
  Share07,
  Trash01,
  XClose,
} from "@untitledui/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import type { RemoteStatus } from "@/lib/dashboard/data";
import {
  formatCompRange,
  PIPELINE_COLUMNS,
  PIPELINE_TRACKS,
  PRIORITY_LEVELS,
  REMOTE_STATUSES,
  RESUME_VARIANTS,
  type CoverLetterStatus,
  type KanbanStage,
  type PipelineActivity,
  type PipelineCard,
  type PipelineResumeVariant,
  type PipelineTrackKey,
  type PriorityLevel,
} from "@/lib/pipeline/data";
import {
  CompanyMonogram,
  matchScoreClass,
  PriorityMark,
  StageMark,
} from "@/components/pipeline/stage-icons";

const COVER_LETTER_STATUSES: CoverLetterStatus[] = ["None", "Drafted", "Ready"];

const FOLLOW_UP_PRESETS = ["Tomorrow", "In 2d", "Next Mon"] as const;

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatIsoDateShort(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  const day = Number.parseInt(parts[2], 10);
  if (
    Number.isNaN(monthIdx) ||
    Number.isNaN(day) ||
    monthIdx < 0 ||
    monthIdx > 11
  ) {
    return isoDate;
  }
  return `${MONTHS_SHORT[monthIdx]} ${day}`;
}

function OpportunityDetailContent({
  card,
  onClose,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
  onUpdateCard,
  onDeleteCard,
  onAnnounce,
  reducedMotion,
}: {
  card: PipelineCard;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onUpdateCard: (cardId: string, updater: (prev: PipelineCard) => PipelineCard) => void;
  onDeleteCard: (cardId: string) => void;
  onAnnounce: (msg: string) => void;
  reducedMotion: boolean;
}) {
  const [newSubtask, setNewSubtask] = useState("");
  const [newNote, setNewNote] = useState("");
  const [newFollowUp, setNewFollowUp] = useState("");
  const [newFollowUpDue, setNewFollowUpDue] = useState("Tomorrow");
  const [newFollowUpCustomDate, setNewFollowUpCustomDate] = useState("");
  const [addingFollowUp, setAddingFollowUp] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleCustomDate, setRescheduleCustomDate] = useState("");
  const [copied, setCopied] = useState(false);

  // Inline editing state for role, location, and compensation
  const [editingRole, setEditingRole] = useState(false);
  const [roleDraft, setRoleDraft] = useState(card.role);
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationDraft, setLocationDraft] = useState(card.location);
  const [editingComp, setEditingComp] = useState(false);
  const [minCompDraft, setMinCompDraft] = useState(
    String(Math.round(card.salaryMin / 1000))
  );
  const [maxCompDraft, setMaxCompDraft] = useState(
    String(Math.round(card.salaryMax / 1000))
  );

  function commitRoleEdit() {
    const trimmed = roleDraft.trim();
    if (trimmed && trimmed !== card.role) {
      onUpdateCard(card.id, (prev) => ({
        ...prev,
        role: trimmed,
        lastActivityLabel: "Just now",
      }));
      onAnnounce(`Updated role title to ${trimmed}`);
    } else {
      setRoleDraft(card.role);
    }
    setEditingRole(false);
  }

  function commitLocationEdit() {
    const trimmed = locationDraft.trim();
    if (trimmed && trimmed !== card.location) {
      onUpdateCard(card.id, (prev) => ({
        ...prev,
        location: trimmed,
        lastActivityLabel: "Just now",
      }));
      onAnnounce(`Updated location to ${trimmed}`);
    } else {
      setLocationDraft(card.location);
    }
    setEditingLocation(false);
  }

  function commitCompEdit(e?: React.FormEvent) {
    e?.preventDefault();
    const parsedMin = Number.parseInt(minCompDraft, 10);
    const parsedMax = Number.parseInt(maxCompDraft, 10);
    if (Number.isNaN(parsedMin) || Number.isNaN(parsedMax)) {
      setMinCompDraft(String(Math.round(card.salaryMin / 1000)));
      setMaxCompDraft(String(Math.round(card.salaryMax / 1000)));
      setEditingComp(false);
      return;
    }
    const minVal = Math.max(50, Math.min(999, parsedMin));
    const maxVal = Math.max(minVal, Math.min(999, parsedMax));
    const salaryMin = minVal * 1000;
    const salaryMax = maxVal * 1000;
    const targetComp = Math.round((salaryMin + salaryMax) / 2);

    onUpdateCard(card.id, (prev) => ({
      ...prev,
      salaryMin,
      salaryMax,
      targetComp,
      lastActivityLabel: "Just now",
    }));
    setMinCompDraft(String(minVal));
    setMaxCompDraft(String(maxVal));
    setEditingComp(false);
    onAnnounce(`Updated compensation to ${formatCompRange(salaryMin, salaryMax)}`);
  }

  function handleCopyLink() {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/pipeline?card=${card.id}`
        : `/pipeline?card=${card.id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    onAnnounce(`Copied link for ${card.company} ${card.role}`);
    window.setTimeout(() => setCopied(false), 1800);
  }

  function handleStageChange(nextStage: KanbanStage) {
    if (card.stage === nextStage) return;
    const prevStage = card.stage;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      stage: nextStage,
      lastActivityLabel: "Just now",
      activity: [
        {
          id: `act-${Date.now()}`,
          kind: "stage",
          actor: "You",
          message: `Moved from ${prevStage} → ${nextStage}.`,
          timestamp: "Just now",
        },
        ...prev.activity,
      ],
    }));
    onAnnounce(`Moved ${card.company} to ${nextStage}`);
  }

  function handleToggleSubtask(subtaskId: string) {
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      subtasks: prev.subtasks.map((st) =>
        st.id === subtaskId ? { ...st, done: !st.done } : st
      ),
    }));
  }

  function handleAddSubtask(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newSubtask.trim();
    if (!trimmed) return;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      subtasks: [
        ...prev.subtasks,
        { id: `st-${Date.now()}`, title: trimmed, done: false },
      ],
    }));
    setNewSubtask("");
  }

  function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newNote.trim();
    if (!trimmed) return;
    const entry: PipelineActivity = {
      id: `note-${Date.now()}`,
      kind: "note",
      actor: "You",
      message: trimmed,
      timestamp: "Just now",
    };
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      lastActivityLabel: "Just now",
      activity: [entry, ...prev.activity],
    }));
    setNewNote("");
  }

  function handleMarkFollowUpDone() {
    if (!card.followUp) return;
    const label = card.followUp.label;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      followUp: prev.followUp ? { ...prev.followUp, state: "done" } : null,
      activity: [
        {
          id: `fu-done-${Date.now()}`,
          kind: "note",
          actor: "You",
          message: `Completed follow-up: ${label}`,
          timestamp: "Just now",
        },
        ...prev.activity,
      ],
    }));
    onAnnounce(`Completed follow-up for ${card.company}`);
  }

  function handleRescheduleFollowUp(nextDueLabel: string) {
    if (!card.followUp) return;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      followUp: prev.followUp
        ? {
            ...prev.followUp,
            dueDate: nextDueLabel,
            state: nextDueLabel === "Tomorrow" ? "due-soon" : "scheduled",
          }
        : null,
    }));
    setRescheduleOpen(false);
    setRescheduleCustomDate("");
    onAnnounce(`Rescheduled follow-up for ${card.company} to ${nextDueLabel}`);
  }

  function handleSaveFollowUp(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newFollowUp.trim();
    if (!trimmed) return;
    const dueLabel = newFollowUpCustomDate
      ? formatIsoDateShort(newFollowUpCustomDate)
      : newFollowUpDue;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      followUp: {
        label: trimmed,
        dueDate: dueLabel,
        state: dueLabel === "Tomorrow" ? "due-soon" : "scheduled",
      },
    }));
    setNewFollowUp("");
    setNewFollowUpDue("Tomorrow");
    setNewFollowUpCustomDate("");
    setAddingFollowUp(false);
  }

  return (
    <>
      {/* Panel Top Bar */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-mono font-medium text-foreground/90">
            {card.code}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{card.company}</span>
        </div>

        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!hasPrev}
                  onClick={onPrev}
                  aria-label="Previous opportunity (K)"
                />
              }
            >
              <ChevronUp className="size-3.5" strokeWidth={1.7} />
            </TooltipTrigger>
            <TooltipContent>Previous (K)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!hasNext}
                  onClick={onNext}
                  aria-label="Next opportunity (J)"
                />
              }
            >
              <ChevronDown className="size-3.5" strokeWidth={1.7} />
            </TooltipTrigger>
            <TooltipContent>Next (J)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={handleCopyLink}
                  aria-label="Copy link"
                />
              }
            >
              {copied ? (
                <Check className="size-3.5 text-primary" strokeWidth={2} />
              ) : (
                <Copy01 className="size-3.5" strokeWidth={1.6} />
              )}
            </TooltipTrigger>
            <TooltipContent>{copied ? "Copied" : "Copy link"}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onDeleteCard(card.id)}
                  aria-label="Remove opportunity"
                  className="text-muted-foreground hover:text-destructive"
                />
              }
            >
              <Trash01 className="size-3.5" strokeWidth={1.6} />
            </TooltipTrigger>
            <TooltipContent>Remove card</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onClose}
                  aria-label="Close details (Esc)"
                />
              }
            >
              <XClose className="size-3.5" strokeWidth={1.7} />
            </TooltipTrigger>
            <TooltipContent>Close (Esc)</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Scrollable Body with crossfade on card switch */}
      <motion.div
        initial={reducedMotion ? false : { opacity: 0.4 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.14 }}
        className="quiet-scrollbar flex-1 space-y-5 overflow-y-auto p-5"
      >
        {/* Role Header + Match Score */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <CompanyMonogram
              company={card.company}
              trackKey={card.trackKey}
              size="md"
            />
            <div className="min-w-0 flex-1">
              {editingRole ? (
                <input
                  type="text"
                  value={roleDraft}
                  onChange={(e) => setRoleDraft(e.target.value)}
                  onBlur={commitRoleEdit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRoleEdit();
                    } else if (e.key === "Escape") {
                      e.stopPropagation();
                      setRoleDraft(card.role);
                      setEditingRole(false);
                    }
                  }}
                  aria-label="Edit role title"
                  autoFocus
                  className="font-heading h-7 w-full rounded-sm border border-ring bg-background px-1.5 text-base font-semibold tracking-tight text-foreground focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setRoleDraft(card.role);
                    setEditingRole(true);
                  }}
                  title="Click to edit role title"
                  className="group/role flex max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-left transition-colors hover:text-primary"
                >
                  <h2 className="font-heading text-base leading-snug font-semibold tracking-tight text-foreground group-hover/role:text-primary">
                    {card.role}
                  </h2>
                  <Edit03
                    className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/role:opacity-100"
                    strokeWidth={1.7}
                  />
                </button>
              )}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground/85">
                  {card.company}
                </span>
                <span>·</span>
                {editingLocation ? (
                  <input
                    type="text"
                    value={locationDraft}
                    onChange={(e) => setLocationDraft(e.target.value)}
                    onBlur={commitLocationEdit}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitLocationEdit();
                      } else if (e.key === "Escape") {
                        e.stopPropagation();
                        setLocationDraft(card.location);
                        setEditingLocation(false);
                      }
                    }}
                    aria-label="Edit location"
                    autoFocus
                    className="h-5 w-36 rounded-sm border border-ring bg-background px-1.5 text-xs text-foreground focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setLocationDraft(card.location);
                      setEditingLocation(true);
                    }}
                    title="Click to edit location"
                    className="group/loc inline-flex cursor-pointer items-center gap-1 rounded-sm transition-colors hover:text-foreground"
                  >
                    <span className="underline decoration-transparent decoration-dotted underline-offset-2 group-hover/loc:decoration-muted-foreground/60">
                      {card.location}
                    </span>
                  </button>
                )}
                <a
                  href={card.jobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-primary hover:underline"
                >
                  <span>Listing</span>
                  <LinkExternal01 className="size-3" strokeWidth={1.7} />
                </a>
              </div>
            </div>
          </div>

          <div
            className={cn(
              "flex shrink-0 flex-col items-end rounded-md border px-2.5 py-1.5",
              matchScoreClass(card.matchScore)
            )}
          >
            <span className="font-mono text-base leading-none font-semibold tabular-nums">
              {card.matchScore}%
            </span>
            <span className="mt-0.5 text-[10px] font-medium opacity-80">
              AI match
            </span>
          </div>
        </div>

        {/* Editable Properties Grid */}
        <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-border bg-card/60 p-3">
          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Stage
            </span>
            <Select
              value={card.stage}
              onValueChange={(val) => {
                if (val) handleStageChange(val as KanbanStage);
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  <span className="inline-flex items-center gap-1.5">
                    <StageMark stage={card.stage} />
                    <span>{card.stage}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PIPELINE_COLUMNS.map((col) => (
                  <SelectItem key={col.id} value={col.id}>
                    <span className="inline-flex items-center gap-2">
                      <StageMark stage={col.id} />
                      <span>{col.title}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Priority
            </span>
            <Select
              value={card.priority}
              onValueChange={(val) => {
                if (!val) return;
                onUpdateCard(card.id, (prev) => ({
                  ...prev,
                  priority: val as PriorityLevel,
                }));
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  <span className="inline-flex items-center gap-1.5">
                    <PriorityMark priority={card.priority} />
                    <span>{card.priority}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PRIORITY_LEVELS.map((level) => (
                  <SelectItem key={level} value={level}>
                    <span className="inline-flex items-center gap-2">
                      <PriorityMark priority={level} />
                      <span>{level}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Target Track
            </span>
            <Select
              value={card.trackKey}
              onValueChange={(val) => {
                if (!val) return;
                onUpdateCard(card.id, (prev) => ({
                  ...prev,
                  trackKey: val as PipelineTrackKey,
                }));
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PIPELINE_TRACKS.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Work Mode
            </span>
            <Select
              value={card.remoteStatus}
              onValueChange={(val) => {
                if (!val) return;
                onUpdateCard(card.id, (prev) => ({
                  ...prev,
                  remoteStatus: val as RemoteStatus,
                }));
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REMOTE_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Resume Variant
            </span>
            <Select
              value={card.resumeVariant}
              onValueChange={(val) => {
                if (!val) return;
                onUpdateCard(card.id, (prev) => ({
                  ...prev,
                  resumeVariant: val as PipelineResumeVariant,
                }));
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RESUME_VARIANTS.map((v) => (
                  <SelectItem key={v} value={v}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Cover Letter
            </span>
            <Select
              value={card.coverLetterStatus}
              onValueChange={(val) => {
                if (!val) return;
                onUpdateCard(card.id, (prev) => ({
                  ...prev,
                  coverLetterStatus: val as CoverLetterStatus,
                }));
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COVER_LETTER_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="col-span-2 border-t border-border/70 pt-2 text-xs">
            {editingComp ? (
              <form
                onSubmit={commitCompEdit}
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-muted-foreground">Comp ($k)</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={50}
                    max={999}
                    value={minCompDraft}
                    onChange={(e) => setMinCompDraft(e.target.value)}
                    aria-label="Minimum compensation in thousands"
                    autoFocus
                    className="h-6 w-16 rounded-sm border border-input bg-background px-1.5 font-mono text-xs text-foreground tabular-nums focus:border-ring focus:outline-none"
                  />
                  <span className="text-muted-foreground">–</span>
                  <input
                    type="number"
                    min={50}
                    max={999}
                    value={maxCompDraft}
                    onChange={(e) => setMaxCompDraft(e.target.value)}
                    aria-label="Maximum compensation in thousands"
                    className="h-6 w-16 rounded-sm border border-input bg-background px-1.5 font-mono text-xs text-foreground tabular-nums focus:border-ring focus:outline-none"
                  />
                  <Button type="submit" size="xs" className="h-6 px-2">
                    Save
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-6 px-1.5"
                    onClick={() => {
                      setMinCompDraft(String(Math.round(card.salaryMin / 1000)));
                      setMaxCompDraft(String(Math.round(card.salaryMax / 1000)));
                      setEditingComp(false);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  Target compensation
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMinCompDraft(String(Math.round(card.salaryMin / 1000)));
                    setMaxCompDraft(String(Math.round(card.salaryMax / 1000)));
                    setEditingComp(true);
                  }}
                  title="Click to edit compensation range"
                  className="group/comp inline-flex cursor-pointer items-center gap-1.5 font-mono font-semibold text-foreground tabular-nums transition-colors hover:text-primary"
                >
                  <span>{formatCompRange(card.salaryMin, card.salaryMax)}</span>
                  <Edit03
                    className="size-3 text-muted-foreground opacity-0 transition-opacity group-hover/comp:opacity-100"
                    strokeWidth={1.7}
                  />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Follow-Up Reminder Module */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Bell01 className="size-3.5" strokeWidth={1.7} />
              <span>Follow-up reminder</span>
            </h3>
            {(!card.followUp || card.followUp.state === "done") && !addingFollowUp && (
              <button
                type="button"
                onClick={() => setAddingFollowUp(true)}
                className="cursor-pointer text-xs font-medium text-primary hover:underline"
              >
                + Set reminder
              </button>
            )}
          </div>

          {card.followUp && card.followUp.state !== "done" ? (
            <div
              className={cn(
                "rounded-lg border p-3",
                card.followUp.state === "overdue"
                  ? "border-destructive/35 bg-destructive/8"
                  : card.followUp.state === "due-soon"
                    ? "border-amber-500/35 bg-amber-500/8"
                    : "border-border bg-card/70"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    {card.followUp.label}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Clock className="size-3" strokeWidth={1.7} />
                    <span>Due: {card.followUp.dueDate}</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Popover
                    open={rescheduleOpen}
                    onOpenChange={setRescheduleOpen}
                  >
                    <PopoverTrigger
                      render={
                        <Button variant="outline" size="xs" type="button" />
                      }
                    >
                      Reschedule
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-56 space-y-2.5 p-3">
                      <span className="block font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                        Move reminder
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {FOLLOW_UP_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleRescheduleFollowUp(preset)}
                            className="cursor-pointer rounded-sm border border-border/70 bg-background px-2 py-1 text-[11px] text-foreground transition-colors hover:border-primary/50 hover:bg-primary/10 hover:text-primary"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <div className="space-y-1 border-t border-border/60 pt-2">
                        <label className="block text-[10px] text-muted-foreground">
                          Custom date
                        </label>
                        <input
                          type="date"
                          value={rescheduleCustomDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRescheduleCustomDate(val);
                            if (val) {
                              handleRescheduleFollowUp(formatIsoDateShort(val));
                            }
                          }}
                          className="h-7 w-full rounded-sm border border-input bg-background px-2 font-mono text-[11px] text-foreground focus:border-ring focus:outline-none"
                        />
                      </div>
                    </PopoverContent>
                  </Popover>
                  <Button
                    variant="default"
                    size="xs"
                    onClick={handleMarkFollowUpDone}
                  >
                    Done
                  </Button>
                </div>
              </div>
            </div>
          ) : addingFollowUp ? (
            <form
              onSubmit={handleSaveFollowUp}
              className="space-y-2 rounded-lg border border-border bg-card/60 p-2.5"
            >
              <input
                type="text"
                value={newFollowUp}
                onChange={(e) => setNewFollowUp(e.target.value)}
                placeholder="e.g. Follow up with recruiter on loop..."
                autoFocus
                className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {FOLLOW_UP_PRESETS.map((preset) => {
                  const active =
                    !newFollowUpCustomDate && newFollowUpDue === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setNewFollowUpDue(preset);
                        setNewFollowUpCustomDate("");
                      }}
                      className={cn(
                        "cursor-pointer rounded-sm border px-2 py-1 text-[11px] transition-colors",
                        active
                          ? "border-primary/45 bg-primary/10 font-medium text-primary"
                          : "border-border/70 bg-transparent text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {preset}
                    </button>
                  );
                })}
                <input
                  type="date"
                  aria-label="Custom reminder date"
                  value={newFollowUpCustomDate}
                  onChange={(e) => setNewFollowUpCustomDate(e.target.value)}
                  className={cn(
                    "h-6 flex-1 min-w-[118px] rounded-sm border bg-background px-1.5 font-mono text-[11px] text-foreground focus:border-ring focus:outline-none",
                    newFollowUpCustomDate
                      ? "border-primary/45"
                      : "border-border/70"
                  )}
                />
              </div>
              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setAddingFollowUp(false);
                    setNewFollowUpCustomDate("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="xs"
                  disabled={!newFollowUp.trim()}
                >
                  Save
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">
              No follow-up scheduled.
            </p>
          )}
        </section>

        {/* AI Match Breakdown (Strengths & Gaps) */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <SparkleIcon className="size-3.5 text-primary" />
              <span>Match breakdown</span>
            </h3>
            <div className="flex items-center gap-2 text-[11px]">
              <Link
                href={bagchaseHref.resumes({ tab: "tailor", role: card.id })}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
              >
                <File02 className="size-3" strokeWidth={1.7} />
                Tailor CV
              </Link>
              <Link
                href={bagchaseHref.coverLetters({ job: card.id })}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
              >
                <Edit03 className="size-3" strokeWidth={1.7} />
                Letter
              </Link>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card/50 p-3 text-xs">
            {card.strengths.map((s) => (
              <div key={s} className="flex items-start gap-2 text-foreground/90">
                <CheckCircle
                  className="mt-0.5 size-3.5 shrink-0 text-primary"
                  strokeWidth={1.7}
                />
                <span>{s}</span>
              </div>
            ))}
            {card.gaps.map((g) => (
              <div key={g} className="flex items-start gap-2 text-muted-foreground">
                <AlertCircle
                  className="mt-0.5 size-3.5 shrink-0 text-amber-400"
                  strokeWidth={1.7}
                />
                <span>{g}</span>
              </div>
            ))}
          </div>
        </section>

        {/* LinkedIn Warm Paths & Gmail Sync */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Share07 className="size-3.5" strokeWidth={1.7} />
              <span>Network &amp; Gmail ({card.warmPaths} paths)</span>
            </h3>
            <Link
              href={bagchaseHref.network({ company: card.company })}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              Open graph
            </Link>
          </div>

          {card.lastEmailSubject && (
            <div className="rounded-lg border border-border bg-card/60 p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Mail01 className="size-3.5 text-primary" strokeWidth={1.7} />
                  <span className="truncate">{card.lastEmailSubject}</span>
                </span>
                <Link
                  href={bagchaseHref.inbox({ opportunity: card.id })}
                  className="shrink-0 text-[11px] text-primary hover:underline"
                >
                  Inbox
                </Link>
              </div>
              {card.lastEmailPreview && (
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                  {card.lastEmailPreview}
                </p>
              )}
            </div>
          )}

          {card.contacts.length > 0 && (
            <div className="space-y-1.5">
              {card.contacts.map((contact) => (
                <Link
                  key={contact.id}
                  href={bagchaseHref.network({ company: card.company })}
                  className="flex items-center justify-between gap-2 rounded-md border border-border/80 bg-card/40 px-2.5 py-2 text-xs transition-colors hover:border-primary/40 hover:bg-card/80"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">
                        {contact.name}
                      </span>
                      <span className="rounded bg-secondary px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {contact.degree}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {contact.role}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                      contact.status === "Replied" || contact.status === "Warm intro"
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "border-border bg-muted/60 text-muted-foreground"
                    )}
                  >
                    {contact.status}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Action Checklist (Subtasks) */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Checklist
            </h3>
            {card.subtasks.length > 0 && (
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {card.subtasks.filter((s) => s.done).length}/{card.subtasks.length}
              </span>
            )}
          </div>

          <div className="space-y-1">
            {card.subtasks.map((st) => (
              <label
                key={st.id}
                className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-accent/50"
              >
                <input
                  type="checkbox"
                  checked={st.done}
                  onChange={() => handleToggleSubtask(st.id)}
                  className="mt-0.5 size-3.5 cursor-pointer rounded border-border accent-emerald-500"
                />
                <span
                  className={cn(
                    "flex-1 leading-snug",
                    st.done
                      ? "text-muted-foreground line-through"
                      : "text-foreground"
                  )}
                >
                  {st.title}
                </span>
              </label>
            ))}
          </div>

          <form onSubmit={handleAddSubtask} className="flex gap-1.5 pt-0.5">
            <input
              type="text"
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              placeholder="Add next step..."
              aria-label="Add checklist item"
              className="h-7 flex-1 rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={!newSubtask.trim()}
            >
              <Plus className="size-3.5" strokeWidth={1.8} />
              Add
            </Button>
          </form>
        </section>

        {/* Activity & Notes */}
        <section className="space-y-2.5 pb-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Activity &amp; Notes
          </h3>

          <form onSubmit={handleAddNote} className="flex gap-1.5">
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Log interview notes, comp details, feedback..."
              aria-label="Add a note"
              className="h-8 flex-1 rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
            />
            <Button
              type="submit"
              size="icon"
              disabled={!newNote.trim()}
              aria-label="Post note"
            >
              <Send01 className="size-3.5" strokeWidth={1.7} />
            </Button>
          </form>

          <div className="space-y-2.5 pt-1">
            {card.activity.map((item) => (
              <div
                key={item.id}
                className="flex items-start gap-2.5 border-l-2 border-border pl-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {item.actor}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {item.timestamp}
                    </span>
                  </div>
                  <p className="mt-0.5 leading-relaxed text-muted-foreground">
                    {item.message}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </motion.div>
    </>
  );
}

export function OpportunityDetailPanel({
  card,
  onClose,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
  onUpdateCard,
  onDeleteCard,
  onAnnounce,
  reducedMotion,
}: {
  card: PipelineCard | null;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onUpdateCard: (cardId: string, updater: (prev: PipelineCard) => PipelineCard) => void;
  onDeleteCard: (cardId: string) => void;
  onAnnounce: (msg: string) => void;
  reducedMotion: boolean;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const cardId = card?.id ?? null;

  // Move focus into the panel when it opens or switches cards
  useEffect(() => {
    if (cardId && panelRef.current) {
      panelRef.current.focus();
    }
  }, [cardId]);

  return (
    <AnimatePresence>
      {card && (
        <motion.aside
          ref={panelRef}
          key="opportunity-detail-panel"
          role="region"
          aria-label={`${card.company} ${card.role} details`}
          tabIndex={-1}
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, x: 24 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
          exit={
            reducedMotion
              ? { opacity: 0 }
              : { opacity: 0, x: 18, transition: { duration: 0.14, ease: "easeIn" } }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: "spring", stiffness: 420, damping: 36 }
          }
          onKeyDown={(e) => {
            const tag = (e.target as HTMLElement)?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
              if (e.key === "Escape") {
                (e.target as HTMLElement).blur();
              }
              return;
            }
            if (e.key === "j" || e.key === "J") {
              e.preventDefault();
              if (hasNext) onNext();
            } else if (e.key === "k" || e.key === "K") {
              e.preventDefault();
              if (hasPrev) onPrev();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[420px] flex-col border-l border-border/80 bg-popover/98 shadow-[-12px_0_32px_-16px_rgba(0,0,0,0.45)] backdrop-blur-md outline-none"
        >
          <OpportunityDetailContent
            key={card.id}
            card={card}
            onClose={onClose}
            onPrev={onPrev}
            onNext={onNext}
            hasPrev={hasPrev}
            hasNext={hasNext}
            onUpdateCard={onUpdateCard}
            onDeleteCard={onDeleteCard}
            onAnnounce={onAnnounce}
            reducedMotion={reducedMotion}
          />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
