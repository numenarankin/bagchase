"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  CheckCircle,
  File02,
  LinkExternal01,
  Plus,
  RefreshCcw01,
  Share07,
  ThumbsDown,
  ThumbsUp,
  XClose,
} from "@untitledui/icons";
import { Copy, Send, ShieldAlert, Sparkles, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  CompPill,
  ConnectionTierPill,
  EmployerKindPill,
  EmploymentHealthcarePill,
  RemoteVerificationPill,
} from "@/components/jobs/ea-verification-badges";
import { formatUsdRange } from "@/lib/jobs/comp";
import { FEEDBACK_TAGS } from "@/lib/jobs/mock-data";
import type {
  AgentFeedbackEntry,
  DiscoveredJob,
  FeedbackSentiment,
} from "@/lib/jobs/types";

const EASE_OUT_QUART = [0.165, 0.84, 0.44, 1] as const;
const EASE_IN_QUART = [0.895, 0.03, 0.685, 0.22] as const;
const EASE_OUT_CUBIC = [0.215, 0.61, 0.355, 1] as const;
const EASE_OUT_QUAD = [0.25, 0.46, 0.45, 0.94] as const;

const BACKDROP_VARIANTS = {
  hidden: { opacity: 0, transition: { duration: 0.22, ease: EASE_OUT_QUAD } },
  visible: { opacity: 1, transition: { duration: 0.28, ease: EASE_OUT_CUBIC } },
};

const DRAWER_VARIANTS = {
  hidden: {
    y: "100%",
    transition: { duration: 0.32, ease: EASE_IN_QUART },
  },
  visible: {
    y: "0%",
    transition: { duration: 0.44, ease: EASE_OUT_QUART },
  },
};

export interface FeedbackSubmitPayload {
  job: DiscoveredJob;
  sentiment: FeedbackSentiment;
  userScore: number;
  tags: string[];
  note: string;
}

export interface FeedbackSubmitResult {
  ok: boolean;
  memoryRule?: AgentFeedbackEntry;
  suggestDealbreakerPromotion?: boolean;
  error?: string;
}

interface JobSwipeUpDrawerProps {
  job: DiscoveredJob | null;
  persistenceMode: "supabase" | "demo";
  onClose: () => void;
  onTogglePipeline: (jobId: string) => Promise<{ ok: boolean; error?: string }>;
  onDismiss: (jobId: string) => Promise<{ ok: boolean; error?: string }>;
  onRestore: (jobId: string) => Promise<{ ok: boolean; error?: string }>;
  feedbackEntries: AgentFeedbackEntry[];
  onSubmitFeedback: (
    payload: FeedbackSubmitPayload
  ) => Promise<FeedbackSubmitResult>;
  onPromoteDealbreaker: (ruleId: string) => Promise<{ ok: boolean; error?: string }>;
}

function ScoreBar({
  label,
  value,
  tone = "primary",
}: {
  label: string;
  value: number;
  tone?: "primary" | "sky";
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-medium text-foreground tabular-nums">
          {value}/100
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            tone === "sky" ? "bg-sky-500" : "bg-primary"
          )}
          style={{ width: `${Math.max(4, Math.min(100, value))}%` }}
        />
      </div>
    </div>
  );
}

