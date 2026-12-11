"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AlertTriangleIcon } from "lucide-react";
import type { BriefSegment, MorningBriefPayload } from "@/lib/dashboard/types";
import { cn } from "@/lib/utils";

const MIN_REVEAL_CPS = 360;

function getGreetingForHour(hour: number): string {
  if (hour < 12) return "Good morning.";
  if (hour < 18) return "Good afternoon.";
  return "Good evening.";
}

const noSubscribe = () => () => {};
function useLocalGreeting(): string {
  return useSyncExternalStore(
    noSubscribe,
    () => getGreetingForHour(new Date().getHours()),
    () => "Good morning."
  );
}

function subscribeReducedMotion(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false
  );
}

function formatGeneratedTime(iso: string | null, timezone: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    }).format(d);
  } catch {
    return null;
  }
}

function renderRevealedSegments(segments: BriefSegment[], visibleChars: number) {
  let remaining = visibleChars;
  return segments.map((seg, i) => {
    if (remaining <= 0) return null;
    const slice = seg.text.slice(0, remaining);
    remaining -= slice.length;

    if (seg.href) {
      return (
        <Link
          key={i}
          href={seg.href}
          className={cn(
            "transition-colors hover:text-primary hover:underline underline-offset-4",
            seg.strong ? "font-medium text-foreground" : "text-muted-foreground"
          )}
        >
          {slice}
        </Link>
      );
    }

    if (seg.strong) {
      return (
        <strong key={i} className="font-medium text-foreground">
          {slice}
        </strong>
      );
    }

    return <span key={i}>{slice}</span>;
  });
}

export function MorningBrief({
  brief,
  timezone,
}: {
  brief: MorningBriefPayload;
  timezone: string;
}) {
  const greeting = useLocalGreeting();
  const prefersReducedMotion = usePrefersReducedMotion();

  const bodySegments = useMemo<BriefSegment[]>(
    () => brief.segments,
    [brief.segments]
  );

  const totalBodyChars = useMemo(
    () => bodySegments.reduce((acc, s) => acc + s.text.length, 0),
    [bodySegments]
  );

  const [revealed, setRevealed] = useState(0);
  const shownRef = useRef(0);

  useEffect(() => {
    if (prefersReducedMotion) return;

    let raf = 0;
    let last: number | null = null;
    shownRef.current = 0;

    const tick = (ts: number) => {
      if (shownRef.current < totalBodyChars) {
        const backlog = totalBodyChars - shownRef.current;
        const dt = last == null ? 0.016 : (ts - last) / 1000;
        const cps = Math.max(MIN_REVEAL_CPS, backlog / 0.25);
        const step = Math.max(1, Math.round(cps * dt));
        shownRef.current = Math.min(totalBodyChars, shownRef.current + step);
        setRevealed(shownRef.current);
        last = ts;
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [totalBodyChars, prefersReducedMotion]);

  const visibleChars = prefersReducedMotion ? totalBodyChars : revealed;
  const generatedLabel = formatGeneratedTime(brief.generatedAt, timezone);

  const signalChips = [
    brief.metrics.overnightMatchesCount > 0
      ? {
          label: `${brief.metrics.overnightMatchesCount} overnight ${brief.metrics.overnightMatchesCount === 1 ? "match" : "matches"}`,
          href: "/jobs",
          accent: true,
        }
      : null,
    brief.metrics.draftsReadyCount > 0
      ? {
          label: `${brief.metrics.draftsReadyCount} outbound ${brief.metrics.draftsReadyCount === 1 ? "draft" : "drafts"} ready`,
          href: "/inbox?view=outbound-queue",
          accent: true,
        }
      : null,
    brief.metrics.repliesWaitingCount > 0
      ? {
          label: `${brief.metrics.repliesWaitingCount} ${brief.metrics.repliesWaitingCount === 1 ? "reply" : "replies"} waiting`,
          href: "/inbox",
          accent: true,
        }
      : null,
    brief.metrics.followUpsDue > 0
      ? {
          label: `${brief.metrics.followUpsDue} ${brief.metrics.followUpsDue === 1 ? "follow-up" : "follow-ups"} due`,
          href: "/pipeline",
          accent: false,
        }
      : null,
  ].filter(Boolean) as Array<{ label: string; href: string; accent: boolean }>;

  return (
    <div className="max-w-4xl pt-2">
      {brief.gmailStatus === "reauth_required" ? (
        <div
          role="status"
          className="mb-3 inline-flex flex-wrap items-center gap-2 rounded-[0.15rem] border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-foreground"
        >
          <AlertTriangleIcon className="size-3.5 shrink-0 text-amber-400" />
          <span className="text-muted-foreground">
            Gmail sync needs reconnection to keep reply tracking active.
          </span>
          <Link
            href="/settings?tab=gmail"
            className="font-mono text-[10px] font-medium uppercase tracking-wider text-primary hover:underline"
          >
            Reconnect Gmail →
          </Link>
        </div>
      ) : null}

      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          {greeting}
        </h1>
        {generatedLabel ? (
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground/75">
            Brief · {generatedLabel}
          </span>
        ) : null}
      </div>

      <p className="mt-2 min-h-12 text-sm leading-relaxed text-muted-foreground">
        {renderRevealedSegments(bodySegments, visibleChars)}
      </p>

      {signalChips.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {signalChips.map((chip) => (
            <Link
              key={chip.label}
              href={chip.href}
              className={cn(
                "inline-flex items-center rounded-[0.15rem] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-colors",
                chip.accent
                  ? "border-primary/40 bg-primary/5 text-primary hover:bg-primary/10"
                  : "border-border/70 text-muted-foreground hover:border-border hover:text-foreground"
              )}
            >
              {chip.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
