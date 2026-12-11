"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRightIcon, CheckIcon, PlusIcon, XIcon } from "lucide-react";
import {
  createTaskAction,
  deleteTaskAction,
  dismissDiscoveredJobAction,
  promoteDiscoveredJobAction,
  restoreDiscoveredJobsAction,
  toggleTaskAction,
} from "@/app/dashboard/actions";
import {
  DashboardTasklist,
  type DuePreset,
} from "@/components/dashboard/dashboard-tasklist";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import {
  buildEaVerificationPills,
  formatCompRangeUsd,
  formatConnectionBadgeShort,
  type DashboardSetupHints,
  type DashboardTask,
  type DiscoveredJob,
} from "@/lib/dashboard/data";
import { cn } from "@/lib/utils";

type TabKey = "jobs" | "tasks";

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
  mode,
  setupHints,
}: {
  initialJobs: DiscoveredJob[];
  initialTasks: DashboardTask[];
  mode: "live" | "unauthenticated" | "demo";
  setupHints: DashboardSetupHints;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<TabKey>("jobs");
  const [tasks, setTasks] = useState<DashboardTask[]>(initialTasks);
  const [prevInitialTasks, setPrevInitialTasks] = useState(initialTasks);
  const [addingTask, setAddingTask] = useState(false);

  if (prevInitialTasks !== initialTasks) {
    setPrevInitialTasks(initialTasks);
    setTasks(initialTasks);
  }
  const [promotedMap, setPromotedMap] = useState<
    Record<string, { opportunityId: string; code: string }>
  >({});
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "ok" | "error";
    text: string;
    href?: string;
    linkLabel?: string;
  } | null>(null);

  const isLive = mode === "live";

  const dismissedSet = useMemo(() => new Set(dismissedIds), [dismissedIds]);

  const openTaskCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  const visibleJobs = useMemo(
    () => initialJobs.filter((j) => !dismissedSet.has(j.id)),
    [initialJobs, dismissedSet]
  );

  const newJobCount = useMemo(
    () =>
      initialJobs.filter((j) => !dismissedSet.has(j.id) && !promotedMap[j.id])
        .length,
    [initialJobs, dismissedSet, promotedMap]
  );

  function handlePromoteJob(job: DiscoveredJob) {
    if (promotedMap[job.id]) {
      router.push(bagchaseHref.pipeline(promotedMap[job.id].opportunityId));
      return;
    }

    setFeedbackBanner(null);

    if (!isLive) {
      setPromotedMap((prev) => ({
        ...prev,
        [job.id]: { opportunityId: job.id, code: "PREVIEW" },
      }));
      return;
    }

    // Optimistic mark promoted
    setPromotedMap((prev) => ({
      ...prev,
      [job.id]: { opportunityId: "", code: "…" },
    }));

    startTransition(async () => {
      try {
        const res = await promoteDiscoveredJobAction(job.id);
        if (!res.ok) {
          setPromotedMap((prev) => {
            const copy = { ...prev };
            delete copy[job.id];
            return copy;
          });
          setFeedbackBanner({ tone: "error", text: res.error });
          return;
        }

        setPromotedMap((prev) => ({
          ...prev,
          [job.id]: { opportunityId: res.opportunityId, code: res.code },
        }));
        setFeedbackBanner({
          tone: "ok",
          text: `Promoted ${job.company} (${res.code}) to Pipeline.`,
          href: bagchaseHref.pipeline(res.opportunityId),
          linkLabel: "Open in Pipeline →",
        });
      } catch (err) {
        setPromotedMap((prev) => {
          const copy = { ...prev };
          delete copy[job.id];
          return copy;
        });
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : "Could not promote job. Please try again.",
        });
      }
    });
  }

  function handleDismissJob(jobId: string) {
    setFeedbackBanner(null);
    setDismissedIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId]));

    if (!isLive) return;

    startTransition(async () => {
      try {
        const res = await dismissDiscoveredJobAction(jobId);
        if (!res.ok) {
          setDismissedIds((prev) => prev.filter((id) => id !== jobId));
          setFeedbackBanner({ tone: "error", text: res.error });
        }
      } catch (err) {
        setDismissedIds((prev) => prev.filter((id) => id !== jobId));
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : "Could not dismiss job. Please try again.",
        });
      }
    });
  }

  function handleRestoreDismissed() {
    if (dismissedIds.length === 0) return;
    const toRestore = [...dismissedIds];
    setFeedbackBanner(null);
    setDismissedIds([]);

    if (!isLive) return;

    startTransition(async () => {
      try {
        const res = await restoreDiscoveredJobsAction(toRestore);
        if (!res.ok) {
          setDismissedIds(toRestore);
          setFeedbackBanner({ tone: "error", text: res.error });
        }
      } catch (err) {
        setDismissedIds(toRestore);
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : "Could not restore dismissed jobs.",
        });
      }
    });
  }

  function handleToggleTask(id: string) {
    const existing = tasks.find((t) => t.id === id);
    if (!existing) return;
    const nextCompleted = !existing.completed;
    const snapshot = tasks;

    setFeedbackBanner(null);
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: nextCompleted } : t))
    );

    if (!isLive) return;

    startTransition(async () => {
      try {
        const res = await toggleTaskAction({
          taskId: id,
          completed: nextCompleted,
        });
        if (!res.ok) {
          setTasks(snapshot);
          setFeedbackBanner({ tone: "error", text: res.error });
        }
      } catch (err) {
        setTasks(snapshot);
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : "Could not update task status.",
        });
      }
    });
  }

  async function handleAddTask(input: {
    title: string;
    company: string;
    duePreset: DuePreset;
  }): Promise<boolean> {
    setFeedbackBanner(null);

    if (!isLive) {
      setTasks((prev) => [
        {
          id: `local-task-${Date.now()}-${prev.length + 1}`,
          title: input.title,
          company: input.company || "—",
          category: "Follow-up",
          sourceTag: "Manual",
          origin: "manual",
          dueAtIso: null,
          dueLabel: input.duePreset,
          dueToday: input.duePreset === "Today",
          isOverdue: false,
          completed: false,
          targetHref: bagchaseHref.pipeline(),
          opportunityId: null,
        },
        ...prev,
      ]);
      return true;
    }

    try {
      const res = await createTaskAction({
        title: input.title,
        company: input.company || undefined,
        duePreset: input.duePreset,
        category: "Follow-up",
      });
      if (!res.ok) {
        setFeedbackBanner({ tone: "error", text: res.error });
        return false;
      }
      setTasks((prev) => [res.task, ...prev]);
      return true;
    } catch (err) {
      setFeedbackBanner({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not create task. Please try again.",
      });
      return false;
    }
  }

  function handleDeleteTask(id: string) {
    const snapshot = tasks;
    setFeedbackBanner(null);
    setTasks((prev) => prev.filter((t) => t.id !== id));

    if (!isLive) return;

    startTransition(async () => {
      try {
        const res = await deleteTaskAction(id);
        if (!res.ok) {
          setTasks(snapshot);
          setFeedbackBanner({ tone: "error", text: res.error });
        }
      } catch (err) {
        setTasks(snapshot);
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : "Could not delete task. Please try again.",
        });
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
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

        <div className="mb-1.5 flex items-center gap-4">
          {tab === "tasks" ? (
            <button
              type="button"
              onClick={() => setAddingTask(true)}
              className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
            >
              <PlusIcon className="size-3" />
              Add task
            </button>
          ) : (
            <>
              {dismissedIds.length > 0 ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleRestoreDismissed}
                  className="cursor-pointer font-mono text-[10px] uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                >
                  Restore ({dismissedIds.length})
                </button>
              ) : null}
              <Link
                href="/jobs"
                className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground transition-colors hover:text-primary"
              >
                All Jobs
                <ArrowUpRightIcon className="size-3" />
              </Link>
            </>
          )}
        </div>
      </div>

      {feedbackBanner ? (
        <div
          role={feedbackBanner.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center justify-between gap-3 rounded-[0.15rem] border px-3 py-1.5 text-xs",
            feedbackBanner.tone === "error"
              ? "border-destructive/40 bg-destructive/10 text-foreground"
              : "border-primary/30 bg-primary/5 text-foreground"
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span>{feedbackBanner.text}</span>
            {feedbackBanner.href && feedbackBanner.linkLabel ? (
              <Link
                href={feedbackBanner.href}
                className="font-mono text-[10px] font-medium uppercase tracking-wider text-primary hover:underline"
              >
                {feedbackBanner.linkLabel}
              </Link>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {tab === "jobs" ? (
        <Table className="text-[13px]">
          <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-44">Company</TableHead>
              <TableHead className="pl-4">Role &amp; EA Gates</TableHead>
              <TableHead className="w-28 text-right">Comp</TableHead>
              <TableHead className="w-28 text-right">Fit × Conv</TableHead>
              <TableHead className="w-16 text-right" aria-label="Actions" />
            </TableRow>
          </TableHeader>
          <TableBody className="[&_tr]:border-border/50">
            {visibleJobs.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={5} className="py-10 text-center">
                  <div className="flex flex-col items-center justify-center gap-3">
                    <p className="text-xs text-muted-foreground">
                      {dismissedIds.length > 0
                        ? "All visible inbox jobs triaged. Restore dismissed roles above or review more in Jobs."
                        : "No inbox jobs waiting for triage."}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Link
                        href="/jobs"
                        className="rounded-[0.15rem] border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-primary transition-colors hover:bg-primary/15"
                      >
                        Run your first discovery scan
                      </Link>
                      {!setupHints.hasContacts ? (
                        <Link
                          href="/network"
                          className="rounded-[0.15rem] border border-border/70 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                        >
                          Import LinkedIn Connections.csv
                        </Link>
                      ) : null}
                      {!setupHints.hasGmailConnected ? (
                        <Link
                          href="/settings?tab=gmail"
                          className="rounded-[0.15rem] border border-border/70 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                        >
                          Connect Gmail
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              visibleJobs.map((job) => {
                const promoted = promotedMap[job.id];
                const isSaved = Boolean(promoted);
                const jobHref = bagchaseHref.jobs(job.id);
                const connectionBadge = formatConnectionBadgeShort(
                  job.bestConnectionTier
                );
                const eaPills = buildEaVerificationPills(job);

                return (
                  <TableRow
                    key={job.id}
                    onClick={() => router.push(jobHref)}
                    className="group cursor-pointer hover:bg-muted/25 [&>td]:py-3.5"
                  >
                    <TableCell className="px-0 font-medium text-foreground">
                      <div className="flex flex-col gap-0.5">
                        <Link
                          href={jobHref}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-2 transition-colors hover:text-primary"
                        >
                          <span className="truncate">{job.company}</span>
                          {!isSaved ? (
                            <span
                              aria-label="New discovery"
                              title={`Found ${job.foundLabel}`}
                              className="inline-block size-1.5 shrink-0 rounded-full bg-primary"
                            />
                          ) : null}
                        </Link>
                        {connectionBadge ? (
                          <span
                            title={job.connectionSummary ?? connectionBadge}
                            className="font-mono text-[10px] uppercase tracking-wider text-primary"
                          >
                            {connectionBadge}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] text-muted-foreground/70">
                            {job.foundLabel}
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="pl-4 pr-0 text-foreground/90">
                      <div className="flex flex-col gap-0.5">
                        <Link
                          href={jobHref}
                          onClick={(e) => e.stopPropagation()}
                          className="truncate transition-colors hover:text-primary"
                        >
                          {job.role}
                        </Link>
                        {eaPills.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] tracking-wide">
                            {eaPills.map((pill, idx) => (
                              <span
                                key={pill.label}
                                className="inline-flex items-center gap-2"
                              >
                                {idx > 0 ? (
                                  <span
                                    aria-hidden
                                    className="text-muted-foreground/40"
                                  >
                                    ·
                                  </span>
                                ) : null}
                                <span
                                  className={cn(
                                    pill.tone === "positive"
                                      ? "text-primary/90"
                                      : pill.tone === "warn"
                                        ? "text-amber-500 dark:text-amber-400"
                                        : "text-muted-foreground"
                                  )}
                                >
                                  {pill.label}
                                </span>
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </TableCell>

                    <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {formatCompRangeUsd(job.salaryMin, job.salaryMax)}
                    </TableCell>

                    <TableCell className="px-0 text-right font-mono tabular-nums">
                      <div className="text-xs font-medium text-primary">
                        {job.priorityScore}%
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        F{job.fitScore} · C{job.conversionScore}
                      </div>
                    </TableCell>

                    <TableCell className="px-0 text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={isPending}
                          aria-label={
                            isSaved
                              ? `Open ${job.company} in pipeline`
                              : `Promote ${job.role} at ${job.company} to pipeline`
                          }
                          title={
                            isSaved
                              ? `In Pipeline (${promoted.code})`
                              : "Promote to Pipeline"
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePromoteJob(job);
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
                        {!isSaved ? (
                          <button
                            type="button"
                            disabled={isPending}
                            aria-label={`Dismiss ${job.company}`}
                            title="Dismiss"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDismissJob(job.id);
                            }}
                            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/60 opacity-45 transition-all hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <XIcon className="size-3.5" />
                          </button>
                        ) : null}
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
          pending={isPending}
          onStartAdd={() => setAddingTask(true)}
          onCancelAdd={() => setAddingTask(false)}
          onToggleTask={handleToggleTask}
          onAddTask={handleAddTask}
          onDeleteTask={handleDeleteTask}
        />
      )}
    </div>
  );
}