function AgentFeedbackPanel({
  job,
  jobFeedback,
  onSubmitFeedback,
  onPromoteDealbreaker,
}: {
  job: DiscoveredJob;
  jobFeedback: AgentFeedbackEntry[];
  onSubmitFeedback: (
    payload: FeedbackSubmitPayload
  ) => Promise<FeedbackSubmitResult>;
  onPromoteDealbreaker: (ruleId: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [sentiment, setSentiment] = useState<FeedbackSentiment>("positive");
  const [sentimentTouched, setSentimentTouched] = useState(false);
  const [userScore, setUserScore] = useState<number>(job.fitScore);
  const [scoreTouched, setScoreTouched] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dealbreakerProposal, setDealbreakerProposal] =
    useState<AgentFeedbackEntry | null>(null);
  const [promotingRule, setPromotingRule] = useState(false);

  const delta = userScore - job.fitScore;

  function handleSentimentChange(next: FeedbackSentiment) {
    setSentiment(next);
    setSentimentTouched(true);
    setSelectedTags([]);
    setJustSaved(false);
    setErrorMsg(null);
  }

  function handleScoreChange(raw: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(raw)));
    setUserScore(clamped);
    setScoreTouched(true);
    setJustSaved(false);
    setErrorMsg(null);
  }

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
    setJustSaved(false);
    setErrorMsg(null);
  }

  async function handleSaveFeedback() {
    if (!canSubmitFeedback || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await onSubmitFeedback({
        job,
        sentiment,
        userScore,
        tags: selectedTags,
        note: note.trim(),
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? "Could not save feedback.");
        return;
      }
      setSelectedTags([]);
      setNote("");
      setScoreTouched(false);
      setSentimentTouched(false);
      setJustSaved(true);
      if (res.suggestDealbreakerPromotion && res.memoryRule) {
        setDealbreakerProposal(res.memoryRule);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmitFeedback =
    sentimentTouched ||
    scoreTouched ||
    selectedTags.length > 0 ||
    note.trim().length > 0;

  return (
    <div className="space-y-4 p-6 lg:col-span-5">
      <div className="space-y-1">
        <h3 className="text-xs font-medium text-foreground">
          Train Discovery Agent
        </h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Rate fit and add EA notes. Feedback consolidates into Agent Memory and
          calibrates future pgvector scoring.
        </p>
      </div>

      {/* Sentiment toggle */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => handleSentimentChange("positive")}
          className={cn(
            "flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors",
            sentiment === "positive" && sentimentTouched
              ? "border-primary/50 bg-primary/15 font-medium text-primary"
              : sentiment === "positive"
                ? "border-primary/35 bg-primary/10 font-medium text-primary"
                : "border-border/70 text-muted-foreground hover:text-foreground"
          )}
        >
          <ThumbsUp className="size-3.5" strokeWidth={1.6} />
          Good Match
        </button>
        <button
          type="button"
          onClick={() => handleSentimentChange("negative")}
          className={cn(
            "flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors",
            sentiment === "negative"
              ? "border-destructive/45 bg-destructive/10 font-medium text-destructive"
              : "border-border/70 text-muted-foreground hover:text-foreground"
          )}
        >
          <ThumbsDown className="size-3.5" strokeWidth={1.6} />
          Not a Fit
        </button>
      </div>

      {/* EA-aligned Quick tags */}
      <div className="flex flex-wrap gap-1">
        {FEEDBACK_TAGS[sentiment].map((tag) => {
          const active = selectedTags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => toggleTag(tag)}
              className={cn(
                "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors",
                active
                  ? "border-primary/40 bg-accent font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {tag}
            </button>
          );
        })}
      </div>

      {/* User Fit Score (0-100) */}
      <div className="space-y-2 border-t border-border/50 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="user-fit-score-range"
            className="text-xs font-medium text-foreground"
          >
            Your fit score
          </label>
          <div className="flex items-center gap-2">
            {delta !== 0 && (
              <span
                className={cn(
                  "font-mono text-[11px] tabular-nums",
                  delta > 0 ? "text-primary" : "text-muted-foreground"
                )}
              >
                {delta > 0 ? `+${delta}` : delta} vs agent
              </span>
            )}
            <div className="flex items-center rounded-md border border-border/80 bg-background px-1.5">
              <input
                type="number"
                min={0}
                max={100}
                value={userScore}
                aria-label="Your fit score 0 to 100"
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  handleScoreChange(Number.isNaN(parsed) ? 0 : parsed);
                }}
                className="h-6 w-9 bg-transparent text-right font-mono text-xs font-medium text-foreground tabular-nums focus:outline-none"
              />
              <span className="font-mono text-[11px] text-muted-foreground">
                /100
              </span>
            </div>
          </div>
        </div>

        <input
          id="user-fit-score-range"
          type="range"
          min={0}
          max={100}
          step={1}
          value={userScore}
          onChange={(e) => handleScoreChange(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-primary"
        />

        <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground/65 tabular-nums">
          <span>0</span>
          <span>Agent Fit: {job.fitScore}</span>
          <span>100</span>
        </div>
      </div>

      {/* Note input */}
      <Textarea
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          setJustSaved(false);
        }}
        rows={5}
        placeholder={
          sentiment === "positive"
            ? "What made this a strong EA match? (1:1 CEO scope, W-2 healthcare, true remote, comp, culture...)"
            : "Why did this miss the mark? (agency placement, fake remote, 1099, pay too low, wrong exec scope...)"
        }
        className="min-h-[120px] resize-y bg-background text-xs leading-relaxed"
      />

      {errorMsg && (
        <div className="rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-[11px] text-destructive">
          {errorMsg}
        </div>
      )}

      {dealbreakerProposal && (
        <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1">
              <p className="font-medium text-foreground">
                Recurring red flag (×{dealbreakerProposal.evidenceCount})
              </p>
              <p className="text-[11px] text-muted-foreground">
                “{dealbreakerProposal.memorySummary}” has come up{" "}
                {dealbreakerProposal.evidenceCount} times. Promote to a hard
                dealbreaker?
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setDealbreakerProposal(null)}
            >
              Keep soft
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={promotingRule}
              onClick={async () => {
                setPromotingRule(true);
                setErrorMsg(null);
                try {
                  const res = await onPromoteDealbreaker(dealbreakerProposal.id);
                  if (res.ok) {
                    setDealbreakerProposal(null);
                  } else {
                    setErrorMsg(res.error ?? "Failed to promote rule to dealbreaker.");
                  }
                } finally {
                  setPromotingRule(false);
                }
              }}
            >
              {promotingRule ? "Promoting..." : "Promote to Dealbreaker"}
            </Button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {justSaved ? (
            <span className="inline-flex items-center gap-1 text-primary">
              <Check className="size-3" strokeWidth={2} />
              Consolidated into memory
            </span>
          ) : (
            "Consolidates into Agent Memory"
          )}
        </span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!canSubmitFeedback || submitting}
          onClick={handleSaveFeedback}
          className="h-7 px-2.5 text-xs"
        >
          {submitting ? "Saving..." : "Save to memory"}
        </Button>
      </div>

      {jobFeedback.length > 0 && (
        <div className="space-y-2 border-t border-border/50 pt-4">
          <span className="text-[11px] text-muted-foreground">
            Active memory rules ({jobFeedback.length})
          </span>
          <div className="space-y-2">
            {jobFeedback.slice(0, 5).map((entry) => (
              <div key={entry.id} className="text-xs">
                <div className="flex items-start gap-1.5 text-foreground/90">
                  <span
                    className={cn(
                      "mt-1.5 size-1.5 shrink-0 rounded-full",
                      entry.sentiment === "positive"
                        ? "bg-primary"
                        : "bg-destructive"
                    )}
                  />
                  <span className="flex-1 leading-snug">
                    {entry.memorySummary}
                  </span>
                  {entry.evidenceCount > 1 && (
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      ×{entry.evidenceCount}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function JobSwipeUpDrawer({
  job,
  persistenceMode,
  onClose,
  onTogglePipeline,
  onDismiss,
  onRestore,
  feedbackEntries,
  onSubmitFeedback,
  onPromoteDealbreaker,
}: JobSwipeUpDrawerProps) {
  const open = job !== null;
  const [enrichState, setEnrichState] = useState<{
    jobId: string;
    loading: boolean;
    message: string | null;
    isError: boolean;
  } | null>(null);
  const [actionErrorState, setActionErrorState] = useState<{
    jobId: string;
    message: string;
  } | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const enriching = Boolean(job && enrichState?.jobId === job.id && enrichState.loading);
  const enrichMessage =
    job && enrichState?.jobId === job.id ? enrichState.message : null;
  const enrichIsError = Boolean(
    job && enrichState?.jobId === job.id && enrichState.isError
  );
  const actionError =
    job && actionErrorState?.jobId === job.id ? actionErrorState.message : null;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.documentElement.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (typeof document === "undefined") return null;

  async function handleEnrichDecisionMakers(currentJob: DiscoveredJob) {
    if (enriching) return;
    if (persistenceMode === "demo") {
      setEnrichState({
        jobId: currentJob.id,
        loading: false,
        message:
          "Connect Supabase + Exa/Hunter keys in .env.local to enrich decision makers.",
        isError: true,
      });
      return;
    }

    setEnrichState({
      jobId: currentJob.id,
      loading: true,
      message: null,
      isError: false,
    });
    try {
      const res = await fetch("/api/network/discover", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          company: currentJob.company,
          companyDomain: currentJob.companyDomain,
          role: currentJob.title,
          opportunityId: currentJob.opportunityId ?? undefined,
          discoveredJobId: currentJob.id,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        contacts?: Array<{ name?: string }>;
        discoveredCount?: number;
      };
      if (!res.ok) {
        setEnrichState({
          jobId: currentJob.id,
          loading: false,
          message:
            data.error ?? "Decision-maker enrichment unavailable right now.",
          isError: true,
        });
      } else {
        const count =
          typeof data.discoveredCount === "number"
            ? data.discoveredCount
            : Array.isArray(data.contacts)
              ? data.contacts.length
              : 0;
        setEnrichState({
          jobId: currentJob.id,
          loading: false,
          message:
            count > 0
              ? `Found ${count} decision maker${count === 1 ? "" : "s"} at ${currentJob.company} — view in Network.`
              : `No new decision makers found for ${currentJob.company} yet — try adding a contact in Pipeline or Network.`,
          isError: false,
        });
      }
    } catch {
      setEnrichState({
        jobId: currentJob.id,
        loading: false,
        message: "Network error reaching decision-maker enrichment.",
        isError: true,
      });
    }
  }

  return createPortal(
    <AnimatePresence>
      {job ? (
        <div
          key="job-swipeup-root"
          className="fixed inset-0 z-[100] flex flex-col justify-end"
        >
          <motion.div
            key="job-backdrop"
            variants={BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="hidden"
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
          />

          <motion.div
            key="job-drawer"
            variants={DRAWER_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="hidden"
            role="dialog"
            aria-modal="true"
            aria-label={`${job.title} at ${job.company}`}
            className="relative z-10 mx-auto flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-xl border-x border-t border-border bg-card text-card-foreground shadow-2xl"
          >
            {/* Subtle handle */}
            <div className="flex justify-center pt-2.5 pb-1">
              <div className="h-1 w-9 rounded-full bg-border" />
            </div>

            {/* Header + GTM Action Bar */}
            <div className="space-y-3 border-b border-border/60 px-6 pt-2 pb-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {job.company}
                    </span>
                    <span className="opacity-40">·</span>
                    <span>{job.location}</span>
                    <span className="opacity-40">·</span>
                    <span className="font-mono text-foreground/90 tabular-nums">
                      {formatUsdRange(job.salaryMinUsd, job.salaryMaxUsd)}
                    </span>
                    <span className="opacity-40">·</span>
                    <span className="font-mono font-semibold text-primary tabular-nums">
                      Priority {job.priorityScore} (F {job.fitScore} · C{" "}
                      {job.conversionScore})
                    </span>
                    <span className="opacity-40">·</span>
                    <span className="font-mono text-foreground/85 tabular-nums">
                      {job.postedDateLabel
                        ? `Posted ${job.postedDateLabel}${job.openDurationLabel ? ` (${job.openDurationLabel})` : ""}`
                        : `Found ${job.discoveredAgo} (post date unlisted)`}
                    </span>
                    {job.sourceKind === "buying_trigger" && (
                      <span className="inline-flex items-center gap-1 rounded-sm border border-violet-500/35 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-600 dark:text-violet-400">
                        <Sparkles className="size-2.5" />
                        Buying Trigger
                      </span>
                    )}
                  </div>

                  <h2 className="font-heading text-lg font-semibold tracking-tight text-foreground">
                    {job.title}
                  </h2>

                  {/* EA Verification + Affinity Strip */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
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
                  </div>
                </div>

                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Close"
                  className="size-7 shrink-0 text-muted-foreground"
                  onClick={onClose}
                >
                  <XClose className="size-3.5" strokeWidth={1.7} />
                </Button>
              </div>

              {/* GTM Action Bar */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {job.status === "pipeline" && job.opportunityId ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 gap-1.5 bg-primary/15 px-2.5 text-xs text-primary hover:bg-primary/20"
                    render={
                      <Link
                        href={`/pipeline?card=${encodeURIComponent(job.opportunityId)}`}
                        onClick={onClose}
                      />
                    }
                  >
                    <Check className="size-3.5" strokeWidth={2} />
                    In Pipeline
                    {job.opportunityCode ? ` (${job.opportunityCode})` : ""}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={promoting}
                    onClick={async () => {
                      setPromoting(true);
                      setActionErrorState(null);
                      try {
                        const res = await onTogglePipeline(job.id);
                        if (!res.ok) {
                          setActionErrorState({
                            jobId: job.id,
                            message:
                              res.error ?? "Could not promote job to Pipeline.",
                          });
                        }
                      } finally {
                        setPromoting(false);
                      }
                    }}
                    className="h-7 gap-1 px-2.5 text-xs"
                  >
                    <Plus className="size-3.5" strokeWidth={1.8} />
                    {promoting ? "Promoting..." : "Promote to Pipeline"}
                  </Button>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={enriching}
                  onClick={() => handleEnrichDecisionMakers(job)}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                >
                  <Users className="size-3.5" />
                  {enriching ? "Enriching..." : "Enrich Decision Makers"}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 px-2.5 text-xs"
                  render={
                    <Link
                      href={
                        job.opportunityId
                          ? `/inbox?folder=outbound&opportunity=${encodeURIComponent(job.opportunityId)}`
                          : `/inbox?folder=outbound&company=${encodeURIComponent(job.company)}`
                      }
                      onClick={onClose}
                    />
                  }
                >
                  <Send className="size-3" />
                  Open in Outbound Queue
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 px-2.5 text-xs"
                  render={
                    <Link
                      href={`/cover-letters?tab=browser-prompts&job=${encodeURIComponent(job.id)}`}
                      onClick={onClose}
                    />
                  }
                >
                  <Copy className="size-3" />
                  Copy AI Browser Prompt
                </Button>

                <div className="ml-auto flex items-center gap-1.5">
                  {job.status === "dismissed" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={updatingStatus}
                      className="h-7 gap-1 px-2.5 text-xs"
                      onClick={async () => {
                        setUpdatingStatus(true);
                        setActionErrorState(null);
                        try {
                          const res = await onRestore(job.id);
                          if (!res.ok) {
                            setActionErrorState({
                              jobId: job.id,
                              message:
                                res.error ?? "Could not restore job to Inbox.",
                            });
                          }
                        } finally {
                          setUpdatingStatus(false);
                        }
                      }}
                    >
                      <RefreshCcw01 className="size-3" strokeWidth={1.7} />
                      {updatingStatus ? "Restoring..." : "Restore"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={updatingStatus}
                      className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                      onClick={async () => {
                        setUpdatingStatus(true);
                        setActionErrorState(null);
                        try {
                          const res = await onDismiss(job.id);
                          if (res.ok) {
                            onClose();
                          } else {
                            setActionErrorState({
                              jobId: job.id,
                              message:
                                res.error ?? "Could not dismiss job right now.",
                            });
                          }
                        } finally {
                          setUpdatingStatus(false);
                        }
                      }}
                    >
                      {updatingStatus ? "Dismissing..." : "Dismiss"}
                    </Button>
                  )}

                  {job.applyUrl && !job.applyUrl.includes("bagchase.local") && (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Open original listing"
                      className="size-7 text-muted-foreground"
                      render={
                        <a
                          href={job.applyUrl}
                          target="_blank"
                          rel="noreferrer"
                        />
                      }
                    >
                      <LinkExternal01 className="size-3.5" strokeWidth={1.6} />
                    </Button>
                  )}
                </div>
              </div>

              {actionError && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                  <span>{actionError}</span>
                  <button
                    type="button"
                    onClick={() => setActionErrorState(null)}
                    aria-label="Dismiss error"
                    className="cursor-pointer opacity-70 hover:opacity-100"
                  >
                    <XClose className="size-3" />
                  </button>
                </div>
              )}

              {enrichMessage && (
                <div
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px]",
                    enrichIsError
                      ? "border-destructive/35 bg-destructive/10 text-destructive"
                      : "border-primary/30 bg-primary/10 text-primary"
                  )}
                >
                  <span>{enrichMessage}</span>
                  <button
                    type="button"
                    onClick={() => setEnrichState(null)}
                    aria-label="Dismiss message"
                    className="cursor-pointer opacity-70 hover:opacity-100"
                  >
                    <XClose className="size-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Body: Left details & dual-axis score, Right feedback & memory */}
            <div className="quiet-scrollbar grid min-h-0 flex-1 grid-cols-1 divide-y divide-border/60 overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              {/* Left Column */}
              <div className="space-y-6 p-6 lg:col-span-7">
                {/* Dual-Axis Fit × Conversion Breakdown */}
                <section className="grid grid-cols-1 gap-3 rounded-lg border border-border/60 bg-muted/20 p-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <ScoreBar
                      label="Job Fit Score"
                      value={job.fitScore}
                      tone="primary"
                    />
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {job.scoreExplanations.fitSummary || job.agentSummary}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <ScoreBar
                      label="Conversion Score"
                      value={job.conversionScore}
                      tone="sky"
                    />
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {job.scoreExplanations.conversionSummary ||
                        (job.connectionSummary
                          ? `Warm path detected: ${job.connectionSummary}`
                          : "Cold role — click Enrich Decision Makers to uncover warm paths & verified emails.")}
                    </p>
                  </div>
                </section>

                {/* EA Benefits & Comp Detail */}
                {(job.benefitsSummary || job.compRawText) && (
                  <section className="space-y-1.5 rounded-lg border border-border/50 bg-background/60 p-3.5 text-xs">
                    <h3 className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                      EA Verification Details
                    </h3>
                    {job.compRawText && (
                      <p className="text-foreground/90">
                        <span className="text-muted-foreground">Raw comp: </span>
                        <span className="font-mono">{job.compRawText}</span>
                      </p>
                    )}
                    {job.benefitsSummary && (
                      <p className="text-foreground/85">
                        <span className="text-muted-foreground">Benefits: </span>
                        {job.benefitsSummary}
                      </p>
                    )}
                  </section>
                )}

                {/* Agent Rationale */}
                <section className="space-y-3">
                  <h3 className="text-xs font-medium text-muted-foreground">
                    Agent rationale
                  </h3>
                  <p className="border-l-2 border-primary/70 pl-3.5 text-[13.5px] leading-relaxed text-foreground/90">
                    {job.agentRationale || job.agentSummary}
                  </p>

                  <div className="space-y-1.5 pt-1 text-xs">
                    {job.matchStrengths.map((item) => (
                      <div
                        key={item}
                        className="flex items-start gap-2 text-foreground/85"
                      >
                        <CheckCircle
                          className="mt-0.5 size-3.5 shrink-0 text-primary"
                          strokeWidth={1.7}
                        />
                        <span>{item}</span>
                      </div>
                    ))}
                    {job.matchGaps.map((item) => (
                      <div
                        key={item}
                        className="flex items-start gap-2 text-muted-foreground"
                      >
                        <AlertCircle
                          className="mt-0.5 size-3.5 shrink-0 text-amber-600/80 dark:text-amber-400/80"
                          strokeWidth={1.7}
                        />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-muted-foreground">
                    <Link
                      href={
                        job.opportunityId
                          ? `/resumes?tab=tailor&opportunity=${encodeURIComponent(job.opportunityId)}`
                          : `/resumes?tab=tailor&job=${encodeURIComponent(job.id)}`
                      }
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-primary"
                    >
                      <File02 className="size-3.5 shrink-0" strokeWidth={1.6} />
                      <span className="text-foreground/85 underline decoration-border underline-offset-4 transition-colors hover:text-primary hover:decoration-primary/60">
                        Tailor {job.recommendedResume}
                      </span>
                    </Link>
                    <Link
                      href={`/network?company=${encodeURIComponent(job.company)}`}
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-primary"
                    >
                      <Share07 className="size-3.5 shrink-0" strokeWidth={1.6} />
                      <span className="text-foreground/85 underline decoration-border underline-offset-4 transition-colors hover:text-primary hover:decoration-primary/60">
                        {job.connectionSummary
                          ? job.connectionSummary
                          : `Search ${job.company} in Network`}
                      </span>
                    </Link>
                  </div>
                </section>

                {/* Role Details */}
                <section className="space-y-4 border-t border-border/50 pt-5">
                  {job.description && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-medium text-muted-foreground">
                        Overview
                      </h3>
                      <p className="whitespace-pre-line text-[13px] leading-relaxed text-foreground/85">
                        {job.description.slice(0, 2400)}
                      </p>
                    </div>
                  )}

                  {job.responsibilities.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-medium text-muted-foreground">
                        Responsibilities
                      </h3>
                      <ul className="space-y-1 text-[13px] leading-relaxed text-foreground/80">
                        {job.responsibilities.map((item) => (
                          <li key={item} className="flex gap-2">
                            <span className="text-muted-foreground/50">–</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {job.requirements.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-medium text-muted-foreground">
                        Requirements
                      </h3>
                      <ul className="space-y-1 text-[13px] leading-relaxed text-foreground/80">
                        {job.requirements.map((item) => (
                          <li key={item} className="flex gap-2">
                            <span className="text-muted-foreground/50">–</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="pt-1 font-mono text-[11px] text-muted-foreground/70">
                    {job.skills.join(" · ")} · Found {job.discoveredAgo} via{" "}
                    {job.source}
                  </p>
                </section>
              </div>

              {/* Right Column: Feedback & Memory Consolidation */}
              <AgentFeedbackPanel
                key={job.id}
                job={job}
                jobFeedback={feedbackEntries}
                onSubmitFeedback={onSubmitFeedback}
                onPromoteDealbreaker={onPromoteDealbreaker}
              />
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
