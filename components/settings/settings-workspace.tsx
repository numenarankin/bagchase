"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  bagchaseHref,
  CANDIDATE_PROFILE,
  CANONICAL_RESUME_VARIANTS,
} from "@/lib/bagchase/canonical";
import { cn } from "@/lib/utils";

type SettingsTab = "profile" | "gmail" | "linkedin" | "autopilot" | "autonomy";
type WorkMode = "Remote" | "Hybrid" | "On-site";
type GmailScope = "read-only" | "draft-creation" | "full-send";
type SyncCadence = "Every 6h" | "Daily" | "Manual";
type AutonomyMode = "ask" | "auto";

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "profile", label: "Profile" },
  { id: "gmail", label: "Gmail" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "autopilot", label: "Autopilot" },
  { id: "autonomy", label: "Autonomy" },
];

const WORK_MODES: WorkMode[] = ["Remote", "Hybrid", "On-site"];
const CADENCE_OPTIONS: SyncCadence[] = ["Every 6h", "Daily", "Manual"];
const MATCH_PRESETS = [75, 80, 85, 90] as const;

const GMAIL_SCOPES: {
  id: GmailScope;
  label: string;
  description: string;
}[] = [
  {
    id: "read-only",
    label: "Read-only sync",
    description: "Ingest recruiting threads and timeline events without writing.",
  },
  {
    id: "draft-creation",
    label: "Draft creation",
    description: "Sync threads and save AI-drafted follow-ups in Gmail drafts.",
  },
  {
    id: "full-send",
    label: "Full send",
    description: "Send replies and schedule follow-ups directly from BagChase.",
  },
];

const INITIAL_GMAIL_LABELS = [
  { id: "recruiting", name: "Recruiting", enabled: true },
  { id: "interviews", name: "Interviews", enabled: true },
  { id: "offers", name: "Offers", enabled: true },
  { id: "warm-intros", name: "Warm Intros", enabled: true },
  { id: "rejections", name: "Rejections", enabled: false },
];

const INITIAL_JOB_SOURCES = [
  { id: "greenhouse", name: "Greenhouse", kind: "Direct ATS", enabled: true },
  { id: "ashby", name: "Ashby", kind: "Direct ATS", enabled: true },
  { id: "lever", name: "Lever", kind: "Direct ATS", enabled: true },
  {
    id: "yc",
    name: "YC Work at a Startup",
    kind: "Startup board",
    enabled: true,
  },
  { id: "linkedin", name: "LinkedIn", kind: "Listings + network", enabled: false },
];

const AUTONOMY_ACTIONS: {
  id: "moveCards" | "draftReplies" | "tailorResumes" | "logMemory";
  label: string;
  description: string;
}[] = [
  {
    id: "moveCards",
    label: "Move Kanban cards",
    description:
      "Advance or update Pipeline stages when recruiter threads signal progress.",
  },
  {
    id: "draftReplies",
    label: "Draft follow-up replies",
    description:
      "Prepare contextual follow-ups in your voice for incoming or quiet threads.",
  },
  {
    id: "tailorResumes",
    label: "Generate tailored resumes",
    description:
      "Create role-specific resume variants when high-match listings arrive.",
  },
  {
    id: "logMemory",
    label: "Log memory rules",
    description:
      "Record preferences and dealbreakers learned from job triage feedback.",
  },
];

function parseSettingsTab(raw: string | null): SettingsTab {
  if (
    raw === "profile" ||
    raw === "gmail" ||
    raw === "linkedin" ||
    raw === "autopilot" ||
    raw === "autonomy"
  ) {
    return raw;
  }
  return "profile";
}

function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 py-4 sm:grid-cols-[240px_1fr] sm:items-center sm:gap-8">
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

