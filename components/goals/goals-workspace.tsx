"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { MinusIcon, PlusIcon, XIcon } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  INITIAL_COMP_FLOOR_K,
  INITIAL_DREAM_COMPANIES,
  INITIAL_QUOTAS,
  INITIAL_TARGET_ROLES,
  INITIAL_WORK_MODE,
  MONTHLY_HISTORY,
  QUOTA_SOURCE_OPTIONS,
  WEEKLY_HISTORY,
  WORK_MODE_CYCLE,
  dreamCompanyHref,
  quotaPace,
  quotaRatio,
  quotaSourceHref,
  type PreferredWorkMode,
  type QuotaCadence,
  type QuotaItem,
  type SelectableQuotaSource,
} from "@/lib/goals/data";
import { cn } from "@/lib/utils";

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
      <div className="flex items-baseline gap-2">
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
  onCommit,
}: {
  value: number;
  onCommit: (next: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  function commit() {
    setEditing(false);
    const parsed = Number.parseInt(draft, 10);
    if (Number.isFinite(parsed) && parsed > 0 && parsed !== value) {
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
      onClick={() => {
        setDraft(String(value));
        setEditing(true);
      }}
      title="Click to edit target"
      className="cursor-pointer rounded-sm px-1.5 py-0.5 font-mono text-xs tabular-nums text-foreground transition-colors hover:bg-muted"
    >
      {value}
    </button>
  );
}

/** Inline click-to-edit compensation floor in $k (e.g. $215k+). */
function EditableCompFloor({
  valueK,
  onCommit,
}: {
  valueK: number;
  onCommit: (nextK: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(valueK));

  function commit() {
    setEditing(false);
    const parsed = Number.parseInt(draft.replace(/[^0-9]/g, ""), 10);
    if (Number.isFinite(parsed) && parsed >= 50 && parsed <= 999 && parsed !== valueK) {
      onCommit(parsed);
    } else {
      setDraft(String(valueK));
    }
  }

  if (editing) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-xs text-foreground">
        <span className="text-muted-foreground">$</span>
        <input
          autoFocus
          type="number"
          min={50}
          max={999}
          step={5}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              setDraft(String(valueK));
              setEditing(false);
            }
          }}
          aria-label="Edit target compensation floor in thousands"
          className="h-6 w-16 rounded-sm border border-primary/60 bg-background px-1.5 text-right font-mono text-xs tabular-nums text-foreground focus:outline-none"
        />
        <span className="text-muted-foreground">k+</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        setDraft(String(valueK));
        setEditing(true);
      }}
      title="Click to edit comp floor"
      className="cursor-pointer rounded-[0.15rem] border border-border/70 px-2.5 py-1 font-mono text-xs tabular-nums text-foreground transition-colors hover:border-border hover:bg-muted/40"
    >
      ${valueK}k+
    </button>
  );
}

