"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  PlusIcon,
  RotateCcwIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  bagchaseHref,
  CANONICAL_RESUME_VARIANTS,
} from "@/lib/bagchase/canonical";
import {
  COMPANY_STAGE_OPTIONS,
  computeConfigReadiness,
  CONFIG_SECTIONS,
  CONFIG_STORAGE_KEY,
  DISCOVERY_CADENCES,
  EQUITY_PREFERENCES,
  INITIAL_SEARCH_CONFIG,
  PROSE_TONES,
  RESUME_EXPORT_FORMATS,
  SENIORITY_OPTIONS,
  TAILORING_LEVELS,
  WORK_MODE_OPTIONS,
} from "@/lib/config/data";
import type {
  ConfigSection,
  DealbreakerItem,
  ExperienceHighlightItem,
  MemoryRuleItem,
  ScoringWeights,
  SearchConfigState,
} from "@/lib/config/types";
import { cn } from "@/lib/utils";

const CONFIG_SYNC_EVENT = "bagchase-search-config-updated";

let cachedRawConfig: string | null = null;
let cachedParsedConfig: SearchConfigState = INITIAL_SEARCH_CONFIG;

function getConfigSnapshot(): SearchConfigState {
  if (typeof window === "undefined") return INITIAL_SEARCH_CONFIG;
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw === cachedRawConfig) {
      return cachedParsedConfig;
    }
    cachedRawConfig = raw;
    if (!raw) {
      cachedParsedConfig = INITIAL_SEARCH_CONFIG;
      return cachedParsedConfig;
    }
    const parsed = JSON.parse(raw) as Partial<SearchConfigState>;
    cachedParsedConfig = {
      ...INITIAL_SEARCH_CONFIG,
      ...parsed,
      scoringWeights: {
        ...INITIAL_SEARCH_CONFIG.scoringWeights,
        ...(parsed.scoringWeights ?? {}),
      },
    };
    return cachedParsedConfig;
  } catch {
    return INITIAL_SEARCH_CONFIG;
  }
}

function getServerConfigSnapshot(): SearchConfigState {
  return INITIAL_SEARCH_CONFIG;
}

function subscribeToConfig(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === CONFIG_STORAGE_KEY) {
      callback();
    }
  };
  const onLocalUpdate = () => callback();
  window.addEventListener("storage", onStorage);
  window.addEventListener(CONFIG_SYNC_EVENT, onLocalUpdate);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CONFIG_SYNC_EVENT, onLocalUpdate);
  };
}

function writeStoredConfig(next: SearchConfigState | null) {
  try {
    if (next === null) {
      window.localStorage.removeItem(CONFIG_STORAGE_KEY);
    } else {
      window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new Event(CONFIG_SYNC_EVENT));
}

function parseConfigSection(raw: string | null): ConfigSection {
  if (
    raw === "roles" ||
    raw === "context" ||
    raw === "voice" ||
    raw === "autopilot"
  ) {
    return raw;
  }
  return "roles";
}

function ConfigRow({
  label,
  hint,
  alignTop = false,
  children,
}: {
  label: string;
  hint?: string;
  alignTop?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3 py-4 sm:grid-cols-[240px_1fr] sm:gap-8",
        alignTop ? "sm:items-start" : "sm:items-center"
      )}
    >
      <div className="space-y-0.5">
        <div className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
          {label}
        </div>
        {hint ? (
          <p className="text-[13px] leading-relaxed text-muted-foreground/85">
            {hint}
          </p>
        ) : null}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function SegmentedChoice<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap items-center gap-1.5"
    >
      {options.map((option) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option)}
            className={cn(
              "cursor-pointer rounded-[0.15rem] border px-2.5 py-1.5 font-mono text-[11px] transition-colors",
              active
                ? "border-primary/70 bg-primary/10 font-medium text-primary"
                : "border-border/70 bg-transparent text-muted-foreground hover:border-border hover:text-foreground"
            )}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

function MultiSelectChips<T extends string>({
  options,
  values,
  onToggle,
  ariaLabel,
}: {
  options: readonly T[];
  values: readonly T[];
  onToggle: (option: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex flex-wrap items-center gap-1.5"
    >
      {options.map((option) => {
        const active = values.includes(option);
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onToggle(option)}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-[0.15rem] border px-2.5 py-1.5 font-mono text-[11px] transition-colors",
              active
                ? "border-primary/70 bg-primary/10 font-medium text-primary"
                : "border-border/70 bg-transparent text-muted-foreground hover:border-border hover:text-foreground"
            )}
          >
            {active ? <CheckIcon className="size-3" /> : null}
            <span>{option}</span>
          </button>
        );
      })}
    </div>
  );
}

