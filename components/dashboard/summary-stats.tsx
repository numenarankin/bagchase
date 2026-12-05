"use client";

import Link from "next/link";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import type { GoalSnapshot } from "@/lib/dashboard/data";
import { cn } from "@/lib/utils";

function Stat({
  label,
  value,
  delta,
  href,
}: {
  label: string;
  value: string;
  delta?: number;
  href: string;
}) {
  const positive = delta !== undefined && delta >= 0;
  return (
    <Link
      href={href}
      className="flex flex-col gap-1.5 rounded-[0.15rem] border border-border/70 px-4 py-3.5 transition-colors hover:border-border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/50"
    >
      <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
      <div className="flex items-baseline gap-2">
        <span className="text-xl font-medium tracking-tight tabular-nums text-foreground">
          {value}
        </span>
        {delta !== undefined ? (
          <span
            className={cn(
              "font-mono text-[11px] tabular-nums",
              positive ? "text-primary" : "text-destructive"
            )}
          >
            {positive ? "+" : "−"}
            {Math.abs(delta * 100).toFixed(1)}%
          </span>
        ) : null}
      </div>
    </Link>
  );
}

export function SummaryStats({
  applications7d,
  applicationsChange7d,
  responseRate,
  responseChange7d,
  interviewConversion,
  interviewChange7d,
  goals,
}: {
  applications7d: number;
  applicationsChange7d: number;
  responseRate: number;
  responseChange7d: number;
  interviewConversion: number;
  interviewChange7d: number;
  goals: GoalSnapshot;
}) {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
      <Stat
        label="Applications · 7d"
        value={String(applications7d)}
        delta={applicationsChange7d}
        href={bagchaseHref.pipeline()}
      />
      <Stat
        label="Response rate"
        value={`${(responseRate * 100).toFixed(1)}%`}
        delta={responseChange7d}
        href={bagchaseHref.pipeline()}
      />
      <Stat
        label="Interview conv."
        value={`${(interviewConversion * 100).toFixed(1)}%`}
        delta={interviewChange7d}
        href={bagchaseHref.pipeline()}
      />
      <Stat
        label="Weekly goal"
        value={`${goals.weeklyApps.done}/${goals.weeklyApps.target}`}
        href={bagchaseHref.goals()}
      />
      <Stat
        label="Follow-up adherence"
        value={`${goals.followUpAdherencePct}%`}
        href={bagchaseHref.goals()}
      />
    </div>
  );
}
