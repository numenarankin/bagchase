"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  CANONICAL_OPPORTUNITIES,
  bagchaseHref,
} from "@/lib/bagchase/canonical";
import type { DashboardTask } from "@/lib/dashboard/data";
import { cn } from "@/lib/utils";

const DUE_PRESETS = ["Today", "Tomorrow", "Next Mon"] as const;
type DuePreset = (typeof DUE_PRESETS)[number];

function resolveManualTaskHref(company: string): string {
  const clean = company.trim();
  if (!clean) return bagchaseHref.pipeline();
  const matched = CANONICAL_OPPORTUNITIES.find(
    (opp) => opp.company.toLowerCase() === clean.toLowerCase()
  );
  if (matched) return bagchaseHref.pipeline(matched.id);
  return bagchaseHref.network({ company: clean });
}

export function DashboardTasklist({
  tasks,
  adding,
  onCancelAdd,
  onToggleTask,
  onAddTask,
}: {
  tasks: DashboardTask[];
  adding: boolean;
  onCancelAdd: () => void;
  onToggleTask: (id: string) => void;
  onAddTask: (task: DashboardTask) => void;
}) {
  const [draftTitle, setDraftTitle] = useState("");
  const [draftCompany, setDraftCompany] = useState("");
  const [draftDue, setDraftDue] = useState<DuePreset>("Today");
  const inputRef = useRef<HTMLInputElement>(null);

  const orderedTasks = useMemo(
    () =>
      [...tasks].sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const title = draftTitle.trim();
    if (!title) return;
    const company = draftCompany.trim();
    onAddTask({
      id: `task-${Date.now()}`,
      title,
      company: company || "—",
      category: "Follow-up",
      sourceTag: "Manual",
      dueLabel: draftDue,
      dueToday: draftDue === "Today",
      completed: false,
      targetHref: resolveManualTaskHref(company),
    });
    resetDraft();
  }

  return (
    <Table className="text-[13px]">
      <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-8" aria-label="Status" />
          <TableHead>Task</TableHead>
          <TableHead className="w-36 pl-4">Company</TableHead>
          <TableHead className="w-24 text-right">Due</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="[&_tr]:border-border/50">
        {adding ? (
          <TableRow className="hover:bg-transparent">
            <TableCell className="px-0 py-3.5" />
            <TableCell colSpan={3} className="px-0 py-3">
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
                    disabled={!draftTitle.trim()}
                    className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={resetDraft}
                    className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </TableCell>
          </TableRow>
        ) : null}

        {orderedTasks.length === 0 ? (
          <TableRow className="hover:bg-transparent">
            <TableCell
              colSpan={4}
              className="h-24 text-center text-xs text-muted-foreground"
            >
              No tasks.
            </TableCell>
          </TableRow>
        ) : (
          orderedTasks.map((task) => (
            <TableRow
              key={task.id}
              className={cn(
                "hover:bg-muted/25 [&>td]:py-4",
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
                    task.completed && "text-muted-foreground line-through hover:text-foreground"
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
                  !task.completed && task.dueToday
                    ? "text-primary"
                    : "text-muted-foreground"
                )}
              >
                {task.completed ? "Done" : task.dueLabel}
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
