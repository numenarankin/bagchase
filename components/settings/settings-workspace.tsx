"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircleIcon,
  ArrowUpRightIcon,
  CheckIcon,
  KeyRoundIcon,
  Loader2Icon,
  MailIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  UploadIcon,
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
import { bagchaseHref } from "@/lib/bagchase/canonical";
import {
  DISCOVERY_CADENCES,
  formatHourlyEquivalent,
  formatUsd,
  TIMEZONE_OPTIONS,
  WORK_MODE_OPTIONS,
} from "@/lib/config/data";
import type {
  AutonomyMode,
  AutonomySettings,
  DiscoveryCadence,
  GmailLabelOption,
  GmailScope,
  JobSourceConfig,
  SettingsTab,
  SettingsWorkspaceHydration,
  WorkModeOption,
} from "@/lib/config/types";
import { cn } from "@/lib/utils";

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "profile", label: "Profile" },
  { id: "gmail", label: "Gmail" },
  { id: "integrations", label: "Integrations" },
  { id: "autopilot", label: "Autopilot" },
  { id: "autonomy", label: "Autonomy" },
];

const MATCH_PRESETS = [70, 75, 80, 85] as const;

const GMAIL_SCOPES: {
  id: GmailScope;
  label: string;
  description: string;
}[] = [
  {
    id: "read-only",
    label: "Read-only sync",
    description:
      "Ingest recruiting threads, detect replies & auto-stop sequences without writing.",
  },
  {
    id: "draft-creation",
    label: "Draft creation",
    description:
      "Sync threads and save AI-drafted replies and outreach in Gmail drafts.",
  },
  {
    id: "full-send",
    label: "Full send",
    description:
      "Send approved 1-click outbound drafts and staggered sequence follow-ups via Composio Gmail.",
  },
];

const AUTONOMY_ACTIONS: {
  id: keyof AutonomySettings;
  label: string;
  description: string;
}[] = [
  {
    id: "moveCards",
    label: "Move Pipeline cards",
    description:
      "Advance Pipeline stages when Gmail replies signal interviews, scheduling, or offers.",
  },
  {
    id: "draftReplies",
    label: "Draft follow-up replies",
    description:
      "Pre-draft contextual replies in your voice for incoming recruiter or executive threads.",
  },
  {
    id: "prepareOutboundQueue",
    label: "Pre-draft outbound review queue",
    description:
      "Auto-enrich high-fit roles (Exa + Hunter.io) and prepare Touch 1–3 drafts for your 1-click review.",
  },
  {
    id: "tailorResumes",
    label: "Generate tailored resumes",
    description:
      "Prepare role-specific tailored resume diffs when high-match opportunities arrive.",
  },
  {
    id: "logMemory",
    label: "Consolidate job-matching memory",
    description:
      "Distill recurring job feedback into active job-matching memory rules.",
  },
  {
    id: "learnStyleFromEdits",
    label: "Learn outbound voice from edits",
    description:
      "Analyze meaningful edits (>10% diff) to AI drafts and update your Outbound Voice rules.",
  },
];