function TagListEditor({
  items,
  onAdd,
  onRemove,
  placeholder,
  addLabel = "Add",
  tone = "default",
}: {
  items: string[];
  onAdd: (value: string) => void;
  onRemove: (value: string) => void;
  placeholder: string;
  addLabel?: string;
  tone?: "default" | "positive" | "negative";
}) {
  const [draft, setDraft] = useState("");

  function commit() {
    const cleaned = draft.trim();
    if (!cleaned) return;
    if (!items.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      onAdd(cleaned);
    }
    setDraft("");
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        {items.length === 0 ? (
          <span className="font-mono text-[11px] text-muted-foreground/70">
            None configured yet
          </span>
        ) : (
          items.map((item) => (
            <span
              key={item}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[0.15rem] border px-2 py-1 text-[12px]",
                tone === "positive" &&
                  "border-primary/40 bg-primary/10 text-foreground",
                tone === "negative" &&
                  "border-destructive/40 bg-destructive/10 text-foreground",
                tone === "default" &&
                  "border-border/70 bg-muted/40 text-foreground"
              )}
            >
              <span>{item}</span>
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onRemove(item)}
                className="cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
              >
                <XIcon className="size-3" />
              </button>
            </span>
          ))
        )}
      </div>
      <div className="flex max-w-md items-center gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
          placeholder={placeholder}
          className="h-8 rounded-[0.15rem] border-border/70 text-[13px]"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={commit}
          disabled={!draft.trim()}
          className="h-8 shrink-0 rounded-[0.15rem] border-border/70 px-2.5 font-mono text-[11px]"
        >
          <PlusIcon className="mr-1 size-3" />
          {addLabel}
        </Button>
      </div>
    </div>
  );
}

