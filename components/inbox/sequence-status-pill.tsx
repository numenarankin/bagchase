"use client";

import type { SequenceEnrollmentSummary } from "@/lib/gmail/types";
import { formatInboxDateTime } from "@/lib/gmail/time";
import { cn } from "@/lib/utils";

export function SequenceStatusPill({
  enrollment,
  timezone,
  compact = false,
}: {
  enrollment: SequenceEnrollmentSummary | null | undefined;
  timezone?: string;
  compact?: boolean;
}) {
  if (!enrollment) return null;

  const { status, currentStep, totalSteps, nextSendAt } = enrollment;
  const displayStep = Math.min(Math.max(1, currentStep), Math.max(1, totalSteps));

  let label = "";
  let tone = "border-border/70 bg-muted/50 text-muted-foreground";

  switch (status) {
    case "draft_ready":
      label = "Draft Ready";
      tone = "border-primary/30 bg-primary/10 text-primary";
      break;
    case "active":
      label = compact
        ? `Seq ${displayStep}/${totalSteps}`
        : `Sequenced · Touch ${displayStep}/${totalSteps}`;
      tone = "border-sky-500/35 bg-sky-500/10 text-sky-600 dark:text-sky-400";
      break;
    case "replied":
      label = compact ? "Auto-Stopped" : "Auto-Stopped: Replied";
      tone =
        "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
      break;
    case "bounced":
      label = "Bounced";
      tone = "border-destructive/40 bg-destructive/10 text-destructive";
      break;
    case "paused":
      label = "Paused";
      tone =
        "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400";
      break;
    case "completed":
      label = compact ? "Done" : "Sequence Completed";
      tone = "border-border/70 bg-muted/40 text-muted-foreground";
      break;
    case "canceled":
      return null;
  }

  const tooltip =
    status === "active" && nextSendAt
      ? `Next touch scheduled: ${formatInboxDateTime(nextSendAt, timezone)}`
      : enrollment.stoppedReason
        ? `Reason: ${enrollment.stoppedReason}`
        : undefined;

  return (
    <span
      title={tooltip}
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase tracking-wider",
        tone
      )}
    >
      {label}
    </span>
  );
}