function parseSettingsTab(raw: string | null): SettingsTab {
  if (raw === "linkedin") return "integrations";
  if (
    raw === "profile" ||
    raw === "gmail" ||
    raw === "integrations" ||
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

type SaveStatus = "idle" | "saving" | "saved" | "error";

export function SettingsWorkspace({
  initialData,
}: {
  initialData: SettingsWorkspaceHydration;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawUrlTab = searchParams.get("tab");
  const urlTab = parseSettingsTab(rawUrlTab);
  const gmailCallbackParam = searchParams.get("gmail");
  const gmailReasonParam = searchParams.get("reason");

  const [optimisticTab, setOptimisticTab] = useState<{
    from: string | null;
    tab: SettingsTab;
  } | null>(null);
  const activeTab =
    optimisticTab && optimisticTab.from === rawUrlTab
      ? optimisticTab.tab
      : urlTab;

  const isSupabaseMode = initialData.persistenceMode === "supabase";

  // Save state
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hasPendingRetry, setHasPendingRetry] = useState(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPatchRef = useRef<Record<string, unknown>>({});

  // Profile state (profiles table)
  const [fullName, setFullName] = useState(initialData.profile.fullName);
  const [replyToEmail, setReplyToEmail] = useState(
    initialData.profile.replyToEmail
  );
  const [headline, setHeadline] = useState(initialData.profile.headline);
  const [location, setLocation] = useState(initialData.profile.location);
  const [timezone, setTimezone] = useState(
    initialData.profile.timezone || "America/Chicago"
  );
  const timezoneOptions = useMemo(() => {
    if (!timezone || TIMEZONE_OPTIONS.includes(timezone)) {
      return TIMEZONE_OPTIONS;
    }
    return [timezone, ...TIMEZONE_OPTIONS];
  }, [timezone]);
  const [defaultResumeVariantId, setDefaultResumeVariantId] = useState(
    initialData.profile.defaultResumeVariantId
  );

  // Synced EA criteria (search_configs table)
  const [workModes, setWorkModes] = useState<WorkModeOption[]>(
    initialData.criteria.workModes
  );
  const [compFloorUsd, setCompFloorUsd] = useState<number>(
    initialData.criteria.compFloorUsd
  );
  const [requiresHealthcare, setRequiresHealthcare] = useState<boolean>(
    initialData.criteria.requiresHealthcare
  );
  const [excludeAgencies, setExcludeAgencies] = useState<boolean>(
    initialData.criteria.excludeAgencies
  );

  // Gmail state (Composio Gmail)
  const [gmail, setGmail] = useState(initialData.gmail);
  const [gmailActionBusy, setGmailActionBusy] = useState(false);
  const [gmailFeedback, setGmailFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(() => {
    if (gmailCallbackParam === "connected") {
      return {
        kind: "success",
        text: "Gmail connected via Composio. Reply detection and auto-stop guardrails are active.",
      };
    }
    if (gmailCallbackParam === "error") {
      return {
        kind: "error",
        text:
          gmailReasonParam ||
          "Gmail OAuth connection did not complete. Please try again.",
      };
    }
    return null;
  });

  // Integrations state (Exa, Hunter, JSearch + spend, LinkedIn CSV)
  const [integrations, setIntegrations] = useState(initialData.integrations);
  const [refreshingIntegrations, setRefreshingIntegrations] = useState(false);
  const [byokDrafts, setByokDrafts] = useState<
    Record<"exa_network" | "hunter" | "jsearch", string>
  >({
    exa_network: "",
    hunter: "",
    jsearch: "",
  });
  const [byokBusy, setByokBusy] = useState<string | null>(null);
  const [byokMessage, setByokMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  // Autopilot state (search_configs table)
  const [discoveryCadence, setDiscoveryCadence] = useState<DiscoveryCadence>(
    initialData.autopilot.discoveryCadence
  );
  const [matchScoreThreshold, setMatchScoreThreshold] = useState<number>(
    initialData.autopilot.matchScoreThreshold
  );
  const [jobSources, setJobSources] = useState<JobSourceConfig[]>(
    initialData.autopilot.jobSources
  );
  const [enableTriggerSourcing, setEnableTriggerSourcing] = useState<boolean>(
    initialData.autopilot.enableTriggerSourcing
  );

  // Autonomy state (search_configs.autonomy_settings)
  const [autonomy, setAutonomy] = useState<AutonomySettings>(
    initialData.autonomy
  );

  async function flushSettingsPatch() {
    const payload = { ...pendingPatchRef.current };
    pendingPatchRef.current = {};
    if (Object.keys(payload).length === 0) {
      setHasPendingRetry(false);
      return;
    }

    if (!isSupabaseMode) {
      setHasPendingRetry(false);
      setSaveStatus("saved");
      if (statusClearRef.current) clearTimeout(statusClearRef.current);
      statusClearRef.current = setTimeout(() => setSaveStatus("idle"), 2000);
      return;
    }

    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok) {
        pendingPatchRef.current = { ...payload, ...pendingPatchRef.current };
        setHasPendingRetry(true);
        setSaveStatus("error");
        setSaveError(
          data.error || `Could not save settings (HTTP ${res.status}).`
        );
        return;
      }
      setHasPendingRetry(false);
      setSaveStatus("saved");
      if (statusClearRef.current) clearTimeout(statusClearRef.current);
      statusClearRef.current = setTimeout(() => setSaveStatus("idle"), 2400);
    } catch {
      pendingPatchRef.current = { ...payload, ...pendingPatchRef.current };
      setHasPendingRetry(true);
      setSaveStatus("error");
      setSaveError("Network error while saving settings. Click Retry to save.");
    }
  }

  function queueSettingsPatch(
    section:
      | "profile"
      | "criteria"
      | "autopilot"
      | "autonomy"
      | "gmail"
      | "integration",
    partial: Record<string, unknown>,
    immediate = false
  ) {
    const currentSection =
      (pendingPatchRef.current[section] as Record<string, unknown> | undefined) ??
      {};
    pendingPatchRef.current = {
      ...pendingPatchRef.current,
      [section]:
        section === "autonomy" ? partial : { ...currentSection, ...partial },
    };

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    if (immediate) {
      void flushSettingsPatch();
    } else {
      debounceTimerRef.current = setTimeout(() => {
        void flushSettingsPatch();
      }, 450);
    }
  }

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (statusClearRef.current) clearTimeout(statusClearRef.current);
    };
  }, []);

  function handleTabChange(next: SettingsTab) {
    setOptimisticTab({ from: rawUrlTab, tab: next });
    router.replace(`/settings?tab=${encodeURIComponent(next)}`, {
      scroll: false,
    });
  }

  async function handleConnectGmail() {
    setGmailActionBusy(true);
    setGmailFeedback(null);
    try {
      const res = await fetch("/api/integrations/gmail/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permissionScope: gmail.permissionScope,
          dailySendLimit: gmail.dailySendLimit,
          returnTo: "/settings?tab=gmail",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        redirectUrl?: string;
        authUrl?: string;
        error?: string;
      };
      const targetUrl = data.redirectUrl || data.authUrl;
      if (res.ok && targetUrl) {
        window.location.assign(targetUrl);
        return;
      }
      setGmailFeedback({
        kind: "error",
        text:
          data.error ||
          `Unable to start Composio Gmail OAuth (HTTP ${res.status}). Add COMPOSIO_API_KEY and COMPOSIO_GMAIL_AUTH_CONFIG_ID in .env.local.`,
      });
    } catch {
      setGmailFeedback({
        kind: "error",
        text: "Could not reach /api/integrations/gmail/connect. Please check your connection and try again.",
      });
    } finally {
      setGmailActionBusy(false);
    }
  }

  async function handleDisconnectGmail() {
    setGmailActionBusy(true);
    setGmailFeedback(null);
    try {
      const res = await fetch("/api/integrations/gmail/disconnect", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setGmailFeedback({
          kind: "error",
          text:
            data.error ||
            `Could not disconnect Gmail integration (HTTP ${res.status}).`,
        });
        return;
      }
      setGmail((prev) => ({
        ...prev,
        status: "disconnected",
        externalEmail: null,
        hasConnectedAccount: false,
      }));
      setGmailFeedback({ kind: "success", text: "Gmail disconnected." });
    } catch {
      setGmailFeedback({
        kind: "error",
        text: "Network error while disconnecting Gmail.",
      });
    } finally {
      setGmailActionBusy(false);
    }
  }

  async function refreshIntegrationStatuses(showFeedback = false) {
    setRefreshingIntegrations(true);
    if (showFeedback) setByokMessage(null);
    try {
      const res = await fetch("/api/integrations/status", {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as {
        gmail?: SettingsWorkspaceHydration["gmail"];
        integrations?: SettingsWorkspaceHydration["integrations"];
        error?: string;
      };
      if (!res.ok) {
        if (showFeedback) {
          setByokMessage({
            kind: "error",
            text:
              data.error ||
              `Could not refresh integration status (HTTP ${res.status}).`,
          });
        }
        return;
      }
      if (data.gmail) setGmail(data.gmail);
      if (data.integrations) setIntegrations(data.integrations);
      if (showFeedback) {
        setByokMessage({
          kind: "success",
          text: "Integration statuses and 7-day JSearch spend refreshed.",
        });
      }
    } catch {
      if (showFeedback) {
        setByokMessage({
          kind: "error",
          text: "Network error while refreshing integration status.",
        });
      }
    } finally {
      setRefreshingIntegrations(false);
    }
  }

  async function savePersonalKey(
    provider: "exa_network" | "hunter" | "jsearch"
  ) {
    const rawKey = byokDrafts[provider].trim();
    if (rawKey.length < 8) return;
    setByokBusy(provider);
    setByokMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          integration: { provider, apiKey: rawKey },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        keyLast4?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setByokMessage({
          kind: "error",
          text:
            data.error ||
            `Failed to save encrypted personal key (HTTP ${res.status}).`,
        });
        return;
      }
      setByokDrafts((prev) => ({ ...prev, [provider]: "" }));
      setByokMessage({
        kind: "success",
        text: `Personal key saved (••••${data.keyLast4 ?? rawKey.slice(-4)}). Raw key is encrypted at rest and never shown again.`,
      });
      await refreshIntegrationStatuses(false);
    } catch {
      setByokMessage({
        kind: "error",
        text: "Network error while saving personal key.",
      });
    } finally {
      setByokBusy(null);
    }
  }

  async function clearPersonalKey(
    provider: "exa_network" | "hunter" | "jsearch"
  ) {
    setByokBusy(provider);
    setByokMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          integration: { provider, clearPersonalKey: true },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setByokMessage({
          kind: "error",
          text:
            data.error ||
            `Failed to clear personal key (HTTP ${res.status}).`,
        });
        return;
      }
      setByokMessage({ kind: "success", text: "Personal key cleared." });
      await refreshIntegrationStatuses(false);
    } catch {
      setByokMessage({
        kind: "error",
        text: "Network error while clearing personal key.",
      });
    } finally {
      setByokBusy(null);
    }
  }

  const selectedVariant =
    initialData.resumeVariants.find((v) => v.id === defaultResumeVariantId) ??
    initialData.resumeVariants[0];

  const askCount = Object.values(autonomy).filter((m) => m === "ask").length;
  const autoCount = Object.values(autonomy).filter((m) => m === "auto").length;
  const gmailConnected = gmail.status === "connected";

  const jsearchSpend = integrations.jsearch.spend;
  const jsearchPct =
    jsearchSpend.limitUsd > 0
      ? Math.min(
          100,
          Math.round((jsearchSpend.currentSpendUsd / jsearchSpend.limitUsd) * 100)
        )
      : 0;

  return (
    <div className="flex flex-1 flex-col gap-6 pb-12">
      {/* Header */}
      <div className="max-w-2xl pt-2">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          Manage your candidate profile, Composio Gmail deliverability, GTM
          enrichment integrations, discovery cadence, and Orion autonomy.
        </p>
      </div>

      {/* Supabase setup banner when unconfigured / signed out */}
      {!isSupabaseMode ? (
        <div className="flex items-start gap-2.5 rounded-[0.15rem] border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-800 dark:text-amber-300">
          <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
          <div>
            <span className="font-medium">Connect Supabase to persist: </span>
            <span>
              {initialData.setupReason ||
                "Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local."}
            </span>
          </div>
        </div>
      ) : null}

      {/* Hairline Underline Tabs + Live Save Status */}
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
                Saved
              </span>
            ) : saveStatus === "error" ? (
              <button
                type="button"
                onClick={() => void flushSettingsPatch()}
                title={saveError ?? "Error saving settings"}
                className="inline-flex cursor-pointer items-center gap-1 text-destructive hover:underline"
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
                  onClick={() => void flushSettingsPatch()}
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

        {/* 1. PROFILE TAB (unified with profiles + search_configs) */}
        {activeTab === "profile" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <SettingRow
              label="Candidate name"
              hint="Shown on tailored resumes, outbound drafts, and workspace header."
            >
              <Input
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  queueSettingsPatch("profile", { fullName: e.target.value });
                }}
                placeholder="Your full name"
                aria-label="Candidate name"
                className="max-w-sm rounded-[0.15rem] border-border/70 text-[13px]"
              />
            </SettingRow>

            <SettingRow
              label="Reply-to email"
              hint="Primary reply-to identity for executive and recruiter correspondence."
            >
              <Input
                type="email"
                value={replyToEmail}
                onChange={(e) => {
                  setReplyToEmail(e.target.value);
                  queueSettingsPatch("profile", {
                    replyToEmail: e.target.value,
                  });
                }}
                placeholder="you@gmail.com"
                aria-label="Reply-to email"
                className="max-w-sm rounded-[0.15rem] border-border/70 font-mono text-xs"
              />
            </SettingRow>

            <SettingRow
              label="Professional headline"
              hint="Short positioning line used in drafts and resume headers."
            >
              <Input
                value={headline}
                onChange={(e) => {
                  setHeadline(e.target.value);
                  queueSettingsPatch("profile", { headline: e.target.value });
                }}
                placeholder="Executive Assistant — C-Suite & Operations"
                aria-label="Professional headline"
                className="max-w-md rounded-[0.15rem] border-border/70 text-[13px]"
              />
            </SettingRow>

            <SettingRow
              label="Location & timezone"
              hint="Used for business-hour Gmail scheduling and remote timezone overlap."
              alignTop
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <Input
                  value={location}
                  onChange={(e) => {
                    setLocation(e.target.value);
                    queueSettingsPatch("profile", { location: e.target.value });
                  }}
                  placeholder="Dallas, TX"
                  aria-label="Location"
                  className="w-56 rounded-[0.15rem] border-border/70 text-[13px]"
                />
                <Select
                  value={timezone}
                  onValueChange={(val) => {
                    if (val) {
                      setTimezone(val);
                      queueSettingsPatch("profile", { timezone: val }, true);
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label="Timezone"
                    className="h-9 w-52 rounded-[0.15rem] border-border/70 font-mono text-xs"
                  >
                    <SelectValue>{timezone}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {timezoneOptions.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </SettingRow>

            <SettingRow
              label="Default resume variant"
              hint="Base resume pre-selected when tailoring or generating browser prompts."
            >
              <div className="flex flex-wrap items-center gap-3">
                {initialData.resumeVariants.length > 0 ? (
                  <Select
                    value={selectedVariant?.id ?? ""}
                    onValueChange={(val) => {
                      if (val) {
                        setDefaultResumeVariantId(val);
                        queueSettingsPatch(
                          "profile",
                          { defaultResumeVariantId: val },
                          true
                        );
                      }
                    }}
                  >
                    <SelectTrigger
                      aria-label="Default resume variant"
                      className="w-full max-w-sm rounded-[0.15rem] border-border/70 text-[13px]"
                    >
                      <SelectValue>
                        {selectedVariant
                          ? `${selectedVariant.name} (${selectedVariant.version})`
                          : "Select resume"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {initialData.resumeVariants.map((variant) => (
                        <SelectItem key={variant.id} value={variant.id}>
                          <span>{variant.name}</span>
                          <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                            {variant.version}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    No resumes uploaded yet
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
            </SettingRow>

            <SettingRow
              label="Work modes (synced)"
              hint="Synced with Search Config — accepted work arrangements for discovery."
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {WORK_MODE_OPTIONS.map((mode) => {
                  const active = workModes.includes(mode);
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        const next = active
                          ? workModes.filter((m) => m !== mode)
                          : [...workModes, mode];
                        if (next.length === 0) return;
                        setWorkModes(next);
                        queueSettingsPatch("criteria", { workModes: next }, true);
                      }}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-[0.15rem] border px-2.5 py-1.5 font-mono text-[11px] transition-colors",
                        active
                          ? "border-primary/70 bg-primary/10 font-medium text-primary"
                          : "border-border/70 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {active ? <CheckIcon className="size-3" /> : null}
                      {mode}
                    </button>
                  );
                })}
              </div>
            </SettingRow>

            <SettingRow
              label="Comp floor (Full USD)"
              hint="Synced with Search Config — minimum annual base compensation."
            >
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex w-40 items-center">
                  <span className="pointer-events-none absolute left-2.5 font-mono text-xs text-muted-foreground">
                    $
                  </span>
                  <Input
                    type="number"
                    min={40000}
                    max={500000}
                    step={5000}
                    value={compFloorUsd}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10) || 0;
                      setCompFloorUsd(val);
                      queueSettingsPatch("criteria", { compFloorUsd: val });
                    }}
                    aria-label="Compensation floor in USD"
                    className="rounded-[0.15rem] border-border/70 pl-6 font-mono text-xs tabular-nums"
                  />
                </div>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {formatUsd(compFloorUsd)} / yr ·{" "}
                  {formatHourlyEquivalent(compFloorUsd)}
                </span>
              </div>
            </SettingRow>

            <SettingRow
              label="EA hard gates (synced)"
              hint="Synced directly with Search Config filters."
              alignTop
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[13px] text-foreground">
                    W-2 + Confirmed Healthcare Benefits Required
                  </span>
                  <Switch
                    checked={requiresHealthcare}
                    onCheckedChange={(checked) => {
                      setRequiresHealthcare(checked);
                      queueSettingsPatch(
                        "criteria",
                        { requiresHealthcare: checked },
                        true
                      );
                    }}
                    aria-label="Require healthcare benefits"
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[13px] text-foreground">
                    Direct Hire Only (Exclude VA &amp; Staffing Agencies)
                  </span>
                  <Switch
                    checked={excludeAgencies}
                    onCheckedChange={(checked) => {
                      setExcludeAgencies(checked);
                      queueSettingsPatch(
                        "criteria",
                        { excludeAgencies: checked },
                        true
                      );
                    }}
                    aria-label="Exclude VA and staffing agencies"
                  />
                </div>
              </div>
            </SettingRow>

            <div className="flex flex-wrap items-center justify-between gap-3 py-4 text-[12.5px] text-muted-foreground">
              <span>
                Dream Job Prompt, Background Affiliations (
                {initialData.profile.affiliationsCount} configured), and
                Application Profile (
                {initialData.profile.applicationProfileReady
                  ? "Ready"
                  : "Incomplete"}
                ) live in Search Config.
              </span>
              <Link
                href={bagchaseHref.config("context")}
                className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider text-primary hover:underline"
              >
                Open Search Config
                <ArrowUpRightIcon className="size-3" />
              </Link>
            </div>
          </div>
        )}

        {/* 2. GMAIL TAB (Composio Gmail + Daily Cap + Send Window) */}
        {activeTab === "gmail" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            {!gmail.composioConfigured ? (
              <div className="mb-2 mt-3 flex items-start gap-2.5 rounded-[0.15rem] border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-800 dark:text-amber-300">
                <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                <div>
                  <span className="font-medium">
                    Composio Gmail not configured yet:{" "}
                  </span>
                  <span>
                    Add <code className="font-mono">COMPOSIO_API_KEY</code> and{" "}
                    <code className="font-mono">
                      COMPOSIO_GMAIL_AUTH_CONFIG_ID
                    </code>{" "}
                    in <code className="font-mono">.env.local</code> to enable
                    managed Google-verified Gmail OAuth (zero 7-day token
                    expiry).
                  </span>
                </div>
              </div>
            ) : null}

            {gmailFeedback ? (
              <div
                role={gmailFeedback.kind === "error" ? "alert" : "status"}
                className={cn(
                  "mb-2 mt-3 flex items-start gap-2 rounded-[0.15rem] border px-3.5 py-2 text-[12.5px]",
                  gmailFeedback.kind === "error"
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : "border-primary/40 bg-primary/10 text-foreground"
                )}
              >
                {gmailFeedback.kind === "error" ? (
                  <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                )}
                <span>{gmailFeedback.text}</span>
              </div>
            ) : null}

            <SettingRow
              label="Composio Gmail"
              hint="Managed, Google-verified Gmail OAuth powering reply detection, sequence auto-stop, and 1-click outbound sends."
              alignTop
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        "size-2 rounded-full",
                        gmailConnected
                          ? "bg-primary"
                          : gmail.status === "reauth_required" ||
                              gmail.status === "error"
                            ? "bg-destructive"
                            : "bg-muted-foreground/40"
                      )}
                    />
                    <span className="font-mono text-xs text-foreground">
                      {gmail.externalEmail || "No Gmail account connected"}
                    </span>
                    <span
                      className={cn(
                        "font-mono text-[10px] uppercase tracking-widest",
                        gmailConnected
                          ? "text-primary"
                          : gmail.status === "reauth_required" ||
                              gmail.status === "error"
                            ? "text-destructive"
                            : "text-muted-foreground/75"
                      )}
                    >
                      {gmailConnected
                        ? "Connected via Composio"
                        : gmail.status === "reauth_required"
                          ? "Reconnect required"
                          : "Disconnected"}
                    </span>
                  </div>

                  {gmailConnected ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={gmailActionBusy}
                      onClick={() => void handleDisconnectGmail()}
                      className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[10px] uppercase tracking-widest text-muted-foreground hover:border-destructive/50 hover:text-destructive"
                    >
                      {gmailActionBusy ? (
                        <Loader2Icon className="mr-1.5 size-3 animate-spin" />
                      ) : null}
                      Disconnect
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      disabled={gmailActionBusy}
                      onClick={() => void handleConnectGmail()}
                      className="h-8 rounded-[0.15rem] font-mono text-[10px] uppercase tracking-widest"
                    >
                      {gmailActionBusy ? (
                        <Loader2Icon className="mr-1.5 size-3 animate-spin" />
                      ) : (
                        <MailIcon className="mr-1.5 size-3" />
                      )}
                      Connect Gmail
                    </Button>
                  )}
                </div>

                {gmail.lastSyncedAt ? (
                  <p className="font-mono text-[11px] text-muted-foreground">
                    Last synced: {new Date(gmail.lastSyncedAt).toLocaleString()}
                  </p>
                ) : null}
                {gmail.lastError ? (
                  <p className="text-xs text-destructive">{gmail.lastError}</p>
                ) : null}
              </div>
            </SettingRow>

            <SettingRow
              label="Permission scope"
              hint="Control whether BagChase only reads, prepares drafts, or sends approved outbound."
              alignTop
            >
              <div className="space-y-2">
                {GMAIL_SCOPES.map((scope) => {
                  const active = gmail.permissionScope === scope.id;
                  return (
                    <button
                      key={scope.id}
                      type="button"
                      onClick={() => {
                        setGmail((prev) => ({
                          ...prev,
                          permissionScope: scope.id,
                        }));
                        queueSettingsPatch(
                          "gmail",
                          { permissionScope: scope.id },
                          true
                        );
                      }}
                      className={cn(
                        "flex w-full cursor-pointer items-start justify-between gap-4 rounded-[0.15rem] border px-3 py-2.5 text-left transition-colors",
                        active
                          ? "border-primary/70 bg-primary/[0.06]"
                          : "border-border/60 hover:border-border"
                      )}
                    >
                      <div className="space-y-0.5">
                        <div className="text-[13px] font-medium text-foreground">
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
              label="Daily outbound send cap"
              hint="Protects personal Gmail deliverability across cold outreach and sequence bumps."
              alignTop
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <Input
                    type="number"
                    min={1}
                    max={50}
                    value={gmail.dailySendLimit}
                    onChange={(e) => {
                      const val = Math.max(
                        1,
                        Math.min(50, Number.parseInt(e.target.value, 10) || 20)
                      );
                      setGmail((prev) => ({ ...prev, dailySendLimit: val }));
                      queueSettingsPatch("gmail", { dailySendLimit: val });
                    }}
                    aria-label="Daily outbound send cap"
                    className="h-8 w-20 rounded-[0.15rem] border-border/70 font-mono text-xs tabular-nums"
                  />
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {gmail.sentTodayCount} / {gmail.dailySendLimit} outbound
                    emails sent today
                  </span>
                </div>
                <Progress
                  value={Math.min(
                    100,
                    Math.round(
                      (gmail.sentTodayCount / Math.max(1, gmail.dailySendLimit)) *
                        100
                    )
                  )}
                  className="h-1.5 max-w-sm"
                />
              </div>
            </SettingRow>

            <SettingRow
              label="Business-hour send window"
              hint={`Staggered sequence touches only dispatch inside these hours (${timezone}).`}
              alignTop
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Input
                    type="time"
                    value={gmail.sendWindowStart}
                    onChange={(e) => {
                      setGmail((prev) => ({
                        ...prev,
                        sendWindowStart: e.target.value,
                      }));
                      queueSettingsPatch("gmail", {
                        sendWindowStart: e.target.value,
                      });
                    }}
                    aria-label="Send window start"
                    className="h-8 w-32 rounded-[0.15rem] border-border/70 font-mono text-xs"
                  />
                  <span className="font-mono text-xs text-muted-foreground">
                    to
                  </span>
                  <Input
                    type="time"
                    value={gmail.sendWindowEnd}
                    onChange={(e) => {
                      setGmail((prev) => ({
                        ...prev,
                        sendWindowEnd: e.target.value,
                      }));
                      queueSettingsPatch("gmail", {
                        sendWindowEnd: e.target.value,
                      });
                    }}
                    aria-label="Send window end"
                    className="h-8 w-32 rounded-[0.15rem] border-border/70 font-mono text-xs"
                  />
                </div>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Guardrails active: 5–15 min random jitter · Plain-text MIME ·
                  Hunter.io invalid addresses blocked · OpenRouter Zero Data
                  Retention enforced
                </p>
              </div>
            </SettingRow>

            <SettingRow
              label="Synced labels"
              hint="Choose which Gmail labels mirror into your BagChase Inbox."
              alignTop
            >
              <div className="divide-y divide-border/40">
                {gmail.labels.map((item: GmailLabelOption) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span className="text-[13px] text-foreground">
                      {item.name}
                    </span>
                    <Switch
                      checked={item.enabled}
                      aria-label={`Sync ${item.name} label`}
                      onCheckedChange={(checked) => {
                        const nextLabels = gmail.labels.map((l) =>
                          l.id === item.id ? { ...l, enabled: checked } : l
                        );
                        setGmail((prev) => ({ ...prev, labels: nextLabels }));
                        queueSettingsPatch(
                          "gmail",
                          {
                            syncedLabelIds: nextLabels
                              .filter((l) => l.enabled)
                              .map((l) => l.id),
                            labelToggle: {
                              id: item.id,
                              name: item.name,
                              enabled: checked,
                            },
                          },
                          true
                        );
                      }}
                    />
                  </div>
                ))}
              </div>
            </SettingRow>

            <SettingRow
              label="Reply & stage automation"
              hint="Detect interview invites and automatically stop pending follow-up touches."
              alignTop
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium text-foreground">
                      Auto-detect Pipeline stage updates
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Flag interview invites, scheduling requests, and offers
                      from recruiter threads.
                    </div>
                  </div>
                  <Switch
                    checked={gmail.autoDetectStage}
                    aria-label="Auto-detect stage updates"
                    onCheckedChange={(checked) => {
                      setGmail((prev) => ({
                        ...prev,
                        autoDetectStage: checked,
                      }));
                      queueSettingsPatch(
                        "gmail",
                        { autoDetectStage: checked },
                        true
                      );
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 rounded-[0.15rem] border border-primary/30 bg-primary/[0.04] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheckIcon className="size-4 shrink-0 text-primary" />
                    <div>
                      <div className="text-[12.5px] font-medium text-foreground">
                        Auto-stop sequences on reply or bounce
                      </div>
                      <div className="text-[11.5px] text-muted-foreground">
                        Always enforced — any inbound reply immediately cancels
                        all pending Touch 2–3 follow-ups.
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary">
                    Locked ON
                  </span>
                </div>
              </div>
            </SettingRow>
          </div>
        )}

        {/* 3. INTEGRATIONS TAB (Exa, Hunter.io, JSearch + 7d Spend, LinkedIn Connections.csv) */}
        {activeTab === "integrations" && (
          <div className="max-w-3xl space-y-4 pt-3 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12.5px] text-muted-foreground">
                Live status for your Agentic GTM enrichment &amp; discovery
                stack. Server env keys stay on the server; optional personal
                BYOK keys are AES-256-GCM encrypted and never returned in
                plaintext.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refreshingIntegrations}
                onClick={() => void refreshIntegrationStatuses(true)}
                className="h-8 shrink-0 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
              >
                <RefreshCwIcon
                  className={cn(
                    "mr-1.5 size-3",
                    refreshingIntegrations && "animate-spin"
                  )}
                />
                Refresh status
              </Button>
            </div>

            {byokMessage ? (
              <div
                role={byokMessage.kind === "error" ? "alert" : "status"}
                className={cn(
                  "flex items-start gap-2 rounded-[0.15rem] border px-3 py-2 text-[12px]",
                  byokMessage.kind === "error"
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : "border-primary/40 bg-primary/10 text-foreground"
                )}
              >
                {byokMessage.kind === "error" ? (
                  <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                ) : (
                  <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
                )}
                <span>{byokMessage.text}</span>
              </div>
            ) : null}

            {/* Card 1: Exa */}
            <div className="space-y-3 rounded-[0.15rem] border border-border/70 bg-card/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="font-heading text-[14px] font-semibold text-foreground">
                      Exa
                    </h3>
                    <span
                      className={cn(
                        "rounded-[0.15rem] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider",
                        integrations.exa.workspaceKeyConfigured ||
                          integrations.exa.hasPersonalKey
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-border/70 bg-muted/40 text-muted-foreground"
                      )}
                    >
                      {integrations.exa.hasPersonalKey
                        ? `Personal key (••••${integrations.exa.keyLast4 ?? "****"})`
                        : integrations.exa.workspaceKeyConfigured
                          ? "Workspace env active"
                          : "Not configured"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Semantic job discovery, live URL hydration, company research
                    hooks, and decision-maker / shared-affinity matching.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-border/50 pt-3">
                <span className="text-[12.5px] text-muted-foreground">
                  Auto-discover warm bridges &amp; shared affinities on new roles
                </span>
                <Switch
                  checked={Boolean(
                    integrations.exa.config.autoDiscoverWarmPaths ?? true
                  )}
                  onCheckedChange={(checked) => {
                    setIntegrations((prev) => ({
                      ...prev,
                      exa: {
                        ...prev.exa,
                        config: {
                          ...prev.exa.config,
                          autoDiscoverWarmPaths: checked,
                        },
                      },
                    }));
                    queueSettingsPatch(
                      "integration",
                      { provider: "exa_network", autoDiscoverWarmPaths: checked },
                      true
                    );
                  }}
                  aria-label="Auto-discover warm paths"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-3">
                <KeyRoundIcon className="size-3.5 text-muted-foreground" />
                <Input
                  type="password"
                  autoComplete="off"
                  value={byokDrafts.exa_network}
                  onChange={(e) =>
                    setByokDrafts((prev) => ({
                      ...prev,
                      exa_network: e.target.value,
                    }))
                  }
                  placeholder={
                    integrations.exa.hasPersonalKey
                      ? `Replace personal key (••••${integrations.exa.keyLast4 ?? "****"})`
                      : "Optional personal Exa API key (write-only)"
                  }
                  className="h-8 max-w-xs flex-1 rounded-[0.15rem] border-border/70 font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    byokBusy === "exa_network" ||
                    byokDrafts.exa_network.trim().length < 8
                  }
                  onClick={() => void savePersonalKey("exa_network")}
                  className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
                >
                  Save key
                </Button>
                {integrations.exa.hasPersonalKey ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={byokBusy === "exa_network"}
                    onClick={() => void clearPersonalKey("exa_network")}
                    className="h-8 rounded-[0.15rem] font-mono text-[11px] text-muted-foreground hover:text-destructive"
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Card 2: Hunter.io */}
            <div className="space-y-3 rounded-[0.15rem] border border-border/70 bg-card/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="font-heading text-[14px] font-semibold text-foreground">
                      Hunter.io
                    </h3>
                    <span
                      className={cn(
                        "rounded-[0.15rem] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider",
                        integrations.hunter.workspaceKeyConfigured ||
                          integrations.hunter.hasPersonalKey
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-border/70 bg-muted/40 text-muted-foreground"
                      )}
                    >
                      {integrations.hunter.hasPersonalKey
                        ? `Personal key (••••${integrations.hunter.keyLast4 ?? "****"})`
                        : integrations.hunter.workspaceKeyConfigured
                          ? "Workspace env active"
                          : "Not configured"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Decision-maker email finder and SMTP/MX verifier protecting
                    your Gmail sender reputation.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-[0.15rem] border border-primary/30 bg-primary/[0.06] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-primary">
                  <ShieldCheckIcon className="size-3" />
                  Blocks invalid emails
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-3">
                <KeyRoundIcon className="size-3.5 text-muted-foreground" />
                <Input
                  type="password"
                  autoComplete="off"
                  value={byokDrafts.hunter}
                  onChange={(e) =>
                    setByokDrafts((prev) => ({
                      ...prev,
                      hunter: e.target.value,
                    }))
                  }
                  placeholder={
                    integrations.hunter.hasPersonalKey
                      ? `Replace personal key (••••${integrations.hunter.keyLast4 ?? "****"})`
                      : "Optional personal Hunter.io API key (write-only)"
                  }
                  className="h-8 max-w-xs flex-1 rounded-[0.15rem] border-border/70 font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    byokBusy === "hunter" ||
                    byokDrafts.hunter.trim().length < 8
                  }
                  onClick={() => void savePersonalKey("hunter")}
                  className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
                >
                  Save key
                </Button>
                {integrations.hunter.hasPersonalKey ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={byokBusy === "hunter"}
                    onClick={() => void clearPersonalKey("hunter")}
                    className="h-8 rounded-[0.15rem] font-mono text-[11px] text-muted-foreground hover:text-destructive"
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Card 3: JSearch (LinkedIn Jobs Aggregator) + Rolling 7-Day Spend Circuit Breaker */}
            <div className="space-y-3 rounded-[0.15rem] border border-border/70 bg-card/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="font-heading text-[14px] font-semibold text-foreground">
                      JSearch (LinkedIn Jobs Aggregator)
                    </h3>
                    <span
                      className={cn(
                        "rounded-[0.15rem] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider",
                        integrations.jsearch.workspaceKeyConfigured ||
                          integrations.jsearch.hasPersonalKey
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-border/70 bg-muted/40 text-muted-foreground"
                      )}
                    >
                      {integrations.jsearch.hasPersonalKey
                        ? `Personal key (••••${integrations.jsearch.keyLast4 ?? "****"})`
                        : integrations.jsearch.workspaceKeyConfigured
                          ? "Workspace env active"
                          : "Not configured"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Channel B safe external LinkedIn/Indeed job ingestion with a
                    hard rolling 7-day spend circuit breaker (zero risk to your
                    personal LinkedIn account).
                  </p>
                </div>

                <span
                  className={cn(
                    "rounded-[0.15rem] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider",
                    jsearchSpend.allowed
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "border-destructive/50 bg-destructive/10 text-destructive"
                  )}
                >
                  {jsearchSpend.allowed ? "Within cap" : "Circuit breaker tripped"}
                </span>
              </div>

              {/* Rolling 7-day spend meter */}
              <div className="space-y-2 rounded-[0.15rem] border border-border/60 bg-background/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="uppercase tracking-wider text-muted-foreground">
                    Rolling 7-day spend
                  </span>
                  <span className="font-semibold tabular-nums text-foreground">
                    ${jsearchSpend.currentSpendUsd.toFixed(2)} / $
                    {jsearchSpend.limitUsd.toFixed(2)} USD
                  </span>
                </div>
                <Progress value={jsearchPct} className="h-1.5" />
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
                  <span>
                    {jsearchSpend.totalRequests.toLocaleString("en-US")} requests
                    in 7d · ${jsearchSpend.costPerRequestUsd.toFixed(3)}/req
                  </span>
                  <span>
                    ${jsearchSpend.remainingUsd.toFixed(2)} remaining
                    {!jsearchSpend.ledgerAvailable ? " · ledger offline" : ""}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-3">
                <KeyRoundIcon className="size-3.5 text-muted-foreground" />
                <Input
                  type="password"
                  autoComplete="off"
                  value={byokDrafts.jsearch}
                  onChange={(e) =>
                    setByokDrafts((prev) => ({
                      ...prev,
                      jsearch: e.target.value,
                    }))
                  }
                  placeholder={
                    integrations.jsearch.hasPersonalKey
                      ? `Replace personal key (••••${integrations.jsearch.keyLast4 ?? "****"})`
                      : "Optional personal JSearch RapidAPI key (write-only)"
                  }
                  className="h-8 max-w-xs flex-1 rounded-[0.15rem] border-border/70 font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    byokBusy === "jsearch" ||
                    byokDrafts.jsearch.trim().length < 8
                  }
                  onClick={() => void savePersonalKey("jsearch")}
                  className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
                >
                  Save key
                </Button>
                {integrations.jsearch.hasPersonalKey ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={byokBusy === "jsearch"}
                    onClick={() => void clearPersonalKey("jsearch")}
                    className="h-8 rounded-[0.15rem] font-mono text-[11px] text-muted-foreground hover:text-destructive"
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Card 4: LinkedIn Connections.csv */}
            <div className="flex flex-col justify-between gap-3 rounded-[0.15rem] border border-border/70 bg-card/50 p-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-heading text-[14px] font-semibold text-foreground">
                    LinkedIn Connections.csv
                  </h3>
                  <span
                    className={cn(
                      "rounded-[0.15rem] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider",
                      integrations.linkedinCsv.importedContactsCount > 0
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border/70 bg-muted/40 text-muted-foreground"
                    )}
                  >
                    {integrations.linkedinCsv.importedContactsCount > 0
                      ? `${integrations.linkedinCsv.importedContactsCount.toLocaleString("en-US")} contacts · ${integrations.linkedinCsv.uniqueCompaniesCount} companies`
                      : "Not imported yet"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Zero-ban-risk 1st-degree network graph powering Tier 1 direct
                  referrals and Tier 2 inferred warm bridges across every
                  discovered role.
                </p>
                {integrations.linkedinCsv.lastSyncedAt ? (
                  <p className="font-mono text-[10px] text-muted-foreground">
                    Last imported:{" "}
                    {new Date(
                      integrations.linkedinCsv.lastSyncedAt
                    ).toLocaleString()}
                  </p>
                ) : null}
              </div>

              <Link
                href={bagchaseHref.network()}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[0.15rem] border border-border/70 px-3 font-mono text-[11px] text-foreground transition-colors hover:border-primary/60 hover:text-primary"
              >
                <UploadIcon className="size-3" />
                Upload in Network
              </Link>
            </div>
          </div>
        )}

        {/* 4. AUTOPILOT TAB (unified with search_configs) */}
        {activeTab === "autopilot" && (
          <div className="max-w-3xl divide-y divide-border/50 text-[13px]">
            <SettingRow
              label="Discovery cadence"
              hint="Schedule for background 3-channel discovery and Dream Job scoring."
            >
              <SegmentedChoice
                ariaLabel="Autopilot discovery cadence"
                options={DISCOVERY_CADENCES}
                value={discoveryCadence}
                onChange={(next) => {
                  setDiscoveryCadence(next);
                  queueSettingsPatch(
                    "autopilot",
                    { discoveryCadence: next },
                    true
                  );
                }}
              />
            </SettingRow>

            <SettingRow
              label="Minimum match threshold"
              hint="Only surface roles scoring at or above this threshold in your Jobs Inbox."
              alignTop
            >
              <div className="max-w-md space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <input
                    type="range"
                    min={50}
                    max={95}
                    step={5}
                    value={matchScoreThreshold}
                    aria-label="Minimum match threshold"
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setMatchScoreThreshold(val);
                      queueSettingsPatch("autopilot", {
                        matchScoreThreshold: val,
                      });
                    }}
                    className="h-1.5 flex-1 cursor-pointer accent-primary"
                  />
                  <span className="min-w-14 text-right font-mono text-xs font-medium tabular-nums text-primary">
                    ≥ {matchScoreThreshold}%
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  {MATCH_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setMatchScoreThreshold(preset);
                        queueSettingsPatch(
                          "autopilot",
                          { matchScoreThreshold: preset },
                          true
                        );
                      }}
                      className={cn(
                        "cursor-pointer font-mono text-[10px] tabular-nums transition-colors",
                        matchScoreThreshold === preset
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
              label="3-Channel job sources"
              hint="Synced with Search Config — feeds scanned during each Autopilot run."
              alignTop
            >
              <div className="divide-y divide-border/40">
                {jobSources.map((source) => (
                  <div
                    key={source.id}
                    className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="space-y-0.5">
                      <div className="text-[13px] text-foreground">
                        {source.name}
                      </div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground/75">
                        {source.kind}
                      </div>
                    </div>
                    <Switch
                      checked={source.enabled}
                      aria-label={`Enable ${source.name}`}
                      onCheckedChange={(checked) => {
                        const next = jobSources.map((s) =>
                          s.id === source.id ? { ...s, enabled: checked } : s
                        );
                        setJobSources(next);
                        queueSettingsPatch(
                          "autopilot",
                          { jobSources: next },
                          true
                        );
                      }}
                    />
                  </div>
                ))}
              </div>
            </SettingRow>

            <SettingRow
              label="Trigger-based discovery"
              hint="Surface newly funded Series A–C companies & newly hired C-suite execs before a public EA listing opens."
            >
              <div className="flex items-center justify-between gap-4">
                <span className="font-mono text-[11px] text-muted-foreground">
                  {enableTriggerSourcing
                    ? "Enabled · scanning executive hiring & fundraise signals"
                    : "Off · scanning active job postings only"}
                </span>
                <Switch
                  checked={enableTriggerSourcing}
                  aria-label="Enable trigger-based discovery"
                  onCheckedChange={(checked) => {
                    setEnableTriggerSourcing(checked);
                    queueSettingsPatch(
                      "autopilot",
                      { enableTriggerSourcing: checked },
                      true
                    );
                  }}
                />
              </div>
            </SettingRow>

            <SettingRow
              label="Latest discovery run"
              hint="Status from the most recent background or manual job scan."
            >
              {initialData.autopilot.lastDiscoveryRun ? (
                <div className="font-mono text-[11px] text-muted-foreground">
                  <span className="uppercase text-foreground">
                    {initialData.autopilot.lastDiscoveryRun.status}
                  </span>{" "}
                  ·{" "}
                  {new Date(
                    initialData.autopilot.lastDiscoveryRun.startedAt
                  ).toLocaleString()}{" "}
                  · {initialData.autopilot.lastDiscoveryRun.evaluatedCount}{" "}
                  evaluated ·{" "}
                  <span className="text-primary">
                    {initialData.autopilot.lastDiscoveryRun.matchedCount}{" "}
                    matched
                  </span>
                </div>
              ) : (
                <span className="font-mono text-[11px] text-muted-foreground">
                  No discovery runs recorded yet · config v
                  {initialData.autopilot.configVersion}
                </span>
              )}
            </SettingRow>
          </div>
        )}

        {/* 5. AUTONOMY TAB (unified with search_configs.autonomy_settings) */}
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
                      {(["ask", "auto"] as AutonomyMode[]).map((option) => {
                        const isActive = mode === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            role="radio"
                            aria-checked={isActive}
                            onClick={() => {
                              const next: AutonomySettings = {
                                ...autonomy,
                                [action.id]: option,
                              };
                              setAutonomy(next);
                              queueSettingsPatch(
                                "autonomy",
                                next as unknown as Record<string, unknown>,
                                true
                              );
                            }}
                            className={cn(
                              "cursor-pointer rounded-[0.1rem] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors",
                              isActive
                                ? option === "auto"
                                  ? "bg-primary/12 font-medium text-primary"
                                  : "bg-muted font-medium text-foreground"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {option === "ask" ? "Ask before acting" : "Auto-run"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex items-start gap-2.5 rounded-[0.15rem] border border-primary/30 bg-primary/[0.04] px-3.5 py-3 text-[12px] text-muted-foreground">
              <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-primary" />
              <div>
                <span className="font-medium text-foreground">
                  Hard safety guardrail:{" "}
                </span>
                BagChase never auto-sends cold Touch 1 emails or auto-clicks
                Submit on hiring portals. External sends always require your
                explicit 1-click approval in the Outbound Review Queue.
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
