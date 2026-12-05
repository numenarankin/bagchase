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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  bagchaseHref,
  CANONICAL_OPPORTUNITIES,
} from "@/lib/bagchase/canonical";
import { JobSwipeUpDrawer } from "@/components/jobs/job-swipe-up-drawer";
import {
  INITIAL_AGENT_MEMORY,
  MOCK_DISCOVERED_JOBS,
} from "@/lib/jobs/mock-data";
import type {
  AgentFeedbackEntry,
  DiscoveredJob,
  FeedbackSentiment,
  JobInboxStatus,
  RemoteStatus,
} from "@/lib/jobs/types";

const REMOTE_FILTERS: RemoteStatus[] = ["Remote", "Hybrid", "On-site"];

const COMP_MIN = 150;
const COMP_MAX = 350;
const COMP_STEP = 5;

const THRESHOLD_OPTIONS = [75, 80, 85, 90] as const;

type AutopilotCadence = "Every 6 hours" | "Daily" | "Manual";

const AUTOPILOT_CADENCES: AutopilotCadence[] = [
  "Every 6 hours",
  "Daily",
  "Manual",
];

const JOB_SOURCE_OPTIONS = [
  "Greenhouse",
  "Ashby",
  "Lever",
  "YC Work at a Startup",
  "LinkedIn",
] as const;

type JobSourceOption = (typeof JOB_SOURCE_OPTIONS)[number];

interface PipelineToastState {
  id: number;
  company: string;
  href: string;
}

