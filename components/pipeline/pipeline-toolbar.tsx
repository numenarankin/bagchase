"use client";

import type { RefObject } from "react";
import { motion } from "framer-motion";
import { Slider } from "@base-ui/react/slider";
import { ChevronDownIcon } from "lucide-react";
import { Plus, SearchMd, XClose } from "@untitledui/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  formatCompK,
  PRIORITY_LEVELS,
  REMOTE_STATUSES,
  type ConnectionTier,
  type KanbanStage,
  type PipelineTrackKey,
  type PriorityLevel,
  type RemoteStatus,
  type RemoteVerificationStatus,
} from "@/lib/pipeline/types";

export type GroupByMode = "stage" | "track";
export type SignalFilter =
  | "top-match"
  | "follow-up"
  | "warm-path"
  | "replied"
  | "verified-ea";

export const COMP_MIN = 50_000;
export const COMP_MAX = 250_000;
export const COMP_STEP = 5_000;

export interface PipelineFilters {
  query: string;
  remotes: RemoteStatus[];
  priorities: PriorityLevel[];
  compRange: [number, number] | null;
  signals: SignalFilter[];
  stages?: KanbanStage[];
  tracks?: PipelineTrackKey[];
  tiers?: ConnectionTier[];
  remoteVerifications?: RemoteVerificationStatus[];
}

const SIGNAL_OPTIONS: { id: SignalFilter; label: string }[] = [
  { id: "top-match", label: "90%+ priority" },
  { id: "follow-up", label: "Follow-up due" },
  { id: "warm-path", label: "Warm / Affinity path" },
  { id: "replied", label: "Gmail replied" },
  { id: "verified-ea", label: "W-2 + Healthcare" },
];

function triggerClass(active: boolean) {
  return cn(
    "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border px-2.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
    active
      ? "border-primary/40 bg-primary/10 text-foreground"
      : "border-border/70 bg-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground"
  );
}