export function GoalsWorkspace() {
  const [cadence, setCadence] = useState<QuotaCadence>("weekly");
  const [quotas, setQuotas] = useState<QuotaItem[]>(INITIAL_QUOTAS);
  const [adding, setAdding] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [draftTarget, setDraftTarget] = useState("5");
  const [draftSource, setDraftSource] = useState<SelectableQuotaSource>("Custom");
  const [draftUnit, setDraftUnit] = useState("items");
  const labelInputRef = useRef<HTMLInputElement>(null);

  // Target roles & companies state
  const [targetRoles, setTargetRoles] = useState<string[]>(INITIAL_TARGET_ROLES);
  const [addingRole, setAddingRole] = useState(false);
  const [draftRole, setDraftRole] = useState("");

  const [dreamCompanies, setDreamCompanies] = useState<string[]>(
    INITIAL_DREAM_COMPANIES
  );
  const [addingCompany, setAddingCompany] = useState(false);
  const [draftCompany, setDraftCompany] = useState("");

  const [compFloorK, setCompFloorK] = useState<number>(INITIAL_COMP_FLOOR_K);
  const [workMode, setWorkMode] = useState<PreferredWorkMode>(INITIAL_WORK_MODE);

  const activeQuotas = useMemo(
    () => quotas.filter((q) => q.cadence === cadence),
    [quotas, cadence]
  );

  // Compute live accountability summary for the active cadence
  const summary = useMemo(() => {
    if (activeQuotas.length === 0) {
      return { attainmentPct: 0, onPaceCount: 0, hitCount: 0, total: 0 };
    }
    const cappedRatios = activeQuotas.map((q) => Math.min(1, quotaRatio(q)));
    const avg =
      (cappedRatios.reduce((acc, r) => acc + r, 0) / activeQuotas.length) * 100;
    const onPaceCount = activeQuotas.filter(
      (q) => quotaPace(q) !== "Behind"
    ).length;
    const hitCount = activeQuotas.filter((q) => quotaPace(q) === "Hit").length;
    return {
      attainmentPct: Math.round(avg),
      onPaceCount,
      hitCount,
      total: activeQuotas.length,
    };
  }, [activeQuotas]);

  // Keep "This week" / "This month" history card live-synced with active cadence quotas
  const historyRows = useMemo(() => {
    const baseHistory = cadence === "weekly" ? WEEKLY_HISTORY : MONTHLY_HISTORY;
    return baseHistory.map((entry) =>
      entry.isCurrent
        ? {
            ...entry,
            attainmentPct: summary.attainmentPct,
            hitCount: summary.onPaceCount,
            totalCount: summary.total,
          }
        : entry
    );
  }, [cadence, summary]);

  const streakCount = useMemo(() => {
    // Count consecutive periods at >= 80% attainment from newest backward.
    // An in-progress current period below 80% does not prematurely break a completed streak.
    let startIdx = historyRows.length - 1;
    if (
      startIdx >= 0 &&
      historyRows[startIdx].isCurrent &&
      historyRows[startIdx].attainmentPct < 80
    ) {
      startIdx -= 1;
    }
    let count = 0;
    for (let i = startIdx; i >= 0; i--) {
      if (historyRows[i].attainmentPct >= 80) count++;
      else break;
    }
    return count;
  }, [historyRows]);

  function adjustActual(id: string, delta: number) {
    setQuotas((prev) =>
      prev.map((q) =>
        q.id === id ? { ...q, actual: Math.max(0, q.actual + delta) } : q
      )
    );
  }

  function updateTarget(id: string, nextTarget: number) {
    setQuotas((prev) =>
      prev.map((q) => (q.id === id ? { ...q, target: nextTarget } : q))
    );
  }

  function removeQuota(id: string) {
    setQuotas((prev) => prev.filter((q) => q.id !== id));
  }

  function resetAddQuota() {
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
    if (!label || !Number.isFinite(target) || target <= 0) return;

    setQuotas((prev) => [
      {
        id: `q-custom-${Date.now()}`,
        label,
        source: draftSource,
        cadence,
        actual: 0,
        target,
        unit: draftUnit.trim() || "items",
      },
      ...prev,
    ]);
    resetAddQuota();
  }

  function handleAddRole(e: React.FormEvent) {
    e.preventDefault();
    const clean = draftRole.trim();
    if (!clean) return;
    setTargetRoles((prev) =>
      prev.some((r) => r.toLowerCase() === clean.toLowerCase())
        ? prev
        : [...prev, clean]
    );
    setDraftRole("");
    setAddingRole(false);
  }

  function handleAddCompany(e: React.FormEvent) {
    e.preventDefault();
    const clean = draftCompany.trim();
    if (!clean) return;
    setDreamCompanies((prev) =>
      prev.some((c) => c.toLowerCase() === clean.toLowerCase())
        ? prev
        : [...prev, clean]
    );
    setDraftCompany("");
    setAddingCompany(false);
  }

  function cycleWorkMode() {
    const idx = WORK_MODE_CYCLE.indexOf(workMode);
    const next = WORK_MODE_CYCLE[(idx + 1) % WORK_MODE_CYCLE.length];
    setWorkMode(next);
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
            Set your output standards and hold yourself accountable each{" "}
            {cadence === "weekly" ? "week" : "month"}. Click any target to
            adjust your quota.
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
                onClick={() => setCadence(c)}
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

      {/* Top Accountability Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatBox
          label={`${cadence} attainment`}
          value={`${summary.attainmentPct}%`}
          accent={summary.attainmentPct >= 80}
        />
        <StatBox
          label="On pace"
          value={`${summary.onPaceCount}/${summary.total}`}
          sub={`${summary.hitCount} hit`}
        />
        <StatBox
          label="Accountability streak"
          value={`${streakCount}${cadence === "weekly" ? "w" : "m"}`}
          sub="≥80% standard"
          accent={streakCount > 0}
        />
        <StatBox
          label="Period remaining"
          value={cadence === "weekly" ? "3d" : "28d"}
          sub={cadence === "weekly" ? "Ends Sun" : "Ends Dec 31"}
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
                    <input
                      ref={labelInputRef}
                      autoFocus
                      type="text"
                      value={draftLabel}
                      onChange={(e) => setDraftLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") resetAddQuota();
                      }}
                      placeholder="New quota (e.g. Coffee chats, Referrals requested)…"
                      className="h-7 min-w-48 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                    />
                    <label className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Source
                      <select
                        value={draftSource}
                        onChange={(e) =>
                          setDraftSource(e.target.value as SelectableQuotaSource)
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
                      disabled={!draftLabel.trim()}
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

            {activeQuotas.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={6}
                  className="h-24 text-center text-xs text-muted-foreground"
                >
                  No quotas set for this cadence.
                </TableCell>
              </TableRow>
            ) : (
              activeQuotas.map((item) => {
                const ratio = quotaRatio(item);
                const pct = Math.round(ratio * 100);
                const barWidth = Math.min(100, Math.max(0, ratio * 100));
                const pace = quotaPace(item);
                const sourceHref = quotaSourceHref(item.source);

                return (
                  <TableRow
                    key={item.id}
                    className="group hover:bg-muted/25 [&>td]:py-4"
                  >
                    <TableCell className="px-0">
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-medium text-foreground">
                          {item.label}
                        </span>
                        {sourceHref ? (
                          <Link
                            href={sourceHref}
                            className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground/70 transition-colors hover:text-primary hover:underline"
                          >
                            {item.source}
                          </Link>
                        ) : (
                          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground/70">
                            {item.source}
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell
                      className="px-0 text-right"
                      title={`${item.actual} / ${item.target} ${item.unit}`}
                    >
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          aria-label={`Decrease ${item.label}`}
                          onClick={() => adjustActual(item.id, -1)}
                          disabled={item.actual === 0}
                          className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/75 opacity-45 transition-all hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-15"
                        >
                          <MinusIcon className="size-3" />
                        </button>
                        <span className="min-w-6 text-right font-mono text-xs font-medium tabular-nums text-foreground">
                          {item.actual}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${item.label}`}
                          onClick={() => adjustActual(item.id, 1)}
                          className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/75 opacity-45 transition-all hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <PlusIcon className="size-3" />
                        </button>
                      </span>
                    </TableCell>

                    <TableCell className="px-0 text-right">
                      <EditableTarget
                        value={item.target}
                        onCommit={(next) => updateTarget(item.id, next)}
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
                        onClick={() => removeQuota(item.id)}
                        className="inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/50 opacity-0 transition-all hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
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

      {/* Target Roles & Companies */}
      <div className="flex flex-col pt-1">
        <div className="flex items-center justify-between border-b border-border/70 pb-2.5">
          <span className="text-[13px] font-medium text-foreground">
            Target roles &amp; companies
          </span>
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground/80">
            Search criteria
          </span>
        </div>

        <div className="divide-y divide-border/50">
          {/* Target role titles */}
          <div className="flex flex-col gap-2.5 py-4 sm:flex-row sm:items-center sm:gap-6">
            <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Target roles
            </span>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              {targetRoles.map((role) => (
                <span
                  key={role}
                  className="group/chip inline-flex items-center gap-1.5 rounded-[0.15rem] border border-border/70 px-2.5 py-1 text-xs text-foreground transition-colors hover:border-border"
                >
                  <span>{role}</span>
                  <button
                    type="button"
                    aria-label={`Remove target role ${role}`}
                    onClick={() =>
                      setTargetRoles((prev) => prev.filter((r) => r !== role))
                    }
                    className="inline-flex size-3.5 cursor-pointer items-center justify-center text-muted-foreground/55 opacity-0 transition-opacity hover:text-foreground group-hover/chip:opacity-100 focus-visible:opacity-100"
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

          {/* Dream companies */}
          <div className="flex flex-col gap-2.5 py-4 sm:flex-row sm:items-center sm:gap-6">
            <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Dream companies
            </span>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              {dreamCompanies.map((company) => (
                <span
                  key={company}
                  className="group/chip inline-flex items-center gap-1.5 rounded-[0.15rem] border border-border/70 px-2.5 py-1 text-xs text-foreground transition-colors hover:border-border"
                >
                  <Link
                    href={dreamCompanyHref(company)}
                    className="transition-colors hover:text-primary"
                  >
                    {company}
                  </Link>
                  <button
                    type="button"
                    aria-label={`Remove dream company ${company}`}
                    onClick={() =>
                      setDreamCompanies((prev) =>
                        prev.filter((c) => c !== company)
                      )
                    }
                    className="inline-flex size-3.5 cursor-pointer items-center justify-center text-muted-foreground/55 opacity-0 transition-opacity hover:text-foreground group-hover/chip:opacity-100 focus-visible:opacity-100"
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

          {/* Target comp floor & Preferred work mode */}
          <div className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:gap-10">
            <div className="flex items-center gap-6">
              <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Target comp floor
              </span>
              <EditableCompFloor
                valueK={compFloorK}
                onCommit={(nextK) => setCompFloorK(nextK)}
              />
            </div>

            <div className="flex items-center gap-6 sm:border-l sm:border-border/50 sm:pl-10">
              <span className="w-36 shrink-0 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground sm:w-auto">
                Preferred work mode
              </span>
              <button
                type="button"
                onClick={cycleWorkMode}
                title="Click to cycle work mode"
                className="cursor-pointer rounded-[0.15rem] border border-border/70 px-2.5 py-1 font-mono text-xs text-foreground transition-colors hover:border-border hover:bg-muted/40"
              >
                {workMode}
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
            80% threshold
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {historyRows.map((entry) => {
            const met = entry.attainmentPct >= 80;
            return (
              <div
                key={entry.id}
                className={cn(
                  "flex flex-col gap-2 rounded-[0.15rem] border px-3.5 py-3",
                  entry.isCurrent
                    ? "border-primary/40 bg-primary/[0.03]"
                    : "border-border/70"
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
                  {entry.attainmentPct}%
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
                  {entry.hitCount}/{entry.totalCount} on pace
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
