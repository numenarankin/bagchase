"use client";

import type { RefObject } from "react";
import { motion } from "framer-motion";
import {
  ChevronDown,
  Plus,
  RefreshCw02,
  SearchMd,
  XClose,
} from "@untitledui/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ROLE_CATEGORIES,
  TARGET_COMPANIES,
  type IntegrationSettings,
  type RoleCategory,
  type TargetCompany,
} from "@/lib/network/data";

export type NetworkViewMode = "graph" | "directory";
export type CompanyFilter = "all" | TargetCompany;
export type DegreeFilter = "all" | "1" | "2";
export type RoleFilter = "all" | RoleCategory;

export interface NetworkFilters {
  query: string;
  company: CompanyFilter;
  degree: DegreeFilter;
  role: RoleFilter;
}

const DEGREE_OPTIONS: { value: DegreeFilter; label: string }[] = [
  { value: "all", label: "All degrees" },
  { value: "1", label: "1st degree" },
  { value: "2", label: "2nd degree" },
];

function triggerClass(active: boolean) {
  return cn(
    "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border px-2.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
    active
      ? "border-primary/40 bg-primary/10 text-foreground"
      : "border-border/70 bg-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground"
  );
}

export function NetworkToolbar({
  filters,
  onFiltersChange,
  companies,
  viewMode,
  onViewModeChange,
  settings,
  syncedContactsCount,
  lastSyncedLabel,
  isSyncing,
  onSyncNow,
  onOpenIntegrations,
  onOpenAddContact,
  searchInputRef,
  reducedMotion,
}: {
  filters: NetworkFilters;
  onFiltersChange: (next: NetworkFilters) => void;
  companies?: string[];
  viewMode: NetworkViewMode;
  onViewModeChange: (next: NetworkViewMode) => void;
  settings: IntegrationSettings;
  syncedContactsCount: number;
  lastSyncedLabel: string;
  isSyncing: boolean;
  onSyncNow: () => void;
  onOpenIntegrations: () => void;
  onOpenAddContact: () => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  reducedMotion: boolean;
}) {
  const companyOptions = companies && companies.length > 0 ? companies : TARGET_COMPANIES;
  const activeFilterCount =
    (filters.company !== "all" ? 1 : 0) +
    (filters.degree !== "all" ? 1 : 0) +
    (filters.role !== "all" ? 1 : 0);

  const anyConnected = settings.unipileConnected || settings.gtmConnected;
  const bothConnected = settings.unipileConnected && settings.gtmConnected;

  function clearFilters() {
    onFiltersChange({
      query: filters.query,
      company: "all",
      degree: "all",
      role: "all",
    });
  }

  const companyLabel =
    filters.company === "all" ? "Company" : filters.company;
  const degreeLabel =
    filters.degree === "all"
      ? "Degree"
      : filters.degree === "1"
        ? "1st"
        : "2nd";
  const roleLabel = filters.role === "all" ? "Role" : filters.role;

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
            aria-label="Search network contacts"
            className="h-7 w-full rounded-sm border border-border/70 bg-transparent pr-6 pl-7 text-xs text-foreground transition-colors placeholder:text-muted-foreground/60 hover:bg-muted/40 focus:border-ring focus:bg-muted/40 focus:outline-none"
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

        {/* Company dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger
            className={triggerClass(filters.company !== "all")}
          >
            <span>{companyLabel}</span>
            <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-36">
            <DropdownMenuRadioGroup
              value={filters.company}
              onValueChange={(next) => {
                if (next) {
                  onFiltersChange({
                    ...filters,
                    company: next as CompanyFilter,
                  });
                }
              }}
            >
              <DropdownMenuRadioItem
                value="all"
                className="cursor-pointer text-xs"
              >
                All companies
              </DropdownMenuRadioItem>
              {companyOptions.map((company) => (
                <DropdownMenuRadioItem
                  key={company}
                  value={company}
                  className="cursor-pointer text-xs"
                >
                  {company}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Degree dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(
              triggerClass(filters.degree !== "all"),
              filters.degree !== "all" && "font-mono tabular-nums"
            )}
          >
            <span>{degreeLabel}</span>
            <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-36">
            <DropdownMenuRadioGroup
              value={filters.degree}
              onValueChange={(next) => {
                if (next) {
                  onFiltersChange({
                    ...filters,
                    degree: next as DegreeFilter,
                  });
                }
              }}
            >
              {DEGREE_OPTIONS.map((opt) => (
                <DropdownMenuRadioItem
                  key={opt.value}
                  value={opt.value}
                  className="cursor-pointer text-xs"
                >
                  {opt.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Role dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger className={triggerClass(filters.role !== "all")}>
            <span>{roleLabel}</span>
            <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-40">
            <DropdownMenuRadioGroup
              value={filters.role}
              onValueChange={(next) => {
                if (next) {
                  onFiltersChange({ ...filters, role: next as RoleFilter });
                }
              }}
            >
              <DropdownMenuRadioItem
                value="all"
                className="cursor-pointer text-xs"
              >
                All roles
              </DropdownMenuRadioItem>
              {ROLE_CATEGORIES.map((role) => (
                <DropdownMenuRadioItem
                  key={role}
                  value={role}
                  className="cursor-pointer text-xs"
                >
                  {role}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={clearFilters}
            className="cursor-pointer px-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase transition-colors hover:text-foreground"
          >
            Clear
          </button>
        )}
      </div>

      {/* Right: + Add contact + Unipile · GTM status trigger + Sync icon + Graph/Directory switcher */}
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenAddContact}
          className="h-7 cursor-pointer gap-1 rounded-sm border-border/70 px-2.5 text-xs text-foreground hover:bg-muted/60"
        >
          <Plus className="size-3 text-primary" strokeWidth={2} />
          <span>Add contact</span>
        </Button>

        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onOpenIntegrations}
                  className="h-7 cursor-pointer gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                />
              }
            >
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  bothConnected
                    ? "bg-primary"
                    : anyConnected
                      ? "bg-amber-400"
                      : "bg-muted-foreground/45"
                )}
              />
              <span className="hidden sm:inline">Unipile · GTM</span>
              <span className="sm:hidden">APIs</span>
            </TooltipTrigger>
            <TooltipContent>
              {`${syncedContactsCount.toLocaleString()} synced · ${
                isSyncing ? "Syncing..." : `Last sync ${lastSyncedLabel}`
              } · Configure integrations`}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={onSyncNow}
                  disabled={isSyncing}
                  aria-label="Sync Unipile and GTM API"
                  className="size-7 cursor-pointer text-muted-foreground hover:text-foreground"
                />
              }
            >
              <RefreshCw02
                className={cn(
                  "size-3.5",
                  isSyncing && "animate-spin text-primary"
                )}
                strokeWidth={1.6}
              />
            </TooltipTrigger>
            <TooltipContent>
              {isSyncing
                ? "Syncing graph..."
                : `Sync now · Last synced ${lastSyncedLabel}`}
            </TooltipContent>
          </Tooltip>
        </div>

        <div
          role="radiogroup"
          aria-label="Network view mode"
          className="relative inline-flex h-7 items-center rounded-md bg-muted/50 p-0.5"
        >
          {(
            [
              { id: "graph", label: "Graph" },
              { id: "directory", label: "Directory" },
            ] as const
          ).map((opt) => {
            const active = viewMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onViewModeChange(opt.id)}
                className={cn(
                  "relative z-10 inline-flex h-6 cursor-pointer items-center rounded-[5px] px-2.5 text-xs transition-colors",
                  active
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {active && (
                  <motion.span
                    layoutId="network-view-pill"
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
      </div>
    </div>
  );
}
