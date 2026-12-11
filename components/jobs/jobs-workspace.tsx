"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Slider } from "@base-ui/react/slider";
import {
  Check,
  ChevronDown,
  Edit03,
  Inbox01,
  Plus,
  RefreshCcw01,
  RefreshCw01,
  SearchMd,
  Trash01,
  XClose,
} from "@untitledui/icons";
import {
  ArrowUpRight,
  Copy,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  CompPill,
  ConnectionTierPill,
  DualScoreBadge,
  EmployerKindPill,
  EmploymentHealthcarePill,
  RemoteVerificationPill,
} from "@/components/jobs/ea-verification-badges";
import {
  JobSwipeUpDrawer,
  type FeedbackSubmitPayload,
  type FeedbackSubmitResult,
} from "@/components/jobs/job-swipe-up-drawer";
import { formatRelativeTime, formatUsdK } from "@/lib/jobs/comp";
import type {
  AgentFeedbackEntry,
  ConnectionTier,
  DiscoveredJob,
  DiscoveryRunSummary,
  FeedbackSentiment,
  JobInboxStatus,
  JobSortMode,
  JobsWorkspaceHydration,
  RemoteVerification,
} from "@/lib/jobs/types";

const COMP_MIN_USD = 50_000;
const COMP_STEP_USD = 5_000;
const THRESHOLD_OPTIONS = [60, 70, 75, 80, 85, 90] as const;

const REMOTE_VERIFICATION_OPTIONS: Array<{
  value: RemoteVerification;
  label: string;
}> = [
  { value: "true_remote", label: "True Remote" },
  { value: "state_restricted", label: "State-Restricted" },
  { value: "hybrid_disguised", label: "Hybrid / Trap" },
  { value: "onsite", label: "On-site" },
];

const CONNECTION_TIER_OPTIONS: Array<{
  value: ConnectionTier;
  label: string;
}> = [
  { value: "direct_1st", label: "Direct 1st" },
  { value: "inferred_2nd_bridge", label: "2nd-Degree Bridge" },
  { value: "shared_affinity", label: "Shared Affinity" },
  { value: "cold", label: "Cold" },
];

const SORT_OPTIONS: Array<{ value: JobSortMode; label: string }> = [
  { value: "priority", label: "Priority (Fit × Conv)" },
  { value: "fit", label: "Highest Fit" },
  { value: "conversion", label: "Highest Conversion" },
  { value: "newest", label: "Newest" },
  { value: "comp", label: "Highest Comp" },
];

interface PipelineToastState {
  id: number;
  message: string;
  href?: string;
  linkLabel?: string;
}

interface UrlPreviewData {
  title: string;
  company: string;
  source: string;
  location: string;
  remoteVerification: string;
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
}

function triggerClass(active: boolean) {
  return cn(
    "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border px-2.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
    active
      ? "border-primary/40 bg-primary/10 text-foreground"
      : "border-border/70 bg-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground"
  );
}

interface JobsWorkspaceProps {
  initialData: JobsWorkspaceHydration;
  initialJobParam?: string | null;
  initialStatusParam?: string | null;
}

