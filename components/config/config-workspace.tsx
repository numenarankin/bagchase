"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircleIcon,
  ArrowUpRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  Loader2Icon,
  MailCheckIcon,
  PlusIcon,
  RotateCcwIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { AffiliationsEditor } from "@/components/config/affiliations-editor";
import { ApplicationProfileEditor } from "@/components/config/application-profile-editor";
import { DreamJobCard } from "@/components/config/dream-job-card";
import { MemoryRulesPanel } from "@/components/config/memory-rules-panel";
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
import { bagchaseHref } from "@/lib/bagchase/canonical";
import {
  COMPANY_STAGE_OPTIONS,
  computeConfigReadiness,
  CONFIG_SECTIONS,
  DISCOVERY_CADENCES,
  EMPLOYMENT_TYPE_OPTIONS,
  formatHourlyEquivalent,
  formatUsd,
  INITIAL_SEARCH_CONFIG,
  PROSE_TONES,
  RESUME_EXPORT_FORMATS,
  ROLE_LEVEL_OPTIONS,
  TAILORING_LEVELS,
  WORK_MODE_OPTIONS,
} from "@/lib/config/data";
import type {
  ApplicationProfile,
  ConfigSection,
  ConfigWorkspaceHydration,
  DealbreakerItem,
  DreamJobRubric,
  EmploymentTypeOption,
  ExperienceHighlightItem,
  MemoryRuleCategory,
  MemoryRuleItem,
  ProfileAffiliations,
  ScoringWeights,
  SearchConfigState,
} from "@/lib/config/types";
import { cn } from "@/lib/utils";

