"use client";

import { memo } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { formatCompRange, type PipelineCard } from "@/lib/pipeline/types";
import { ConnectionTierBadge } from "@/components/pipeline/stage-icons";

interface PipelineCardSurfaceProps {
  card: PipelineCard;
  isSelected?: boolean;
  isLifted?: boolean;
  isOverlay?: boolean;
}

export function PipelineCardSurface({
  card,
  isSelected = false,
  isLifted = false,
  isOverlay = false,
}: PipelineCardSurfaceProps) {
  const urgentFollowUp =
    card.followUp &&
    (card.followUp.state === "overdue" || card.followUp.state === "due-soon")
      ? card.followUp
      : null;

  const isTrueRemote = card.remoteVerification === "true_remote";
  const isW2Healthcare =
    card.employmentType === "w2_full_time" &&
    card.healthcareStatus === "confirmed";
  const displayScore =
    card.priorityScore > 0 ? card.priorityScore : card.matchScore;

  return (
    <div
      className={cn(
        "group relative flex flex-col gap-1.5 rounded-lg border bg-card/85 px-3.5 py-3 text-left transition-colors select-none",
        isOverlay
          ? "border-primary/45 bg-popover shadow-[0_16px_36px_-12px_rgba(0,0,0,0.55)]"
          : isSelected
            ? "border-primary/50 bg-accent/50"
            : isLifted
              ? "border-primary/50 bg-accent/60 ring-1 ring-primary/30"
              : "border-border/70 hover:border-foreground/18 hover:bg-card"
      )}
    >
      {/* Line 1: Company + Priority Score (Fit × Conv tooltip) */}
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs text-muted-foreground">
          {card.company}
        </span>
        {displayScore > 0 ? (
          <span
            className={cn(
              "shrink-0 font-mono text-[11px] tabular-nums",
              displayScore >= 90
                ? "font-medium text-primary"
                : "text-muted-foreground/80"
            )}
            title={`Priority ${displayScore}% · Fit ${card.fitScore}% · Conv ${card.conversionScore}%`}
          >
            {displayScore}%
          </span>
        ) : (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground/60">
            {card.code}
          </span>
        )}
      </div>

      {/* Line 2: Role Title */}
      <p className="line-clamp-2 text-[13.5px] leading-snug font-medium text-foreground">
        {card.role}
      </p>

      {/* Line 3: Comp · Remote/EA Verification + highest-priority GTM cue */}
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground/85">
        <span className="flex min-w-0 items-center gap-1 truncate tabular-nums">
          <span className="font-mono">
            {formatCompRange(card.salaryMinUsd, card.salaryMaxUsd)}
          </span>
          <span className="opacity-40">·</span>
          <span className="truncate">
            {isTrueRemote ? "True Remote" : card.remoteStatus}
          </span>
          {isW2Healthcare && (
            <span
              title="W-2 Full-Time + Healthcare Confirmed"
              className="ml-0.5 shrink-0 rounded bg-primary/10 px-1 py-px font-mono text-[9.5px] font-medium text-primary"
            >
              W-2+HC
            </span>
          )}
        </span>

        {urgentFollowUp ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 text-[11px]",
              urgentFollowUp.state === "overdue"
                ? "text-destructive"
                : "text-amber-500 dark:text-amber-300"
            )}
            title={urgentFollowUp.label}
          >
            <span
              className={cn(
                "size-1.5 rounded-full",
                urgentFollowUp.state === "overdue"
                  ? "bg-destructive"
                  : "bg-amber-400"
              )}
            />
            <span>{urgentFollowUp.dueDate}</span>
          </span>
        ) : card.responded ? (
          <span
            className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-primary/90"
            title={card.lastEmailSubject ?? "Gmail reply received"}
          >
            <span className="size-1.5 rounded-full bg-primary" />
            <span>Replied</span>
          </span>
        ) : card.bestConnectionTier !== "cold" ? (
          <ConnectionTierBadge
            tier={card.bestConnectionTier}
            summary={card.connectionSummary}
            compact
          />
        ) : card.enrichmentStatus === "running" ? (
          <span className="shrink-0 animate-pulse font-mono text-[10px] text-primary">
            Enriching…
          </span>
        ) : null}
      </div>
    </div>
  );
}

interface PipelineCardItemProps {
  card: PipelineCard;
  isSelected: boolean;
  isDragging: boolean;
  isKeyboardLifted: boolean;
  isFocused: boolean;
  reducedMotion: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLButtonElement>, card: PipelineCard) => void;
  onClick: (card: PipelineCard) => void;
  onFocus: (cardId: string) => void;
  registerRef: (cardId: string, el: HTMLButtonElement | null) => void;
}

export const PipelineCardItem = memo(function PipelineCardItem({
  card,
  isSelected,
  isDragging,
  isKeyboardLifted,
  isFocused,
  reducedMotion,
  onPointerDown,
  onClick,
  onFocus,
  registerRef,
}: PipelineCardItemProps) {
  return (
    <motion.div
      layout={reducedMotion ? false : "position"}
      transition={
        reducedMotion
          ? { duration: 0 }
          : { type: "spring", stiffness: 460, damping: 36, mass: 0.85 }
      }
      data-card-id={card.id}
      className={cn(isDragging && "opacity-25")}
    >
      <button
        ref={(el) => registerRef(card.id, el)}
        type="button"
        tabIndex={isFocused ? 0 : -1}
        aria-roledescription="draggable opportunity card"
        aria-label={`${card.company} ${card.role}, ${card.stage}, ${card.matchScore}% priority${isKeyboardLifted ? ", lifted" : ""}`}
        aria-pressed={isKeyboardLifted || undefined}
        onPointerDown={(e) => onPointerDown(e, card)}
        onClick={() => onClick(card)}
        onFocus={() => onFocus(card.id)}
        className={cn(
          "block w-full cursor-grab rounded-lg text-left outline-none active:cursor-grabbing",
          "focus-visible:ring-2 focus-visible:ring-ring/60"
        )}
      >
        <PipelineCardSurface
          card={card}
          isSelected={isSelected}
          isLifted={isKeyboardLifted}
        />
      </button>
    </motion.div>
  );
});
