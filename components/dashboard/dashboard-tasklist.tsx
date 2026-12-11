"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, PlusIcon, Trash2Icon } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DashboardTask } from "@/lib/dashboard/types";
import { cn } from "@/lib/utils";

const DUE_PRESETS = ["Today", "Tomorrow", "Next Mon"] as const;
export type DuePreset = (typeof DUE_PRESETS)[number];

export function DashboardTasklist({
  tasks,
  adding,
  pending = false,
  onStartAdd,
  onCancelAdd,
  onToggleTask,
  onAddTask,
  onDeleteTask,
}: {
  tasks: DashboardTask[];
  adding: boolean;
  pending?: boolean;
  onStartAdd?: () => void;
  onCancelAdd: () => void;
  onToggleTask: (id: string) => void;
  onAddTask: (input: {
    title: string;
    company: string;
    duePreset: DuePreset;
  }) => Promise<boolean> | boolean;
  onDeleteTask: (id: string) => void;
}) {
  const [draftTitle, setDraftTitle] = useState("");
  const [draftCompany, setDraftCompany] = useState("");
  const [draftDue, setDraftDue] = useState<DuePreset>("Today");
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const orderedTasks = useMemo(
    () =>
      [...tasks].sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
        if (a.dueToday !== b.dueToday) return a.dueToday ? -1 : 1;
        return 0;
      }),
    [tasks]
  );

  function resetDraft() {
    setDraftTitle("");
    setDraftCompany("");
    setDraftDue("Today");
    onCancelAdd();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const title = draftTitle.trim();
    if (!title || submitting) return;
    setSubmitting(true);
    try {
      const ok = await onAddTask({
        title,
        company: draftCompany.trim(),
        duePreset: draftDue,
      });
      if (ok) {
        resetDraft();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Table className="text-[13px]">
      <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-8" aria-label="Status" />
          <TableHead>Task</TableHead>
          <TableHead className="w-36 pl-4">Company</TableHead>
          <TableHead className="w-24 text-right">Due</TableHead>
          <TableHead className="w-8 text-right" aria-label="Delete" />
        </TableRow>
      </TableHeader>
      <TableBody className="[&_tr]:border-border/50">
        {adding ? (
          <TableRow className="hover:bg-transparent">
            <TableCell className="px-0 py-3.5" />
            <TableCell colSpan={4} className="px-0 py-3">
              <form
                onSubmit={handleSubmit}
                className="flex flex-wrap items-center gap-3"
              >
                <input
                  ref={inputRef}
                  autoFocus
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") resetDraft();
                  }}
                  placeholder="Add a task and press Enter…"
                  className="h-7 min-w-48 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
                <input
                  type="text"
                  value={draftCompany}
                  onChange={(e) => setDraftCompany(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") resetDraft();
                  }}
                  placeholder="Company (opt.)"
                  aria-label="Company (optional)"
                  className="h-7 w-28 border-b border-border/60 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none sm:w-32"
                />
                <div
                  role="group"
                  aria-label="Due preset"
                  className="inline-flex items-center gap-2 border-l border-border/60 pl-3"
                >
                  {DUE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={draftDue === preset}
                      onClick={() => setDraftDue(preset)}
                      className={cn(
                        "cursor-pointer font-mono text-[10px] uppercase tracking-wider transition-colors",
                        draftDue === preset
                          ? "font-medium text-primary"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <div className="inline-flex items-center gap-3 border-l border-border/60 pl-3">
                  <button
                    type="submit"
                    disabled={!draftTitle.trim() || pending || submitting}
                    className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {submitting ? "Adding…" : "Add"}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={resetDraft}
                    className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground disabled:opacity-40"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </TableCell>
          </TableRow>
        ) : null}

        {orderedTasks.length === 0 && !adding ? (
          <TableRow className="hover:bg-transparent">
            <TableCell
              colSpan={5}
              className="py-10 text-center text-xs text-muted-foreground"
            >
              <div className="flex flex-col items-center justify-center gap-2.5">
                <span>
                  No open tasks. Follow-up nudges and manual tasks appear here.
                </span>
                {onStartAdd ? (
                  <button
                    type="button"
                    onClick={onStartAdd}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[0.15rem] border border-border/70 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                  >
                    <PlusIcon className="size-3" />
                    Add task
                  </button>
                ) : null}
              </div>
            </TableCell>
          </TableRow>
        ) : (
          orderedTasks.map((task) => (
            <TableRow
              key={task.id}
              className={cn(
                "group hover:bg-muted/25 [&>td]:py-4",
                task.completed && "text-muted-foreground opacity-55"
              )}
            >
              <TableCell className="px-0">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={task.completed}
                  aria-label={`Mark "${task.title}" as ${task.completed ? "incomplete" : "complete"}`}
                  onClick={() => onToggleTask(task.id)}
                  className={cn(
                    "flex size-3.5 cursor-pointer items-center justify-center rounded-[3px] border transition-colors",
                    task.completed
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-transparent hover:border-primary"
                  )}
                >
                  {task.completed ? (
                    <CheckIcon className="size-2.5 stroke-[2.75]" />
                  ) : null}
                </button>
              </TableCell>

              <TableCell className="max-w-0 truncate px-0">
                <Link
                  href={task.targetHref}
                  className={cn(
                    "block truncate text-left text-foreground/95 transition-colors hover:text-primary",
                    task.completed &&
                      "text-muted-foreground line-through hover:text-foreground"
                  )}
                >
                  {task.title}
                </Link>
              </TableCell>

              <TableCell className="pl-4 pr-0 text-xs text-muted-foreground">
                {task.company}
              </TableCell>

              <TableCell
                className={cn(
                  "px-0 text-right font-mono text-xs tabular-nums",
                  !task.completed && task.isOverdue
                    ? "text-destructive"
                    : !task.completed && task.dueToday
                      ? "text-primary"
                      : "text-muted-foreground"
                )}
              >
                {task.completed ? "Done" : task.dueLabel}
              </TableCell>

              <TableCell className="px-0 text-right">
                <button
                  type="button"
                  disabled={pending}
                  aria-label={`Delete task "${task.title}"`}
                  title="Delete task"
                  onClick={() => onDeleteTask(task.id)}
                  className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/60 opacity-45 transition-all hover:bg-muted hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-20"
                >
                  <Trash2Icon className="size-3" />
                </button>
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
