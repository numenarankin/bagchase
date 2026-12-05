"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckIcon, PlusIcon, XIcon } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DashboardTasklist } from "@/components/dashboard/dashboard-tasklist";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import type { DashboardTask, DiscoveredJob } from "@/lib/dashboard/data";
import { cn } from "@/lib/utils";

type TabKey = "jobs" | "tasks";

function formatCompRange(min: number, max: number): string {
  return `$${Math.round(min / 1000)}k–$${Math.round(max / 1000)}k`;
}

function formatLocation(job: DiscoveredJob): string {
  if (job.remoteStatus === "Remote") return "Remote";
  return `${job.location.split(",")[0]} · ${job.remoteStatus}`;
}

function TabButton({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "-mb-px inline-flex cursor-pointer items-center gap-2 border-b-2 px-0.5 pb-2.5 text-[13px] font-medium transition-colors",
        active
          ? "border-primary text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground"
      )}
    >
      <span>{children}</span>
      <span
        className={cn(
          "font-mono text-[11px] tabular-nums",
          active ? "text-primary" : "text-muted-foreground/70"
        )}
      >
        {count}
      </span>
    </button>
  );
}

export function DashboardWorkPanel({
  initialJobs,
  initialTasks,
}: {
  initialJobs: DiscoveredJob[];
  initialTasks: DashboardTask[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>("jobs");
  const [tasks, setTasks] = useState<DashboardTask[]>(initialTasks);
  const [addingTask, setAddingTask] = useState(false);
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());

  const openTaskCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  const visibleJobs = useMemo(
    () => initialJobs.filter((j) => !dismissedIds.has(j.id)),
    [initialJobs, dismissedIds]
  );

  const newJobCount = useMemo(
    () =>
      initialJobs.filter((j) => !dismissedIds.has(j.id) && !savedIds.has(j.id))
        .length,
    [initialJobs, dismissedIds, savedIds]
  );

  function toggleSaved(id: string) {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function dismissJob(id: string) {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }

  function handleToggleTask(id: string) {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  }

  function handleAddTask(task: DashboardTask) {
    setTasks((prev) => [task, ...prev]);
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between border-b border-border/70">
        <div role="tablist" className="flex items-center gap-6">
          <TabButton
            active={tab === "jobs"}
            count={newJobCount}
            onClick={() => setTab("jobs")}
          >
            Jobs
          </TabButton>
          <TabButton
            active={tab === "tasks"}
            count={openTaskCount}
            onClick={() => setTab("tasks")}
          >
            Tasks
          </TabButton>
        </div>

        {tab === "tasks" ? (
          <button
            type="button"
            onClick={() => setAddingTask(true)}
            className="mb-1.5 inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
          >
            <PlusIcon className="size-3" />
            Add task
          </button>
        ) : dismissedIds.size > 0 ? (
          <button
            type="button"
            onClick={() => setDismissedIds(new Set())}
            className="mb-1.5 cursor-pointer font-mono text-[10px] uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
          >
            Restore ({dismissedIds.size})
          </button>
        ) : null}
      </div>

      {tab === "jobs" ? (
        <Table className="text-[13px]">
          <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-40">Company</TableHead>
              <TableHead className="pl-4">Role</TableHead>
              <TableHead className="w-40 pl-4">Location</TableHead>
              <TableHead className="w-28 text-right">Comp</TableHead>
              <TableHead className="w-20 text-right">Match</TableHead>
              <TableHead className="w-16 text-right" aria-label="Actions" />
            </TableRow>
          </TableHeader>
          <TableBody className="[&_tr]:border-border/50">
            {visibleJobs.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={6}
                  className="h-24 text-center text-xs text-muted-foreground"
                >
                  No new jobs.
                </TableCell>
              </TableRow>
            ) : (
              visibleJobs.map((job) => {
                const isSaved = savedIds.has(job.id);
                const jobHref = bagchaseHref.jobs(job.id);
                return (
                  <TableRow
                    key={job.id}
                    onClick={() => router.push(jobHref)}
                    className="group cursor-pointer hover:bg-muted/25 [&>td]:py-4"
                  >
                    <TableCell className="px-0 font-medium text-foreground">
                      <Link
                        href={jobHref}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-2 transition-colors hover:text-primary"
                      >
                        <span>{job.company}</span>
                        {!isSaved ? (
                          <span
                            aria-label="New discovery"
                            title={`Found ${job.foundLabel}`}
                            className="inline-block size-1.5 shrink-0 rounded-full bg-primary"
                          />
                        ) : null}
                      </Link>
                    </TableCell>

                    <TableCell className="pl-4 pr-0 text-foreground/85">
                      <Link
                        href={jobHref}
                        onClick={(e) => e.stopPropagation()}
                        className="transition-colors hover:text-primary"
                      >
                        {job.role}
                      </Link>
                    </TableCell>

                    <TableCell className="pl-4 pr-0 text-xs text-muted-foreground">
                      {formatLocation(job)}
                    </TableCell>

                    <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {formatCompRange(job.salaryMin, job.salaryMax)}
                    </TableCell>

                    <TableCell className="px-0 text-right font-mono text-xs font-medium tabular-nums text-primary">
                      {job.matchScore}%
                    </TableCell>

                    <TableCell className="px-0 text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          aria-label={
                            isSaved
                              ? `Remove ${job.company} from saved`
                              : `Save ${job.role} at ${job.company}`
                          }
                          title={isSaved ? "Saved" : "Save to pipeline"}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSaved(job.id);
                          }}
                          className={cn(
                            "inline-flex size-6 cursor-pointer items-center justify-center rounded-sm transition-colors",
                            isSaved
                              ? "text-primary"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground"
                          )}
                        >
                          {isSaved ? (
                            <CheckIcon className="size-3.5" />
                          ) : (
                            <PlusIcon className="size-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`Dismiss ${job.company}`}
                          title="Dismiss"
                          onClick={(e) => {
                            e.stopPropagation();
                            dismissJob(job.id);
                          }}
                          className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/60 opacity-0 transition-all hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      ) : (
        <DashboardTasklist
          tasks={tasks}
          adding={addingTask}
          onCancelAdd={() => setAddingTask(false)}
          onToggleTask={handleToggleTask}
          onAddTask={handleAddTask}
        />
      )}
    </div>
  );
}
