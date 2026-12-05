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
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  bagchaseHref,
  CANONICAL_OPPORTUNITIES,
} from "@/lib/bagchase/canonical";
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

interface FeedbackSubmitPayload {
  job: DiscoveredJob;
  sentiment: FeedbackSentiment;
  userScore: number;
  tags: string[];
  note: string;
}

interface JobSwipeUpDrawerProps {
  job: DiscoveredJob | null;
  onClose: () => void;
  onTogglePipeline: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
  onRestore: (jobId: string) => void;
  feedbackEntries: AgentFeedbackEntry[];
  onSubmitFeedback: (payload: FeedbackSubmitPayload) => void;
}

function resolveCanonicalRoleId(job: DiscoveredJob): string {
  const companyLower = job.company.toLowerCase();
  const match = CANONICAL_OPPORTUNITIES.find(
    (opp) => opp.company.toLowerCase() === companyLower
  );
  return match?.resumeRoleId ?? match?.id ?? job.id;
}

function AgentFeedbackPanel({
  job,
  jobFeedback,
  onSubmitFeedback,
}: {
  job: DiscoveredJob;
  jobFeedback: AgentFeedbackEntry[];
  onSubmitFeedback: (payload: FeedbackSubmitPayload) => void;
}) {
  const [sentiment, setSentiment] = useState<FeedbackSentiment>("positive");
  const [sentimentTouched, setSentimentTouched] = useState(false);
  const [userScore, setUserScore] = useState<number>(job.matchScore);
  const [scoreTouched, setScoreTouched] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [justSaved, setJustSaved] = useState(false);

  const delta = userScore - job.matchScore;

  function handleSentimentChange(next: FeedbackSentiment) {
    setSentiment(next);
    setSentimentTouched(true);
    setSelectedTags([]);
    setJustSaved(false);
  }

  function handleScoreChange(raw: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(raw)));
    setUserScore(clamped);
    setScoreTouched(true);
    setJustSaved(false);
  }

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
    setJustSaved(false);
  }

  function handleSaveFeedback() {
    if (!canSubmitFeedback) return;
    onSubmitFeedback({
      job,
      sentiment,
      userScore,
      tags: selectedTags,
      note: note.trim(),
    });
    setSelectedTags([]);
    setNote("");
    setScoreTouched(false);
    setSentimentTouched(false);
    setJustSaved(true);
  }

  const canSubmitFeedback =
    sentimentTouched ||
    scoreTouched ||
    selectedTags.length > 0 ||
    note.trim().length > 0;

  return (
    <div className="space-y-4 p-6 lg:col-span-5">
      <div className="space-y-1">
        <h3 className="text-xs font-medium text-foreground">Agent feedback</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Score the fit and add notes to sharpen future cron scans.
        </p>
      </div>

      {/* Sentiment toggle */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => handleSentimentChange("positive")}
          className={cn(
            "flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors",
            sentiment === "positive"
              ? "border-primary/40 bg-primary/10 font-medium text-primary"
              : "border-border/70 text-muted-foreground hover:text-foreground"
          )}
        >
          <ThumbsUp className="size-3.5" strokeWidth={1.6} />
          More like this
        </button>
        <button
          type="button"
          onClick={() => handleSentimentChange("negative")}
          className={cn(
            "flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors",
            sentiment === "negative"
              ? "border-destructive/40 bg-destructive/10 font-medium text-destructive"
              : "border-border/70 text-muted-foreground hover:text-foreground"
          )}
        >
          <ThumbsDown className="size-3.5" strokeWidth={1.6} />
          Less like this
        </button>
      </div>

      {/* Quick tags */}
      <div className="flex flex-wrap gap-1">
        {FEEDBACK_TAGS[sentiment].map((tag) => {
          const active = selectedTags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => toggleTag(tag)}
              className={cn(
                "cursor-pointer rounded-md px-2 py-1 text-[11px] transition-colors",
                active
                  ? "bg-accent font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {tag}
            </button>
          );
        })}
      </div>

      {/* User Fit Score (0-100) right above feedback input */}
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
          <span>Agent: {job.matchScore}</span>
          <span>100</span>
        </div>
      </div>

      {/* Larger feedback input box */}
      <Textarea
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          setJustSaved(false);
        }}
        rows={6}
        placeholder={
          sentiment === "positive"
            ? "Tell the agent what made this a strong match (comp, team, scope, stack, culture)..."
            : "Tell the agent why this missed the mark so it adjusts future scoring..."
        }
        className="min-h-[144px] resize-y bg-background text-xs leading-relaxed"
      />

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {justSaved ? (
            <span className="inline-flex items-center gap-1 text-primary">
              <Check className="size-3" strokeWidth={2} />
              Saved to memory
            </span>
          ) : (
            "Applies on next scan"
          )}
        </span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!canSubmitFeedback}
          onClick={handleSaveFeedback}
          className="h-7 px-2.5 text-xs"
        >
          Save to memory
        </Button>
      </div>

      {jobFeedback.length > 0 && (
        <div className="space-y-2 border-t border-border/50 pt-4">
          <span className="text-[11px] text-muted-foreground">
            Memory from this role
          </span>
          <div className="space-y-2">
            {jobFeedback.map((entry) => (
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
                  <span className="leading-snug">{entry.memorySummary}</span>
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
  onClose,
  onTogglePipeline,
  onDismiss,
  onRestore,
  feedbackEntries,
  onSubmitFeedback,
}: JobSwipeUpDrawerProps) {
  const open = job !== null;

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

  const jobFeedback = job
    ? feedbackEntries.filter((entry) => entry.jobId === job.id)
    : [];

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
            className="relative z-10 mx-auto flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-xl border-x border-t border-border bg-card text-card-foreground shadow-2xl"
          >
            {/* Subtle handle */}
            <div className="flex justify-center pt-2.5 pb-1">
              <div className="h-1 w-9 rounded-full bg-border" />
            </div>

            {/* Quiet Header */}
            <div className="flex items-start justify-between gap-4 border-b border-border/60 px-6 pt-2 pb-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground/90">
                    {job.company}
                  </span>
                  <span className="opacity-40">·</span>
                  <span>{job.remoteStatus}</span>
                  <span className="opacity-40">·</span>
                  <span>{job.location}</span>
                  <span className="opacity-40">·</span>
                  <span className="font-mono text-foreground/90 tabular-nums">
                    ${job.salaryMin}k–${job.salaryMax}k
                  </span>
                  <span className="opacity-40">·</span>
                  <span className="font-mono font-medium text-primary tabular-nums">
                    {job.matchScore}% match
                  </span>
                </div>

                <h2 className="font-heading text-lg font-semibold tracking-tight text-foreground">
                  {job.title}
                </h2>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={job.status === "pipeline" ? "secondary" : "default"}
                  onClick={() => onTogglePipeline(job.id)}
                  className={cn(
                    "h-7 gap-1 px-2.5 text-xs",
                    job.status === "pipeline" &&
                      "bg-primary/15 text-primary hover:bg-primary/20"
                  )}
                >
                  {job.status === "pipeline" ? (
                    <>
                      <Check className="size-3.5" strokeWidth={2} />
                      In pipeline
                    </>
                  ) : (
                    <>
                      <Plus className="size-3.5" strokeWidth={1.8} />
                      Pipeline
                    </>
                  )}
                </Button>

                {job.status === "dismissed" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2.5 text-xs"
                    onClick={() => onRestore(job.id)}
                  >
                    <RefreshCcw01 className="size-3" strokeWidth={1.7} />
                    Restore
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      onDismiss(job.id);
                      onClose();
                    }}
                  >
                    Dismiss
                  </Button>
                )}

                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Open listing"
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

                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Close"
                  className="size-7 text-muted-foreground"
                  onClick={onClose}
                >
                  <XClose className="size-3.5" strokeWidth={1.7} />
                </Button>
              </div>
            </div>

            {/* Body: Left details & rationale, Right quiet feedback */}
            <div className="quiet-scrollbar grid min-h-0 flex-1 grid-cols-1 divide-y divide-border/60 overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              {/* Left: Rationale & Role Details */}
              <div className="space-y-6 p-6 lg:col-span-7">
                {/* Agent Rationale */}
                <section className="space-y-3">
                  <h3 className="text-xs font-medium text-muted-foreground">
                    Agent rationale
                  </h3>
                  <p className="border-l-2 border-primary/70 pl-3.5 text-[13.5px] leading-relaxed text-foreground/90">
                    {job.agentRationale}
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
                          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/70"
                          strokeWidth={1.7}
                        />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-muted-foreground">
                    <Link
                      href={bagchaseHref.resumes({
                        tab: "tailor",
                        role: resolveCanonicalRoleId(job),
                      })}
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-primary"
                    >
                      <File02 className="size-3.5 shrink-0" strokeWidth={1.6} />
                      <span className="text-foreground/85 underline decoration-border underline-offset-4 transition-colors hover:text-primary hover:decoration-primary/60">
                        {job.recommendedResume}
                      </span>
                    </Link>
                    <Link
                      href={bagchaseHref.network({ company: job.company })}
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-primary"
                    >
                      <Share07 className="size-3.5 shrink-0" strokeWidth={1.6} />
                      <span className="text-foreground/85 underline decoration-border underline-offset-4 transition-colors hover:text-primary hover:decoration-primary/60">
                        {job.warmPathHighlight ??
                          `${job.warmPathsCount} warm paths`}
                      </span>
                    </Link>
                  </div>
                </section>

                {/* Role Details */}
                <section className="space-y-4 border-t border-border/50 pt-5">
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-medium text-muted-foreground">
                      Overview
                    </h3>
                    <p className="text-[13.5px] leading-relaxed text-foreground/85">
                      {job.description}
                    </p>
                  </div>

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

                  <p className="pt-1 font-mono text-[11px] text-muted-foreground/70">
                    {job.skills.join(" · ")} · Found {job.discoveredAgo} via{" "}
                    {job.source}
                  </p>
                </section>
              </div>

              {/* Right: Keyed per job so fit score resets cleanly */}
              <AgentFeedbackPanel
                key={job.id}
                job={job}
                jobFeedback={jobFeedback}
                onSubmitFeedback={onSubmitFeedback}
              />
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