function titleCase(str: string): string {
  return str
    .split(/[\s-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function inferFromJobUrl(rawUrl: string): {
  applyUrl: string;
  company: string;
  companyDomain: string;
  title: string;
  source: DiscoveredJob["source"];
} {
  const normalized = /^https?:\/\//i.test(rawUrl.trim())
    ? rawUrl.trim()
    : `https://${rawUrl.trim()}`;

  let hostname = "";
  let segments: string[] = [];
  try {
    const parsed = new URL(normalized);
    hostname = parsed.hostname.replace(/^www\./, "");
    segments = parsed.pathname.split("/").filter(Boolean);
  } catch {
    hostname = "careers.example.com";
  }

  let source: DiscoveredJob["source"] = "Greenhouse";
  let companySlug = hostname.split(".")[0] || "Company";

  if (hostname.includes("greenhouse.io")) {
    source = "Greenhouse";
    if (segments[0]) companySlug = segments[0];
  } else if (hostname.includes("ashbyhq.com")) {
    source = "Ashby";
    if (segments[0]) companySlug = segments[0];
  } else if (hostname.includes("lever.co")) {
    source = "Lever";
    if (segments[0]) companySlug = segments[0];
  } else if (hostname.includes("linkedin.com")) {
    source = "LinkedIn";
    companySlug = "LinkedIn Role";
  }

  const company = titleCase(companySlug);
  const companyDomain =
    hostname.includes("greenhouse.io") ||
    hostname.includes("ashbyhq.com") ||
    hostname.includes("lever.co") ||
    hostname.includes("linkedin.com")
      ? `${companySlug.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`
      : hostname;

  const lastSegment = segments[segments.length - 1] ?? "";
  const inferredTitle =
    lastSegment && !/^\d+$/.test(lastSegment) && lastSegment !== companySlug
      ? titleCase(lastSegment)
      : "Staff Product Engineer";

  return {
    applyUrl: normalized,
    company,
    companyDomain,
    title: inferredTitle,
    source,
  };
}

function resolvePipelineHrefForCompany(company: string): string {
  const lower = company.toLowerCase();
  const opp = CANONICAL_OPPORTUNITIES.find(
    (c) => c.company.toLowerCase() === lower
  );
  return bagchaseHref.pipeline(opp?.id);
}

function triggerClass(active: boolean) {
  return cn(
    "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border px-2.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
    active
      ? "border-primary/40 bg-primary/10 text-foreground"
      : "border-border/70 bg-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground"
  );
}

export function JobsWorkspace() {
  const reducedMotion = useReducedMotion() ?? false;
  const searchParams = useSearchParams();
  const paramJobId = searchParams.get("job");

  const [jobs, setJobs] = useState<DiscoveredJob[]>(MOCK_DISCOVERED_JOBS);
  const [selectionOverride, setSelectionOverride] = useState<{
    forParam: string | null;
    jobId: string | null;
  } | null>(null);
  const [statusTab, setStatusTab] = useState<JobInboxStatus>("inbox");
  const [search, setSearch] = useState("");
  const [remotes, setRemotes] = useState<RemoteStatus[]>([]);
  const [locationFilter, setLocationFilter] = useState("all");
  const [compRange, setCompRange] = useState<[number, number] | null>(null);
  const [scoreThreshold, setScoreThreshold] = useState<number>(80);
  const [scanning, setScanning] = useState(false);
  const [memory, setMemory] =
    useState<AgentFeedbackEntry[]>(INITIAL_AGENT_MEMORY);

  // Autopilot & Memory interactive controls
  const [cadence, setCadence] = useState<AutopilotCadence>("Every 6 hours");
  const [enabledSources, setEnabledSources] = useState<JobSourceOption[]>([
    "Greenhouse",
    "Ashby",
    "Lever",
    "YC Work at a Startup",
    "LinkedIn",
  ]);
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryText, setEditingMemoryText] = useState("");
  const [editingMemorySentiment, setEditingMemorySentiment] =
    useState<FeedbackSentiment>("positive");

  // Add URL dialog
  const [addUrlOpen, setAddUrlOpen] = useState(false);
  const [newJobUrl, setNewJobUrl] = useState("");
  const [newJobCompany, setNewJobCompany] = useState("");
  const [newJobTitle, setNewJobTitle] = useState("");

  // Quiet bottom-left toast when promoting a job to Pipeline
  const [pipelineToast, setPipelineToast] = useState<PipelineToastState | null>(
    null
  );
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(1);
  const feedbackSeqRef = useRef(10);
  const customJobSeqRef = useRef(1);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const selectedJobId =
    selectionOverride && selectionOverride.forParam === paramJobId
      ? selectionOverride.jobId
      : paramJobId && jobs.some((j) => j.id === paramJobId)
        ? paramJobId
        : null;

  const setSelectedJobId = useCallback(
    (jobId: string | null) => {
      setSelectionOverride({ forParam: paramJobId, jobId });
    },
    [paramJobId]
  );

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? null,
    [jobs, selectedJobId]
  );

  // Derive city options dynamically from jobs (never duplicating "Remote")
  const locationOptions = useMemo(() => {
    const citySet = new Set<string>();
    for (const job of jobs) {
      const trimmed = job.location.trim();
      if (!trimmed || trimmed.toLowerCase().includes("remote")) continue;
      citySet.add(trimmed);
    }
    const sortedCities = Array.from(citySet).sort((a, b) => a.localeCompare(b));
    return [
      { value: "all", label: "All locations" },
      ...sortedCities.map((city) => ({
        value: city.toLowerCase(),
        label: city,
      })),
    ];
  }, [jobs]);

  const sliderMin = compRange ? compRange[0] : COMP_MIN;
  const sliderMax = compRange ? compRange[1] : COMP_MAX;

  const activeFilterCount =
    remotes.length +
    (locationFilter !== "all" ? 1 : 0) +
    (compRange !== null ? 1 : 0) +
    (scoreThreshold !== 80 ? 1 : 0);

  const counts = useMemo(() => {
    let inbox = 0;
    let pipeline = 0;
    let dismissed = 0;
    for (const job of jobs) {
      if (job.status === "inbox" && job.matchScore >= scoreThreshold) inbox += 1;
      else if (job.status === "pipeline") pipeline += 1;
      else if (job.status === "dismissed") dismissed += 1;
    }
    return { inbox, pipeline, dismissed };
  }, [jobs, scoreThreshold]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs
      .filter((job) => {
        if (job.status !== statusTab) return false;
        if (statusTab === "inbox" && job.matchScore < scoreThreshold) {
          return false;
        }
        if (remotes.length > 0 && !remotes.includes(job.remoteStatus)) {
          return false;
        }
        if (
          locationFilter !== "all" &&
          !job.location.toLowerCase().includes(locationFilter)
        ) {
          return false;
        }
        if (compRange) {
          const [lo, hi] = compRange;
          if (job.salaryMax < lo || job.salaryMin > hi) return false;
        }
        if (q) {
          const haystack =
            `${job.title} ${job.company} ${job.location} ${job.agentSummary} ${job.skills.join(" ")}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.matchScore - a.matchScore);
  }, [
    jobs,
    statusTab,
    scoreThreshold,
    remotes,
    locationFilter,
    compRange,
    search,
  ]);

  function toggleRemote(status: RemoteStatus) {
    setRemotes((prev) =>
      prev.includes(status)
        ? prev.filter((r) => r !== status)
        : [...prev, status]
    );
  }

  function clearFilters() {
    setRemotes([]);
    setLocationFilter("all");
    setCompRange(null);
    setScoreThreshold(80);
  }

  function showPipelineToast(company: string) {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const nextToast: PipelineToastState = {
      id: toastSeqRef.current++,
      company,
      href: resolvePipelineHrefForCompany(company),
    };
    setPipelineToast(nextToast);
    toastTimerRef.current = window.setTimeout(() => {
      setPipelineToast(null);
      toastTimerRef.current = null;
    }, 5200);
  }

  function handleTogglePipeline(jobId: string) {
    const target = jobs.find((j) => j.id === jobId);
    const promoting = target ? target.status !== "pipeline" : false;
    setJobs((prev) =>
      prev.map((j) =>
        j.id === jobId
          ? { ...j, status: j.status === "pipeline" ? "inbox" : "pipeline" }
          : j
      )
    );
    if (target && promoting) {
      showPipelineToast(target.company);
    }
  }

  function handleDismiss(jobId: string) {
    setJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, status: "dismissed" } : j))
    );
  }

  function handleRestore(jobId: string) {
    setJobs((prev) =>
      prev.map((j) => (j.id === jobId ? { ...j, status: "inbox" } : j))
    );
  }

  function toggleJobSource(source: JobSourceOption) {
    setEnabledSources((prev) =>
      prev.includes(source)
        ? prev.filter((s) => s !== source)
        : [...prev, source]
    );
  }

  function handleStartEditMemory(entry: AgentFeedbackEntry) {
    setEditingMemoryId(entry.id);
    setEditingMemoryText(entry.memorySummary);
    setEditingMemorySentiment(entry.sentiment);
  }

  function handleSaveEditMemory(entryId: string) {
    const trimmed = editingMemoryText.trim();
    if (!trimmed) return;
    setMemory((prev) =>
      prev.map((item) =>
        item.id === entryId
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

  function handleDeleteMemory(entryId: string) {
    setMemory((prev) => prev.filter((item) => item.id !== entryId));
    if (editingMemoryId === entryId) {
      setEditingMemoryId(null);
      setEditingMemoryText("");
    }
  }

  function handleAddJobByUrl(e: React.FormEvent) {
    e.preventDefault();
    const trimmedUrl = newJobUrl.trim();
    if (!trimmedUrl) return;

    const inferred = inferFromJobUrl(trimmedUrl);
    const company = newJobCompany.trim() || inferred.company;
    const title = newJobTitle.trim() || inferred.title;
    const id = `job-url-${customJobSeqRef.current++}`;

    const newJob: DiscoveredJob = {
      id,
      title,
      company,
      companyDomain: inferred.companyDomain,
      companyStage: "Enriched via URL",
      remoteStatus: "Remote",
      location: "US Remote",
      salaryMin: 220,
      salaryMax: 270,
      equityNote: "+ equity",
      matchScore: 91,
      discoveredAgo: "Just now",
      source: inferred.source,
      applyUrl: inferred.applyUrl,
      status: "inbox",
      recommendedResume: "Staff Systems Engineer",
      warmPathsCount: 1,
      warmPathHighlight: `Checking LinkedIn graph for ${company}`,
      agentSummary: `Auto-enriched from ${inferred.source} URL · strong TypeScript/product systems overlap and target comp fit.`,
      agentRationale: `Scored 91% after parsing ${inferred.applyUrl}. Role scope aligns closely with Alex Rivera's Staff Systems Engineer profile and preferred compensation band.`,
      matchStrengths: [
        "Parsed requirements match core TypeScript, React, and systems architecture background",
        "Estimated compensation aligns with your $215k target floor",
      ],
      matchGaps: [
        "Warm intro paths are still enriching from LinkedIn graph",
      ],
      description: `Imported role from ${inferred.applyUrl}. Orion extracted core engineering scope, estimated salary band, and mapped your best-fit resume variant.`,
      responsibilities: [
        "Lead end-to-end architecture and shipping velocity across core product surfaces",
        "Collaborate closely with design and engineering leadership on technical direction",
      ],
      requirements: [
        "6+ years building high-craft production web applications and distributed systems",
        "Deep TypeScript, React, and API design fluency",
      ],
      skills: ["TypeScript", "React", "Next.js", "Systems", "Product Eng"],
    };

    setJobs((prev) => [newJob, ...prev]);
    setStatusTab("inbox");
    setNewJobUrl("");
    setNewJobCompany("");
    setNewJobTitle("");
    setAddUrlOpen(false);
    setSelectedJobId(newJob.id);
  }

  function handleRunScan() {
    setScanning(true);
    setTimeout(() => setScanning(false), 900);
  }

  function handleSubmitFeedback({
    job,
    sentiment,
    userScore,
    tags,
    note,
  }: {
    job: DiscoveredJob;
    sentiment: FeedbackSentiment;
    userScore: number;
    tags: string[];
    note: string;
  }) {
    const scorePart = `User fit ${userScore}% (agent ${job.matchScore}%)`;
    const tagSummary = tags.length > 0 ? tags.join(", ") : "";
    const detailPart = note
      ? tagSummary
        ? `${tagSummary} — ${note}`
        : note
      : tagSummary
        ? `${sentiment === "positive" ? "Prioritize" : "Deprioritize"}: ${tagSummary}`
        : sentiment === "positive"
          ? `More roles like ${job.company} · ${job.title}`
          : `Less like ${job.company} · ${job.title}`;
    const memorySummary = detailPart
      ? `${scorePart} · ${detailPart}`
      : scorePart;

    const next: AgentFeedbackEntry = {
      id: `mem-${feedbackSeqRef.current++}`,
      jobId: job.id,
      jobLabel: `${job.company} · ${job.title}`,
      sentiment,
      userScore,
      agentScore: job.matchScore,
      tags,
      note,
      memorySummary,
      createdAtLabel: "Just now",
    };

    setMemory((prev) => [next, ...prev]);
  }

  const remoteLabel =
    remotes.length === 0
      ? "Remote"
      : remotes.length === 1
        ? remotes[0]
        : `Remote · ${remotes.length}`;

  const locationLabel =
    locationFilter === "all"
      ? "Location"
      : (locationOptions.find((o) => o.value === locationFilter)?.label ??
        "Location");

  const compLabel = compRange ? `$${compRange[0]}k–$${compRange[1]}k` : "Comp";

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Toolbar matching PipelineToolbar with visible filter dropdowns */}
      <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2 md:px-6">
        {/* Left: Search + visible individual filter dropdowns */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full max-w-[200px]">
            <SearchMd
              className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground/70"
              strokeWidth={1.6}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search..."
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

          {/* Remote status dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger className={triggerClass(remotes.length > 0)}>
              <span>{remoteLabel}</span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-36">
              {REMOTE_FILTERS.map((status) => (
                <DropdownMenuCheckboxItem
                  key={status}
                  checked={remotes.includes(status)}
                  onCheckedChange={() => toggleRemote(status)}
                  className="cursor-pointer text-xs"
                >
                  {status}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Location dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className={triggerClass(locationFilter !== "all")}
            >
              <span>{locationLabel}</span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-40">
              <DropdownMenuRadioGroup
                value={locationFilter}
                onValueChange={(next) => {
                  if (next) setLocationFilter(next);
                }}
              >
                {locationOptions.map((opt) => (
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

          {/* Comp double-sided slider dropdown */}
          <Popover>
            <PopoverTrigger
              className={cn(
                triggerClass(compRange !== null),
                compRange !== null && "font-mono tabular-nums"
              )}
            >
              <span>{compLabel}</span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 space-y-3 p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Salary range
                </span>
                <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                  ${sliderMin}k – ${sliderMax}k
                </span>
              </div>

              <Slider.Root
                min={COMP_MIN}
                max={COMP_MAX}
                step={COMP_STEP}
                minStepsBetweenValues={2}
                value={[sliderMin, sliderMax]}
                onValueChange={(next) => {
                  if (Array.isArray(next) && next.length === 2) {
                    const [lo, hi] = next;
                    const isDefault = lo <= COMP_MIN && hi >= COMP_MAX;
                    setCompRange(isDefault ? null : [lo, hi]);
                  }
                }}
              >
                <Slider.Control className="flex w-full touch-none items-center py-2 select-none">
                  <Slider.Track className="relative h-1 w-full rounded-full bg-muted">
                    <Slider.Indicator className="rounded-full bg-primary" />
                    <Slider.Thumb
                      index={0}
                      aria-label="Minimum salary"
                      className="size-3.5 cursor-grab rounded-full border-2 border-primary bg-background shadow-xs transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-110 active:cursor-grabbing"
                    />
                    <Slider.Thumb
                      index={1}
                      aria-label="Maximum salary"
                      className="size-3.5 cursor-grab rounded-full border-2 border-primary bg-background shadow-xs transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-110 active:cursor-grabbing"
                    />
                  </Slider.Track>
                </Slider.Control>
              </Slider.Root>

              <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground tabular-nums">
                <span>${COMP_MIN}k</span>
                {compRange ? (
                  <button
                    type="button"
                    onClick={() => setCompRange(null)}
                    className="cursor-pointer tracking-wider text-primary uppercase hover:underline"
                  >
                    Reset
                  </button>
                ) : null}
                <span>${COMP_MAX}k</span>
              </div>
            </PopoverContent>
          </Popover>

          {/* Threshold dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                triggerClass(scoreThreshold !== 80),
                "font-mono tabular-nums"
              )}
            >
              <span>≥{scoreThreshold}%</span>
              <ChevronDown className="size-3 opacity-70" strokeWidth={1.8} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-36">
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
                    ≥{val}% match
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

        {/* Right: + Add URL + Autopilot/Memory + segmented view toggle */}
        <div className="flex items-center gap-2">
          <Dialog open={addUrlOpen} onOpenChange={setAddUrlOpen}>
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
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base">
                  Add job from URL
                </DialogTitle>
                <DialogDescription>
                  Paste a Greenhouse, Ashby, Lever, or company careers URL to
                  auto-enrich and score it into your inbox.
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleAddJobByUrl} className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Job URL
                  </span>
                  <input
                    type="url"
                    required
                    autoFocus
                    value={newJobUrl}
                    onChange={(e) => setNewJobUrl(e.target.value)}
                    placeholder="https://boards.greenhouse.io/openai/jobs/..."
                    className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
                  />
                </label>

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

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setAddUrlOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!newJobUrl.trim()}
                  >
                    Enrich &amp; score
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>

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
                  cadence === "Manual" ? "bg-muted-foreground/60" : "bg-primary"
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
                  Autopilot &amp; Memory
                </DialogTitle>
                <DialogDescription>
                  {cadence === "Manual"
                    ? "Manual scans only"
                    : cadence === "Daily"
                      ? "Cron runs daily at 6:00 AM"
                      : "Cron runs every 6h (next in 5h 18m)"}{" "}
                  · Threshold ≥{scoreThreshold}% ·{" "}
                  {enabledSources.length}/{JOB_SOURCE_OPTIONS.length} sources.
                </DialogDescription>
              </DialogHeader>

              {/* Run scan summary bar */}
              <div className="flex items-center justify-between rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs">
                <span className="text-muted-foreground">
                  Last run 42m ago · 148 evaluated →{" "}
                  <span className="font-mono font-medium text-foreground tabular-nums">
                    {counts.inbox}
                  </span>{" "}
                  matched
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={scanning}
                  onClick={handleRunScan}
                  className="gap-1"
                >
                  <RefreshCw01
                    className={cn("size-3", scanning && "animate-spin")}
                    strokeWidth={1.7}
                  />
                  {scanning ? "Scanning" : "Run now"}
                </Button>
              </div>

              {/* Editable Cadence & Sources */}
              <div className="space-y-3 rounded-md border border-border/60 bg-card/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                    Scan cadence
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Autopilot scan cadence"
                    className="inline-flex rounded-md bg-muted/60 p-0.5"
                  >
                    {AUTOPILOT_CADENCES.map((opt) => {
                      const active = cadence === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setCadence(opt)}
                          className={cn(
                            "cursor-pointer rounded-[4px] px-2 py-1 text-[11px] transition-colors",
                            active
                              ? "bg-card font-medium text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-border/50 pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                      Job sources
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {enabledSources.length} active
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {JOB_SOURCE_OPTIONS.map((source) => {
                      const active = enabledSources.includes(source);
                      return (
                        <button
                          key={source}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleJobSource(source)}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1 rounded-sm border px-2 py-1 text-[11px] transition-colors",
                            active
                              ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                              : "border-border/70 bg-transparent text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {active && (
                            <Check
                              className="size-2.5 text-primary"
                              strokeWidth={2.2}
                            />
                          )}
                          <span>{source}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Editable & Deletable Agent Memory */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                    Agent memory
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
                  <div className="quiet-scrollbar max-h-56 divide-y divide-border/50 overflow-y-auto">
                    {memory.map((entry) => {
                      const isEditing = editingMemoryId === entry.id;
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
                                    "cursor-pointer rounded-sm border px-2 py-0.5 text-[11px] transition-colors",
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
                                    "cursor-pointer rounded-sm border px-2 py-0.5 text-[11px] transition-colors",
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
                                </span>
                                <div className="flex items-center gap-1">
                                  <span className="mr-1 text-[11px] text-muted-foreground">
                                    {entry.createdAtLabel}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="Edit memory rule"
                                    onClick={() => handleStartEditMemory(entry)}
                                    className="cursor-pointer rounded p-1 text-muted-foreground/70 opacity-60 transition-opacity group-hover/mem:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
                                  >
                                    <Edit03
                                      className="size-3"
                                      strokeWidth={1.7}
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Delete memory rule"
                                    onClick={() => handleDeleteMemory(entry.id)}
                                    className="cursor-pointer rounded p-1 text-muted-foreground/70 opacity-60 transition-opacity group-hover/mem:opacity-100 hover:bg-muted hover:text-destructive focus-visible:opacity-100"
                                  >
                                    <Trash01
                                      className="size-3"
                                      strokeWidth={1.7}
                                    />
                                  </button>
                                </div>
                              </div>
                              <p className="leading-relaxed text-muted-foreground">
                                {entry.memorySummary}
                              </p>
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

      {/* Full-bleed scannable inbox list */}
      <div className="quiet-scrollbar min-h-0 flex-1 overflow-y-auto">
        {filteredJobs.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-1.5 px-4 text-center">
            <Inbox01
              className="size-6 text-muted-foreground/40"
              strokeWidth={1.4}
            />
            <p className="text-xs font-medium text-foreground/90">
              No roles here
            </p>
            <p className="text-xs text-muted-foreground">
              Adjust filters or threshold to see more matches.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {filteredJobs.map((job) => {
              const inPipeline = job.status === "pipeline";
              const isSelected = selectedJobId === job.id;
              const trained = memory.some((m) => m.jobId === job.id);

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
                  {/* Quiet mono match score */}
                  <span
                    className={cn(
                      "w-10 shrink-0 font-mono text-xs tabular-nums",
                      job.matchScore >= 92
                        ? "font-medium text-primary"
                        : "text-muted-foreground/80"
                    )}
                    title={`Agent match: ${job.matchScore}%`}
                  >
                    {job.matchScore}%
                  </span>

                  {/* Main 3-line quiet row */}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13.5px] font-medium text-foreground">
                        {job.title}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {job.company}
                      </span>
                      {trained && (
                        <span
                          className="size-1.5 shrink-0 rounded-full bg-primary"
                          title="Feedback saved to agent memory"
                        />
                      )}
                    </div>

                    <p className="line-clamp-1 text-xs text-muted-foreground/75">
                      {job.agentSummary}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-1.5 pt-0.5 text-[11px] text-muted-foreground/80">
                      <span className="font-mono tabular-nums">
                        ${job.salaryMin}k–${job.salaryMax}k
                      </span>
                      <span className="opacity-40">·</span>
                      <span>{job.remoteStatus}</span>
                      <span className="opacity-40">·</span>
                      <span>{job.location}</span>
                      {job.warmPathsCount > 0 && (
                        <>
                          <span className="opacity-40">·</span>
                          <span className="text-primary/90">
                            {job.warmPathsCount} warm{" "}
                            {job.warmPathsCount === 1 ? "path" : "paths"}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: Age + quiet Dismiss + Add to Pipeline (+) */}
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="mr-2 hidden font-mono text-[11px] text-muted-foreground/65 sm:inline">
                      {job.discoveredAgo}
                    </span>

                    {job.status === "dismissed" && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        aria-label={`Restore ${job.title} to inbox`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRestore(job.id);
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
                                handleDismiss(job.id);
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
                                : `Add ${job.title} to pipeline`
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTogglePipeline(job.id);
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
                          : "Add to pipeline"}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Slide-up Job Details & Agent Feedback Drawer */}
      <JobSwipeUpDrawer
        job={selectedJob}
        onClose={() => setSelectedJobId(null)}
        onTogglePipeline={handleTogglePipeline}
        onDismiss={handleDismiss}
        onRestore={handleRestore}
        feedbackEntries={memory}
        onSubmitFeedback={handleSubmitFeedback}
      />

      {/* Quiet bottom-left toast when promoting a job to Pipeline */}
      <AnimatePresence>
        {pipelineToast ? (
          <motion.div
            key={pipelineToast.id}
            role="status"
            aria-live="polite"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
            className="fixed bottom-5 left-5 z-[110] flex items-center gap-3 rounded-md border border-border bg-popover/95 px-3.5 py-2 text-xs shadow-lg backdrop-blur-md"
          >
            <span className="size-1.5 shrink-0 rounded-full bg-primary" />
            <span className="text-foreground">
              Added{" "}
              <span className="font-medium">{pipelineToast.company}</span> to
              Pipeline
            </span>
            <Link
              href={pipelineToast.href}
              className="font-medium text-primary hover:underline"
            >
              View in Pipeline →
            </Link>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setPipelineToast(null)}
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