export function SettingsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawUrlTab = searchParams.get("tab");
  const urlTab = parseSettingsTab(rawUrlTab);

  // Optimistic local tab switch that stays synced whenever the URL query param changes
  const [optimisticTab, setOptimisticTab] = useState<{
    from: string | null;
    tab: SettingsTab;
  } | null>(null);
  const activeTab =
    optimisticTab && optimisticTab.from === rawUrlTab
      ? optimisticTab.tab
      : urlTab;

  // Quiet "Saved" feedback indicator
  const [savedVisible, setSavedVisible] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  function handleTabChange(next: SettingsTab) {
    setOptimisticTab({ from: rawUrlTab, tab: next });
    router.replace(bagchaseHref.settings(next), { scroll: false });
  }

  // Profile state
  const [candidateName, setCandidateName] = useState<string>(
    CANDIDATE_PROFILE.name
  );
  const [candidateEmail, setCandidateEmail] = useState<string>(
    CANDIDATE_PROFILE.email
  );
  const [location, setLocation] = useState<string>(CANDIDATE_PROFILE.location);
  const [workMode, setWorkMode] = useState<WorkMode>("Remote");
  const [compFloorK, setCompFloorK] = useState<string>(
    String(Math.round(CANDIDATE_PROFILE.compFloor / 1000))
  );
  const [defaultVariantId, setDefaultVariantId] = useState<string>(
    CANONICAL_RESUME_VARIANTS[0].id
  );

  // Gmail state
  const [gmailConnected, setGmailConnected] = useState(true);
  const [gmailScope, setGmailScope] = useState<GmailScope>("draft-creation");
  const [gmailLabels, setGmailLabels] = useState(INITIAL_GMAIL_LABELS);
  const [autoDetectStage, setAutoDetectStage] = useState(true);

  // LinkedIn (Unipile / GTM) state
  const [unipileApiKey, setUnipileApiKey] = useState(
    "unp_live_9f4a2c8e1d7b3a6042e9"
  );
  const [showUnipileKey, setShowUnipileKey] = useState(false);
  const [gtmApiKey, setGtmApiKey] = useState("gtm_prod_4b7e91c0a3f582d16e4c");
  const [showGtmKey, setShowGtmKey] = useState(false);
  const [linkedinCadence, setLinkedinCadence] =
    useState<SyncCadence>("Every 6h");
  const [autoDiscoverWarmPaths, setAutoDiscoverWarmPaths] = useState(true);

  // Autopilot & Sources state
  const [autopilotCadence, setAutopilotCadence] =
    useState<SyncCadence>("Every 6h");
  const [matchThreshold, setMatchThreshold] = useState<number>(80);
  const [jobSources, setJobSources] = useState(INITIAL_JOB_SOURCES);

  // Agent Autonomy state
  const [autonomy, setAutonomy] = useState<
    Record<"moveCards" | "draftReplies" | "tailorResumes" | "logMemory", AutonomyMode>
  >({
    moveCards: "ask",
    draftReplies: "auto",
    tailorResumes: "ask",
    logMemory: "auto",
  });

  const selectedVariant =
    CANONICAL_RESUME_VARIANTS.find((v) => v.id === defaultVariantId) ??
    CANONICAL_RESUME_VARIANTS[0];

  const parsedCompK = Number.parseInt(compFloorK, 10);
  const compAnnualDisplay =
    Number.isFinite(parsedCompK) && parsedCompK > 0
      ? `$${parsedCompK}k / yr`
      : "Unset";

  const askCount = Object.values(autonomy).filter((m) => m === "ask").length;
  const autoCount = Object.values(autonomy).filter((m) => m === "auto").length;

  return (
    <div className="flex flex-1 flex-col gap-6 pb-10">
      {/* Header */}
      <div className="max-w-2xl pt-2">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          Manage your candidate profile, connected accounts, discovery cadence,
          and Orion autonomy.
        </p>
      </div>

      {/* Hairline Underline Tabs + Quiet Saved Feedback */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4 border-b border-border/70">
          <div
            role="tablist"
            aria-label="Settings sections"
            className="flex items-center gap-5 overflow-x-auto sm:gap-6"
          >
            {SETTINGS_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTabChange(tab.id)}
                  className={cn(
                    "-mb-px shrink-0 cursor-pointer border-b-2 px-0.5 pb-2.5 text-[13px] font-medium transition-colors",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab.label}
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
            <span>Saved</span>
          </div>
        </div>

        {/* PROFILE TAB */}
        {activeTab === "profile" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <SettingRow
              label="Candidate name"
              hint="Shown on tailored resumes, outreach drafts, and workspace header."
            >
              <Input
                value={candidateName}
                onChange={(e) => {
                  setCandidateName(e.target.value);
                  notifySaved();
                }}
                aria-label="Candidate name"
                className="max-w-sm rounded-[0.15rem] border-border/70 text-[13px]"
              />
            </SettingRow>

            <SettingRow
              label="Email address"
              hint="Primary reply-to identity for recruiter correspondence."
            >
              <Input
                type="email"
                value={candidateEmail}
                onChange={(e) => {
                  setCandidateEmail(e.target.value);
                  notifySaved();
                }}
                aria-label="Email address"
                className="max-w-sm rounded-[0.15rem] border-border/70 font-mono text-xs"
              />
            </SettingRow>

            <SettingRow
              label="Location"
              hint="Used for commute filtering and timezone matching."
            >
              <Input
                value={location}
                onChange={(e) => {
                  setLocation(e.target.value);
                  notifySaved();
                }}
                aria-label="Location"
                className="max-w-sm rounded-[0.15rem] border-border/70 text-[13px]"
              />
            </SettingRow>

            <SettingRow
              label="Preferred work mode"
              hint="Default filter applied to overnight discovery and role scoring."
            >
              <SegmentedChoice
                ariaLabel="Preferred work mode"
                options={WORK_MODES}
                value={workMode}
                onChange={(next) => {
                  setWorkMode(next);
                  notifySaved();
                }}
              />
            </SettingRow>

            <SettingRow
              label="Comp floor"
              hint="Minimum annual base compensation considered a strong match."
            >
              <div className="flex items-center gap-3">
                <div className="relative flex w-36 items-center">
                  <span className="pointer-events-none absolute left-2.5 font-mono text-xs text-muted-foreground">
                    $
                  </span>
                  <Input
                    type="number"
                    min={50}
                    max={999}
                    step={5}
                    value={compFloorK}
                    onChange={(e) => {
                      setCompFloorK(e.target.value);
                      notifySaved();
                    }}
                    aria-label="Compensation floor in thousands"
                    className="rounded-[0.15rem] border-border/70 pl-6 pr-7 font-mono text-xs tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-2.5 font-mono text-xs text-muted-foreground">
                    k
                  </span>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {compAnnualDisplay}
                </span>
              </div>
            </SettingRow>

            <SettingRow
              label="Default resume variant"
              hint="Base resume pre-selected when tailoring or attaching in Inbox."
            >
              <Select
                value={defaultVariantId}
                onValueChange={(val) => {
                  if (val) {
                    setDefaultVariantId(val);
                    notifySaved();
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Default resume variant"
                  className="w-full max-w-sm rounded-[0.15rem] border-border/70 text-[13px]"
                >
                  <SelectValue>
                    <span className="flex items-center gap-2">
                      <span>{selectedVariant.name}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {selectedVariant.version}
                      </span>
                    </span>
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {CANONICAL_RESUME_VARIANTS.map((variant) => (
                    <SelectItem key={variant.id} value={variant.id}>
                      <span>{variant.name}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {variant.version}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
          </div>
        )}

        {/* GMAIL TAB */}
        {activeTab === "gmail" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <SettingRow
              label="Connected account"
              hint="OAuth sync powers recruiter thread detection and quick replies."
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      "size-2 rounded-full",
                      gmailConnected ? "bg-primary" : "bg-muted-foreground/40"
                    )}
                  />
                  <span className="font-mono text-xs text-foreground">
                    {CANDIDATE_PROFILE.email}
                  </span>
                  <span
                    className={cn(
                      "font-mono text-[10px] uppercase tracking-widest",
                      gmailConnected
                        ? "text-primary"
                        : "text-muted-foreground/75"
                    )}
                  >
                    {gmailConnected ? "Connected" : "Disconnected"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setGmailConnected((prev) => !prev);
                    notifySaved();
                  }}
                  className={cn(
                    "cursor-pointer rounded-[0.15rem] border px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-widest transition-colors",
                    gmailConnected
                      ? "border-border/70 text-muted-foreground hover:border-destructive/50 hover:text-destructive"
                      : "border-primary/70 bg-primary/10 text-primary hover:bg-primary/15"
                  )}
                >
                  {gmailConnected ? "Disconnect" : "Connect Gmail"}
                </button>
              </div>
            </SettingRow>

            <SettingRow
              label="Permission scope"
              hint="Control whether BagChase only reads, prepares drafts, or sends mail."
            >
              <div className="space-y-2">
                {GMAIL_SCOPES.map((scope) => {
                  const active = gmailScope === scope.id;
                  return (
                    <button
                      key={scope.id}
                      type="button"
                      disabled={!gmailConnected}
                      onClick={() => {
                        setGmailScope(scope.id);
                        notifySaved();
                      }}
                      className={cn(
                        "flex w-full cursor-pointer items-start justify-between gap-4 rounded-[0.15rem] border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                        active
                          ? "border-primary/70 bg-primary/[0.06]"
                          : "border-border/60 hover:border-border"
                      )}
                    >
                      <div className="space-y-0.5">
                        <div
                          className={cn(
                            "text-[13px] font-medium",
                            active ? "text-foreground" : "text-foreground/85"
                          )}
                        >
                          {scope.label}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {scope.description}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "mt-0.5 font-mono text-[10px] uppercase tracking-widest",
                          active ? "text-primary" : "text-transparent"
                        )}
                      >
                        Active
                      </span>
                    </button>
                  );
                })}
              </div>
            </SettingRow>

            <SettingRow
              label="Synced labels"
              hint="Choose which Gmail labels mirror into your BagChase Inbox."
            >
              <div className="divide-y divide-border/40">
                {gmailLabels.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span className="text-[13px] text-foreground">
                      {item.name}
                    </span>
                    <Switch
                      checked={item.enabled}
                      disabled={!gmailConnected}
                      aria-label={`Sync ${item.name} label`}
                      onCheckedChange={(checked) => {
                        setGmailLabels((prev) =>
                          prev.map((l) =>
                            l.id === item.id ? { ...l, enabled: checked } : l
                          )
                        );
                        notifySaved();
                      }}
                    />
                  </div>
                ))}
              </div>
            </SettingRow>

            <SettingRow
              label="Auto-detect stage updates"
              hint="Flag interview invites, take-homes, and offers to update Pipeline cards."
            >
              <div className="flex items-center justify-between gap-4">
                <span className="font-mono text-[11px] text-muted-foreground">
                  {autoDetectStage
                    ? "Enabled · scans incoming recruiter replies"
                    : "Paused · manual stage updates only"}
                </span>
                <Switch
                  checked={autoDetectStage}
                  disabled={!gmailConnected}
                  aria-label="Auto-detect stage updates"
                  onCheckedChange={(checked) => {
                    setAutoDetectStage(checked);
                    notifySaved();
                  }}
                />
              </div>
            </SettingRow>
          </div>
        )}

        {/* LINKEDIN TAB */}
        {activeTab === "linkedin" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <SettingRow
              label="Unipile API key"
              hint="Powers LinkedIn connection graph sync and direct message logging."
            >
              <div className="space-y-2">
                <div className="flex max-w-md items-center gap-2">
                  <div className="relative flex-1">
                    <Input
                      type={showUnipileKey ? "text" : "password"}
                      value={unipileApiKey}
                      onChange={(e) => {
                        setUnipileApiKey(e.target.value);
                        notifySaved();
                      }}
                      placeholder="unp_live_..."
                      aria-label="Unipile API key"
                      className="rounded-[0.15rem] border-border/70 pr-9 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUnipileKey((prev) => !prev)}
                      aria-label={
                        showUnipileKey
                          ? "Hide Unipile API key"
                          : "Show Unipile API key"
                      }
                      className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {showUnipileKey ? (
                        <EyeOffIcon className="size-3.5" />
                      ) : (
                        <EyeIcon className="size-3.5" />
                      )}
                    </button>
                  </div>
                  <span
                    className={cn(
                      "font-mono text-[10px] uppercase tracking-widest",
                      unipileApiKey.trim()
                        ? "text-primary"
                        : "text-muted-foreground/70"
                    )}
                  >
                    {unipileApiKey.trim() ? "Active" : "Unset"}
                  </span>
                </div>
              </div>
            </SettingRow>

            <SettingRow
              label="GTM API key"
              hint="Enriches hiring manager roles, company headcount, and warm bridges."
            >
              <div className="flex max-w-md items-center gap-2">
                <div className="relative flex-1">
                  <Input
                    type={showGtmKey ? "text" : "password"}
                    value={gtmApiKey}
                    onChange={(e) => {
                      setGtmApiKey(e.target.value);
                      notifySaved();
                    }}
                    placeholder="gtm_prod_..."
                    aria-label="GTM API key"
                    className="rounded-[0.15rem] border-border/70 pr-9 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGtmKey((prev) => !prev)}
                    aria-label={
                      showGtmKey ? "Hide GTM API key" : "Show GTM API key"
                    }
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showGtmKey ? (
                      <EyeOffIcon className="size-3.5" />
                    ) : (
                      <EyeIcon className="size-3.5" />
                    )}
                  </button>
                </div>
                <span
                  className={cn(
                    "font-mono text-[10px] uppercase tracking-widest",
                    gtmApiKey.trim()
                      ? "text-primary"
                      : "text-muted-foreground/70"
                  )}
                >
                  {gtmApiKey.trim() ? "Active" : "Unset"}
                </span>
              </div>
            </SettingRow>

            <SettingRow
              label="Sync cadence"
              hint="How often Unipile refreshes 1st- and 2nd-degree connections."
            >
              <SegmentedChoice
                ariaLabel="LinkedIn sync cadence"
                options={CADENCE_OPTIONS}
                value={linkedinCadence}
                onChange={(next) => {
                  setLinkedinCadence(next);
                  notifySaved();
                }}
              />
            </SettingRow>

            <SettingRow
              label="Auto-discover warm paths"
              hint="Surface mutual bridges whenever a company enters Jobs or Pipeline."
            >
              <div className="flex items-center justify-between gap-4">
                <span className="font-mono text-[11px] text-muted-foreground">
                  {autoDiscoverWarmPaths
                    ? "Enabled · highlights bridges on job cards"
                    : "Off · run lookup manually in Network"}
                </span>
                <Switch
                  checked={autoDiscoverWarmPaths}
                  aria-label="Auto-discover warm paths"
                  onCheckedChange={(checked) => {
                    setAutoDiscoverWarmPaths(checked);
                    notifySaved();
                  }}
                />
              </div>
            </SettingRow>
          </div>
        )}

        {/* AUTOPILOT TAB */}
        {activeTab === "autopilot" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <SettingRow
              label="Cron cadence"
              hint="Schedule for background job discovery and match scoring."
            >
              <SegmentedChoice
                ariaLabel="Autopilot cron cadence"
                options={CADENCE_OPTIONS}
                value={autopilotCadence}
                onChange={(next) => {
                  setAutopilotCadence(next);
                  notifySaved();
                }}
              />
            </SettingRow>

            <SettingRow
              label="Minimum match threshold"
              hint="Only surface overnight roles scoring at or above this threshold."
            >
              <div className="max-w-md space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <input
                    type="range"
                    min={75}
                    max={90}
                    step={1}
                    value={matchThreshold}
                    aria-label="Minimum match threshold"
                    onChange={(e) => {
                      setMatchThreshold(Number(e.target.value));
                      notifySaved();
                    }}
                    className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary"
                  />
                  <span className="min-w-14 text-right font-mono text-xs font-medium tabular-nums text-primary">
                    ≥ {matchThreshold}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {MATCH_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setMatchThreshold(preset);
                        notifySaved();
                      }}
                      className={cn(
                        "cursor-pointer font-mono text-[10px] tabular-nums transition-colors",
                        matchThreshold === preset
                          ? "font-medium text-primary"
                          : "text-muted-foreground/75 hover:text-foreground"
                      )}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>
            </SettingRow>

            <SettingRow
              label="Enabled job sources"
              hint="Boards and ATS feeds scanned during each Autopilot run."
            >
              <div className="divide-y divide-border/40">
                {jobSources.map((source) => (
                  <div
                    key={source.id}
                    className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-[13px] text-foreground">
                        {source.name}
                      </span>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground/75">
                        {source.kind}
                      </span>
                    </div>
                    <Switch
                      checked={source.enabled}
                      aria-label={`Enable ${source.name}`}
                      onCheckedChange={(checked) => {
                        setJobSources((prev) =>
                          prev.map((s) =>
                            s.id === source.id ? { ...s, enabled: checked } : s
                          )
                        );
                        notifySaved();
                      }}
                    />
                  </div>
                ))}
              </div>
            </SettingRow>
          </div>
        )}

        {/* AUTONOMY TAB */}
        {activeTab === "autonomy" && (
          <div className="max-w-3xl text-[13px]">
            <div className="flex items-center justify-between border-b border-border/50 py-3">
              <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Orion human-in-the-loop permissions
              </span>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                <span className="text-foreground">{askCount}</span> ask ·{" "}
                <span className="text-primary">{autoCount}</span> auto-run
              </span>
            </div>

            <div className="divide-y divide-border/50">
              {AUTONOMY_ACTIONS.map((action) => {
                const mode = autonomy[action.id];
                return (
                  <div
                    key={action.id}
                    className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center sm:gap-8"
                  >
                    <div className="space-y-0.5">
                      <div className="font-medium text-foreground">
                        {action.label}
                      </div>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {action.description}
                      </p>
                    </div>

                    <div
                      role="radiogroup"
                      aria-label={action.label}
                      className="inline-flex shrink-0 items-center rounded-[0.15rem] border border-border/70 p-0.5"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === "ask"}
                        onClick={() => {
                          setAutonomy((prev) => ({
                            ...prev,
                            [action.id]: "ask",
                          }));
                          notifySaved();
                        }}
                        className={cn(
                          "cursor-pointer rounded-[0.1rem] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors",
                          mode === "ask"
                            ? "bg-muted font-medium text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        Ask before acting
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === "auto"}
                        onClick={() => {
                          setAutonomy((prev) => ({
                            ...prev,
                            [action.id]: "auto",
                          }));
                          notifySaved();
                        }}
                        className={cn(
                          "cursor-pointer rounded-[0.1rem] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors",
                          mode === "auto"
                            ? "bg-primary/12 font-medium text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        Auto-run
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
