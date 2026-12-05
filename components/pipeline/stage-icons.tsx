import { cn } from "@/lib/utils";
import type {
  KanbanStage,
  PipelineTrackKey,
  PriorityLevel,
} from "@/lib/pipeline/data";
import { TRACK_MAP } from "@/lib/pipeline/data";

/** Distinct geometric stage glyphs so status is communicated by shape + color. */
export function StageMark({
  stage,
  className,
}: {
  stage: KanbanStage;
  className?: string;
}) {
  const base = cn("size-3.5 shrink-0", className);

  switch (stage) {
    case "Saved":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={cn(base, "text-muted-foreground")} aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2.5" />
        </svg>
      );
    case "Applied":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={cn(base, "text-sky-400")} aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 2.5A5.5 5.5 0 0 1 13.5 8H8V2.5Z" fill="currentColor" />
        </svg>
      );
    case "Outreach":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={cn(base, "text-violet-400")} aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 2.5A5.5 5.5 0 0 1 8 13.5V2.5Z" fill="currentColor" />
        </svg>
      );
    case "Interviewing":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={cn(base, "text-amber-400")} aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 2.5A5.5 5.5 0 1 1 2.5 8H8V2.5Z" fill="currentColor" />
        </svg>
      );
    case "Offer":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={cn(base, "text-primary")} aria-hidden="true">
          <circle cx="8" cy="8" r="6" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5.4 8.2L7.2 10L10.8 6.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "Closed":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={cn(base, "text-muted-foreground/70")} aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5.5 8H10.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "Lost":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={cn(base, "text-destructive/80")} aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5.75 5.75L10.25 10.25M10.25 5.75L5.75 10.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
  }
}

/** Signal-bars glyph for opportunity priority. */
export function PriorityMark({
  priority,
  className,
}: {
  priority: PriorityLevel;
  className?: string;
}) {
  const activeBars = priority === "High" ? 3 : priority === "Medium" ? 2 : 1;
  const activeColor =
    priority === "High"
      ? "text-primary"
      : priority === "Medium"
        ? "text-amber-400"
        : "text-muted-foreground";

  return (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      className={cn("size-3.5 shrink-0", className)}
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="8.5"
        width="2.5"
        height="4"
        rx="0.75"
        className={activeBars >= 1 ? activeColor : "text-border"}
        fill="currentColor"
      />
      <rect
        x="5.75"
        y="5.5"
        width="2.5"
        height="7"
        rx="0.75"
        className={activeBars >= 2 ? activeColor : "text-border"}
        fill="currentColor"
      />
      <rect
        x="10"
        y="2.5"
        width="2.5"
        height="10"
        rx="0.75"
        className={activeBars >= 3 ? activeColor : "text-border"}
        fill="currentColor"
      />
    </svg>
  );
}

/** Machined monogram tile for a company name. */
export function CompanyMonogram({
  company,
  trackKey,
  size = "sm",
}: {
  company: string;
  trackKey: PipelineTrackKey;
  size?: "sm" | "md";
}) {
  const initials = company
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("")
    .slice(0, 2);

  const tone = TRACK_MAP[trackKey]?.tone ?? "emerald";
  const toneClass =
    tone === "emerald"
      ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 border-emerald-500/25"
      : tone === "sky"
        ? "bg-sky-500/12 text-sky-600 dark:text-sky-300 border-sky-500/25"
        : tone === "violet"
          ? "bg-violet-500/12 text-violet-600 dark:text-violet-300 border-violet-500/25"
          : "bg-amber-500/12 text-amber-600 dark:text-amber-300 border-amber-500/25";

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[5px] border font-semibold tracking-tight select-none",
        size === "sm" ? "size-5 text-[10px]" : "size-8 text-xs",
        toneClass
      )}
      aria-hidden="true"
    >
      {initials || "BC"}
    </span>
  );
}

export function trackTonePillClass(trackKey: PipelineTrackKey): string {
  const tone = TRACK_MAP[trackKey]?.tone ?? "emerald";
  switch (tone) {
    case "emerald":
      return "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300";
    case "sky":
      return "border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-300";
    case "violet":
      return "border-violet-500/25 bg-violet-500/10 text-violet-600 dark:text-violet-300";
    case "amber":
      return "border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-300";
  }
}

export function matchScoreClass(score: number): string {
  if (score >= 92) {
    return "border-primary/30 bg-primary/12 text-primary";
  }
  if (score >= 86) {
    return "border-border bg-secondary/80 text-foreground";
  }
  return "border-border bg-muted/60 text-muted-foreground";
}