export function PipelineToolbar({
  filters,
  onFiltersChange,
  groupBy,
  onGroupByChange,
  searchInputRef,
  onOpenAdd,
  reducedMotion,
  maxCompBound = COMP_MAX,
}: {
  filters: PipelineFilters;
  onFiltersChange: (next: PipelineFilters) => void;
  groupBy: GroupByMode;
  onGroupByChange: (next: GroupByMode) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onOpenAdd: () => void;
  reducedMotion: boolean;
  maxCompBound?: number;
}) {
  const effectiveMax = Math.max(COMP_MAX, Math.ceil(maxCompBound / COMP_STEP) * COMP_STEP);

  const activeFilterCount =
    filters.remotes.length +
    filters.priorities.length +
    (filters.compRange !== null ? 1 : 0) +
    filters.signals.length +
    (filters.stages?.length ?? 0) +
    (filters.tracks?.length ?? 0) +
    (filters.tiers?.length ?? 0) +
    (filters.remoteVerifications?.length ?? 0);

  const sliderMin = filters.compRange ? filters.compRange[0] : COMP_MIN;
  const sliderMax = filters.compRange
    ? Math.min(filters.compRange[1], effectiveMax)
    : effectiveMax;

  function toggleRemote(status: RemoteStatus) {
    const next = filters.remotes.includes(status)
      ? filters.remotes.filter((r) => r !== status)
      : [...filters.remotes, status];
    onFiltersChange({ ...filters, remotes: next });
  }

  function togglePriority(priority: PriorityLevel) {
    const next = filters.priorities.includes(priority)
      ? filters.priorities.filter((p) => p !== priority)
      : [...filters.priorities, priority];
    onFiltersChange({ ...filters, priorities: next });
  }

  function toggleSignal(signal: SignalFilter) {
    const next = filters.signals.includes(signal)
      ? filters.signals.filter((s) => s !== signal)
      : [...filters.signals, signal];
    onFiltersChange({ ...filters, signals: next });
  }

  function clearFilters() {
    onFiltersChange({
      query: filters.query,
      remotes: [],
      priorities: [],
      compRange: null,
      signals: [],
      stages: [],
      tracks: [],
      tiers: [],
      remoteVerifications: [],
    });
  }

  const workModeLabel =
    filters.remotes.length === 0
      ? "Work mode"
      : filters.remotes.length === 1
        ? filters.remotes[0]
        : `Work mode · ${filters.remotes.length}`;

  const priorityLabel =
    filters.priorities.length === 0
      ? "Priority"
      : filters.priorities.length === 1
        ? filters.priorities[0]
        : `Priority · ${filters.priorities.length}`;

  const signalLabel =
    filters.signals.length === 0
      ? "Signals"
      : filters.signals.length === 1
        ? (SIGNAL_OPTIONS.find((s) => s.id === filters.signals[0])?.label ??
          "Signals")
        : `Signals · ${filters.signals.length}`;

  const compLabel = filters.compRange
    ? `${formatCompK(filters.compRange[0])}–${formatCompK(filters.compRange[1])}`
    : "Comp";

  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2 md:px-6">
      {/* Left: Search + visible individual filter dropdowns */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <div className="relative w-full max-w-[200px]">
          <SearchMd
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground/70"
            strokeWidth={1.6}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={filters.query}
            onChange={(e) =>
              onFiltersChange({ ...filters, query: e.target.value })
            }
            placeholder="Search..."
            aria-label="Filter pipeline opportunities"
            className="h-7 w-full rounded-sm border border-border/70 bg-transparent pr-6 pl-7 text-xs text-foreground placeholder:text-muted-foreground/60 transition-colors hover:bg-muted/40 focus:border-ring focus:bg-muted/40 focus:outline-none"
          />
          {filters.query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onFiltersChange({ ...filters, query: "" })}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <XClose className="size-3" strokeWidth={1.8} />
            </button>
          )}
        </div>

        {/* Work mode dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger
            className={triggerClass(filters.remotes.length > 0)}
          >
            <span>{workModeLabel}</span>
            <ChevronDownIcon className="size-3 opacity-70" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-36">
            {REMOTE_STATUSES.map((status) => (
              <DropdownMenuCheckboxItem
                key={status}
                checked={filters.remotes.includes(status)}
                onCheckedChange={() => toggleRemote(status)}
                className="cursor-pointer text-xs"
              >
                {status}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Comp double-sided slider dropdown (full USD) */}
        <Popover>
          <PopoverTrigger
            className={cn(
              triggerClass(filters.compRange !== null),
              filters.compRange !== null && "font-mono tabular-nums"
            )}
          >
            <span>{compLabel}</span>
            <ChevronDownIcon className="size-3 opacity-70" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 space-y-3 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Target comp
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                {formatCompK(sliderMin)} – {formatCompK(sliderMax)}
              </span>
            </div>

            <Slider.Root
              min={COMP_MIN}
              max={effectiveMax}
              step={COMP_STEP}
              minStepsBetweenValues={2}
              value={[sliderMin, sliderMax]}
              onValueChange={(next) => {
                if (Array.isArray(next) && next.length === 2) {
                  const [lo, hi] = next;
                  const isDefault = lo <= COMP_MIN && hi >= effectiveMax;
                  onFiltersChange({
                    ...filters,
                    compRange: isDefault ? null : [lo, hi],
                  });
                }
              }}
            >
              <Slider.Control className="flex w-full touch-none items-center py-2 select-none">
                <Slider.Track className="relative h-1 w-full rounded-full bg-muted">
                  <Slider.Indicator className="rounded-full bg-primary" />
                  <Slider.Thumb
                    index={0}
                    aria-label="Minimum compensation"
                    className="size-3.5 cursor-grab rounded-full border-2 border-primary bg-background shadow-xs transition-transform active:scale-110 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <Slider.Thumb
                    index={1}
                    aria-label="Maximum compensation"
                    className="size-3.5 cursor-grab rounded-full border-2 border-primary bg-background shadow-xs transition-transform active:scale-110 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </Slider.Track>
              </Slider.Control>
            </Slider.Root>

            <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-muted-foreground">
              <span>{formatCompK(COMP_MIN)}</span>
              {filters.compRange ? (
                <button
                  type="button"
                  onClick={() =>
                    onFiltersChange({ ...filters, compRange: null })
                  }
                  className="cursor-pointer uppercase tracking-wider text-primary hover:underline"
                >
                  Reset
                </button>
              ) : null}
              <span>{formatCompK(effectiveMax)}</span>
            </div>
          </PopoverContent>
        </Popover>

        {/* Priority dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger
            className={triggerClass(filters.priorities.length > 0)}
          >
            <span>{priorityLabel}</span>
            <ChevronDownIcon className="size-3 opacity-70" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-36">
            {PRIORITY_LEVELS.map((level) => (
              <DropdownMenuCheckboxItem
                key={level}
                checked={filters.priorities.includes(level)}
                onCheckedChange={() => togglePriority(level)}
                className="cursor-pointer text-xs"
              >
                {level}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Signals dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger
            className={triggerClass(filters.signals.length > 0)}
          >
            <span>{signalLabel}</span>
            <ChevronDownIcon className="size-3 opacity-70" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-48">
            {SIGNAL_OPTIONS.map((opt) => (
              <DropdownMenuCheckboxItem
                key={opt.id}
                checked={filters.signals.includes(opt.id)}
                onCheckedChange={() => toggleSignal(opt.id)}
                className="cursor-pointer text-xs"
              >
                {opt.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Deep-linked query filter chips (stage, track, tier, remote verification) */}
        {(filters.stages ?? []).map((st) => (
          <button
            key={`stage-${st}`}
            type="button"
            onClick={() =>
              onFiltersChange({
                ...filters,
                stages: (filters.stages ?? []).filter((s) => s !== st),
              })
            }
            className={triggerClass(true)}
            title="Click to remove stage filter"
          >
            <span>Stage: {st}</span>
            <XClose className="size-3 opacity-75" strokeWidth={1.8} />
          </button>
        ))}

        {(filters.tracks ?? []).map((tr) => (
          <button
            key={`track-${tr}`}
            type="button"
            onClick={() =>
              onFiltersChange({
                ...filters,
                tracks: (filters.tracks ?? []).filter((t) => t !== tr),
              })
            }
            className={triggerClass(true)}
            title="Click to remove track filter"
          >
            <span>Track: {tr}</span>
            <XClose className="size-3 opacity-75" strokeWidth={1.8} />
          </button>
        ))}

        {(filters.tiers ?? []).map((tier) => (
          <button
            key={`tier-${tier}`}
            type="button"
            onClick={() =>
              onFiltersChange({
                ...filters,
                tiers: (filters.tiers ?? []).filter((t) => t !== tier),
              })
            }
            className={triggerClass(true)}
            title="Click to remove connection tier filter"
          >
            <span>Tier: {tier.replace(/_/g, " ")}</span>
            <XClose className="size-3 opacity-75" strokeWidth={1.8} />
          </button>
        ))}

        {(filters.remoteVerifications ?? []).map((rv) => (
          <button
            key={`rv-${rv}`}
            type="button"
            onClick={() =>
              onFiltersChange({
                ...filters,
                remoteVerifications: (filters.remoteVerifications ?? []).filter(
                  (v) => v !== rv
                ),
              })
            }
            className={triggerClass(true)}
            title="Click to remove work-mode verification filter"
          >
            <span>Mode: {rv.replace(/_/g, " ")}</span>
            <XClose className="size-3 opacity-75" strokeWidth={1.8} />
          </button>
        ))}

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={clearFilters}
            className="cursor-pointer px-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground"
          >
            Clear
          </button>
        )}
      </div>

      {/* Right: Stage/Track grouping toggle + Add button */}
      <div className="flex items-center gap-2">
        <div
          role="radiogroup"
          aria-label="Board grouping"
          className="relative inline-flex h-7 items-center rounded-md bg-muted/50 p-0.5"
        >
          {(
            [
              { id: "stage", label: "Stages" },
              { id: "track", label: "Tracks" },
            ] as const
          ).map((opt) => {
            const active = groupBy === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onGroupByChange(opt.id)}
                className={cn(
                  "relative z-10 inline-flex h-6 cursor-pointer items-center rounded-[5px] px-2.5 text-xs transition-colors",
                  active
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="pipeline-group-pill"
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 520, damping: 38 }
                    }
                    className="absolute inset-0 -z-10 rounded-[5px] bg-card shadow-xs"
                  />
                )}
                {opt.label}
              </button>
            );
          })}
        </div>

        <Button
          size="sm"
          variant="secondary"
          onClick={onOpenAdd}
          className="h-7 gap-1 px-2.5 text-xs"
        >
          <Plus className="size-3.5" strokeWidth={1.8} />
          <span>Add</span>
        </Button>
      </div>
    </div>
  );
}