export function ConfigWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawUrlSection = searchParams.get("section");
  const urlSection = parseConfigSection(rawUrlSection);

  const [optimisticSection, setOptimisticSection] = useState<{
    from: string | null;
    section: ConfigSection;
  } | null>(null);
  const activeSection =
    optimisticSection && optimisticSection.from === rawUrlSection
      ? optimisticSection.section
      : urlSection;

  const config = useSyncExternalStore(
    subscribeToConfig,
    getConfigSnapshot,
    getServerConfigSnapshot
  );

  // Quiet "Saved" feedback indicator
  const [savedVisible, setSavedVisible] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Local draft inputs for structured lists
  const [newHighlightTitle, setNewHighlightTitle] = useState("");
  const [newHighlightMetric, setNewHighlightMetric] = useState("");
  const [newHighlightDetail, setNewHighlightDetail] = useState("");

  const [newDealbreakerRule, setNewDealbreakerRule] = useState("");
  const [newDealbreakerSeverity, setNewDealbreakerSeverity] = useState<
    "hard" | "soft"
  >("hard");

  const [newMemorySummary, setNewMemorySummary] = useState("");
  const [newMemorySentiment, setNewMemorySentiment] = useState<
    "positive" | "negative"
  >("positive");

  const notifySaved = useCallback(() => {
    setSavedVisible(true);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      setSavedVisible(false);
    }, 2000);
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const updateConfig = useCallback(
    (updater: (prev: SearchConfigState) => SearchConfigState) => {
      const current = getConfigSnapshot();
      const next = updater(current);
      writeStoredConfig(next);
      notifySaved();
    },
    [notifySaved]
  );

  function handleSectionChange(next: ConfigSection) {
    setOptimisticSection({ from: rawUrlSection, section: next });
    router.replace(bagchaseHref.config(next), { scroll: false });
  }

  function handleResetDefaults() {
    writeStoredConfig(null);
    notifySaved();
  }

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(config, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  const readiness = useMemo(() => computeConfigReadiness(config), [config]);

  const weightTotal =
    config.scoringWeights.technicalFit +
    config.scoringWeights.compensationFit +
    config.scoringWeights.remoteAndLocation +
    config.scoringWeights.domainAndStage +
    config.scoringWeights.warmPaths;

  const selectedResume =
    CANONICAL_RESUME_VARIANTS.find(
      (v) => v.id === config.defaultResumeVariantId
    ) ?? CANONICAL_RESUME_VARIANTS[0];

  function toggleArrayValue<T extends string>(arr: T[], value: T): T[] {
    return arr.includes(value)
      ? arr.filter((item) => item !== value)
      : [...arr, value];
  }

  function addHighlight() {
    const title = newHighlightTitle.trim();
    const detail = newHighlightDetail.trim();
    if (!title) return;
    const nextItem: ExperienceHighlightItem = {
      id: `hl-${Date.now()}`,
      title,
      detail: detail || title,
      impactMetric: newHighlightMetric.trim() || "Verified highlight",
    };
    updateConfig((prev) => ({
      ...prev,
      experienceHighlights: [nextItem, ...prev.experienceHighlights],
    }));
    setNewHighlightTitle("");
    setNewHighlightMetric("");
    setNewHighlightDetail("");
  }

  function addDealbreaker() {
    const rule = newDealbreakerRule.trim();
    if (!rule) return;
    const nextItem: DealbreakerItem = {
      id: `db-${Date.now()}`,
      rule,
      severity: newDealbreakerSeverity,
      active: true,
    };
    updateConfig((prev) => ({
      ...prev,
      dealbreakers: [nextItem, ...prev.dealbreakers],
    }));
    setNewDealbreakerRule("");
  }

  function addMemoryRule() {
    const summary = newMemorySummary.trim();
    if (!summary) return;
    const nextItem: MemoryRuleItem = {
      id: `mem-${Date.now()}`,
      sentiment: newMemorySentiment,
      summary,
      source: "Manual config · just now",
      active: true,
    };
    updateConfig((prev) => ({
      ...prev,
      memoryRules: [nextItem, ...prev.memoryRules],
    }));
    setNewMemorySummary("");
  }

  function updateWeight(key: keyof ScoringWeights, value: number) {
    const clamped = Math.max(0, Math.min(100, value));
    updateConfig((prev) => ({
      ...prev,
      scoringWeights: {
        ...prev.scoringWeights,
        [key]: clamped,
      },
    }));
  }

  return (
    <div className="flex flex-1 flex-col gap-6 pb-12">
      {/* Header + Utility Actions */}
      <div className="flex flex-col gap-4 pt-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            Search Config
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Define what roles you are targeting, your candidate context, voice
            guardrails, and autopilot scoring rules. Orion and overnight
            discovery read directly from this blueprint.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopyJson}
            className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
          >
            {copiedJson ? (
              <>
                <CheckIcon className="mr-1.5 size-3 text-primary" />
                Copied JSON
              </>
            ) : (
              <>
                <CopyIcon className="mr-1.5 size-3" />
                Export JSON
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResetDefaults}
            className="h-8 rounded-[0.15rem] font-mono text-[11px] text-muted-foreground hover:text-foreground"
          >
            <RotateCcwIcon className="mr-1.5 size-3" />
            Reset
          </Button>
        </div>
      </div>

      {/* Autopilot Readiness Summary Strip */}
      <div className="rounded-[0.15rem] border border-border/70 bg-card/60 px-4 py-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <SparklesIcon className="size-4 shrink-0 text-primary" />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Autopilot Context Readiness
                </span>
                <span className="font-mono text-xs font-semibold text-primary">
                  {readiness.score}%
                </span>
              </div>
              <p className="text-[12px] text-muted-foreground">
                {readiness.missingItems.length === 0
                  ? `${readiness.completedChecks}/${readiness.totalChecks} core signals configured · ${config.targetTitles.length} target titles · $${config.compFloorK}k floor · ${config.matchScoreThreshold}% inbox threshold`
                  : `Missing: ${readiness.missingItems.join(", ")}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:w-56">
            <Progress value={readiness.score} className="h-1.5 flex-1" />
            <Link
              href={bagchaseHref.jobs()}
              className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-primary hover:underline"
            >
              Jobs
              <ArrowUpRightIcon className="size-3" />
            </Link>
          </div>
        </div>
      </div>

      {/* Hairline Underline Tabs + Quiet Saved Feedback */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4 border-b border-border/70">
          <div
            role="tablist"
            aria-label="Search configuration sections"
            className="flex items-center gap-5 overflow-x-auto sm:gap-6"
          >
            {CONFIG_SECTIONS.map((section) => {
              const active = activeSection === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSectionChange(section.id)}
                  className={cn(
                    "-mb-px shrink-0 cursor-pointer border-b-2 px-0.5 pb-2.5 text-[13px] font-medium transition-colors",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  )}
                >
                  {section.label}
                </button>
              );
            })}
          </div>

          <div
            aria-live="polite"
            className={cn(
              "mb-2 inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-primary transition-opacity duration-200",
              savedVisible ? "opacity-100" : "opacity-0"
            )}
          >
            <CheckIcon className="size-3" />
            <span>Saved locally</span>
          </div>
        </div>

        {/* 1. TARGET ROLES TAB */}
        {activeSection === "roles" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <ConfigRow
              label="Target titles"
              hint="Role titles used to query ATS boards and score title alignment."
              alignTop
            >
              <TagListEditor
                items={config.targetTitles}
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    targetTitles: [...p.targetTitles, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    targetTitles: p.targetTitles.filter((t) => t !== val),
                  }))
                }
                placeholder="e.g. Principal Product Engineer"
              />
            </ConfigRow>

            <ConfigRow
              label="Seniority levels"
              hint="Target levels considered a strong fit during match scoring."
              alignTop
            >
              <MultiSelectChips
                ariaLabel="Seniority levels"
                options={SENIORITY_OPTIONS}
                values={config.seniorityLevels}
                onToggle={(opt) =>
                  updateConfig((p) => ({
                    ...p,
                    seniorityLevels: toggleArrayValue(p.seniorityLevels, opt),
                  }))
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Work modes"
              hint="Accepted remote/hybrid arrangements for job filtering."
            >
              <MultiSelectChips
                ariaLabel="Work modes"
                options={WORK_MODE_OPTIONS}
                values={config.workModes}
                onToggle={(opt) =>
                  updateConfig((p) => ({
                    ...p,
                    workModes: toggleArrayValue(p.workModes, opt),
                  }))
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Preferred locations"
              hint="Regions, metro areas, or remote scopes to prioritize."
              alignTop
            >
              <TagListEditor
                items={config.preferredLocations}
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    preferredLocations: [...p.preferredLocations, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    preferredLocations: p.preferredLocations.filter(
                      (l) => l !== val
                    ),
                  }))
                }
                placeholder="e.g. Austin, TX or US Remote"
              />
            </ConfigRow>

            <ConfigRow
              label="Timezone & relocation"
              hint="Acceptable collaboration window and whether relocation is on the table."
              alignTop
            >
              <div className="space-y-3">
                <Input
                  value={config.timezoneWindow}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      timezoneWindow: e.target.value,
                    }))
                  }
                  aria-label="Timezone window"
                  className="max-w-md rounded-[0.15rem] border-border/70 text-[13px]"
                />
                <div className="flex items-center gap-3">
                  <Switch
                    checked={config.openToRelocation}
                    onCheckedChange={(checked) =>
                      updateConfig((p) => ({
                        ...p,
                        openToRelocation: checked,
                      }))
                    }
                    aria-label="Open to relocation"
                  />
                  <span className="text-[13px] text-muted-foreground">
                    {config.openToRelocation
                      ? "Open to relocation for the right role"
                      : "Not open to relocation"}
                  </span>
                </div>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Work authorization"
              hint="Used to filter visa/sponsorship requirements automatically."
            >
              <Input
                value={config.workAuthorization}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    workAuthorization: e.target.value,
                  }))
                }
                aria-label="Work authorization"
                className="max-w-md rounded-[0.15rem] border-border/70 text-[13px]"
              />
            </ConfigRow>

            <ConfigRow
              label="Compensation targets"
              hint="Minimum base floor and ideal target annual base (USD, in thousands)."
              alignTop
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                      Floor ($k)
                    </span>
                    <Input
                      type="number"
                      min={50}
                      max={1000}
                      step={5}
                      value={config.compFloorK}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          compFloorK: Number.parseInt(e.target.value, 10) || 0,
                        }))
                      }
                      className="h-8 w-24 rounded-[0.15rem] border-border/70 font-mono text-xs"
                    />
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                      Target ($k)
                    </span>
                    <Input
                      type="number"
                      min={50}
                      max={1000}
                      step={5}
                      value={config.compTargetK}
                      onChange={(e) =>
                        updateConfig((p) => ({
                          ...p,
                          compTargetK: Number.parseInt(e.target.value, 10) || 0,
                        }))
                      }
                      className="h-8 w-24 rounded-[0.15rem] border-border/70 font-mono text-xs"
                    />
                  </label>
                </div>
                <SegmentedChoice
                  ariaLabel="Equity preference"
                  options={EQUITY_PREFERENCES}
                  value={config.equityPreference}
                  onChange={(next) =>
                    updateConfig((p) => ({ ...p, equityPreference: next }))
                  }
                />
              </div>
            </ConfigRow>

            <ConfigRow
              label="Company stage & team"
              hint="Preferred funding stages and engineering org scale."
              alignTop
            >
              <div className="space-y-3">
                <MultiSelectChips
                  ariaLabel="Company stages"
                  options={COMPANY_STAGE_OPTIONS}
                  values={config.companyStages}
                  onToggle={(opt) =>
                    updateConfig((p) => ({
                      ...p,
                      companyStages: toggleArrayValue(p.companyStages, opt),
                    }))
                  }
                />
                <Input
                  value={config.teamSizePreference}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      teamSizePreference: e.target.value,
                    }))
                  }
                  placeholder="e.g. 25–300 engineers, high-ownership pods"
                  className="max-w-md rounded-[0.15rem] border-border/70 text-[13px]"
                />
              </div>
            </ConfigRow>

            <ConfigRow
              label="Target industries"
              hint="Domains that receive a positive relevance boost."
              alignTop
            >
              <TagListEditor
                items={config.targetIndustries}
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    targetIndustries: [...p.targetIndustries, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    targetIndustries: p.targetIndustries.filter(
                      (i) => i !== val
                    ),
                  }))
                }
                placeholder="e.g. Cloud Infrastructure"
              />
            </ConfigRow>

            <ConfigRow
              label="Dream companies"
              hint="Priority watchlist monitored for new openings and warm paths."
              alignTop
            >
              <TagListEditor
                items={config.dreamCompanies}
                tone="positive"
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    dreamCompanies: [...p.dreamCompanies, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    dreamCompanies: p.dreamCompanies.filter((c) => c !== val),
                  }))
                }
                placeholder="e.g. Datadog, Figma"
              />
            </ConfigRow>

            <ConfigRow
              label="Exclusions"
              hint="Companies or sectors automatically filtered out from discovery."
              alignTop
            >
              <TagListEditor
                items={config.excludedCompanies}
                tone="negative"
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    excludedCompanies: [...p.excludedCompanies, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    excludedCompanies: p.excludedCompanies.filter(
                      (c) => c !== val
                    ),
                  }))
                }
                placeholder="e.g. Crypto exchanges, agencies"
              />
            </ConfigRow>
          </div>
        )}

        {/* 2. CANDIDATE CONTEXT TAB */}
        {activeSection === "context" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <ConfigRow
              label="Primary stack"
              hint="Core technologies you want to use day-to-day and highlight first."
              alignTop
            >
              <TagListEditor
                items={config.primarySkills}
                tone="positive"
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    primarySkills: [...p.primarySkills, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    primarySkills: p.primarySkills.filter((s) => s !== val),
                  }))
                }
                placeholder="e.g. TypeScript, PostgreSQL"
              />
            </ConfigRow>

            <ConfigRow
              label="Secondary skills"
              hint="Supporting tools and domains you are comfortable working with."
              alignTop
            >
              <TagListEditor
                items={config.secondarySkills}
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    secondarySkills: [...p.secondarySkills, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    secondarySkills: p.secondarySkills.filter((s) => s !== val),
                  }))
                }
                placeholder="e.g. Terraform, GraphQL"
              />
            </ConfigRow>

            <ConfigRow
              label="Experience highlights"
              hint="Quantified wins Orion can weave into tailored resumes and cover letters."
              alignTop
            >
              <div className="space-y-3">
                {config.experienceHighlights.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-[0.15rem] border border-border/70 bg-card/50 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="font-medium text-foreground">
                          {item.title}
                        </div>
                        <div className="font-mono text-[11px] text-primary">
                          {item.impactMetric}
                        </div>
                        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                          {item.detail}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete highlight ${item.title}`}
                        onClick={() =>
                          updateConfig((p) => ({
                            ...p,
                            experienceHighlights: p.experienceHighlights.filter(
                              (h) => h.id !== item.id
                            ),
                          }))
                        }
                        className="cursor-pointer p-1 text-muted-foreground transition-colors hover:text-destructive"
                      >
                        <Trash2Icon className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                <div className="space-y-2 rounded-[0.15rem] border border-dashed border-border/70 p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Add highlight
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      value={newHighlightTitle}
                      onChange={(e) => setNewHighlightTitle(e.target.value)}
                      placeholder="Headline (e.g. Zero-downtime billing cutover)"
                      className="h-8 rounded-[0.15rem] border-border/70 text-[13px]"
                    />
                    <Input
                      value={newHighlightMetric}
                      onChange={(e) => setNewHighlightMetric(e.target.value)}
                      placeholder="Metric (e.g. 99.99% uptime · $380k saved)"
                      className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
                    />
                  </div>
                  <Textarea
                    value={newHighlightDetail}
                    onChange={(e) => setNewHighlightDetail(e.target.value)}
                    rows={2}
                    placeholder="Short context on what you built, owned, and shipped..."
                    className="rounded-[0.15rem] border-border/70 text-[13px]"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addHighlight}
                    disabled={!newHighlightTitle.trim()}
                    className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
                  >
                    <PlusIcon className="mr-1.5 size-3" />
                    Add highlight
                  </Button>
                </div>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Career goals"
              hint="Your 18–24 month trajectory, ownership scope, and what you want next."
              alignTop
            >
              <Textarea
                value={config.careerGoals}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, careerGoals: e.target.value }))
                }
                rows={4}
                className="rounded-[0.15rem] border-border/70 text-[13px] leading-relaxed"
              />
            </ConfigRow>

            <ConfigRow
              label="Dealbreakers"
              hint="Hard filters exclude roles outright; soft rules apply a score penalty."
              alignTop
            >
              <div className="space-y-3">
                <div className="divide-y divide-border/50 rounded-[0.15rem] border border-border/70">
                  {config.dealbreakers.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Switch
                          checked={item.active}
                          onCheckedChange={(checked) =>
                            updateConfig((p) => ({
                              ...p,
                              dealbreakers: p.dealbreakers.map((d) =>
                                d.id === item.id ? { ...d, active: checked } : d
                              ),
                            }))
                          }
                          aria-label={`Toggle dealbreaker ${item.rule}`}
                        />
                        <span
                          className={cn(
                            "text-[13px]",
                            !item.active &&
                              "text-muted-foreground line-through"
                          )}
                        >
                          {item.rule}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateConfig((p) => ({
                              ...p,
                              dealbreakers: p.dealbreakers.map((d) =>
                                d.id === item.id
                                  ? {
                                      ...d,
                                      severity:
                                        d.severity === "hard" ? "soft" : "hard",
                                    }
                                  : d
                              ),
                            }))
                          }
                          className={cn(
                            "cursor-pointer rounded-[0.15rem] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider",
                            item.severity === "hard"
                              ? "border-destructive/50 bg-destructive/10 text-destructive"
                              : "border-border/70 bg-muted/40 text-muted-foreground"
                          )}
                        >
                          {item.severity}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove dealbreaker ${item.rule}`}
                          onClick={() =>
                            updateConfig((p) => ({
                              ...p,
                              dealbreakers: p.dealbreakers.filter(
                                (d) => d.id !== item.id
                              ),
                            }))
                          }
                          className="cursor-pointer text-muted-foreground hover:text-destructive"
                        >
                          <Trash2Icon className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={newDealbreakerRule}
                    onChange={(e) => setNewDealbreakerRule(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addDealbreaker();
                      }
                    }}
                    placeholder="Add a constraint (e.g. No unpaid take-home > 4h)"
                    className="h-8 min-w-[240px] flex-1 rounded-[0.15rem] border-border/70 text-[13px]"
                  />
                  <SegmentedChoice
                    ariaLabel="Dealbreaker severity"
                    options={["hard", "soft"] as const}
                    value={newDealbreakerSeverity}
                    onChange={setNewDealbreakerSeverity}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addDealbreaker}
                    disabled={!newDealbreakerRule.trim()}
                    className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
                  >
                    <PlusIcon className="mr-1 size-3" />
                    Add
                  </Button>
                </div>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Availability & notice"
              hint="Shared when drafting recruiter replies and scheduling loops."
            >
              <Input
                value={config.availabilityNote}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    availabilityNote: e.target.value,
                  }))
                }
                className="max-w-lg rounded-[0.15rem] border-border/70 text-[13px]"
              />
            </ConfigRow>

            <ConfigRow
              label="Positioning & notes"
              hint="Extra narrative context, framing angles, or recruiter guidance."
              alignTop
            >
              <Textarea
                value={config.recruiterNotes}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    recruiterNotes: e.target.value,
                  }))
                }
                rows={3}
                className="rounded-[0.15rem] border-border/70 text-[13px] leading-relaxed"
              />
            </ConfigRow>
          </div>
        )}

        {/* 3. WRITING & VOICE TAB */}
        {activeSection === "voice" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <ConfigRow
              label="Default resume variant"
              hint="Baseline resume used when scoring newly discovered roles."
            >
              <div className="flex flex-wrap items-center gap-3">
                <Select
                  value={config.defaultResumeVariantId}
                  onValueChange={(val) => {
                    if (val) {
                      updateConfig((p) => ({
                        ...p,
                        defaultResumeVariantId: val,
                      }));
                    }
                  }}
                >
                  <SelectTrigger className="h-8 w-64 rounded-[0.15rem] border-border/70 text-[13px]">
                    <SelectValue>{selectedResume.name}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {CANONICAL_RESUME_VARIANTS.map((variant) => (
                      <SelectItem key={variant.id} value={variant.id}>
                        {variant.name} ({variant.version})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Link
                  href={bagchaseHref.resumes()}
                  className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-primary hover:underline"
                >
                  Manage variants
                  <ArrowUpRightIcon className="size-3" />
                </Link>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Resume export format"
              hint="Preferred output format when generating tailored resume versions."
            >
              <SegmentedChoice
                ariaLabel="Resume export format"
                options={RESUME_EXPORT_FORMATS}
                value={config.resumeExportFormat}
                onChange={(next) =>
                  updateConfig((p) => ({ ...p, resumeExportFormat: next }))
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Tailoring depth"
              hint="How aggressively the agent edits bullets when tailoring to a JD."
            >
              <SegmentedChoice
                ariaLabel="Tailoring depth"
                options={TAILORING_LEVELS}
                value={config.tailoringAggressiveness}
                onChange={(next) =>
                  updateConfig((p) => ({ ...p, tailoringAggressiveness: next }))
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Prose tone"
              hint="Default voice applied to cover letters and warm-intro outreach."
            >
              <SegmentedChoice
                ariaLabel="Prose tone"
                options={PROSE_TONES}
                value={config.proseTone}
                onChange={(next) =>
                  updateConfig((p) => ({ ...p, proseTone: next }))
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Style mirroring"
              hint="How closely drafts mirror your uploaded writing samples vs. neutral polish."
            >
              <div className="flex max-w-md items-center gap-3">
                <input
                  type="range"
                  min={20}
                  max={100}
                  step={5}
                  value={config.mirroringIntensity}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      mirroringIntensity: Number.parseInt(e.target.value, 10),
                    }))
                  }
                  aria-label="Style mirroring intensity"
                  className="h-1.5 flex-1 cursor-pointer accent-primary"
                />
                <span className="w-12 text-right font-mono text-xs font-medium text-foreground">
                  {config.mirroringIntensity}%
                </span>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Phrases to avoid"
              hint="Clichés and buzzwords banned from generated cover letters and emails."
              alignTop
            >
              <TagListEditor
                items={config.avoidPhrases}
                tone="negative"
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    avoidPhrases: [...p.avoidPhrases, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    avoidPhrases: p.avoidPhrases.filter((pItem) => pItem !== val),
                  }))
                }
                placeholder="e.g. thought leader, ninja"
              />
            </ConfigRow>

            <ConfigRow
              label="Elevator pitch / bio"
              hint="Reusable 2–3 sentence intro used for warm intros and cover letter openers."
              alignTop
            >
              <div className="space-y-2">
                <Textarea
                  value={config.elevatorPitch}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      elevatorPitch: e.target.value,
                    }))
                  }
                  rows={4}
                  className="rounded-[0.15rem] border-border/70 text-[13px] leading-relaxed"
                />
                <Link
                  href={bagchaseHref.coverLetters()}
                  className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-primary hover:underline"
                >
                  Open Cover Letter Studio
                  <ArrowUpRightIcon className="size-3" />
                </Link>
              </div>
            </ConfigRow>
          </div>
        )}

        {/* 4. AUTOPILOT & MEMORY TAB */}
        {activeSection === "autopilot" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <ConfigRow
              label="Discovery cadence"
              hint="How often the background cron worker scans job sources."
            >
              <SegmentedChoice
                ariaLabel="Discovery cadence"
                options={DISCOVERY_CADENCES}
                value={config.discoveryCadence}
                onChange={(next) =>
                  updateConfig((p) => ({ ...p, discoveryCadence: next }))
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Inbox match threshold"
              hint="Only roles scoring at or above this threshold enter your Jobs Inbox."
            >
              <div className="flex max-w-md items-center gap-3">
                <input
                  type="range"
                  min={50}
                  max={95}
                  step={5}
                  value={config.matchScoreThreshold}
                  onChange={(e) =>
                    updateConfig((p) => ({
                      ...p,
                      matchScoreThreshold: Number.parseInt(e.target.value, 10),
                    }))
                  }
                  aria-label="Match score threshold"
                  className="h-1.5 flex-1 cursor-pointer accent-primary"
                />
                <span className="w-14 text-right font-mono text-xs font-semibold text-primary">
                  ≥ {config.matchScoreThreshold}%
                </span>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Job sources"
              hint="ATS boards and job feeds included in scheduled discovery."
              alignTop
            >
              <div className="divide-y divide-border/50 rounded-[0.15rem] border border-border/70">
                {config.jobSources.map((src) => (
                  <div
                    key={src.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div>
                      <div className="font-medium text-foreground">
                        {src.name}
                      </div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        {src.kind}
                      </div>
                    </div>
                    <Switch
                      checked={src.enabled}
                      onCheckedChange={(checked) =>
                        updateConfig((p) => ({
                          ...p,
                          jobSources: p.jobSources.map((s) =>
                            s.id === src.id ? { ...s, enabled: checked } : s
                          ),
                        }))
                      }
                      aria-label={`Enable ${src.name}`}
                    />
                  </div>
                ))}
              </div>
            </ConfigRow>

            <ConfigRow
              label="Custom career pages"
              hint="Specific company career URLs monitored directly by the worker."
              alignTop
            >
              <TagListEditor
                items={config.customCareerUrls}
                onAdd={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    customCareerUrls: [...p.customCareerUrls, val],
                  }))
                }
                onRemove={(val) =>
                  updateConfig((p) => ({
                    ...p,
                    customCareerUrls: p.customCareerUrls.filter(
                      (u) => u !== val
                    ),
                  }))
                }
                placeholder="https://company.com/careers"
              />
            </ConfigRow>

            <ConfigRow
              label="Scoring weights"
              hint="Relative importance of each factor when computing 0–100 match scores."
              alignTop
            >
              <div className="space-y-3 rounded-[0.15rem] border border-border/70 p-3.5">
                {(
                  [
                    ["technicalFit", "Technical & stack fit"],
                    ["compensationFit", "Compensation fit"],
                    ["remoteAndLocation", "Remote & location fit"],
                    ["domainAndStage", "Domain & company stage"],
                    ["warmPaths", "Warm LinkedIn paths"],
                  ] as const
                ).map(([key, label]) => (
                  <div
                    key={key}
                    className="grid grid-cols-[170px_1fr_44px] items-center gap-3"
                  >
                    <span className="text-[12.5px] text-muted-foreground">
                      {label}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      step={5}
                      value={config.scoringWeights[key]}
                      onChange={(e) =>
                        updateWeight(key, Number.parseInt(e.target.value, 10))
                      }
                      aria-label={label}
                      className="h-1.5 cursor-pointer accent-primary"
                    />
                    <span className="text-right font-mono text-xs text-foreground">
                      {config.scoringWeights[key]}%
                    </span>
                  </div>
                ))}

                <div className="flex items-center justify-between border-t border-border/50 pt-2.5 font-mono text-[11px]">
                  <span className="uppercase tracking-wider text-muted-foreground">
                    Total allocation
                  </span>
                  <span
                    className={cn(
                      "font-semibold",
                      weightTotal === 100
                        ? "text-primary"
                        : "text-amber-500"
                    )}
                  >
                    {weightTotal}% {weightTotal === 100 ? "· Balanced" : "· Aim for 100%"}
                  </span>
                </div>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Follow-up cadence"
              hint="Default reminder intervals (in days) for applications, recruiters, and interviews."
            >
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Applied
                  </span>
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    value={config.followUpApplicationDays}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        followUpApplicationDays:
                          Number.parseInt(e.target.value, 10) || 1,
                      }))
                    }
                    className="h-8 w-16 rounded-[0.15rem] border-border/70 font-mono text-xs"
                  />
                  <span className="text-xs text-muted-foreground">d</span>
                </label>

                <label className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Recruiter
                  </span>
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    value={config.followUpRecruiterDays}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        followUpRecruiterDays:
                          Number.parseInt(e.target.value, 10) || 1,
                      }))
                    }
                    className="h-8 w-16 rounded-[0.15rem] border-border/70 font-mono text-xs"
                  />
                  <span className="text-xs text-muted-foreground">d</span>
                </label>

                <label className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Interview
                  </span>
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    value={config.followUpInterviewDays}
                    onChange={(e) =>
                      updateConfig((p) => ({
                        ...p,
                        followUpInterviewDays:
                          Number.parseInt(e.target.value, 10) || 1,
                      }))
                    }
                    className="h-8 w-16 rounded-[0.15rem] border-border/70 font-mono text-xs"
                  />
                  <span className="text-xs text-muted-foreground">d</span>
                </label>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Agent memory rules"
              hint="Active preferences learned from your feedback or entered manually."
              alignTop
            >
              <div className="space-y-3">
                <div className="divide-y divide-border/50 rounded-[0.15rem] border border-border/70">
                  {config.memoryRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="flex items-start justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Switch
                          checked={rule.active}
                          onCheckedChange={(checked) =>
                            updateConfig((p) => ({
                              ...p,
                              memoryRules: p.memoryRules.map((m) =>
                                m.id === rule.id ? { ...m, active: checked } : m
                              ),
                            }))
                          }
                          aria-label={`Toggle memory rule ${rule.summary}`}
                          className="mt-0.5"
                        />
                        <div className="space-y-0.5">
                          <div
                            className={cn(
                              "text-[13px] leading-snug",
                              !rule.active &&
                                "text-muted-foreground line-through"
                            )}
                          >
                            {rule.summary}
                          </div>
                          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                            <span
                              className={
                                rule.sentiment === "positive"
                                  ? "text-primary"
                                  : "text-destructive"
                              }
                            >
                              {rule.sentiment === "positive"
                                ? "+ Boost"
                                : "− Penalty"}
                            </span>
                            <span>·</span>
                            <span>{rule.source}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete memory rule ${rule.summary}`}
                        onClick={() =>
                          updateConfig((p) => ({
                            ...p,
                            memoryRules: p.memoryRules.filter(
                              (m) => m.id !== rule.id
                            ),
                          }))
                        }
                        className="cursor-pointer p-1 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2Icon className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={newMemorySummary}
                    onChange={(e) => setNewMemorySummary(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addMemoryRule();
                      }
                    }}
                    placeholder="Add a rule (e.g. Boost Series B AI infra teams)"
                    className="h-8 min-w-[240px] flex-1 rounded-[0.15rem] border-border/70 text-[13px]"
                  />
                  <SegmentedChoice
                    ariaLabel="Memory rule sentiment"
                    options={["positive", "negative"] as const}
                    value={newMemorySentiment}
                    onChange={setNewMemorySentiment}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addMemoryRule}
                    disabled={!newMemorySummary.trim()}
                    className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
                  >
                    <PlusIcon className="mr-1 size-3" />
                    Add rule
                  </Button>
                </div>
              </div>
            </ConfigRow>
          </div>
        )}
      </div>
    </div>
  );
}