export function JobsWorkspace({
  initialData,
  initialJobParam = null,
  initialStatusParam = null,
}: JobsWorkspaceProps) {
  const reducedMotion = useReducedMotion() ?? false;
  const searchParams = useSearchParams();
  const paramJobId = searchParams.get("job") ?? initialJobParam;

  const compMaxUsd =
    initialData.searchConfig.compTargetUsd > 220_000 ? 350_000 : 250_000;

  const [jobs, setJobs] = useState<DiscoveredJob[]>(initialData.jobs);
  const [memory, setMemory] = useState<AgentFeedbackEntry[]>(
    initialData.memoryRules
  );
  const [feedbackJobIds, setFeedbackJobIds] = useState<Set<string>>(
    () => new Set(initialData.feedbackJobIds)
  );
  const [latestRun, setLatestRun] = useState<DiscoveryRunSummary | null>(
    initialData.latestRun
  );

  const [statusTab, setStatusTab] = useState<JobInboxStatus>(() => {
    if (
      initialStatusParam === "pipeline" ||
      initialStatusParam === "dismissed"
    ) {
      return initialStatusParam;
    }
    if (paramJobId) {
      const target = initialData.jobs.find((j) => j.id === paramJobId);
      if (target) return target.status;
    }
    return "inbox";
  });
  const [selectedJobId, setSelectedJobIdState] = useState<string | null>(
    paramJobId
  );

  // Filters
  const [search, setSearch] = useState("");
  const [remoteFilters, setRemoteFilters] = useState<RemoteVerification[]>([]);
  const [connectionFilters, setConnectionFilters] = useState<ConnectionTier[]>(
    []
  );
  const [directHireOnly, setDirectHireOnly] = useState<boolean>(
    initialData.searchConfig.excludeAgencies
  );
  const [w2Only, setW2Only] = useState<boolean>(false);
  const [healthcareOnly, setHealthcareOnly] = useState<boolean>(false);
  const [compRangeUsd, setCompRangeUsd] = useState<[number, number] | null>(
    null
  );
  const [scoreThreshold, setScoreThreshold] = useState<number>(
    initialData.searchConfig.matchScoreThreshold || 75
  );
  const [sortMode, setSortMode] = useState<JobSortMode>("priority");

  // Scan state
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Memory inline edit state
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryText, setEditingMemoryText] = useState("");
  const [editingMemorySentiment, setEditingMemorySentiment] =
    useState<FeedbackSentiment>("positive");

  // Add URL / Paste JD modal state (derived/keyed from `?action=paste-job` without set-state-in-effect)
  const isPasteJobAction = searchParams.get("action") === "paste-job";
  const pasteActionKey = isPasteJobAction ? "paste-job" : "";
  const [addUrlOpenState, setAddUrlOpenState] = useState<{
    actionKey: string;
    open: boolean;
  }>(() => ({ actionKey: pasteActionKey, open: isPasteJobAction }));
  const addUrlOpen =
    addUrlOpenState.actionKey === pasteActionKey
      ? addUrlOpenState.open
      : isPasteJobAction;
  const setAddUrlOpen = useCallback(
    (next: boolean) => {
      setAddUrlOpenState({ actionKey: pasteActionKey, open: next });
    },
    [pasteActionKey]
  );

  const [importModeState, setImportModeState] = useState<{
    actionKey: string;
    mode: "url" | "paste";
  }>(() => ({
    actionKey: pasteActionKey,
    mode: isPasteJobAction ? "paste" : "url",
  }));
  const importMode: "url" | "paste" =
    importModeState.actionKey === pasteActionKey
      ? importModeState.mode
      : isPasteJobAction
        ? "paste"
        : "url";
  const setImportMode = useCallback(
    (next: "url" | "paste") => {
      setImportModeState({ actionKey: pasteActionKey, mode: next });
    },
    [pasteActionKey]
  );
  const [newJobUrl, setNewJobUrl] = useState("");
  const [newJobRawJd, setNewJobRawJd] = useState("");
  const [newJobCompany, setNewJobCompany] = useState("");
  const [newJobTitle, setNewJobTitle] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [urlPreview, setUrlPreview] = useState<UrlPreviewData | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Toast
  const [toast, setToast] = useState<PipelineToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(1);

  const showToast = useCallback(
    (message: string, link?: { href: string; label: string }) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({
        id: toastSeqRef.current++,
        message,
        href: link?.href,
        linkLabel: link?.label,
      });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 5500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Sync URL ?job= parameter without triggering full RSC reload
  const setSelectedJobId = useCallback((jobId: string | null) => {
    setSelectedJobIdState(jobId);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (jobId) {
        url.searchParams.set("job", jobId);
      } else {
        url.searchParams.delete("job");
      }
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }, []);

  // Hydrate deep-linked `?job=<uuid>` if not in the initial top slice
  useEffect(() => {
    if (!paramJobId) return;
    if (jobs.some((j) => j.id === paramJobId)) return;
    if (initialData.persistenceMode !== "supabase") return;

    let cancelled = false;
    void fetch(`/api/jobs/${encodeURIComponent(paramJobId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { job?: DiscoveredJob } | null) => {
        if (cancelled || !data?.job) return;
        const fetchedJob = data.job;
        setJobs((prev) =>
          prev.some((j) => j.id === fetchedJob.id)
            ? prev
            : [fetchedJob, ...prev]
        );
        setStatusTab(fetchedJob.status);
        setSelectedJobIdState(fetchedJob.id);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [paramJobId, initialData.persistenceMode, jobs]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? null,
    [jobs, selectedJobId]
  );

  const sliderMinUsd = compRangeUsd ? compRangeUsd[0] : COMP_MIN_USD;
  const sliderMaxUsd = compRangeUsd ? compRangeUsd[1] : compMaxUsd;

  const eaGatesActiveCount =
    (directHireOnly ? 1 : 0) + (w2Only ? 1 : 0) + (healthcareOnly ? 1 : 0);

  const activeFilterCount =
    remoteFilters.length +
    connectionFilters.length +
    (compRangeUsd !== null ? 1 : 0) +
    (w2Only ? 1 : 0) +
    (healthcareOnly ? 1 : 0) +
    (!directHireOnly && initialData.searchConfig.excludeAgencies ? 1 : 0) +
    (scoreThreshold !== (initialData.searchConfig.matchScoreThreshold || 75)
      ? 1
      : 0);

  const counts = useMemo(() => {
    let inbox = 0;
    let pipeline = 0;
    let dismissed = 0;
    for (const job of jobs) {
      if (job.status === "inbox" && job.fitScore >= scoreThreshold) {
        inbox += 1;
      } else if (job.status === "pipeline") {
        pipeline += 1;
      } else if (job.status === "dismissed") {
        dismissed += 1;
      }
    }
    return { inbox, pipeline, dismissed };
  }, [jobs, scoreThreshold]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (job.status !== statusTab) return false;
      if (statusTab === "inbox" && job.fitScore < scoreThreshold) {
        return false;
      }
      if (
        remoteFilters.length > 0 &&
        !remoteFilters.includes(job.remoteVerification)
      ) {
        return false;
      }
      if (
        connectionFilters.length > 0 &&
        !connectionFilters.includes(job.bestConnectionTier)
      ) {
        return false;
      }
      if (directHireOnly && job.employerKind !== "direct_hire") {
        return false;
      }
      if (
        w2Only &&
        job.employmentType !== "w2_full_time" &&
        job.employmentType !== "w2_part_time"
      ) {
        return false;
      }
      if (healthcareOnly && job.healthcareStatus !== "confirmed") {
        return false;
      }
      if (compRangeUsd) {
        const [lo, hi] = compRangeUsd;
        const jobMax = job.salaryMaxUsd ?? job.salaryMinUsd;
        const jobMin = job.salaryMinUsd ?? job.salaryMaxUsd;
        if (jobMax === null || jobMin === null) return false;
        if (jobMax < lo || jobMin > hi) return false;
      }
      if (q) {
        const haystack =
          `${job.title} ${job.company} ${job.location} ${job.agentSummary} ${job.connectionSummary ?? ""} ${job.skills.join(" ")}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortMode === "fit") return b.fitScore - a.fitScore;
      if (sortMode === "conversion") return b.conversionScore - a.conversionScore;
      if (sortMode === "newest") {
        return Date.parse(b.discoveredAt) - Date.parse(a.discoveredAt);
      }
      if (sortMode === "comp") {
        return (
          (b.salaryMaxUsd ?? b.salaryMinUsd ?? 0) -
          (a.salaryMaxUsd ?? a.salaryMinUsd ?? 0)
        );
      }
      return b.priorityScore - a.priorityScore;
    });
  }, [
    jobs,
    statusTab,
    scoreThreshold,
    remoteFilters,
    connectionFilters,
    directHireOnly,
    w2Only,
    healthcareOnly,
    compRangeUsd,
    search,
    sortMode,
  ]);

  function clearFilters() {
    setRemoteFilters([]);
    setConnectionFilters([]);
    setDirectHireOnly(initialData.searchConfig.excludeAgencies);
    setW2Only(false);
    setHealthcareOnly(false);
    setCompRangeUsd(null);
    setScoreThreshold(initialData.searchConfig.matchScoreThreshold || 75);
  }

  async function handleTogglePipeline(jobId: string) {
    const target = jobs.find((j) => j.id === jobId);
    if (!target) return;
    const promoting = target.status !== "pipeline";

    if (initialData.persistenceMode === "demo") {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                status: promoting ? "pipeline" : "inbox",
                opportunityId: promoting ? `demo-opp-${jobId}` : j.opportunityId,
                opportunityCode: promoting ? "BC-101" : j.opportunityCode,
              }
            : j
        )
      );
      if (promoting) {
        showToast(`Added ${target.company} to Pipeline (demo mode)`, {
          href: "/pipeline",
          label: "View in Pipeline →",
        });
      }
      return;
    }

    if (promoting) {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/promote`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        opportunityId?: string;
        code?: string;
        error?: string;
      };
      if (!res.ok || !data.opportunityId) {
        showToast(data.error ?? "Failed to promote job to Pipeline.");
        return;
      }
      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                status: "pipeline",
                opportunityId: data.opportunityId,
                opportunityCode: data.code ?? null,
              }
            : j
        )
      );
      showToast(
        `Promoted ${target.company} (${data.code ?? "Pipeline"})`,
        {
          href: `/pipeline?card=${encodeURIComponent(data.opportunityId)}`,
          label: "View in Pipeline →",
        }
      );
    } else {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/promote`, {
        method: "DELETE",
      });
      if (!res.ok) {
        showToast("Could not move job back to Inbox.");
        return;
      }
      setJobs((prev) =>
        prev.map((j) => (j.id === jobId ? { ...j, status: "inbox" } : j))
      );
    }
  }

  async function handleDismiss(jobId: string) {
    setJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, status: "dismissed" } : j))
    );
    if (initialData.persistenceMode === "supabase") {
      await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "dismissed" }),
      });
    }
  }

  async function handleRestore(jobId: string) {
    setJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, status: "inbox" } : j))
    );
    if (initialData.persistenceMode === "supabase") {
      await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "inbox" }),
      });
    }
  }

  async function handleRunScan() {
    if (scanning) return;
    setScanError(null);

    if (initialData.persistenceMode === "demo") {
      setScanError(
        "Configure Supabase env vars in .env.local to run live 3-channel discovery scans."
      );
      return;
    }

    setScanning(true);
    try {
      const res = await fetch("/api/jobs/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ maxJobs: 15 }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        runId?: string | null;
        status?: "completed" | "partial" | "failed";
        channelsUsed?: string[];
        evaluatedCount?: number;
        matchedCount?: number;
        dedupedCount?: number;
        warnings?: string[];
        jobs?: DiscoveredJob[];
        error?: string;
      };

      if (!res.ok) {
        setScanError(data.error ?? "Discovery scan failed.");
        return;
      }

      if (Array.isArray(data.jobs) && data.jobs.length > 0) {
        setJobs((prev) => {
          const byId = new Map(prev.map((j) => [j.id, j]));
          for (const j of data.jobs!) {
            byId.set(j.id, j);
          }
          return Array.from(byId.values());
        });
        // Ensure newly discovered jobs are immediately visible even if below default threshold
        const maxReturnedFit = Math.max(...data.jobs.map((j) => j.fitScore));
        if (maxReturnedFit < scoreThreshold) {
          setScoreThreshold(Math.max(40, Math.floor(maxReturnedFit / 5) * 5));
        }
      }

      setLatestRun({
        id: data.runId ?? `run-${Date.now()}`,
        triggerKind: "manual",
        channelsUsed: data.channelsUsed ?? [],
        status: data.status ?? "completed",
        evaluatedCount: data.evaluatedCount ?? 0,
        matchedCount: data.matchedCount ?? 0,
        dedupedCount: data.dedupedCount ?? 0,
        errorMessage: data.warnings?.join(" · ") ?? null,
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      });

      showToast(
        `Scan complete: ${data.evaluatedCount ?? 0} evaluated · ${data.matchedCount ?? 0} matched · ${data.dedupedCount ?? 0} deduped`
      );
    } catch {
      setScanError("Network error while running discovery scan.");
    } finally {
      setScanning(false);
    }
  }

  async function handlePreviewUrl() {
    const trimmed = newJobUrl.trim();
    if (!trimmed || previewLoading) return;
    setPreviewLoading(true);
    setImportError(null);
    setUrlPreview(null);

    try {
      const res = await fetch("/api/jobs/preview-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        preview?: UrlPreviewData;
        error?: string;
      };
      if (!res.ok || !data.preview) {
        setImportError(data.error ?? "Unable to preview this URL.");
        return;
      }
      setUrlPreview(data.preview);
      if (!newJobCompany.trim() && data.preview.company) {
        setNewJobCompany(data.preview.company);
      }
      if (!newJobTitle.trim() && data.preview.title) {
        setNewJobTitle(data.preview.title);
      }
    } catch {
      setImportError("Could not reach preview endpoint.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleImportJob(e: React.FormEvent) {
    e.preventDefault();
    if (importing) return;
    setImportError(null);

    const payload =
      importMode === "url"
        ? {
            url: newJobUrl.trim(),
            company: newJobCompany.trim() || undefined,
            title: newJobTitle.trim() || undefined,
          }
        : {
            rawJd: newJobRawJd.trim(),
            company: newJobCompany.trim() || undefined,
            title: newJobTitle.trim() || undefined,
          };

    if (importMode === "url" && !payload.url) {
      setImportError("Paste a valid job URL.");
      return;
    }
    if (importMode === "paste" && (!payload.rawJd || payload.rawJd.length < 20)) {
      setImportError("Paste at least 20 characters of the job description.");
      return;
    }

    if (initialData.persistenceMode === "demo") {
      setImportError(
        "Configure Supabase env vars in .env.local to import and score live job postings."
      );
      return;
    }

    setImporting(true);
    try {
      const res = await fetch("/api/jobs/import-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        job?: DiscoveredJob;
        isDuplicate?: boolean;
        error?: string;
      };
      if (!res.ok || !data.job) {
        setImportError(data.error ?? "Failed to import and score job.");
        return;
      }

      const imported = data.job;
      setJobs((prev) => [
        imported,
        ...prev.filter((existing) => existing.id !== imported.id),
      ]);
      setStatusTab(imported.status);
      setNewJobUrl("");
      setNewJobRawJd("");
      setNewJobCompany("");
      setNewJobTitle("");
      setUrlPreview(null);
      setAddUrlOpen(false);
      setSelectedJobId(imported.id);
      showToast(
        data.isDuplicate
          ? `Refreshed existing role at ${imported.company} (Priority ${imported.priorityScore})`
          : `Imported & scored ${imported.title} at ${imported.company} (Priority ${imported.priorityScore})`
      );
    } catch {
      setImportError("Network error while importing job.");
    } finally {
      setImporting(false);
    }
  }

  async function handleSubmitFeedback(
    payload: FeedbackSubmitPayload
  ): Promise<FeedbackSubmitResult> {
    if (initialData.persistenceMode === "demo") {
      const demoRule: AgentFeedbackEntry = {
        id: `demo-mem-${Date.now()}`,
        jobId: payload.job.id,
        jobLabel: `${payload.job.company} · ${payload.job.title}`,
        sentiment: payload.sentiment,
        userScore: payload.userScore,
        agentScore: payload.job.fitScore,
        tags: payload.tags,
        note: payload.note,
        memorySummary:
          payload.note ||
          `${payload.sentiment === "positive" ? "Prioritize" : "Penalize"}: ${payload.tags.join(", ") || payload.job.title}`,
        origin: "job_feedback",
        evidenceCount: 1,
        active: true,
        createdAt: new Date().toISOString(),
        createdAtLabel: "Just now",
      };
      setMemory((prev) => [demoRule, ...prev]);
      setFeedbackJobIds((prev) => new Set(prev).add(payload.job.id));
      return { ok: true, memoryRule: demoRule, suggestDealbreakerPromotion: false };
    }

    const res = await fetch(
      `/api/jobs/${encodeURIComponent(payload.job.id)}/feedback`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sentiment: payload.sentiment,
          userScore: payload.userScore,
          tags: payload.tags,
          note: payload.note,
        }),
      }
    );

    const data = (await res.json().catch(() => ({}))) as {
      memoryRule?: AgentFeedbackEntry;
      supersededRuleId?: string | null;
      suggestDealbreakerPromotion?: boolean;
      error?: string;
    };

    if (!res.ok || !data.memoryRule) {
      return {
        ok: false,
        error: data.error ?? "Failed to save feedback.",
      };
    }

    const rule = data.memoryRule;
    setMemory((prev) => {
      const withoutSuperseded = data.supersededRuleId
        ? prev.filter((item) => item.id !== data.supersededRuleId)
        : prev;
      const idx = withoutSuperseded.findIndex((item) => item.id === rule.id);
      if (idx >= 0) {
        const copy = [...withoutSuperseded];
        copy[idx] = rule;
        return copy;
      }
      return [rule, ...withoutSuperseded];
    });
    setFeedbackJobIds((prev) => new Set(prev).add(payload.job.id));

    return {
      ok: true,
      memoryRule: rule,
      suggestDealbreakerPromotion: Boolean(data.suggestDealbreakerPromotion),
    };
  }

  async function handleSaveEditMemory(ruleId: string) {
    const trimmed = editingMemoryText.trim();
    if (!trimmed) return;

    if (initialData.persistenceMode === "supabase") {
      const res = await fetch(`/api/memory/${encodeURIComponent(ruleId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          summary: trimmed,
          sentiment: editingMemorySentiment,
        }),
      });
      if (!res.ok) {
        showToast("Failed to update memory rule.");
        return;
      }
    }

    setMemory((prev) =>
      prev.map((item) =>
        item.id === ruleId
          ? {
              ...item,
              sentiment: editingMemorySentiment,
              memorySummary: trimmed,
              note: trimmed,
            }
          : item
      )
    );
    setEditingMemoryId(null);
    setEditingMemoryText("");
  }

  async function handleDeleteMemory(ruleId: string) {
    if (initialData.persistenceMode === "supabase") {
      const res = await fetch(`/api/memory/${encodeURIComponent(ruleId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        showToast("Failed to delete memory rule.");
        return;
      }
    }
    setMemory((prev) => prev.filter((item) => item.id !== ruleId));
    if (editingMemoryId === ruleId) {
      setEditingMemoryId(null);
      setEditingMemoryText("");
    }
  }

  async function handlePromoteDealbreaker(ruleId: string) {
    if (initialData.persistenceMode === "supabase") {
      const res = await fetch(`/api/memory/${encodeURIComponent(ruleId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ promoteToDealbreaker: true }),
      });
      if (!res.ok) {
        showToast("Failed to promote rule to dealbreaker.");
        return;
      }
    }
    setMemory((prev) => prev.filter((item) => item.id !== ruleId));
    showToast("Promoted rule to hard Dealbreaker in Search Config.", {
      href: "/config?section=context",
      label: "View in Config →",
    });
  }

  const dreamPromptSnippet =
    initialData.searchConfig.dreamJobPrompt.trim() ||
    "Set your Dream Job Prompt";
  const mustHaveCount =
    initialData.searchConfig.dreamJobRubric.mustHaves.length;

  const compLabel = compRangeUsd
    ? `${formatUsdK(compRangeUsd[0])}–${formatUsdK(compRangeUsd[1])}`
    : "Comp";

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Setup / Demo Mode Banner */}
      {initialData.persistenceMode === "demo" && initialData.setupReason && (
        <div className="flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-800 dark:text-amber-300 md:px-6">
          <span>{initialData.setupReason}</span>
          <Link
            href="/settings"
            className="shrink-0 font-medium underline underline-offset-2"
          >
            Setup →
          </Link>
        </div>
      )}

      {/* Top Toolbar */}
      <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2 md:px-6">
        {/* Left: Quick Dream Job Prompt Pill + Search + EA & Affinity Filters */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {/* Quick Dream Job Prompt Pill */}
          <Popover>
            <PopoverTrigger
              className={cn(
                "inline-flex h-7 max-w-[260px] cursor-pointer items-center gap-1.5 rounded-sm border border-primary/30 bg-primary/5 px-2.5 text-xs text-foreground transition-colors hover:bg-primary/10"
              )}
            >
              <Sparkles className="size-3 shrink-0 text-primary" />
              <span className="truncate">{dreamPromptSnippet}</span>
              {mustHaveCount > 0 && (
                <span className="shrink-0 rounded bg-primary/15 px-1 font-mono text-[10px] text-primary tabular-nums">
                  {mustHaveCount}
                </span>
              )}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 space-y-3 p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                  Dream Job ICP Anchor
                </span>
                <Link
                  href="/config"
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
                >
                  Edit in Config
                  <ArrowUpRight className="size-3" />
                </Link>
              </div>
              <p className="text-xs leading-relaxed text-foreground/90">
                {dreamPromptSnippet}
              </p>
              {initialData.searchConfig.dreamJobRubric.mustHaves.length > 0 && (
                <div className="space-y-1">
                  <span className="font-mono text-[10px] text-muted-foreground uppercase">
                    Must-haves
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {initialData.searchConfig.dreamJobRubric.mustHaves.map(
                      (item) => (
                        <span
                          key={item}
                          className="rounded-sm border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10.5px] text-emerald-700 dark:text-emerald-400"
                        >
                          {item}
                        </span>
                      )
                    )}
                  </div>
                </div>
              )}
              {initialData.searchConfig.dreamJobRubric.redFlags.length > 0 && (
                <div className="space-y-1">
                  <span className="font-mono text-[10px] text-muted-foreground uppercase">
                    Red flags
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {initialData.searchConfig.dreamJobRubric.redFlags.map(
                      (item) => (
                        <span
                          key={item}
                          className="rounded-sm border border-destructive/35 bg-destructive/10 px-1.5 py-0.5 text-[10.5px] text-destructive"
                        >
                          {item}
                        </span>
                      )
                    )}
                  </div>
                </div>
              )}
            </PopoverContent>
          </Popover>

          {/* Search */}
          <div className="relative w-full max-w-[180px]">
            <SearchMd
              className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground/70"
              strokeWidth={1.6}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search jobs..."
              aria-label="Search discovered jobs"
              className="h-7 w-full rounded-sm border border-border/70 bg-transparent pr-6 pl-7 text-xs text-foreground transition-colors placeholder:text-muted-foreground/60 hover:bg-muted/40 focus:border-ring focus:bg-muted/40 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <XClose className="size-3" strokeWidth={1.8} />
              </button>
            )}
          </div>

          {/* EA Verified Gates dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className={triggerClass(eaGatesActiveCount > 0)}
            >
              <span>
                EA Gates
                {eaGatesActiveCount > 0 ? ` · ${eaGatesActiveCount}` : ""}
              </span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-48">
              <DropdownMenuCheckboxItem
                checked={directHireOnly}
                onCheckedChange={(v) => setDirectHireOnly(Boolean(v))}
                className="cursor-pointer text-xs"
              >
                Direct Hire Only (hide VA/agencies)
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={w2Only}
                onCheckedChange={(v) => setW2Only(Boolean(v))}
                className="cursor-pointer text-xs"
              >
                W-2 Employment Only
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={healthcareOnly}
                onCheckedChange={(v) => setHealthcareOnly(Boolean(v))}
                className="cursor-pointer text-xs"
              >
                Healthcare Confirmed Only
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Remote verification filter */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className={triggerClass(remoteFilters.length > 0)}
            >
              <span>
                {remoteFilters.length === 0
                  ? "Remote"
                  : `Remote · ${remoteFilters.length}`}
              </span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-40">
              {REMOTE_VERIFICATION_OPTIONS.map((opt) => (
                <DropdownMenuCheckboxItem
                  key={opt.value}
                  checked={remoteFilters.includes(opt.value)}
                  onCheckedChange={() =>
                    setRemoteFilters((prev) =>
                      prev.includes(opt.value)
                        ? prev.filter((r) => r !== opt.value)
                        : [...prev, opt.value]
                    )
                  }
                  className="cursor-pointer text-xs"
                >
                  {opt.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* 4-Tier Connection / Affinity filter */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className={triggerClass(connectionFilters.length > 0)}
            >
              <span>
                {connectionFilters.length === 0
                  ? "Affinity"
                  : `Affinity · ${connectionFilters.length}`}
              </span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-44">
              {CONNECTION_TIER_OPTIONS.map((opt) => (
                <DropdownMenuCheckboxItem
                  key={opt.value}
                  checked={connectionFilters.includes(opt.value)}
                  onCheckedChange={() =>
                    setConnectionFilters((prev) =>
                      prev.includes(opt.value)
                        ? prev.filter((c) => c !== opt.value)
                        : [...prev, opt.value]
                    )
                  }
                  className="cursor-pointer text-xs"
                >
                  {opt.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Full-USD Compensation Range Slider ($50k - $250k / $350k) */}
          <Popover>
            <PopoverTrigger
              className={cn(
                triggerClass(compRangeUsd !== null),
                compRangeUsd !== null && "font-mono tabular-nums"
              )}
            >
              <span>{compLabel}</span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 space-y-3 p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Annual USD range
                </span>
                <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                  {formatUsdK(sliderMinUsd)} – {formatUsdK(sliderMaxUsd)}
                </span>
              </div>

              <Slider.Root
                min={COMP_MIN_USD}
                max={compMaxUsd}
                step={COMP_STEP_USD}
                minStepsBetweenValues={2}
                value={[sliderMinUsd, sliderMaxUsd]}
                onValueChange={(next) => {
                  if (Array.isArray(next) && next.length === 2) {
                    const [lo, hi] = next;
                    const isDefault = lo <= COMP_MIN_USD && hi >= compMaxUsd;
                    setCompRangeUsd(isDefault ? null : [lo, hi]);
                  }
                }}
              >
                <Slider.Control className="flex w-full touch-none items-center py-2 select-none">
                  <Slider.Track className="relative h-1 w-full rounded-full bg-muted">
                    <Slider.Indicator className="rounded-full bg-primary" />
                    <Slider.Thumb
                      index={0}
                      aria-label="Minimum annual salary USD"
                      className="size-3.5 cursor-grab rounded-full border-2 border-primary bg-background shadow-xs transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-110 active:cursor-grabbing"
                    />
                    <Slider.Thumb
                      index={1}
                      aria-label="Maximum annual salary USD"
                      className="size-3.5 cursor-grab rounded-full border-2 border-primary bg-background shadow-xs transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-110 active:cursor-grabbing"
                    />
                  </Slider.Track>
                </Slider.Control>
              </Slider.Root>

              <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground tabular-nums">
                <span>{formatUsdK(COMP_MIN_USD)}</span>
                {compRangeUsd ? (
                  <button
                    type="button"
                    onClick={() => setCompRangeUsd(null)}
                    className="cursor-pointer tracking-wider text-primary uppercase hover:underline"
                  >
                    Reset
                  </button>
                ) : null}
                <span>{formatUsdK(compMaxUsd)}</span>
              </div>
            </PopoverContent>
          </Popover>

          {/* Threshold & Sort dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                triggerClass(
                  scoreThreshold !==
                    (initialData.searchConfig.matchScoreThreshold || 75) ||
                    sortMode !== "priority"
                ),
                "font-mono tabular-nums"
              )}
            >
              <span>≥{scoreThreshold}</span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-44">
              <div className="px-2 py-1 font-mono text-[10px] text-muted-foreground uppercase">
                Priority threshold
              </div>
              <DropdownMenuRadioGroup
                value={String(scoreThreshold)}
                onValueChange={(next) => {
                  const parsed = Number.parseInt(next, 10);
                  if (!Number.isNaN(parsed)) setScoreThreshold(parsed);
                }}
              >
                {THRESHOLD_OPTIONS.map((val) => (
                  <DropdownMenuRadioItem
                    key={val}
                    value={String(val)}
                    className="cursor-pointer font-mono text-xs tabular-nums"
                  >
                    ≥{val} priority
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <div className="px-2 py-1 font-mono text-[10px] text-muted-foreground uppercase">
                Sort by
              </div>
              <DropdownMenuRadioGroup
                value={sortMode}
                onValueChange={(next) => setSortMode(next as JobSortMode)}
              >
                {SORT_OPTIONS.map((opt) => (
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

        {/* Right: + Add URL / Paste JD · Autopilot & Memory · Status Tabs */}
        <div className="flex items-center gap-2">
          {/* Add URL / Paste JD Dialog */}
          <Dialog
            open={addUrlOpen}
            onOpenChange={(open) => {
              setAddUrlOpen(open);
              if (!open) {
                setImportError(null);
                setUrlPreview(null);
              }
            }}
          >
            <DialogTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 border-border/70 px-2 text-xs text-muted-foreground hover:text-foreground"
                />
              }
            >
              <Plus className="size-3.5" strokeWidth={1.8} />
              <span>Add URL</span>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle className="text-base">
                  Import &amp; score a job
                </DialogTitle>
                <DialogDescription>
                  Paste any Greenhouse, Ashby, Lever, LinkedIn, or company
                  careers URL — or paste raw JD text for login-walled portals.
                </DialogDescription>
              </DialogHeader>

              {/* Mode toggle */}
              <div className="inline-flex rounded-md bg-muted/60 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setImportMode("url");
                    setImportError(null);
                  }}
                  className={cn(
                    "cursor-pointer rounded-[4px] px-3 py-1 transition-colors",
                    importMode === "url"
                      ? "bg-card font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Paste URL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportMode("paste");
                    setImportError(null);
                  }}
                  className={cn(
                    "cursor-pointer rounded-[4px] px-3 py-1 transition-colors",
                    importMode === "paste"
                      ? "bg-card font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Paste Raw JD
                </button>
              </div>

              <form onSubmit={handleImportJob} className="space-y-3">
                {importMode === "url" ? (
                  <div className="space-y-2">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-muted-foreground">
                        Job URL
                      </span>
                      <div className="flex gap-1.5">
                        <input
                          type="url"
                          required
                          autoFocus
                          value={newJobUrl}
                          onChange={(e) => {
                            setNewJobUrl(e.target.value);
                            setUrlPreview(null);
                          }}
                          placeholder="https://boards.greenhouse.io/company/jobs/..."
                          className="h-8 flex-1 rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={!newJobUrl.trim() || previewLoading}
                          onClick={handlePreviewUrl}
                          className="h-8 px-2.5 text-xs"
                        >
                          {previewLoading ? "..." : "Preview"}
                        </Button>
                      </div>
                    </label>

                    {urlPreview && (
                      <div className="rounded-md border border-border/70 bg-muted/30 p-2.5 text-xs">
                        <p className="font-medium text-foreground">
                          {urlPreview.title} · {urlPreview.company}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {urlPreview.source} · {urlPreview.location} ·{" "}
                          {urlPreview.remoteVerification}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Raw Job Description
                    </span>
                    <Textarea
                      rows={6}
                      required
                      value={newJobRawJd}
                      onChange={(e) => setNewJobRawJd(e.target.value)}
                      placeholder="Paste the full job posting text here (including compensation, remote policy, and benefits)..."
                      className="text-xs"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Company{" "}
                      <span className="font-normal opacity-60">(optional)</span>
                    </span>
                    <input
                      type="text"
                      value={newJobCompany}
                      onChange={(e) => setNewJobCompany(e.target.value)}
                      placeholder="Auto-detected"
                      className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      Role title{" "}
                      <span className="font-normal opacity-60">(optional)</span>
                    </span>
                    <input
                      type="text"
                      value={newJobTitle}
                      onChange={(e) => setNewJobTitle(e.target.value)}
                      placeholder="Auto-detected"
                      className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
                    />
                  </label>
                </div>

                {importError && (
                  <p className="text-xs text-destructive">{importError}</p>
                )}

                <div className="flex items-center justify-between pt-1">
                  <Link
                    href="/cover-letters?tab=browser-prompts"
                    onClick={() => setAddUrlOpen(false)}
                    className="text-[11px] text-muted-foreground hover:text-primary hover:underline"
                  >
                    Just generate AI Browser Prompt →
                  </Link>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setAddUrlOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={importing}>
                      {importing ? "Scoring..." : "Import & score"}
                    </Button>
                  </div>
                </div>
              </form>
            </DialogContent>
          </Dialog>

          {/* Autopilot & Memory Dialog */}
          <Dialog>
            <DialogTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                />
              }
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  initialData.searchConfig.discoveryCadence === "manual"
                    ? "bg-muted-foreground/60"
                    : "bg-primary"
                )}
              />
              <span className="hidden sm:inline">Autopilot</span>
              <span className="font-mono text-[11px] text-muted-foreground/75 tabular-nums">
                {memory.length}
              </span>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle className="text-base">
                  Autopilot &amp; Agent Memory
                </DialogTitle>
                <DialogDescription>
                  Multi-channel discovery (ATS JSON, Exa ATS, JSearch/LinkedIn,
                  Exa Semantic) · Cadence:{" "}
                  {initialData.searchConfig.discoveryCadence === "manual"
                    ? "Manual"
                    : initialData.searchConfig.discoveryCadence === "daily"
                      ? "Daily"
                      : "Every 6h"}{" "}
                  ·{" "}
                  <Link
                    href="/config?section=autopilot"
                    className="text-primary underline-offset-2 hover:underline"
                  >
                    Configure sources
                  </Link>
                </DialogDescription>
              </DialogHeader>

              {/* Latest Discovery Run bar */}
              <div className="space-y-2 rounded-md border border-border/70 bg-muted/30 px-3 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">
                    {latestRun ? (
                      <>
                        Last run{" "}
                        <span className="font-medium text-foreground">
                          {formatRelativeTime(latestRun.startedAt)}
                        </span>{" "}
                        · {latestRun.evaluatedCount} evaluated →{" "}
                        <span className="font-mono font-medium text-foreground tabular-nums">
                          {latestRun.matchedCount}
                        </span>{" "}
                        matched
                        {latestRun.dedupedCount > 0
                          ? ` (${latestRun.dedupedCount} deduped)`
                          : ""}
                      </>
                    ) : (
                      "No discovery runs recorded yet."
                    )}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={scanning}
                    onClick={handleRunScan}
                    className="shrink-0 gap-1"
                  >
                    <RefreshCw01
                      className={cn("size-3", scanning && "animate-spin")}
                      strokeWidth={1.7}
                    />
                    {scanning ? "Scanning..." : "Run now"}
                  </Button>
                </div>
                {latestRun && latestRun.channelsUsed.length > 0 && (
                  <p className="font-mono text-[10px] text-muted-foreground">
                    Channels: {latestRun.channelsUsed.join(", ")} · Status:{" "}
                    {latestRun.status}
                  </p>
                )}
                {scanError && (
                  <p className="text-[11px] text-destructive">{scanError}</p>
                )}
              </div>

              {/* Real Agent Memory Rules */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                    Job-matching memory
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                    {memory.length} {memory.length === 1 ? "rule" : "rules"}
                  </span>
                </div>

                {memory.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No memory rules yet — rate jobs in the drawer to train
                    Autopilot.
                  </p>
                ) : (
                  <div className="quiet-scrollbar max-h-64 divide-y divide-border/50 overflow-y-auto">
                    {memory.map((entry) => {
                      const isEditing = editingMemoryId === entry.id;
                      const canPromoteDealbreaker =
                        entry.sentiment === "negative" &&
                        entry.evidenceCount >= 3;

                      return (
                        <div key={entry.id} className="group/mem py-2.5 text-xs">
                          {isEditing ? (
                            <div className="space-y-2">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingMemorySentiment("positive")
                                  }
                                  className={cn(
                                    "cursor-pointer rounded-sm border px-2 py-0.5 text-[11px]",
                                    editingMemorySentiment === "positive"
                                      ? "border-primary/40 bg-primary/10 font-medium text-primary"
                                      : "border-border/70 text-muted-foreground"
                                  )}
                                >
                                  Preference
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingMemorySentiment("negative")
                                  }
                                  className={cn(
                                    "cursor-pointer rounded-sm border px-2 py-0.5 text-[11px]",
                                    editingMemorySentiment === "negative"
                                      ? "border-destructive/40 bg-destructive/10 font-medium text-destructive"
                                      : "border-border/70 text-muted-foreground"
                                  )}
                                >
                                  Constraint
                                </button>
                              </div>
                              <textarea
                                rows={2}
                                value={editingMemoryText}
                                onChange={(e) =>
                                  setEditingMemoryText(e.target.value)
                                }
                                autoFocus
                                className="w-full resize-none rounded-md border border-input bg-background px-2.5 py-1.5 text-xs leading-relaxed text-foreground focus:border-ring focus:outline-none"
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => {
                                    setEditingMemoryId(null);
                                    setEditingMemoryText("");
                                  }}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={!editingMemoryText.trim()}
                                  onClick={() => handleSaveEditMemory(entry.id)}
                                >
                                  Save
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="mb-0.5 flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                                  <span
                                    className={cn(
                                      "size-1.5 rounded-full",
                                      entry.sentiment === "positive"
                                        ? "bg-primary"
                                        : "bg-destructive"
                                    )}
                                  />
                                  {entry.sentiment === "positive"
                                    ? "Preference"
                                    : "Constraint"}
                                  <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
                                    ×{entry.evidenceCount}
                                  </span>
                                </span>
                                <div className="flex items-center gap-1">
                                  <span className="mr-1 text-[11px] text-muted-foreground">
                                    {entry.createdAtLabel}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="Edit memory rule"
                                    onClick={() => {
                                      setEditingMemoryId(entry.id);
                                      setEditingMemoryText(entry.memorySummary);
                                      setEditingMemorySentiment(entry.sentiment);
                                    }}
                                    className="cursor-pointer rounded p-1 text-muted-foreground/70 opacity-70 transition-opacity group-hover/mem:opacity-100 hover:bg-muted hover:text-foreground"
                                  >
                                    <Edit03 className="size-3" strokeWidth={1.7} />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Delete memory rule"
                                    onClick={() => handleDeleteMemory(entry.id)}
                                    className="cursor-pointer rounded p-1 text-muted-foreground/70 opacity-70 transition-opacity group-hover/mem:opacity-100 hover:bg-muted hover:text-destructive"
                                  >
                                    <Trash01 className="size-3" strokeWidth={1.7} />
                                  </button>
                                </div>
                              </div>
                              <p className="leading-relaxed text-muted-foreground">
                                {entry.memorySummary}
                              </p>
                              {canPromoteDealbreaker && (
                                <div className="mt-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handlePromoteDealbreaker(entry.id)
                                    }
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-400"
                                  >
                                    <ShieldAlert className="size-3" />
                                    Promote to Hard Dealbreaker
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>

          {/* Segmented Status Toggle */}
          <div
            role="radiogroup"
            aria-label="Job list filter"
            className="relative inline-flex h-7 items-center rounded-md bg-muted/50 p-0.5"
          >
            {(
              [
                { id: "inbox", label: "Inbox", count: counts.inbox },
                { id: "pipeline", label: "Pipeline", count: counts.pipeline },
                { id: "dismissed", label: "Dismissed", count: counts.dismissed },
              ] as const
            ).map((opt) => {
              const active = statusTab === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setStatusTab(opt.id)}
                  className={cn(
                    "relative z-10 inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-xs transition-colors",
                    active
                      ? "font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="jobs-tab-pill"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 520, damping: 38 }
                      }
                      className="absolute inset-0 -z-10 rounded-[5px] bg-card shadow-xs"
                    />
                  )}
                  <span>{opt.label}</span>
                  <span className="font-mono text-[10px] text-muted-foreground/75 tabular-nums">
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Dense Job Rows */}
      <div className="quiet-scrollbar min-h-0 flex-1 overflow-y-auto">
        {filteredJobs.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 px-4 text-center">
            <Inbox01
              className="size-6 text-muted-foreground/40"
              strokeWidth={1.4}
            />
            <p className="text-xs font-medium text-foreground/90">
              No matching roles in {statusTab}
            </p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Lower the priority threshold, relax EA gate filters, paste a job
              URL, or trigger a fresh 3-channel discovery scan.
            </p>
            <div className="flex items-center gap-2 pt-1">
              {activeFilterCount > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={clearFilters}
                >
                  Reset filters
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                disabled={scanning}
                onClick={handleRunScan}
              >
                {scanning ? "Scanning..." : "Run discovery scan"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filteredJobs.map((job) => {
              const inPipeline = job.status === "pipeline";
              const isSelected = selectedJobId === job.id;
              const trained = feedbackJobIds.has(job.id);

              return (
                <div
                  key={job.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedJobId(job.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedJobId(job.id);
                    }
                  }}
                  className={cn(
                    "group flex cursor-pointer items-center gap-4 px-4 py-3.5 transition-colors hover:bg-card/80 focus-visible:bg-card/80 focus-visible:outline-none md:px-6",
                    isSelected && "bg-accent/40"
                  )}
                >
                  {/* Dual-Axis Priority + Fit × Conversion */}
                  <DualScoreBadge job={job} />

                  {/* Main Job Content */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13.5px] font-medium text-foreground">
                        {job.title}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {job.company}
                      </span>
                      {job.opportunityCode && (
                        <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                          {job.opportunityCode}
                        </span>
                      )}
                      {job.sourceKind === "buying_trigger" && (
                        <span className="inline-flex items-center gap-0.5 rounded-sm border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-600 dark:text-violet-400">
                          <Sparkles className="size-2.5" />
                          Trigger
                        </span>
                      )}
                      {job.isExpired && (
                        <span className="rounded-sm border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          Expired
                        </span>
                      )}
                      {trained && (
                        <span
                          className="size-1.5 shrink-0 rounded-full bg-primary"
                          title="Feedback saved to agent memory"
                        />
                      )}
                    </div>

                    <p className="line-clamp-1 text-xs text-muted-foreground/80">
                      {job.agentSummary}
                    </p>

                    {/* EA Verification & 4-Tier Affinity Strip */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <CompPill
                        salaryMinUsd={job.salaryMinUsd}
                        salaryMaxUsd={job.salaryMaxUsd}
                        compRawText={job.compRawText}
                      />
                      <RemoteVerificationPill
                        verification={job.remoteVerification}
                        remoteStatus={job.remoteStatus}
                      />
                      <EmploymentHealthcarePill
                        employmentType={job.employmentType}
                        healthcareStatus={job.healthcareStatus}
                        benefitsSummary={job.benefitsSummary}
                      />
                      <EmployerKindPill employerKind={job.employerKind} />
                      <ConnectionTierPill
                        tier={job.bestConnectionTier}
                        summary={job.connectionSummary}
                      />
                      <span className="hidden text-[11px] text-muted-foreground/65 lg:inline">
                        · {job.location}
                      </span>
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="mr-1.5 hidden font-mono text-[11px] text-muted-foreground/65 md:inline">
                      {job.discoveredAgo}
                    </span>

                    {/* Open in Outbound Queue */}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Link
                            href={
                              job.opportunityId
                                ? `/inbox?folder=outbound&opportunity=${encodeURIComponent(job.opportunityId)}`
                                : `/inbox?folder=outbound&company=${encodeURIComponent(job.company)}`
                            }
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Open ${job.company} in Outbound Queue`}
                            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
                          />
                        }
                      >
                        <Send className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipContent side="top" sideOffset={6}>
                        Open in Outbound Queue
                      </TooltipContent>
                    </Tooltip>

                    {/* Copy AI Browser Prompt */}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Link
                            href={`/cover-letters?tab=browser-prompts&job=${encodeURIComponent(job.id)}`}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`AI Browser Prompt for ${job.title}`}
                            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
                          />
                        }
                      >
                        <Copy className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipContent side="top" sideOffset={6}>
                        Copy AI Browser Prompt
                      </TooltipContent>
                    </Tooltip>

                    {job.status === "dismissed" && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        aria-label={`Restore ${job.title} to inbox`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRestore(job.id);
                        }}
                        className="h-7 gap-1 px-2 text-xs text-foreground"
                      >
                        <RefreshCcw01 className="size-3" strokeWidth={1.7} />
                        Restore
                      </Button>
                    )}

                    {job.status === "inbox" && (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Dismiss ${job.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDismiss(job.id);
                              }}
                              className="size-7 text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
                            />
                          }
                        >
                          <XClose className="size-3.5" strokeWidth={1.6} />
                        </TooltipTrigger>
                        <TooltipContent side="top" sideOffset={6}>
                          Dismiss
                        </TooltipContent>
                      </Tooltip>
                    )}

                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={
                              inPipeline
                                ? `${job.title} in pipeline`
                                : `Promote ${job.title} to pipeline`
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleTogglePipeline(job.id);
                            }}
                            className={cn(
                              "size-7 transition-colors",
                              inPipeline
                                ? "bg-primary/10 text-primary hover:bg-primary/15"
                                : "text-muted-foreground hover:bg-accent hover:text-primary"
                            )}
                          />
                        }
                      >
                        {inPipeline ? (
                          <Check className="size-3.5" strokeWidth={2} />
                        ) : (
                          <Plus className="size-3.5" strokeWidth={1.8} />
                        )}
                      </TooltipTrigger>
                      <TooltipContent side="top" sideOffset={6}>
                        {inPipeline
                          ? "In pipeline (click to move back)"
                          : "Promote to pipeline"}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Swipe-up Job Details, GTM Actions & Agent Feedback Drawer */}
      <JobSwipeUpDrawer
        job={selectedJob}
        persistenceMode={initialData.persistenceMode}
        onClose={() => setSelectedJobId(null)}
        onTogglePipeline={handleTogglePipeline}
        onDismiss={handleDismiss}
        onRestore={handleRestore}
        feedbackEntries={memory}
        onSubmitFeedback={handleSubmitFeedback}
        onPromoteDealbreaker={handlePromoteDealbreaker}
      />

      {/* Quiet bottom-left toast */}
      <AnimatePresence>
        {toast ? (
          <motion.div
            key={toast.id}
            role="status"
            aria-live="polite"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
            className="fixed bottom-5 left-5 z-[110] flex items-center gap-3 rounded-md border border-border bg-popover/95 px-3.5 py-2 text-xs shadow-lg backdrop-blur-md"
          >
            <span className="size-1.5 shrink-0 rounded-full bg-primary" />
            <span className="text-foreground">{toast.message}</span>
            {toast.href && toast.linkLabel && (
              <Link
                href={toast.href}
                className="font-medium text-primary hover:underline"
              >
                {toast.linkLabel}
              </Link>
            )}
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
              className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <XClose className="size-3" strokeWidth={1.8} />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
