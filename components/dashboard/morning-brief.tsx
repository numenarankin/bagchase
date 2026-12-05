"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DashboardSnapshot } from "@/lib/dashboard/data";

const MIN_REVEAL_CPS = 360;

interface TextSegment {
  text: string;
  strong?: boolean;
}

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

function renderRevealedSegments(segments: TextSegment[], visibleChars: number) {
  let remaining = visibleChars;
  return segments.map((seg, i) => {
    if (remaining <= 0) return null;
    const slice = seg.text.slice(0, remaining);
    remaining -= slice.length;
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
  summary,
}: {
  summary: DashboardSnapshot["briefSummary"];
}) {
  const greeting = useLocalGreeting();
  const prefersReducedMotion = usePrefersReducedMotion();

  const bodySegments = useMemo<TextSegment[]>(() => {
    const companiesText =
      summary.repliedCompanies.length >= 2
        ? `${summary.repliedCompanies[0]} and ${summary.repliedCompanies[1]}`
        : summary.repliedCompanies[0] ?? "Stripe";
    const rolesWord = summary.discoveredCount === 1 ? "role" : "roles";

    return [
      { text: "You have " },
      { text: `${summary.activeCount} active opportunities`, strong: true },
      { text: " moving through your pipeline, including " },
      { text: `${summary.interviewCount} active interviews`, strong: true },
      { text: ` and ${summary.followUpsDue} follow-ups due within 48 hours. ` },
      { text: companiesText, strong: true },
      {
        text: ` both replied in Gmail today, while ${summary.warmPathsTotal} warm LinkedIn paths remain open across your top-matched roles (${summary.avgMatchTop}% avg match). Your agent also surfaced ${summary.discoveredCount} new ${rolesWord} overnight, and your weekly application target sits at `,
      },
      {
        text: `${summary.weeklyAppsDone} of ${summary.weeklyAppsTarget}`,
        strong: true,
      },
      { text: " on pace for Friday." },
    ];
  }, [summary]);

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

  return (
    <div className="max-w-4xl pt-2">
      <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
        {greeting}
      </h1>
      <p className="mt-2 min-h-12 text-sm leading-relaxed text-muted-foreground">
        {renderRevealedSegments(bodySegments, visibleChars)}
      </p>
    </div>
  );
}
