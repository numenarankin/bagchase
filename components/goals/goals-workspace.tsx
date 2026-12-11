"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRightIcon,
  MinusIcon,
  PlusIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import {
  adjustGoalManualAction,
  createGoalAction,
  deleteGoalAction,
  patchGoalCriteriaAction,
  seedDefaultGoalsAction,
  updateGoalTargetAction,
} from "@/app/goals/actions";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import type { WorkModeOption } from "@/lib/config/types";
import {
  AUTO_GOAL_PRESETS,
  QUOTA_SOURCE_OPTIONS,
  computeAccountabilityStreak,
  computeCadenceSummary,
  dreamCompanyHref,
  formatUsdFloor,
  getPeriodWindow,
  quotaPace,
  quotaRatio,
  quotaSourceHref,
  type AccountabilityHistoryEntry,
  type GoalMetricKey,
  type GoalsWorkspaceData,
  type QuotaCadence,
  type QuotaItem,
  type SelectableQuotaSource,
} from "@/lib/goals/data";
import { cn } from "@/lib/utils";

const ALL_WORK_MODES: WorkModeOption[] = ["Remote", "Hybrid", "On-site"];

function StatBox({
  label,
  value,
  sub,
  accent = false,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[0.15rem] border border-border/70 px-4 py-3.5">
      <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
      <div className="flex flex-wrap items-baseline gap-2">
        <span
          className={cn(
            "text-xl font-medium tracking-tight tabular-nums",
            accent ? "text-primary" : "text-foreground"
          )}
        >
          {value}
        </span>
        {sub ? (
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
            {sub}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Inline click-to-edit target quota cell. */
function EditableTarget({
  value,
  disabled = false,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  onCommit: (next: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  function commit() {
    setEditing(false);
    const parsed = Number.parseInt(draft, 10);
    if (
      Number.isFinite(parsed) &&
      parsed >= 1 &&
      parsed <= 999 &&
      parsed !== value
    ) {
      onCommit(parsed);
    } else {
      setDraft(String(value));
    }
  }

  if (editing) {
    return (
      <input
        autoFocus
        type="number"
        min={1}
        max={999}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            setDraft(String(value));
            setEditing(false);
          }
        }}
        aria-label="Edit quota target"
        className="h-6 w-14 rounded-sm border border-primary/60 bg-background px-1.5 text-right font-mono text-xs tabular-nums text-foreground focus:outline-none"
      />
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        setDraft(String(value));
        setEditing(true);
      }}
      title="Click to edit target"
      className="cursor-pointer rounded-sm px-1.5 py-0.5 font-mono text-xs tabular-nums text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
    >
      {value}
    </button>
  );
}

/** Inline click-to-edit compensation floor in full USD (e.g. $85,000+). */
function EditableCompFloorUsd({
  valueUsd,
  disabled = false,
  onCommit,
  onInvalid,
}: {
  valueUsd: number;
  disabled?: boolean;
  onCommit: (nextUsd: number) => void;
  onInvalid?: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(valueUsd));

  function commit() {
    setEditing(false);
    const cleaned = draft.replace(/[^0-9]/g, "");
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2_000_000) {
      setDraft(String(valueUsd));
      onInvalid?.("Enter a compensation floor between $0 and $2,000,000.");
      return;
    }
    if (parsed !== valueUsd) {
      onCommit(parsed);
    } else {
      setDraft(String(valueUsd));
    }
  }

  if (editing) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-xs text-foreground">
        <span className="text-muted-foreground">$</span>
        <input
          autoFocus
          type="number"
          min={0}
          max={2000000}
          step={5000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              setDraft(String(valueUsd));
              setEditing(false);
            }
          }}
          aria-label="Edit target compensation floor in USD"
          className="h-6 w-24 rounded-sm border border-primary/60 bg-background px-1.5 text-right font-mono text-xs tabular-nums text-foreground focus:outline-none"
        />
        <span className="text-muted-foreground">USD+</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        setDraft(String(valueUsd));
        setEditing(true);
      }}
      title="Click to edit comp floor (full USD)"
      className="cursor-pointer rounded-[0.15rem] border border-border/70 px-2.5 py-1 font-mono text-xs tabular-nums text-foreground transition-colors hover:border-border hover:bg-muted/40 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {formatUsdFloor(valueUsd)}
    </button>
  );
}