let localIdSequence = 0;
function nextLocalId(prefix: string): string {
  localIdSequence += 1;
  return `${prefix}-${localIdSequence}`;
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
  formatLabel,
}: {
  options: readonly T[];
  values: readonly T[];
  onToggle: (option: T) => void;
  ariaLabel: string;
  formatLabel?: (option: T) => string;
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
            <span>{formatLabel ? formatLabel(option) : option}</span>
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

type SaveStatus = "idle" | "saving" | "saved" | "error";

export function ConfigWorkspace({
  initialData,
}: {
  initialData: ConfigWorkspaceHydration;
}) {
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

  const [config, setConfig] = useState<SearchConfigState>(initialData.config);
  const [affiliations, setAffiliations] = useState<ProfileAffiliations>(
    initialData.affiliations
  );
  const [applicationProfile, setApplicationProfile] =
    useState<ApplicationProfile>(initialData.applicationProfile);

  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hasPendingRetry, setHasPendingRetry] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [dreamCompaniesOpen, setDreamCompaniesOpen] = useState(
    initialData.config.dreamCompanies.length > 0
  );

  // Pending debounced patch accumulator
  const pendingPatchRef = useRef<Record<string, unknown>>({});
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Local draft inputs for structured lists
  const [newHighlightTitle, setNewHighlightTitle] = useState("");
  const [newHighlightMetric, setNewHighlightMetric] = useState("");
  const [newHighlightDetail, setNewHighlightDetail] = useState("");

  const [newDealbreakerRule, setNewDealbreakerRule] = useState("");
  const [newDealbreakerSeverity, setNewDealbreakerSeverity] = useState<
    "hard" | "soft"
  >("hard");

  const isSupabaseMode = initialData.persistenceMode === "supabase";

  function markSaved() {
    setSaveError(null);
    setHasPendingRetry(false);
    setSaveStatus("saved");
    if (statusClearRef.current) clearTimeout(statusClearRef.current);
    statusClearRef.current = setTimeout(() => setSaveStatus("idle"), 2400);
  }

  async function flushPatch() {
    const payload = { ...pendingPatchRef.current };
    pendingPatchRef.current = {};
    if (Object.keys(payload).length === 0) {
      setHasPendingRetry(false);
      return;
    }

    if (!isSupabaseMode) {
      markSaved();
      return;
    }

    setSaveStatus("saving");
    setSaveError(null);

    try {
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        configVersion?: number;
        error?: string;
      };

      if (!res.ok) {
        // Restore failed payload so Retry actually re-sends unsaved changes
        pendingPatchRef.current = { ...payload, ...pendingPatchRef.current };
        setHasPendingRetry(true);
        setSaveStatus("error");
        setSaveError(data.error || `Could not save changes (HTTP ${res.status}).`);
        return;
      }

      if (typeof data.configVersion === "number") {
        setConfig((prev) => ({
          ...prev,
          configVersion: data.configVersion ?? prev.configVersion,
        }));
      }

      markSaved();
    } catch {
      pendingPatchRef.current = { ...payload, ...pendingPatchRef.current };
      setHasPendingRetry(true);
      setSaveStatus("error");
      setSaveError("Network error while saving changes. Click Retry to save.");
    }
  }

  function queuePatch(patch: Record<string, unknown>, immediate = false) {
    pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    if (immediate) {
      void flushPatch();
    } else {
      debounceTimerRef.current = setTimeout(() => {
        void flushPatch();
      }, 450);
    }
  }

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (statusClearRef.current) clearTimeout(statusClearRef.current);
    };
  }, []);

  function updateField<K extends keyof SearchConfigState>(
    key: K,
    value: SearchConfigState[K],
    options: { immediate?: boolean; extraPatch?: Record<string, unknown> } = {}
  ) {
    setConfig((prev) => {
      const next: SearchConfigState = { ...prev, [key]: value };
      if (key === "roleLevels" && Array.isArray(value)) {
        next.seniorityLevels = value as SearchConfigState["seniorityLevels"];
      }
      if (key === "compFloorUsd" && typeof value === "number") {
        next.compFloorK = Math.round(value / 1000);
      }
      if (key === "compTargetUsd" && typeof value === "number") {
        next.compTargetK = Math.round(value / 1000);
      }
      return next;
    });

    // Only send DB-persisted columns in PATCH /api/config
    const patchPayload: Record<string, unknown> = {
      ...(options.extraPatch ?? {}),
    };
    const persistedKeys = new Set<keyof SearchConfigState>([
      "dreamJobPrompt",
      "dreamJobRubric",
      "targetTitles",
      "roleLevels",
      "companyStages",
      "teamSizePreference",
      "workModes",
      "preferredLocations",
      "timezoneWindow",
      "workAuthorization",
      "requiresHealthcare",
      "employmentTypes",
      "excludeAgencies",
      "compFloorUsd",
      "compTargetUsd",
      "targetIndustries",
      "dreamCompanies",
      "excludedCompanies",
      "primarySkills",
      "secondarySkills",
      "careerGoals",
      "availabilityNote",
      "recruiterNotes",
      "resumeExportFormat",
      "tailoringAggressiveness",
      "proseTone",
      "mirroringIntensity",
      "avoidPhrases",
      "elevatorPitch",
      "discoveryCadence",
      "matchScoreThreshold",
      "jobSources",
      "customCareerUrls",
      "enableTriggerSourcing",
      "dailySendLimit",
      "scoringWeights",
      "autonomySettings",
      "followUpApplicationDays",
      "followUpRecruiterDays",
      "followUpInterviewDays",
    ]);

    if (persistedKeys.has(key)) {
      patchPayload[key] = value;
    }

    if (Object.keys(patchPayload).length > 0) {
      queuePatch(patchPayload, Boolean(options.immediate));
    }
  }

  function handleAffiliationsChange(next: ProfileAffiliations) {
    setAffiliations(next);
    queuePatch({ affiliations: next }, true);
  }

  function handleApplicationProfileChange(next: ApplicationProfile) {
    setApplicationProfile(next);
    const normalizeUrlForSave = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return "";
      if (/^https?:\/\//i.test(trimmed)) return trimmed;
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
      if (trimmed.includes(".")) return `https://${trimmed}`;
      return trimmed;
    };
    queuePatch(
      {
        applicationProfile: {
          ...next,
          linkedinUrl: normalizeUrlForSave(next.linkedinUrl),
          portfolioUrl: normalizeUrlForSave(next.portfolioUrl),
        },
      },
      false
    );
  }

  function handleSectionChange(next: ConfigSection) {
    setOptimisticSection({ from: rawUrlSection, section: next });
    router.replace(bagchaseHref.config(next), { scroll: false });
  }

  async function handleResetDefaults() {
    if (!isSupabaseMode) {
      setConfig((prev) => ({
        ...INITIAL_SEARCH_CONFIG,
        dreamJobPrompt: prev.dreamJobPrompt,
        dreamJobRubric: prev.dreamJobRubric,
      }));
      return;
    }

    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch("/api/config/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetDreamJob: false }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        configVersion?: number;
        error?: string;
      };
      if (!res.ok) {
        setSaveStatus("error");
        setSaveError(data.error || `Reset failed (HTTP ${res.status}).`);
        return;
      }
      setConfig((prev) => ({
        ...INITIAL_SEARCH_CONFIG,
        dreamJobPrompt: prev.dreamJobPrompt,
        dreamJobRubric: prev.dreamJobRubric,
        dreamJobHasEmbedding: prev.dreamJobHasEmbedding,
        experienceHighlights: prev.experienceHighlights,
        dealbreakers: prev.dealbreakers,
        memoryRules: prev.memoryRules,
        configVersion: data.configVersion ?? prev.configVersion + 1,
      }));
      markSaved();
    } catch {
      setSaveStatus("error");
      setSaveError("Network error during reset.");
    }
  }

  async function handleCopyJson() {
    try {
      const exportBundle = {
        config,
        affiliations,
        applicationProfile,
      };
      await navigator.clipboard.writeText(JSON.stringify(exportBundle, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      setSaveStatus("error");
      setSaveError("Could not access clipboard to export JSON.");
    }
  }

  const readiness = useMemo(
    () => computeConfigReadiness(config, affiliations, applicationProfile),
    [config, affiliations, applicationProfile]
  );

  const weightTotal =
    config.scoringWeights.roleFit +
    config.scoringWeights.compensationFit +
    config.scoringWeights.benefitsAndHealthcare +
    config.scoringWeights.remoteAndLocation +
    config.scoringWeights.cultureAndRedFlags +
    config.scoringWeights.connectionAndAffinity;

  const jobMatchingRules = useMemo(
    () => config.memoryRules.filter((r) => r.category === "job_matching"),
    [config.memoryRules]
  );
  const outboundVoiceRules = useMemo(
    () => config.memoryRules.filter((r) => r.category === "outbound_voice"),
    [config.memoryRules]
  );

  function toggleArrayValue<T extends string>(arr: T[], value: T): T[] {
    return arr.includes(value)
      ? arr.filter((item) => item !== value)
      : [...arr, value];
  }

  // Highlights CRUD -> /api/config/highlights
  async function addHighlight() {
    const title = newHighlightTitle.trim();
    const detail = newHighlightDetail.trim();
    const impactMetric = newHighlightMetric.trim() || "Verified highlight";
    if (!title) return;

    if (!isSupabaseMode) {
      const item: ExperienceHighlightItem = {
        id: nextLocalId("hl"),
        title,
        detail: detail || title,
        impactMetric,
      };
      setConfig((prev) => ({
        ...prev,
        experienceHighlights: [item, ...prev.experienceHighlights],
      }));
      setNewHighlightTitle("");
      setNewHighlightMetric("");
      setNewHighlightDetail("");
      return;
    }

    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch("/api/config/highlights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, detail: detail || title, impactMetric }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        item?: ExperienceHighlightItem;
        configVersion?: number;
        error?: string;
      };
      if (!res.ok || !data.item) {
        setSaveStatus("error");
        setSaveError(data.error || `Could not add highlight (HTTP ${res.status}).`);
        return;
      }
      setConfig((prev) => ({
        ...prev,
        experienceHighlights: [data.item!, ...prev.experienceHighlights],
        configVersion: data.configVersion ?? prev.configVersion,
      }));
      setNewHighlightTitle("");
      setNewHighlightMetric("");
      setNewHighlightDetail("");
      markSaved();
    } catch {
      setSaveStatus("error");
      setSaveError("Network error while adding highlight.");
    }
  }

  async function deleteHighlight(id: string) {
    const previous = config.experienceHighlights;
    setConfig((prev) => ({
      ...prev,
      experienceHighlights: prev.experienceHighlights.filter(
        (h) => h.id !== id
      ),
    }));
    if (!isSupabaseMode) return;
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/config/highlights/${id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        configVersion?: number;
      };
      if (!res.ok) {
        setConfig((prev) => ({ ...prev, experienceHighlights: previous }));
        setSaveStatus("error");
        setSaveError(data.error || `Could not delete highlight (HTTP ${res.status}).`);
        return;
      }
      if (typeof data.configVersion === "number") {
        setConfig((prev) => ({
          ...prev,
          configVersion: data.configVersion ?? prev.configVersion,
        }));
      }
      markSaved();
    } catch {
      setConfig((prev) => ({ ...prev, experienceHighlights: previous }));
      setSaveStatus("error");
      setSaveError("Network error while deleting highlight.");
    }
  }

  // Dealbreakers CRUD -> /api/config/dealbreakers
  async function addDealbreaker() {
    const rule = newDealbreakerRule.trim();
    if (!rule) return;

    if (!isSupabaseMode) {
      const item: DealbreakerItem = {
        id: nextLocalId("db"),
        rule,
        severity: newDealbreakerSeverity,
        active: true,
      };
      setConfig((prev) => ({
        ...prev,
        dealbreakers: [item, ...prev.dealbreakers],
      }));
      setNewDealbreakerRule("");
      return;
    }

    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch("/api/config/dealbreakers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule,
          severity: newDealbreakerSeverity,
          active: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        item?: DealbreakerItem;
        configVersion?: number;
        error?: string;
      };
      if (!res.ok || !data.item) {
        setSaveStatus("error");
        setSaveError(data.error || `Could not add dealbreaker (HTTP ${res.status}).`);
        return;
      }
      setConfig((prev) => ({
        ...prev,
        dealbreakers: [data.item!, ...prev.dealbreakers],
        configVersion: data.configVersion ?? prev.configVersion,
      }));
      setNewDealbreakerRule("");
      markSaved();
    } catch {
      setSaveStatus("error");
      setSaveError("Network error while adding dealbreaker.");
    }
  }

  async function patchDealbreaker(
    id: string,
    patch: Partial<Pick<DealbreakerItem, "active" | "severity" | "rule">>
  ) {
    const previous = config.dealbreakers;
    setConfig((prev) => ({
      ...prev,
      dealbreakers: prev.dealbreakers.map((d) =>
        d.id === id ? { ...d, ...patch } : d
      ),
    }));
    if (!isSupabaseMode) return;
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/config/dealbreakers/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        configVersion?: number;
      };
      if (!res.ok) {
        setConfig((prev) => ({ ...prev, dealbreakers: previous }));
        setSaveStatus("error");
        setSaveError(data.error || `Could not update dealbreaker (HTTP ${res.status}).`);
        return;
      }
      if (typeof data.configVersion === "number") {
        setConfig((prev) => ({
          ...prev,
          configVersion: data.configVersion ?? prev.configVersion,
        }));
      }
      markSaved();
    } catch {
      setConfig((prev) => ({ ...prev, dealbreakers: previous }));
      setSaveStatus("error");
      setSaveError("Network error while updating dealbreaker.");
    }
  }

  async function deleteDealbreaker(id: string) {
    const previous = config.dealbreakers;
    setConfig((prev) => ({
      ...prev,
      dealbreakers: prev.dealbreakers.filter((d) => d.id !== id),
    }));
    if (!isSupabaseMode) return;
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/config/dealbreakers/${id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        configVersion?: number;
      };
      if (!res.ok) {
        setConfig((prev) => ({ ...prev, dealbreakers: previous }));
        setSaveStatus("error");
        setSaveError(data.error || `Could not delete dealbreaker (HTTP ${res.status}).`);
        return;
      }
      if (typeof data.configVersion === "number") {
        setConfig((prev) => ({
          ...prev,
          configVersion: data.configVersion ?? prev.configVersion,
        }));
      }
      markSaved();
    } catch {
      setConfig((prev) => ({ ...prev, dealbreakers: previous }));
      setSaveStatus("error");
      setSaveError("Network error while deleting dealbreaker.");
    }
  }

  // Memory Rules CRUD -> /api/config/memory
  async function addMemoryRule(input: {
    category: MemoryRuleCategory;
    sentiment: "positive" | "negative";
    summary: string;
  }): Promise<boolean> {
    if (!isSupabaseMode) {
      const item: MemoryRuleItem = {
        id: nextLocalId("mem"),
        category: input.category,
        sentiment: input.sentiment,
        summary: input.summary,
        source:
          input.category === "outbound_voice"
            ? "Manual voice rule"
            : "Manual config",
        origin: "manual",
        evidenceCount: 1,
        active: true,
      };
      setConfig((prev) => ({
        ...prev,
        memoryRules: [item, ...prev.memoryRules],
      }));
      return true;
    }

    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch("/api/config/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = (await res.json().catch(() => ({}))) as {
        item?: MemoryRuleItem;
        configVersion?: number;
        error?: string;
      };
      if (!res.ok || !data.item) {
        setSaveStatus("error");
        setSaveError(data.error || `Could not add memory rule (HTTP ${res.status}).`);
        return false;
      }
      setConfig((prev) => ({
        ...prev,
        memoryRules: [data.item!, ...prev.memoryRules],
        configVersion: data.configVersion ?? prev.configVersion,
      }));
      markSaved();
      return true;
    } catch {
      setSaveStatus("error");
      setSaveError("Network error while adding memory rule.");
      return false;
    }
  }

  async function toggleMemoryRule(id: string, active: boolean) {
    const previous = config.memoryRules;
    setConfig((prev) => ({
      ...prev,
      memoryRules: prev.memoryRules.map((m) =>
        m.id === id ? { ...m, active } : m
      ),
    }));
    if (!isSupabaseMode) return;
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/config/memory/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        configVersion?: number;
      };
      if (!res.ok) {
        setConfig((prev) => ({ ...prev, memoryRules: previous }));
        setSaveStatus("error");
        setSaveError(data.error || `Could not update memory rule (HTTP ${res.status}).`);
        return;
      }
      if (typeof data.configVersion === "number") {
        setConfig((prev) => ({
          ...prev,
          configVersion: data.configVersion ?? prev.configVersion,
        }));
      }
      markSaved();
    } catch {
      setConfig((prev) => ({ ...prev, memoryRules: previous }));
      setSaveStatus("error");
      setSaveError("Network error while updating memory rule.");
    }
  }

  async function editMemoryRule(id: string, summary: string): Promise<boolean> {
    const previous = config.memoryRules;
    setConfig((prev) => ({
      ...prev,
      memoryRules: prev.memoryRules.map((m) =>
        m.id === id ? { ...m, summary } : m
      ),
    }));
    if (!isSupabaseMode) return true;
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/config/memory/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ summary }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        configVersion?: number;
      };
      if (!res.ok) {
        setConfig((prev) => ({ ...prev, memoryRules: previous }));
        setSaveStatus("error");
        setSaveError(data.error || `Could not edit memory rule (HTTP ${res.status}).`);
        return false;
      }
      if (typeof data.configVersion === "number") {
        setConfig((prev) => ({
          ...prev,
          configVersion: data.configVersion ?? prev.configVersion,
        }));
      }
      markSaved();
      return true;
    } catch {
      setConfig((prev) => ({ ...prev, memoryRules: previous }));
      setSaveStatus("error");
      setSaveError("Network error while editing memory rule.");
      return false;
    }
  }

  async function deleteMemoryRule(id: string) {
    const previous = config.memoryRules;
    setConfig((prev) => ({
      ...prev,
      memoryRules: prev.memoryRules.filter((m) => m.id !== id),
    }));
    if (!isSupabaseMode) return;
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/config/memory/${id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        configVersion?: number;
      };
      if (!res.ok) {
        setConfig((prev) => ({ ...prev, memoryRules: previous }));
        setSaveStatus("error");
        setSaveError(data.error || `Could not delete memory rule (HTTP ${res.status}).`);
        return;
      }
      if (typeof data.configVersion === "number") {
        setConfig((prev) => ({
          ...prev,
          configVersion: data.configVersion ?? prev.configVersion,
        }));
      }
      markSaved();
    } catch {
      setConfig((prev) => ({ ...prev, memoryRules: previous }));
      setSaveStatus("error");
      setSaveError("Network error while deleting memory rule.");
    }
  }

  async function promoteMemoryRuleToDealbreaker(id: string) {
    const rule = config.memoryRules.find((r) => r.id === id);
    if (!rule) return;

    if (!isSupabaseMode) {
      setConfig((prev) => ({
        ...prev,
        memoryRules: prev.memoryRules.map((m) =>
          m.id === id ? { ...m, active: false } : m
        ),
        dealbreakers: [
          {
            id: nextLocalId("db"),
            rule: rule.summary,
            severity: "hard",
            active: true,
          },
          ...prev.dealbreakers,
        ],
      }));
      return;
    }

    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/config/memory/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ promoteToDealbreaker: true }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        promotedDealbreaker?: DealbreakerItem;
        configVersion?: number;
        error?: string;
      };
      if (!res.ok || !data.promotedDealbreaker) {
        setSaveStatus("error");
        setSaveError(
          data.error || `Could not promote rule to dealbreaker (HTTP ${res.status}).`
        );
        return;
      }
      setConfig((prev) => ({
        ...prev,
        memoryRules: prev.memoryRules.map((m) =>
          m.id === id ? { ...m, active: false } : m
        ),
        dealbreakers: [data.promotedDealbreaker!, ...prev.dealbreakers],
        configVersion: data.configVersion ?? prev.configVersion,
      }));
      markSaved();
    } catch {
      setSaveStatus("error");
      setSaveError("Network error while promoting rule to dealbreaker.");
    }
  }

  function updateWeight(
    key:
      | "roleFit"
      | "compensationFit"
      | "benefitsAndHealthcare"
      | "remoteAndLocation"
      | "cultureAndRedFlags"
      | "connectionAndAffinity",
    value: number
  ) {
    const clamped = Math.max(0, Math.min(100, value));
    const nextWeights: ScoringWeights = {
      ...config.scoringWeights,
      [key]: clamped,
    };
    nextWeights.rubricAndRoleFit = nextWeights.roleFit;
    nextWeights.companyAndExecFit = nextWeights.cultureAndRedFlags;
    updateField("scoringWeights", nextWeights, { immediate: false });
  }

  const selectedResume =
    initialData.resumeVariants.find(
      (v) => v.id === config.defaultResumeVariantId
    ) ?? initialData.resumeVariants[0];

  return (
    <div className="flex flex-1 flex-col gap-6 pb-12">
      {/* Header + Utility Actions */}
      <div className="flex flex-col gap-4 pt-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            Search Config
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Your Dream Job ICP, EA hard gates, background affiliations,
            application profile, and learned agent memory. Discovery, outbound
            drafting, and Orion read directly from Supabase.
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
            onClick={() => void handleResetDefaults()}
            className="h-8 rounded-[0.15rem] font-mono text-[11px] text-muted-foreground hover:text-foreground"
          >
            <RotateCcwIcon className="mr-1.5 size-3" />
            Reset
          </Button>
        </div>
      </div>

      {/* Supabase Setup / Demo Persistence Notice */}
      {!isSupabaseMode ? (
        <div className="flex items-start gap-2.5 rounded-[0.15rem] border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-800 dark:text-amber-300">
          <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
          <div>
            <span className="font-medium">Connect Supabase to persist: </span>
            <span>
              {initialData.setupReason ||
                "Changes shown here are in-memory until Supabase credentials are added to .env.local."}
            </span>
          </div>
        </div>
      ) : null}

      {/* Prominent Top-of-Page My Dream Job Card */}
      <DreamJobCard
        prompt={config.dreamJobPrompt}
        rubric={config.dreamJobRubric}
        hasEmbedding={config.dreamJobHasEmbedding}
        configVersion={config.configVersion}
        onPromptChange={(nextPrompt) =>
          updateField("dreamJobPrompt", nextPrompt)
        }
        onRubricChange={(nextRubric: DreamJobRubric) =>
          updateField("dreamJobRubric", nextRubric, { immediate: true })
        }
        onDistillComplete={(result) => {
          setConfig((prev) => ({
            ...prev,
            dreamJobRubric: result.rubric,
            dreamJobHasEmbedding: result.hasEmbedding,
            configVersion: result.configVersion ?? prev.configVersion,
          }));
        }}
      />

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
                  ? `${readiness.completedChecks}/${readiness.totalChecks} core signals ready · ${config.targetTitles.length} target titles · ${formatUsd(config.compFloorUsd)} floor · ${config.matchScoreThreshold}% inbox threshold`
                  : `Next to configure: ${readiness.missingItems.join(", ")}`}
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

      {/* Hairline Underline Tabs + Live Persistence Status */}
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
            className="mb-2 inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-widest"
          >
            {saveStatus === "saving" ? (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Loader2Icon className="size-3 animate-spin" />
                Saving…
              </span>
            ) : saveStatus === "saved" ? (
              <span className="inline-flex items-center gap-1 text-primary">
                <CheckIcon className="size-3" />
                {isSupabaseMode ? `Saved · v${config.configVersion}` : "Updated"}
              </span>
            ) : saveStatus === "error" ? (
              <button
                type="button"
                onClick={() => void flushPatch()}
                className="inline-flex cursor-pointer items-center gap-1 text-destructive hover:underline"
                title={saveError ?? "Save error"}
              >
                <AlertCircleIcon className="size-3" />
                Error · Retry
              </button>
            ) : null}
          </div>
        </div>

        {/* Visible Inline Save Error Banner */}
        {saveError ? (
          <div
            role="alert"
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[0.15rem] border border-destructive/40 bg-destructive/10 px-3.5 py-2 text-[12.5px] text-destructive"
          >
            <div className="flex items-center gap-2">
              <AlertCircleIcon className="size-4 shrink-0" />
              <span>{saveError}</span>
            </div>
            <div className="flex items-center gap-2">
              {hasPendingRetry ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void flushPatch()}
                  className="h-7 rounded-[0.15rem] border-destructive/40 font-mono text-[10px] text-destructive hover:bg-destructive/10"
                >
                  Retry save
                </Button>
              ) : null}
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => {
                  setSaveError(null);
                  if (saveStatus === "error") setSaveStatus("idle");
                }}
                className="cursor-pointer p-1 text-destructive/80 hover:text-destructive"
              >
                <XIcon className="size-3.5" />
              </button>
            </div>
          </div>
        ) : null}

        {/* 1. TARGET ROLES & EA FILTERS TAB */}
        {activeSection === "roles" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <ConfigRow
              label="Target titles"
              hint="Role titles queried across ATS feeds, LinkedIn Jobs, and Exa."
              alignTop
            >
              <TagListEditor
                items={config.targetTitles}
                onAdd={(val) =>
                  updateField("targetTitles", [...config.targetTitles, val], {
                    immediate: true,
                  })
                }
                onRemove={(val) =>
                  updateField(
                    "targetTitles",
                    config.targetTitles.filter((t) => t !== val),
                    { immediate: true }
                  )
                }
                placeholder="e.g. Executive Assistant, Senior EA, Chief of Staff"
              />
            </ConfigRow>

            <ConfigRow
              label="EA hard gates"
              hint="Non-negotiable filters for direct-hire W-2 roles with healthcare benefits."
              alignTop
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4 rounded-[0.15rem] border border-border/70 px-3 py-2.5">
                  <div>
                    <div className="font-medium text-foreground">
                      Requires Healthcare Benefits
                    </div>
                    <div className="text-[12px] text-muted-foreground">
                      Flag or filter listings without confirmed medical, dental,
                      and vision coverage.
                    </div>
                  </div>
                  <Switch
                    checked={config.requiresHealthcare}
                    onCheckedChange={(checked) =>
                      updateField("requiresHealthcare", checked, {
                        immediate: true,
                      })
                    }
                    aria-label="Requires healthcare benefits"
                  />
                </div>

                <div className="flex items-center justify-between gap-4 rounded-[0.15rem] border border-border/70 px-3 py-2.5">
                  <div>
                    <div className="font-medium text-foreground">
                      Exclude VA &amp; Staffing Agencies
                    </div>
                    <div className="text-[12px] text-muted-foreground">
                      Prioritize direct-hire employers; filter out Belay, Boldly,
                      Athena, and staffing mills.
                    </div>
                  </div>
                  <Switch
                    checked={config.excludeAgencies}
                    onCheckedChange={(checked) =>
                      updateField("excludeAgencies", checked, {
                        immediate: true,
                      })
                    }
                    aria-label="Exclude VA and staffing agencies"
                  />
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Employment types
                  </div>
                  <MultiSelectChips<EmploymentTypeOption>
                    ariaLabel="Employment types"
                    options={EMPLOYMENT_TYPE_OPTIONS.map((o) => o.value)}
                    values={config.employmentTypes}
                    formatLabel={(val) =>
                      EMPLOYMENT_TYPE_OPTIONS.find((o) => o.value === val)
                        ?.label ?? val
                    }
                    onToggle={(opt) => {
                      const next = toggleArrayValue(config.employmentTypes, opt);
                      if (next.length > 0) {
                        updateField("employmentTypes", next, {
                          immediate: true,
                        });
                      }
                    }}
                  />
                </div>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Role scope"
              hint="Executive support scope and partnership level."
              alignTop
            >
              <MultiSelectChips
                ariaLabel="Role scope"
                options={ROLE_LEVEL_OPTIONS}
                values={config.roleLevels}
                onToggle={(opt) => {
                  const next = toggleArrayValue(config.roleLevels, opt);
                  updateField("roleLevels", next, { immediate: true });
                }}
              />
            </ConfigRow>

            <ConfigRow
              label="Work modes"
              hint="Accepted remote/hybrid arrangements for discovery filtering."
            >
              <MultiSelectChips
                ariaLabel="Work modes"
                options={WORK_MODE_OPTIONS}
                values={config.workModes}
                onToggle={(opt) => {
                  const next = toggleArrayValue(config.workModes, opt);
                  if (next.length > 0) {
                    updateField("workModes", next, { immediate: true });
                  }
                }}
              />
            </ConfigRow>

            <ConfigRow
              label="Preferred locations"
              hint="Remote scopes or metro regions prioritized during discovery."
              alignTop
            >
              <TagListEditor
                items={config.preferredLocations}
                onAdd={(val) =>
                  updateField(
                    "preferredLocations",
                    [...config.preferredLocations, val],
                    { immediate: true }
                  )
                }
                onRemove={(val) =>
                  updateField(
                    "preferredLocations",
                    config.preferredLocations.filter((l) => l !== val),
                    { immediate: true }
                  )
                }
                placeholder="e.g. US Remote, Dallas, TX"
              />
            </ConfigRow>

            <ConfigRow
              label="Timezone window"
              hint="Acceptable collaboration hours with executives."
            >
              <Input
                value={config.timezoneWindow}
                onChange={(e) => updateField("timezoneWindow", e.target.value)}
                aria-label="Timezone window"
                placeholder="e.g. US Central / US Eastern / US Pacific"
                className="max-w-md rounded-[0.15rem] border-border/70 text-[13px]"
              />
            </ConfigRow>

            <ConfigRow
              label="Work authorization"
              hint="Used to filter sponsorship requirements automatically."
            >
              <Input
                value={config.workAuthorization}
                onChange={(e) =>
                  updateField("workAuthorization", e.target.value)
                }
                aria-label="Work authorization"
                className="max-w-md rounded-[0.15rem] border-border/70 text-[13px]"
              />
            </ConfigRow>

            <ConfigRow
              label="Compensation (Full USD)"
              hint="Minimum annual base floor and ideal target salary ($50,000–$250,000)."
              alignTop
            >
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 rounded-[0.15rem] border border-border/70 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                        Floor (Annual USD)
                      </span>
                      <span className="font-mono text-[11px] text-primary">
                        {formatHourlyEquivalent(config.compFloorUsd)}
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <span className="pointer-events-none absolute left-2.5 font-mono text-xs text-muted-foreground">
                        $
                      </span>
                      <Input
                        type="number"
                        min={50000}
                        max={250000}
                        step={5000}
                        value={config.compFloorUsd}
                        onChange={(e) => {
                          const val = Number.parseInt(e.target.value, 10) || 0;
                          updateField("compFloorUsd", val);
                        }}
                        aria-label="Compensation floor in USD"
                        className="h-8 rounded-[0.15rem] border-border/70 pl-6 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <input
                      type="range"
                      min={50000}
                      max={250000}
                      step={5000}
                      value={Math.min(
                        250000,
                        Math.max(50000, config.compFloorUsd)
                      )}
                      onChange={(e) =>
                        updateField(
                          "compFloorUsd",
                          Number.parseInt(e.target.value, 10)
                        )
                      }
                      aria-label="Compensation floor slider"
                      className="h-1.5 w-full cursor-pointer accent-primary"
                    />
                  </div>

                  <div className="space-y-1.5 rounded-[0.15rem] border border-border/70 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                        Target (Annual USD)
                      </span>
                      <span className="font-mono text-[11px] text-primary">
                        {formatHourlyEquivalent(config.compTargetUsd)}
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <span className="pointer-events-none absolute left-2.5 font-mono text-xs text-muted-foreground">
                        $
                      </span>
                      <Input
                        type="number"
                        min={50000}
                        max={250000}
                        step={5000}
                        value={config.compTargetUsd}
                        onChange={(e) => {
                          const val = Number.parseInt(e.target.value, 10) || 0;
                          updateField("compTargetUsd", val);
                        }}
                        aria-label="Compensation target in USD"
                        className="h-8 rounded-[0.15rem] border-border/70 pl-6 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <input
                      type="range"
                      min={50000}
                      max={250000}
                      step={5000}
                      value={Math.min(
                        250000,
                        Math.max(50000, config.compTargetUsd)
                      )}
                      onChange={(e) =>
                        updateField(
                          "compTargetUsd",
                          Number.parseInt(e.target.value, 10)
                        )
                      }
                      aria-label="Compensation target slider"
                      className="h-1.5 w-full cursor-pointer accent-primary"
                    />
                  </div>
                </div>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Hourly postings (e.g., $48/hr ≈ $99,840/yr) are automatically
                  normalized at 2,080 hrs/yr against your{" "}
                  {formatUsd(config.compFloorUsd)} floor.
                </p>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Company stage & size"
              hint="Preferred organization maturity (optional — open across industries)."
              alignTop
            >
              <div className="space-y-3">
                <MultiSelectChips
                  ariaLabel="Company stages"
                  options={COMPANY_STAGE_OPTIONS}
                  values={config.companyStages}
                  onToggle={(opt) => {
                    const next = toggleArrayValue(config.companyStages, opt);
                    updateField("companyStages", next, { immediate: true });
                  }}
                />
                <Input
                  value={config.teamSizePreference}
                  onChange={(e) =>
                    updateField("teamSizePreference", e.target.value)
                  }
                  placeholder="e.g. 20–500 employees · founder-led or mission-driven"
                  className="max-w-md rounded-[0.15rem] border-border/70 text-[13px]"
                />
              </div>
            </ConfigRow>

            <ConfigRow
              label="Target industries"
              hint="Optional sectors you enjoy — leave empty to discover across all industries."
              alignTop
            >
              <TagListEditor
                items={config.targetIndustries}
                onAdd={(val) =>
                  updateField(
                    "targetIndustries",
                    [...config.targetIndustries, val],
                    { immediate: true }
                  )
                }
                onRemove={(val) =>
                  updateField(
                    "targetIndustries",
                    config.targetIndustries.filter((i) => i !== val),
                    { immediate: true }
                  )
                }
                placeholder="e.g. Healthcare, Fintech, Venture Capital, Consumer"
              />
            </ConfigRow>

            {/* Optional Collapsible Dream Companies Watchlist */}
            <div className="py-4">
              <button
                type="button"
                onClick={() => setDreamCompaniesOpen((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between text-left"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                      Dream companies watchlist (Optional)
                    </span>
                    <span className="rounded-[0.15rem] border border-border/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {config.dreamCompanies.length}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-muted-foreground/85">
                    Leave empty to search across all industries, or add specific
                    employers to prioritize.
                  </p>
                </div>
                {dreamCompaniesOpen ? (
                  <ChevronDownIcon className="size-4 text-muted-foreground" />
                ) : (
                  <ChevronRightIcon className="size-4 text-muted-foreground" />
                )}
              </button>

              {dreamCompaniesOpen ? (
                <div className="mt-3 sm:pl-[272px]">
                  <TagListEditor
                    items={config.dreamCompanies}
                    tone="positive"
                    onAdd={(val) =>
                      updateField(
                        "dreamCompanies",
                        [...config.dreamCompanies, val],
                        { immediate: true }
                      )
                    }
                    onRemove={(val) =>
                      updateField(
                        "dreamCompanies",
                        config.dreamCompanies.filter((c) => c !== val),
                        { immediate: true }
                      )
                    }
                    placeholder="Optional: add a specific employer to watch"
                  />
                </div>
              ) : null}
            </div>

            <ConfigRow
              label="Exclusions"
              hint="Companies, agencies, or sectors automatically filtered out."
              alignTop
            >
              <TagListEditor
                items={config.excludedCompanies}
                tone="negative"
                onAdd={(val) =>
                  updateField(
                    "excludedCompanies",
                    [...config.excludedCompanies, val],
                    { immediate: true }
                  )
                }
                onRemove={(val) =>
                  updateField(
                    "excludedCompanies",
                    config.excludedCompanies.filter((c) => c !== val),
                    { immediate: true }
                  )
                }
                placeholder="e.g. Belay, Boldly, VA staffing mills"
              />
            </ConfigRow>
          </div>
        )}

        {/* 2. CANDIDATE CONTEXT, AFFILIATIONS & APPLICATION PROFILE TAB */}
        {activeSection === "context" && (
          <div className="max-w-3xl space-y-6 pt-3 text-[13px]">
            {/* Background & Affiliations Card */}
            <AffiliationsEditor
              affiliations={affiliations}
              onChange={handleAffiliationsChange}
            />

            {/* Application Profile Card */}
            <ApplicationProfileEditor
              profile={applicationProfile}
              onChange={handleApplicationProfileChange}
            />

            {/* Context Bank & Skills */}
            <div className="divide-y divide-border/50 border-t border-border/50">
              <ConfigRow
                label="Core skills & tools"
                hint="Primary executive support competencies and tools to highlight first."
                alignTop
              >
                <TagListEditor
                  items={config.primarySkills}
                  tone="positive"
                  onAdd={(val) =>
                    updateField("primarySkills", [...config.primarySkills, val], {
                      immediate: true,
                    })
                  }
                  onRemove={(val) =>
                    updateField(
                      "primarySkills",
                      config.primarySkills.filter((s) => s !== val),
                      { immediate: true }
                    )
                  }
                  placeholder="e.g. Executive Calendaring, Board Prep, Google Workspace"
                />
              </ConfigRow>

              <ConfigRow
                label="Secondary skills"
                hint="Supporting operational domains and platforms."
                alignTop
              >
                <TagListEditor
                  items={config.secondarySkills}
                  onAdd={(val) =>
                    updateField(
                      "secondarySkills",
                      [...config.secondarySkills, val],
                      { immediate: true }
                    )
                  }
                  onRemove={(val) =>
                    updateField(
                      "secondarySkills",
                      config.secondarySkills.filter((s) => s !== val),
                      { immediate: true }
                    )
                  }
                  placeholder="e.g. Expense Ops, Event Logistics, Notion"
                />
              </ConfigRow>

              <ConfigRow
                label="Experience highlights"
                hint="Quantified wins saved to your unified Context Bank for tailored resumes and outreach."
                alignTop
              >
                <div className="space-y-3">
                  {config.experienceHighlights.length === 0 ? (
                    <div className="rounded-[0.15rem] border border-border/60 bg-muted/20 px-3 py-3 text-[12.5px] text-muted-foreground">
                      No highlights added yet. Add 2–3 concrete wins (e.g.,
                      managed 3 C-suite calendars, coordinated quarterly board
                      offsites).
                    </div>
                  ) : (
                    config.experienceHighlights.map((item) => (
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
                            onClick={() => void deleteHighlight(item.id)}
                            className="cursor-pointer p-1 text-muted-foreground transition-colors hover:text-destructive"
                          >
                            <Trash2Icon className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}

                  <div className="space-y-2 rounded-[0.15rem] border border-dashed border-border/70 p-3">
                    <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                      Add highlight
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Input
                        value={newHighlightTitle}
                        onChange={(e) => setNewHighlightTitle(e.target.value)}
                        placeholder="Headline (e.g. Board offsite & travel ops)"
                        className="h-8 rounded-[0.15rem] border-border/70 text-[13px]"
                      />
                      <Input
                        value={newHighlightMetric}
                        onChange={(e) => setNewHighlightMetric(e.target.value)}
                        placeholder="Metric (e.g. Supported 3 C-suite execs)"
                        className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
                      />
                    </div>
                    <Textarea
                      value={newHighlightDetail}
                      onChange={(e) => setNewHighlightDetail(e.target.value)}
                      rows={2}
                      placeholder="Brief context on what you owned and delivered..."
                      className="rounded-[0.15rem] border-border/70 text-[13px]"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void addHighlight()}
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
                hint="What you want out of your next executive partnership over the next 18–24 months."
                alignTop
              >
                <Textarea
                  value={config.careerGoals}
                  onChange={(e) => updateField("careerGoals", e.target.value)}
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
                    {config.dealbreakers.length === 0 ? (
                      <div className="px-3 py-3 text-[12.5px] text-muted-foreground">
                        No custom dealbreakers yet.
                      </div>
                    ) : (
                      config.dealbreakers.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 px-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Switch
                              checked={item.active}
                              onCheckedChange={(checked) =>
                                void patchDealbreaker(item.id, {
                                  active: checked,
                                })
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
                                void patchDealbreaker(item.id, {
                                  severity:
                                    item.severity === "hard" ? "soft" : "hard",
                                })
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
                              onClick={() => void deleteDealbreaker(item.id)}
                              className="cursor-pointer text-muted-foreground hover:text-destructive"
                            >
                              <Trash2Icon className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={newDealbreakerRule}
                      onChange={(e) => setNewDealbreakerRule(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void addDealbreaker();
                        }
                      }}
                      placeholder="Add a constraint (e.g. No mandatory in-office days)"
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
                      onClick={() => void addDealbreaker()}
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
                hint="Shared when drafting recruiter replies and interview scheduling."
              >
                <Input
                  value={config.availabilityNote}
                  onChange={(e) =>
                    updateField("availabilityNote", e.target.value)
                  }
                  className="max-w-lg rounded-[0.15rem] border-border/70 text-[13px]"
                />
              </ConfigRow>

              <ConfigRow
                label="Positioning & notes"
                hint="Extra narrative context, executive strengths, or framing angles."
                alignTop
              >
                <Textarea
                  value={config.recruiterNotes}
                  onChange={(e) =>
                    updateField("recruiterNotes", e.target.value)
                  }
                  rows={3}
                  className="rounded-[0.15rem] border-border/70 text-[13px] leading-relaxed"
                />
              </ConfigRow>
            </div>
          </div>
        )}

        {/* 3. WRITING, RESUME & OUTBOUND VOICE TAB */}
        {activeSection === "voice" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <ConfigRow
              label="Default resume variant"
              hint="Base resume pre-selected when scoring roles and generating browser prompts."
            >
              <div className="flex flex-wrap items-center gap-3">
                {initialData.resumeVariants.length > 0 ? (
                  <Select
                    value={selectedResume?.id ?? ""}
                    onValueChange={(val) => {
                      if (val) {
                        setConfig((prev) => ({
                          ...prev,
                          defaultResumeVariantId: val,
                        }));
                        queuePatch({ defaultResumeVariantId: val }, true);
                      }
                    }}
                  >
                    <SelectTrigger className="h-8 w-64 rounded-[0.15rem] border-border/70 text-[13px]">
                      <SelectValue>
                        {selectedResume
                          ? `${selectedResume.name} (${selectedResume.version})`
                          : "Select resume"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {initialData.resumeVariants.map((variant) => (
                        <SelectItem key={variant.id} value={variant.id}>
                          {variant.name} ({variant.version})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    No uploaded resumes yet
                  </span>
                )}
                <Link
                  href={bagchaseHref.resumes()}
                  className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-primary hover:underline"
                >
                  Manage in Resumes
                  <ArrowUpRightIcon className="size-3" />
                </Link>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Resume export format"
              hint="Preferred output format when generating tailored resume files."
            >
              <SegmentedChoice
                ariaLabel="Resume export format"
                options={RESUME_EXPORT_FORMATS}
                value={config.resumeExportFormat}
                onChange={(next) =>
                  updateField("resumeExportFormat", next, { immediate: true })
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Tailoring depth"
              hint="How closely Orion rewrites bullets when tailoring to a specific JD."
            >
              <SegmentedChoice
                ariaLabel="Tailoring depth"
                options={TAILORING_LEVELS}
                value={config.tailoringAggressiveness}
                onChange={(next) =>
                  updateField("tailoringAggressiveness", next, {
                    immediate: true,
                  })
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Prose tone"
              hint="Default voice applied to outbound emails, cover letters, and warm intros."
            >
              <SegmentedChoice
                ariaLabel="Prose tone"
                options={PROSE_TONES}
                value={config.proseTone}
                onChange={(next) =>
                  updateField("proseTone", next, { immediate: true })
                }
              />
            </ConfigRow>

            <ConfigRow
              label="Style mirroring"
              hint="How strictly drafts mirror your sent emails and voice rules."
            >
              <div className="flex max-w-md items-center gap-3">
                <input
                  type="range"
                  min={20}
                  max={100}
                  step={5}
                  value={config.mirroringIntensity}
                  onChange={(e) =>
                    updateField(
                      "mirroringIntensity",
                      Number.parseInt(e.target.value, 10)
                    )
                  }
                  aria-label="Style mirroring intensity"
                  className="h-1.5 flex-1 cursor-pointer accent-primary"
                />
                <span className="w-24 text-right font-mono text-xs font-medium text-foreground">
                  {config.mirroringIntensity <= 45
                    ? "Subtle"
                    : config.mirroringIntensity >= 85
                      ? "Strict"
                      : "Balanced"}{" "}
                  ({config.mirroringIntensity}%)
                </span>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Phrases to avoid"
              hint="Clichés and openers banned from generated outbound drafts."
              alignTop
            >
              <TagListEditor
                items={config.avoidPhrases}
                tone="negative"
                onAdd={(val) =>
                  updateField("avoidPhrases", [...config.avoidPhrases, val], {
                    immediate: true,
                  })
                }
                onRemove={(val) =>
                  updateField(
                    "avoidPhrases",
                    config.avoidPhrases.filter((pItem) => pItem !== val),
                    { immediate: true }
                  )
                }
                placeholder="e.g. Hope this email finds you well, synergy"
              />
            </ConfigRow>

            <ConfigRow
              label="Elevator pitch / bio"
              hint="Reusable 2–3 sentence intro used for warm intros and outbound openers."
              alignTop
            >
              <div className="space-y-2">
                <Textarea
                  value={config.elevatorPitch}
                  onChange={(e) => updateField("elevatorPitch", e.target.value)}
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

            {/* Outbound Voice Memory Rules (agent_memory_rules where category = 'outbound_voice') */}
            <ConfigRow
              label="Outbound voice rules"
              hint="Rules automatically learned from your draft edits (plus manual do/don't style preferences)."
              alignTop
            >
              <div className="space-y-3">
                <div className="inline-flex items-center gap-1.5 rounded-[0.15rem] border border-border/70 bg-muted/30 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  <MailCheckIcon className="size-3 text-primary" />
                  <span>
                    {initialData.sentEmailVoiceCount} sent email
                    {initialData.sentEmailVoiceCount === 1 ? "" : "s"} indexed
                    for few-shot voice mirroring
                  </span>
                </div>

                <MemoryRulesPanel
                  category="outbound_voice"
                  rules={outboundVoiceRules}
                  placeholder="Add voice rule (e.g. Keep cold emails under 85 words, sign off with 'Best,')"
                  emptyText="No outbound voice rules yet. As you edit AI drafts before sending, BagChase automatically distills your personal style rules here—or add one manually below."
                  onAdd={addMemoryRule}
                  onToggle={toggleMemoryRule}
                  onEdit={editMemoryRule}
                  onDelete={deleteMemoryRule}
                />
              </div>
            </ConfigRow>
          </div>
        )}

        {/* 4. AUTOPILOT, SOURCES & JOB-MATCHING MEMORY TAB */}
        {activeSection === "autopilot" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <ConfigRow
              label="Discovery cadence"
              hint="How often the background worker scans ATS, LinkedIn Jobs, and Exa."
            >
              <SegmentedChoice
                ariaLabel="Discovery cadence"
                options={DISCOVERY_CADENCES}
                value={config.discoveryCadence}
                onChange={(next) =>
                  updateField("discoveryCadence", next, { immediate: true })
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
                    updateField(
                      "matchScoreThreshold",
                      Number.parseInt(e.target.value, 10)
                    )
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
              label="3-Channel job sources"
              hint="ATS JSON feeds, Exa ATS index, LinkedIn Jobs (JSearch), and semantic discovery."
              alignTop
            >
              <div className="space-y-3">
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
                        onCheckedChange={(checked) => {
                          const next = config.jobSources.map((s) =>
                            s.id === src.id ? { ...s, enabled: checked } : s
                          );
                          updateField("jobSources", next, { immediate: true });
                        }}
                        aria-label={`Enable ${src.name}`}
                      />
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-4 rounded-[0.15rem] border border-border/70 px-3 py-2.5">
                  <div>
                    <div className="font-medium text-foreground">
                      Trigger-Based Account Discovery
                    </div>
                    <div className="text-[12px] text-muted-foreground">
                      Surface newly funded Series A–C companies &amp; newly hired
                      C-suite execs before a public EA listing opens.
                    </div>
                  </div>
                  <Switch
                    checked={config.enableTriggerSourcing}
                    onCheckedChange={(checked) =>
                      updateField("enableTriggerSourcing", checked, {
                        immediate: true,
                      })
                    }
                    aria-label="Enable trigger-based account discovery"
                  />
                </div>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Daily outbound send cap"
              hint="Personal Gmail deliverability guardrail across cold outreach and sequence bumps."
            >
              <div className="flex items-center gap-3">
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={config.dailySendLimit}
                  onChange={(e) =>
                    updateField(
                      "dailySendLimit",
                      Math.max(
                        1,
                        Math.min(50, Number.parseInt(e.target.value, 10) || 20)
                      )
                    )
                  }
                  aria-label="Daily outbound send limit"
                  className="h-8 w-20 rounded-[0.15rem] border-border/70 font-mono text-xs tabular-nums"
                />
                <span className="font-mono text-[11px] text-muted-foreground">
                  emails / day (recommended: 20)
                </span>
              </div>
            </ConfigRow>

            <ConfigRow
              label="Custom career pages"
              hint="Specific employer career URLs monitored directly during discovery."
              alignTop
            >
              <TagListEditor
                items={config.customCareerUrls}
                onAdd={(val) =>
                  updateField(
                    "customCareerUrls",
                    [...config.customCareerUrls, val],
                    { immediate: true }
                  )
                }
                onRemove={(val) =>
                  updateField(
                    "customCareerUrls",
                    config.customCareerUrls.filter((u) => u !== val),
                    { immediate: true }
                  )
                }
                placeholder="https://company.com/careers"
              />
            </ConfigRow>

            <ConfigRow
              label="Scoring weights"
              hint="Relative weights used to compute dual-axis Job Fit & Conversion scores."
              alignTop
            >
              <div className="space-y-3 rounded-[0.15rem] border border-border/70 p-3.5">
                {(
                  [
                    ["roleFit", "Dream Job & role fit"],
                    ["compensationFit", "Compensation fit"],
                    ["benefitsAndHealthcare", "Benefits & healthcare"],
                    ["remoteAndLocation", "True remote & timezone"],
                    ["cultureAndRedFlags", "Culture & red-flag safety"],
                    ["connectionAndAffinity", "Connections & affinities"],
                  ] as const
                ).map(([key, label]) => (
                  <div
                    key={key}
                    className="grid grid-cols-[180px_1fr_44px] items-center gap-3"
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
                    {weightTotal}%{" "}
                    {weightTotal === 100 ? "· Balanced" : "· Aim for 100%"}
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
                      updateField(
                        "followUpApplicationDays",
                        Math.max(
                          1,
                          Math.min(30, Number.parseInt(e.target.value, 10) || 1)
                        )
                      )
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
                      updateField(
                        "followUpRecruiterDays",
                        Math.max(
                          1,
                          Math.min(30, Number.parseInt(e.target.value, 10) || 1)
                        )
                      )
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
                      updateField(
                        "followUpInterviewDays",
                        Math.max(
                          1,
                          Math.min(30, Number.parseInt(e.target.value, 10) || 1)
                        )
                      )
                    }
                    className="h-8 w-16 rounded-[0.15rem] border-border/70 font-mono text-xs"
                  />
                  <span className="text-xs text-muted-foreground">d</span>
                </label>
              </div>
            </ConfigRow>

            {/* Job Matching Memory Rules (agent_memory_rules where category = 'job_matching') */}
            <ConfigRow
              label="Job matching memory"
              hint="Preferences learned from your job ratings, feedback notes, and manual calibration."
              alignTop
            >
              <MemoryRulesPanel
                category="job_matching"
                rules={jobMatchingRules}
                placeholder="Add rule (e.g. Boost healthcare & mission-driven founder-led teams)"
                emptyText="No job-matching memory rules yet. Rate discovered roles in /jobs or add a rule manually below."
                onAdd={addMemoryRule}
                onToggle={toggleMemoryRule}
                onEdit={editMemoryRule}
                onDelete={deleteMemoryRule}
                onPromoteToDealbreaker={promoteMemoryRuleToDealbreaker}
              />
            </ConfigRow>
          </div>
        )}
      </div>
    </div>
  );
}