export function GoalsWorkspace({
  initialData,
  initialOpenAdd = false,
}: {
  initialData: GoalsWorkspaceData;
  initialOpenAdd?: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [cadence, setCadence] = useState<QuotaCadence>("weekly");
  const [quotas, setQuotas] = useState<QuotaItem[]>(initialData.quotas);
  const [prevInitialQuotas, setPrevInitialQuotas] = useState(
    initialData.quotas
  );
  const [statusNotice, setStatusNotice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(
    null
  );
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (prevInitialQuotas !== initialData.quotas) {
    setPrevInitialQuotas(initialData.quotas);
    setQuotas(initialData.quotas);
  }

  function showNotice(tone: "ok" | "error", text: string) {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setStatusNotice({ tone, text });
    if (tone === "ok") {
      noticeTimerRef.current = setTimeout(() => {
        setStatusNotice((curr) => (curr?.text === text ? null : curr));
      }, 3500);
    }
  }

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Sync period countdown every 60s without SSR/hydration mismatch
  const [nowIso, setNowIso] = useState<string>(initialData.serverNowIso);
  useEffect(() => {
    const id = setInterval(() => {
      setNowIso(new Date().toISOString());
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  // Add quota form state
  const [adding, setAdding] = useState(initialOpenAdd);
  const [draftMetricKey, setDraftMetricKey] = useState<GoalMetricKey>("custom");
  const [draftLabel, setDraftLabel] = useState("");
  const [draftTarget, setDraftTarget] = useState("5");
  const [draftSource, setDraftSource] =
    useState<SelectableQuotaSource>("Custom");
  const [draftUnit, setDraftUnit] = useState("items");
  const labelInputRef = useRef<HTMLInputElement>(null);

  // Shared Search Criteria state (bound to search_configs)
  const [targetRoles, setTargetRoles] = useState<string[]>(
    initialData.criteria.targetTitles
  );
  const [addingRole, setAddingRole] = useState(false);
  const [draftRole, setDraftRole] = useState("");

  const [dreamCompanies, setDreamCompanies] = useState<string[]>(
    initialData.criteria.dreamCompanies
  );
  const [addingCompany, setAddingCompany] = useState(false);
  const [draftCompany, setDraftCompany] = useState("");

  const [compFloorUsd, setCompFloorUsd] = useState<number>(
    initialData.criteria.compFloorUsd
  );
  const [workModes, setWorkModes] = useState<WorkModeOption[]>(
    initialData.criteria.workModes
  );
  const [requiresHealthcare, setRequiresHealthcare] = useState<boolean>(
    initialData.criteria.requiresHealthcare
  );
  const [prevInitialCriteria, setPrevInitialCriteria] = useState(
    initialData.criteria
  );
  if (prevInitialCriteria !== initialData.criteria) {
    setPrevInitialCriteria(initialData.criteria);
    setTargetRoles(initialData.criteria.targetTitles);
    setDreamCompanies(initialData.criteria.dreamCompanies);
    setCompFloorUsd(initialData.criteria.compFloorUsd);
    setWorkModes(initialData.criteria.workModes);
    setRequiresHealthcare(initialData.criteria.requiresHealthcare);
  }

  const isLive = initialData.mode === "live";

  const activePeriod = useMemo(() => {
    const parsedNow = new Date(nowIso);
    if (Number.isNaN(parsedNow.getTime())) {
      return cadence === "weekly"
        ? initialData.weeklyPeriod
        : initialData.monthlyPeriod;
    }
    return getPeriodWindow(cadence, initialData.timezone, parsedNow);
  }, [
    cadence,
    initialData.timezone,
    initialData.weeklyPeriod,
    initialData.monthlyPeriod,
    nowIso,
  ]);

  const activeQuotas = useMemo(
    () => quotas.filter((q) => q.cadence === cadence),
    [quotas, cadence]
  );

  const availableAutoPresets = useMemo(() => {
    const used = new Set(
      activeQuotas
        .filter((q) => q.metricKey !== "custom")
        .map((q) => q.metricKey)
    );
    return AUTO_GOAL_PRESETS.filter((p) => !used.has(p.metricKey));
  }, [activeQuotas]);

  const summary = useMemo(
    () => computeCadenceSummary(activeQuotas, activePeriod.elapsedFraction),
    [activeQuotas, activePeriod.elapsedFraction]
  );

  const historyRows = useMemo<AccountabilityHistoryEntry[]>(() => {
    const base =
      cadence === "weekly"
        ? initialData.weeklyHistory
        : initialData.monthlyHistory;
    return base.map((entry) =>
      entry.isCurrent
        ? {
            ...entry,
            attainmentPct: summary.attainmentPct,
            hitCount: summary.hitCount,
            onPaceCount: summary.onPaceCount,
            totalCount: summary.total,
          }
        : entry
    );
  }, [
    cadence,
    initialData.weeklyHistory,
    initialData.monthlyHistory,
    summary,
  ]);

  const streakCount = useMemo(
    () => computeAccountabilityStreak(historyRows),
    [historyRows]
  );

  const selectedSnapshot = useMemo(
    () =>
      historyRows.find(
        (h) => h.id === selectedSnapshotId && !h.isPlaceholder && !h.isCurrent
      ) ?? null,
    [historyRows, selectedSnapshotId]
  );

  function selectPreset(key: GoalMetricKey) {
    setDraftMetricKey(key);
    if (key === "custom") {
      setDraftLabel("");
      setDraftSource("Custom");
      setDraftTarget("5");
      setDraftUnit("items");
      return;
    }
    const preset = AUTO_GOAL_PRESETS.find((p) => p.metricKey === key);
    if (!preset) return;
    setDraftLabel(preset.label);
    setDraftSource(preset.sourceLabel as SelectableQuotaSource);
    setDraftTarget(
      String(
        cadence === "weekly"
          ? preset.weeklyDefaultTarget
          : preset.monthlyDefaultTarget
      )
    );
    setDraftUnit(preset.unit);
  }

  function resetAddQuota() {
    setDraftMetricKey("custom");
    setDraftLabel("");
    setDraftTarget("5");
    setDraftSource("Custom");
    setDraftUnit("items");
    setAdding(false);
  }

  function handleAddQuota(e: React.FormEvent) {
    e.preventDefault();
    const label = draftLabel.trim();
    const target = Number.parseInt(draftTarget, 10);
    if (!label) {
      showNotice("error", "Enter a label for this quota.");
      return;
    }
    if (!Number.isFinite(target) || target < 1 || target > 999) {
      showNotice("error", "Target must be a whole number between 1 and 999.");
      return;
    }

    const unit = draftUnit.trim() || "items";
    const metricKey = draftMetricKey;
    const sourceLabel = draftSource;
    setStatusNotice(null);

    if (!isLive) {
      setQuotas((prev) => [
        ...prev,
        {
          id: `local-${cadence}-${Date.now()}-${prev.length + 1}`,
          label,
          metricKey,
          trackingMode: metricKey === "custom" ? "manual" : "auto",
          source: sourceLabel,
          cadence,
          actual: 0,
          autoActual: 0,
          manualActual: 0,
          target,
          unit,
          sortOrder: prev.length + 1,
        },
      ]);
      resetAddQuota();
      return;
    }

    startTransition(async () => {
      try {
        const res = await createGoalAction({
          cadence,
          metricKey,
          label,
          sourceLabel,
          targetValue: target,
          unit,
        });
        if (!res.ok) {
          showNotice("error", res.error);
          return;
        }
        resetAddQuota();
        setQuotas((prev) => [
          ...prev,
          {
            id: res.goal.id,
            label: res.goal.label,
            metricKey: res.goal.metricKey,
            trackingMode: res.goal.trackingMode,
            source: res.goal.source,
            cadence: res.goal.cadence,
            actual: 0,
            autoActual: 0,
            manualActual: 0,
            target: res.goal.target,
            unit: res.goal.unit,
            sortOrder: prev.length + 1,
          },
        ]);
        showNotice("ok", `Added ${res.goal.cadence} quota "${res.goal.label}".`);
        router.refresh();
      } catch (err) {
        showNotice(
          "error",
          err instanceof Error
            ? err.message
            : "Failed to create quota. Please try again."
        );
      }
    });
  }

  function handleAdjustManual(item: QuotaItem, delta: number) {
    if (item.trackingMode !== "manual") return;
    const nextManual = Math.max(0, item.manualActual + delta);
    if (nextManual === item.manualActual) return;

    const snapshot = quotas;
    setStatusNotice(null);
    setQuotas((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? {
              ...q,
              manualActual: nextManual,
              actual: nextManual,
            }
          : q
      )
    );

    if (!isLive) return;

    startTransition(async () => {
      try {
        const res = await adjustGoalManualAction({
          goalId: item.id,
          delta,
        });
        if (!res.ok) {
          setQuotas(snapshot);
          showNotice("error", res.error);
          return;
        }
        setQuotas((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  manualActual: res.manualActual,
                  actual: res.manualActual,
                }
              : q
          )
        );
      } catch (err) {
        setQuotas(snapshot);
        showNotice(
          "error",
          err instanceof Error
            ? err.message
            : "Failed to adjust manual count."
        );
      }
    });
  }

  function handleUpdateTarget(id: string, nextTarget: number) {
    const snapshot = quotas;
    setStatusNotice(null);
    setQuotas((prev) =>
      prev.map((q) => (q.id === id ? { ...q, target: nextTarget } : q))
    );

    if (!isLive) return;

    startTransition(async () => {
      try {
        const res = await updateGoalTargetAction({
          goalId: id,
          targetValue: nextTarget,
        });
        if (!res.ok) {
          setQuotas(snapshot);
          showNotice("error", res.error);
          return;
        }
        showNotice("ok", `Updated target to ${nextTarget}.`);
      } catch (err) {
        setQuotas(snapshot);
        showNotice(
          "error",
          err instanceof Error ? err.message : "Failed to update target."
        );
      }
    });
  }

  function handleDeleteGoal(id: string) {
    const target = quotas.find((q) => q.id === id);
    const snapshot = quotas;
    setStatusNotice(null);
    setQuotas((prev) => prev.filter((q) => q.id !== id));

    if (!isLive) return;

    startTransition(async () => {
      try {
        const res = await deleteGoalAction({ goalId: id });
        if (!res.ok) {
          setQuotas(snapshot);
          showNotice("error", res.error);
          return;
        }
        if (target) {
          showNotice("ok", `Removed "${target.label}".`);
        }
      } catch (err) {
        setQuotas(snapshot);
        showNotice(
          "error",
          err instanceof Error ? err.message : "Failed to remove quota."
        );
      }
    });
  }

  function handleSeedDefaults() {
    if (!isLive) return;
    setStatusNotice(null);
    startTransition(async () => {
      try {
        const res = await seedDefaultGoalsAction();
        if (!res.ok) {
          showNotice("error", res.error);
          return;
        }
        showNotice(
          "ok",
          res.inserted > 0
            ? `Loaded ${res.inserted} GTM default quotas (weekly & monthly).`
            : "All GTM default quotas are already active."
        );
        router.refresh();
      } catch (err) {
        showNotice(
          "error",
          err instanceof Error
            ? err.message
            : "Failed to load GTM default quotas."
        );
      }
    });
  }

  function persistCriteria(
    patch: Parameters<typeof patchGoalCriteriaAction>[0],
    rollback: () => void,
    successMessage = "Saved criteria to Search Config."
  ) {
    if (!isLive) return;
    setStatusNotice(null);
    startTransition(async () => {
      try {
        const res = await patchGoalCriteriaAction(patch);
        if (!res.ok) {
          rollback();
          showNotice("error", res.error);
          return;
        }
        showNotice("ok", successMessage);
      } catch (err) {
        rollback();
        showNotice(
          "error",
          err instanceof Error
            ? err.message
            : "Failed to save search criteria."
        );
      }
    });
  }

  function handleAddRole(e: React.FormEvent) {
    e.preventDefault();
    const clean = draftRole.trim();
    if (!clean) return;
    if (targetRoles.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      setDraftRole("");
      setAddingRole(false);
      return;
    }
    const prev = targetRoles;
    const next = [...prev, clean];
    setTargetRoles(next);
    setDraftRole("");
    setAddingRole(false);
    persistCriteria({ targetTitles: next }, () => setTargetRoles(prev));
  }

  function handleRemoveRole(role: string) {
    const prev = targetRoles;
    const next = prev.filter((r) => r !== role);
    setTargetRoles(next);
    persistCriteria({ targetTitles: next }, () => setTargetRoles(prev));
  }

  function handleAddCompany(e: React.FormEvent) {
    e.preventDefault();
    const clean = draftCompany.trim();
    if (!clean) return;
    if (dreamCompanies.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setDraftCompany("");
      setAddingCompany(false);
      return;
    }
    const prev = dreamCompanies;
    const next = [...prev, clean];
    setDreamCompanies(next);
    setDraftCompany("");
    setAddingCompany(false);
    persistCriteria({ dreamCompanies: next }, () => setDreamCompanies(prev));
  }

  function handleRemoveCompany(company: string) {
    const prev = dreamCompanies;
    const next = prev.filter((c) => c !== company);
    setDreamCompanies(next);
    persistCriteria({ dreamCompanies: next }, () => setDreamCompanies(prev));
  }

  function handleUpdateCompFloor(nextUsd: number) {
    const prev = compFloorUsd;
    setCompFloorUsd(nextUsd);
    persistCriteria({ compFloorUsd: nextUsd }, () => setCompFloorUsd(prev));
  }

  function handleToggleWorkMode(mode: WorkModeOption) {
    const prev = workModes;
    const exists = prev.includes(mode);
    if (exists && prev.length === 1) return; // keep at least one selected
    const next = exists ? prev.filter((m) => m !== mode) : [...prev, mode];
    setWorkModes(next);
    persistCriteria({ workModes: next }, () => setWorkModes(prev));
  }

  function handleToggleHealthcare() {
    const prev = requiresHealthcare;
    const next = !prev;
    setRequiresHealthcare(next);
    persistCriteria({ requiresHealthcare: next }, () =>
      setRequiresHealthcare(prev)
    );
  }

  if (initialData.mode === "unauthenticated") {
    return (
      <div className="flex flex-1 flex-col gap-6 pb-8 pt-2">
        <div className="max-w-xl space-y-3 rounded-[0.15rem] border border-border/70 p-6">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            Goals
          </h1>
          <p className="text-sm text-muted-foreground">
            Sign in to track live weekly and monthly outbound quotas, timezone
            countdowns, and synced search criteria.
          </p>
          <Link
            href="/auth"
            className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-primary-foreground transition-opacity hover:opacity-90"
          >
            Sign in
            <ArrowUpRightIcon className="size-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-6 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div className="max-w-2xl">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            Goals
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Track live outbound &amp; job-search standards each{" "}
            {cadence === "weekly" ? "week" : "month"} in{" "}
            <span className="font-mono text-xs text-foreground/90">
              {initialData.timezone}
            </span>
            . Auto-tracked rows update from Gmail, Pipeline, and Network.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div
            role="tablist"
            aria-label="Quota cadence"
            className="inline-flex items-center gap-4"
          >
            {(["weekly", "monthly"] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={cadence === c}
                onClick={() => {
                  if (cadence === c) return;
                  setCadence(c);
                  setSelectedSnapshotId(null);
                  resetAddQuota();
                }}
                className={cn(
                  "cursor-pointer border-b-2 pb-1 font-mono text-[11px] uppercase tracking-widest transition-colors",
                  cadence === c
                    ? "border-primary font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      </div>

      {statusNotice ? (
        <div
          role={statusNotice.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center justify-between gap-3 rounded-[0.15rem] border px-3.5 py-2 text-xs text-foreground",
            statusNotice.tone === "error"
              ? "border-destructive/40 bg-destructive/10"
              : "border-primary/35 bg-primary/5"
          )}
        >
          <span>{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Top Accountability Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatBox
          label={`${cadence} attainment`}
          value={summary.total > 0 ? `${summary.attainmentPct}%` : "—"}
          sub={summary.total === 0 ? "No quotas yet" : undefined}
          accent={summary.total > 0 && summary.attainmentPct >= 80}
        />
        <StatBox
          label="On pace"
          value={
            summary.total > 0
              ? `${summary.onPaceCount}/${summary.total}`
              : "—"
          }
          sub={summary.total > 0 ? `${summary.hitCount} hit` : "0 configured"}
        />
        <StatBox
          label="Accountability streak"
          value={`${streakCount}${cadence === "weekly" ? "w" : "m"}`}
          sub="≥80% standard"
          accent={streakCount > 0}
        />
        <StatBox
          label="Period remaining"
          value={activePeriod.remainingLabel}
          sub={activePeriod.endsLabel}
        />
      </div>

      {/* Quotas Ledger */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between border-b border-border/70 pb-2.5">
          <div className="flex items-baseline gap-2.5">
            <span className="text-[13px] font-medium text-foreground">
              {cadence === "weekly" ? "Weekly standards" : "Monthly standards"}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {activeQuotas.length}
            </span>
          </div>

          <div className="flex items-center gap-4">
            {isLive && activeQuotas.length === 0 ? (
              <button
                type="button"
                disabled={isPending}
                onClick={handleSeedDefaults}
                className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-primary transition-opacity hover:underline disabled:opacity-50"
              >
                <SparklesIcon className="size-3" />
                {isPending ? "Loading defaults…" : "Load GTM defaults"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setAdding(true);
                requestAnimationFrame(() => labelInputRef.current?.focus());
              }}
              className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
            >
              <PlusIcon className="size-3" />
              Add quota
            </button>
          </div>
        </div>

        <Table className="text-[13px]">
          <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
            <TableRow className="hover:bg-transparent">
              <TableHead>Standard</TableHead>
              <TableHead className="w-32 text-right">Actual</TableHead>
              <TableHead className="w-24 text-right">Target</TableHead>
              <TableHead className="w-48 pl-6">Progress</TableHead>
              <TableHead className="w-24 text-right">Pace</TableHead>
              <TableHead className="w-8 text-right" aria-label="Remove" />
            </TableRow>
          </TableHeader>
          <TableBody className="[&_tr]:border-border/50">
            {adding ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={6} className="px-0 py-3">
                  <form
                    onSubmit={handleAddQuota}
                    className="flex flex-wrap items-center gap-3"
                  >
                    <label className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Metric
                      <select
                        value={draftMetricKey}
                        onChange={(e) =>
                          selectPreset(e.target.value as GoalMetricKey)
                        }
                        aria-label="Metric type"
                        className="h-7 rounded-sm border border-border/80 bg-background px-2 font-mono text-[11px] normal-case tracking-normal text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="custom">Custom (Manual)</option>
                        {availableAutoPresets.map((preset) => (
                          <option
                            key={preset.metricKey}
                            value={preset.metricKey}
                          >
                            Auto: {preset.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <input
                      ref={labelInputRef}
                      autoFocus
                      type="text"
                      value={draftLabel}
                      onChange={(e) => setDraftLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") resetAddQuota();
                      }}
                      placeholder="Goal label (e.g. Warm coffee chats)…"
                      className="h-7 min-w-44 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                    />
                    {draftMetricKey === "custom" ? (
                      <label className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Source
                        <select
                          value={draftSource}
                          onChange={(e) =>
                            setDraftSource(
                              e.target.value as SelectableQuotaSource
                            )
                          }
                          aria-label="Quota source"
                          className="h-7 rounded-sm border border-border/80 bg-background px-2 font-mono text-[11px] normal-case tracking-normal text-foreground focus:border-primary focus:outline-none"
                        >
                          {QUOTA_SOURCE_OPTIONS.map((src) => (
                            <option key={src} value={src}>
                              {src}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    <label className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Target
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={draftTarget}
                        onChange={(e) => setDraftTarget(e.target.value)}
                        className="h-7 w-16 rounded-sm border border-border/80 bg-transparent px-2 text-right font-mono text-xs tabular-nums text-foreground focus:border-primary focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Unit
                      <input
                        type="text"
                        value={draftUnit}
                        onChange={(e) => setDraftUnit(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") resetAddQuota();
                        }}
                        placeholder="items"
                        className="h-7 w-20 rounded-sm border border-border/80 bg-transparent px-2 font-mono text-xs normal-case tracking-normal text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={!draftLabel.trim() || isPending}
                      className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={resetAddQuota}
                      className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                    >
                      Cancel
                    </button>
                  </form>
                </TableCell>
              </TableRow>
            ) : null}

            {activeQuotas.length === 0 && !adding ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={6}
                  className="h-28 text-center text-xs text-muted-foreground"
                >
                  <div className="flex flex-col items-center justify-center gap-2.5">
                    <span>No {cadence} quotas configured yet.</span>
                    <div className="flex items-center gap-3">
                      {isLive ? (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={handleSeedDefaults}
                          className="cursor-pointer rounded-sm border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
                        >
                          {isPending ? "Loading defaults…" : "Load GTM defaults"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setAdding(true)}
                        className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                      >
                        + Add custom quota
                      </button>
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              activeQuotas.map((item) => {
                const ratio = quotaRatio(item);
                const pct = Math.round(ratio * 100);
                const barWidth = Math.min(100, Math.max(0, ratio * 100));
                const pace = quotaPace(item, activePeriod.elapsedFraction);
                const sourceHref = quotaSourceHref(item.source, item.metricKey);
                const isAuto = item.trackingMode === "auto";
                const autoPreset = AUTO_GOAL_PRESETS.find(
                  (p) => p.metricKey === item.metricKey
                );

                return (
                  <TableRow
                    key={item.id}
                    className="group hover:bg-muted/25 [&>td]:py-3.5"
                  >
                    <TableCell className="px-0">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">
                          {item.label}
                        </span>
                        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground/75">
                          <span
                            title={
                              isAuto
                                ? autoPreset?.description ??
                                  "Auto-tracked from live CRM activity"
                                : "Manual counter — adjust with − / +"
                            }
                            className={isAuto ? "text-primary/85" : undefined}
                          >
                            {isAuto ? "Auto" : "Manual"}
                          </span>
                          <span aria-hidden className="text-muted-foreground/40">
                            ·
                          </span>
                          {sourceHref ? (
                            <Link
                              href={sourceHref}
                              className="transition-colors hover:text-primary hover:underline"
                            >
                              {item.source}
                            </Link>
                          ) : (
                            <span>{item.source}</span>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    <TableCell
                      className="px-0 text-right"
                      title={
                        isAuto
                          ? `Auto-counted: ${item.autoActual} ${item.unit} this ${cadence === "weekly" ? "week" : "month"}${item.manualActual > 0 ? ` (+${item.manualActual} manual offset)` : ""}`
                          : `${item.actual} / ${item.target} ${item.unit}`
                      }
                    >
                      {isAuto ? (
                        <span className="inline-flex items-center justify-end gap-1 font-mono text-xs font-medium tabular-nums text-foreground">
                          {item.actual}
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            aria-label={`Decrease ${item.label}`}
                            onClick={() => handleAdjustManual(item, -1)}
                            disabled={item.actual === 0 || isPending}
                            className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm border border-border/60 text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-25"
                          >
                            <MinusIcon className="size-3" />
                          </button>
                          <span className="min-w-6 text-right font-mono text-xs font-medium tabular-nums text-foreground">
                            {item.actual}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${item.label}`}
                            onClick={() => handleAdjustManual(item, 1)}
                            disabled={isPending}
                            className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm border border-border/60 text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-25"
                          >
                            <PlusIcon className="size-3" />
                          </button>
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="px-0 text-right">
                      <EditableTarget
                        value={item.target}
                        disabled={isPending}
                        onCommit={(next) => handleUpdateTarget(item.id, next)}
                      />
                    </TableCell>

                    <TableCell className="pl-6 pr-0">
                      <div className="flex items-center gap-3">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              pace === "Behind"
                                ? "bg-muted-foreground/50"
                                : "bg-primary"
                            )}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <span className="w-9 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                          {pct}%
                        </span>
                      </div>
                    </TableCell>

                    <TableCell
                      className={cn(
                        "px-0 text-right font-mono text-[11px] tabular-nums",
                        pace === "Hit" || pace === "On pace"
                          ? "text-primary"
                          : "text-muted-foreground"
                      )}
                    >
                      {pace}
                    </TableCell>

                    <TableCell className="px-0 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${item.label}`}
                        title="Remove quota"
                        onClick={() => handleDeleteGoal(item.id)}
                        disabled={isPending}
                        className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/60 opacity-45 transition-all hover:bg-muted hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-20"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Shared Target Criteria (Bound to search_configs) */}
      <div className="flex flex-col pt-1">
        <div className="flex items-center justify-between border-b border-border/70 pb-2.5">
          <span className="text-[13px] font-medium text-foreground">
            Target roles &amp; search criteria
          </span>
          <Link
            href={bagchaseHref.config("roles")}
            className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground/80 transition-colors hover:text-primary"
          >
            Synced with Search Config
            <ArrowUpRightIcon className="size-3" />
          </Link>
        </div>

        {/* Dream Job Anchor Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 py-3.5">
          <div className="min-w-0 flex-1 space-y-1">
            <span className="block font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Dream job anchor
            </span>
            {initialData.criteria.dreamJobPrompt ? (
              <p className="line-clamp-2 text-xs leading-relaxed text-foreground/85">
                {initialData.criteria.dreamJobPrompt}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                No Dream Job prompt set yet — define your ideal role so discovery
                and scoring stay calibrated.
              </p>
            )}
          </div>
          <Link
            href={bagchaseHref.config("roles")}
            className="shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-primary hover:underline"
          >
            Edit Dream Job →
          </Link>
        </div>

        <div className="divide-y divide-border/50">
          {/* Target role titles */}
          <div className="flex flex-col gap-2.5 py-4 sm:flex-row sm:items-center sm:gap-6">
            <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Target roles
            </span>
            <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
              {targetRoles.length === 0 && !addingRole ? (
                <span className="text-xs text-muted-foreground">
                  None set yet
                </span>
              ) : null}
              {targetRoles.map((role) => (
                <span
                  key={role}
                  className="group/chip inline-flex items-center gap-1 rounded-[0.15rem] border border-border/60 bg-muted/20 px-2 py-0.5 text-xs text-foreground transition-colors hover:border-border"
                >
                  <span>{role}</span>
                  <button
                    type="button"
                    aria-label={`Remove target role ${role}`}
                    onClick={() => handleRemoveRole(role)}
                    className="inline-flex size-3.5 cursor-pointer items-center justify-center text-muted-foreground/65 opacity-60 transition-opacity hover:text-destructive group-hover/chip:opacity-100 focus-visible:opacity-100"
                  >
                    <XIcon className="size-2.5" />
                  </button>
                </span>
              ))}

              {addingRole ? (
                <form
                  onSubmit={handleAddRole}
                  className="inline-flex items-center gap-2"
                >
                  <input
                    autoFocus
                    type="text"
                    value={draftRole}
                    onChange={(e) => setDraftRole(e.target.value)}
                    onBlur={() => {
                      if (!draftRole.trim()) setAddingRole(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setDraftRole("");
                        setAddingRole(false);
                      }
                    }}
                    placeholder="Role title…"
                    aria-label="New target role"
                    className="h-6 w-44 rounded-sm border border-primary/60 bg-transparent px-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!draftRole.trim()}
                    className="cursor-pointer font-mono text-[10px] font-medium uppercase tracking-wider text-primary hover:underline disabled:opacity-40"
                  >
                    Add
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingRole(true)}
                  className="inline-flex cursor-pointer items-center gap-1 px-1.5 py-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
                >
                  <PlusIcon className="size-3" />
                  Add
                </button>
              )}
            </div>
          </div>

          {/* Dream companies (optional) */}
          <div className="flex flex-col gap-2.5 py-4 sm:flex-row sm:items-center sm:gap-6">
            <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Dream companies
              <span className="block font-normal normal-case tracking-normal text-muted-foreground/70">
                (optional)
              </span>
            </span>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              {dreamCompanies.length === 0 && !addingCompany ? (
                <span className="text-xs text-muted-foreground">
                  None pinned — searching across all industries
                </span>
              ) : null}
              {dreamCompanies.map((company) => (
                <span
                  key={company}
                  className="group/chip inline-flex items-center gap-1 rounded-[0.15rem] border border-border/60 bg-muted/20 px-2 py-0.5 text-xs text-foreground transition-colors hover:border-border"
                >
                  <Link
                    href={dreamCompanyHref(
                      company,
                      initialData.opportunityLinks
                    )}
                    className="transition-colors hover:text-primary"
                  >
                    {company}
                  </Link>
                  <button
                    type="button"
                    aria-label={`Remove dream company ${company}`}
                    onClick={() => handleRemoveCompany(company)}
                    className="inline-flex size-3.5 cursor-pointer items-center justify-center text-muted-foreground/65 opacity-60 transition-opacity hover:text-destructive group-hover/chip:opacity-100 focus-visible:opacity-100"
                  >
                    <XIcon className="size-2.5" />
                  </button>
                </span>
              ))}

              {addingCompany ? (
                <form
                  onSubmit={handleAddCompany}
                  className="inline-flex items-center gap-2"
                >
                  <input
                    autoFocus
                    type="text"
                    value={draftCompany}
                    onChange={(e) => setDraftCompany(e.target.value)}
                    onBlur={() => {
                      if (!draftCompany.trim()) setAddingCompany(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setDraftCompany("");
                        setAddingCompany(false);
                      }
                    }}
                    placeholder="Company name…"
                    aria-label="New dream company"
                    className="h-6 w-36 rounded-sm border border-primary/60 bg-transparent px-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!draftCompany.trim()}
                    className="cursor-pointer font-mono text-[10px] font-medium uppercase tracking-wider text-primary hover:underline disabled:opacity-40"
                  >
                    Add
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingCompany(true)}
                  className="inline-flex cursor-pointer items-center gap-1 px-1.5 py-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
                >
                  <PlusIcon className="size-3" />
                  Add
                </button>
              )}
            </div>
          </div>

          {/* Target comp floor, Work modes & Healthcare gate */}
          <div className="flex flex-col gap-4 py-4 lg:flex-row lg:items-center lg:gap-8">
            <div className="flex items-center gap-6">
              <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Comp floor
              </span>
              <EditableCompFloorUsd
                valueUsd={compFloorUsd}
                disabled={isPending}
                onCommit={handleUpdateCompFloor}
                onInvalid={(msg) => showNotice("error", msg)}
              />
            </div>

            <div className="flex items-center gap-4 lg:border-l lg:border-border/50 lg:pl-8">
              <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground lg:w-auto">
                Work mode
              </span>
              <div className="inline-flex flex-wrap items-center gap-1.5">
                {ALL_WORK_MODES.map((mode) => {
                  const selected = workModes.includes(mode);
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={selected}
                      disabled={isPending}
                      onClick={() => handleToggleWorkMode(mode)}
                      className={cn(
                        "cursor-pointer rounded-[0.15rem] border px-2 py-1 font-mono text-[11px] transition-colors",
                        selected
                          ? "border-primary/60 bg-primary/10 text-primary"
                          : "border-border/70 text-muted-foreground hover:border-border hover:text-foreground"
                      )}
                    >
                      {mode}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-4 lg:border-l lg:border-border/50 lg:pl-8">
              <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground lg:w-auto">
                Healthcare
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={requiresHealthcare}
                disabled={isPending}
                onClick={handleToggleHealthcare}
                className={cn(
                  "cursor-pointer rounded-[0.15rem] border px-2.5 py-1 font-mono text-[11px] transition-colors",
                  requiresHealthcare
                    ? "border-primary/60 bg-primary/10 text-primary"
                    : "border-border/70 text-muted-foreground hover:border-border hover:text-foreground"
                )}
              >
                {requiresHealthcare ? "Required (W-2)" : "Optional"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Weekly / Monthly Accountability History */}
      <div className="flex flex-col gap-3 pt-2">
        <div className="flex items-baseline justify-between">
          <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            {cadence === "weekly"
              ? "Weekly accountability"
              : "Monthly accountability"}
          </span>
          <span className="font-mono text-[10px] text-muted-foreground/80">
            80% threshold · click past period for breakdown
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {historyRows.map((entry) => {
            if (entry.isPlaceholder) {
              return (
                <div
                  key={entry.id}
                  className="flex flex-col justify-between gap-2 rounded-[0.15rem] border border-dashed border-border/50 px-3.5 py-3 opacity-60"
                >
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {entry.periodLabel}
                  </span>
                  <span className="font-mono text-base font-medium tabular-nums text-muted-foreground">
                    —
                  </span>
                  <div className="h-1 w-full rounded-full bg-muted/60" />
                  <span className="font-mono text-[10px] text-muted-foreground">
                    Locked on close
                  </span>
                </div>
              );
            }

            const met = entry.totalCount > 0 && entry.attainmentPct >= 80;
            const isSelected = selectedSnapshotId === entry.id;
            const clickable = !entry.isCurrent;
            const countShown =
              entry.totalCount === 0
                ? "No quotas yet"
                : entry.isCurrent
                  ? `${entry.onPaceCount ?? entry.hitCount}/${entry.totalCount} on pace`
                  : `${entry.hitCount}/${entry.totalCount} hit`;

            return (
              <button
                key={entry.id}
                type="button"
                disabled={!clickable}
                onClick={() => {
                  if (!clickable) return;
                  setSelectedSnapshotId((prev) =>
                    prev === entry.id ? null : entry.id
                  );
                }}
                className={cn(
                  "flex flex-col gap-2 rounded-[0.15rem] border px-3.5 py-3 text-left transition-colors",
                  entry.isCurrent
                    ? "cursor-default border-primary/40 bg-primary/[0.03]"
                    : isSelected
                      ? "cursor-pointer border-primary bg-primary/[0.05]"
                      : "cursor-pointer border-border/70 hover:border-border"
                )}
              >
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  {entry.periodLabel}
                </span>
                <span
                  className={cn(
                    "font-mono text-base font-medium tabular-nums",
                    met ? "text-primary" : "text-foreground"
                  )}
                >
                  {entry.totalCount > 0 ? `${entry.attainmentPct}%` : "—"}
                </span>
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      met ? "bg-primary" : "bg-muted-foreground/45"
                    )}
                    style={{ width: `${Math.min(100, entry.attainmentPct)}%` }}
                  />
                </div>
                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                  {countShown}
                </span>
              </button>
            );
          })}
        </div>

        {/* Optional frozen snapshot breakdown drawer */}
        {selectedSnapshot ? (
          <div className="rounded-[0.15rem] border border-border/70 bg-muted/20 p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-foreground">
                {selectedSnapshot.periodLabel} snapshot ({selectedSnapshot.attainmentPct}%)
              </span>
              <button
                type="button"
                onClick={() => setSelectedSnapshotId(null)}
                className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
              >
                Close
              </button>
            </div>
            {selectedSnapshot.breakdown && selectedSnapshot.breakdown.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {selectedSnapshot.breakdown.map((item) => (
                  <div
                    key={item.goalId || item.label}
                    className="flex items-center justify-between rounded-sm border border-border/50 bg-background/80 px-3 py-2 text-xs"
                  >
                    <span className="truncate pr-2 text-foreground">
                      {item.label}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 font-mono text-[11px] tabular-nums",
                        item.met ? "text-primary" : "text-muted-foreground"
                      )}
                    >
                      {item.actual}/{item.target} {item.unit}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No per-goal breakdown recorded for this period.
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
