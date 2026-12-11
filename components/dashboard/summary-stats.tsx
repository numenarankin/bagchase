"use client";

import { useState } from "react";
import Link from "next/link";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import type { DashboardKpis, GoalSnapshot } from "@/lib/dashboard/types";
import { cn } from "@/lib/utils";

type DeltaWindow = "7d" | "30d";

function Stat({
  label,
  value,
  delta,
  sub,
  href,
}: {
  label: string;
  value: string;
  delta?: number | null;
  sub?: string;
  href: string;
}) {
  const hasDelta = typeof delta === "number" && Number.isFinite(delta);
  const positive = hasDelta && delta >= 0;

  return (
    <Link
      href={href}
      className="flex flex-col gap-1.5 rounded-[0.15rem] border border-border/70 px-4 py-3.5 transition-colors hover:border-border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/50"
    >
      <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-xl font-medium tracking-tight tabular-nums text-foreground">
          {value}
        </span>
        {hasDelta ? (
          <span
            className={cn(
              "font-mono text-[11px] tabular-nums",
              positive ? "text-primary" : "text-destructive"
            )}
          >
            {positive ? "+" : "−"}
            {Math.abs(delta * 100).toFixed(1)}%
          </span>
        ) : delta === null ? (
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground/60">
            —
          </span>
        ) : null}
        {sub ? (
          <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
            {sub}
          </span>
        ) : null}
      </div>
    </Link>
  );
}

export function SummaryStats({
  kpis,
  goals,
}: {
  kpis: DashboardKpis;
  goals: GoalSnapshot;
}) {
  const [deltaWindow, setDeltaWindow] = useState<DeltaWindow>("7d");

  const appsCount =
    deltaWindow === "7d" ? kpis.applications7d : kpis.applications30d;
  const outboundCount =
    deltaWindow === "7d" ? kpis.outboundSent7d : kpis.outboundSent30d;
  const appsDelta =
    deltaWindow === "7d"
      ? kpis.applicationsChange7d
      : kpis.applicationsChange30d;
  const outboundDelta =
    deltaWindow === "7d" ? kpis.outboundChange7d : kpis.outboundChange30d;
  const responseDelta =
    deltaWindow === "7d" ? kpis.responseChange7d : kpis.responseChange30d;
  const interviewDelta =
    deltaWindow === "7d" ? kpis.interviewChange7d : kpis.interviewChange30d;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-end">
        <div
          role="group"
          aria-label="KPI window"
          className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest"
        >
          <span className="text-muted-foreground/70">Window:</span>
          {(["7d", "30d"] as const).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={deltaWindow === w}
              onClick={() => setDeltaWindow(w)}
              className={cn(
                "cursor-pointer transition-colors",
                deltaWindow === w
                  ? "font-medium text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <Stat
          label={`Applications · ${deltaWindow}`}
          value={String(appsCount)}
          delta={appsDelta}
          sub={
            outboundCount > 0 ? `${outboundCount} outbound` : undefined
          }
          href={bagchaseHref.pipeline()}
        />
        <Stat
          label={`Outbound sent · ${deltaWindow}`}
          value={String(outboundCount)}
          delta={outboundDelta}
          sub={
            kpis.draftsReadyCount > 0
              ? `${kpis.draftsReadyCount} ready`
              : undefined
          }
          href="/inbox?view=outbound-queue"
        />
        <Stat
          label="Response rate"
          value={`${(kpis.responseRate * 100).toFixed(1)}%`}
          delta={responseDelta}
          sub={
            kpis.repliesWaitingCount > 0
              ? `${kpis.repliesWaitingCount} waiting`
              : undefined
          }
          href={bagchaseHref.inbox()}
        />
        <Stat
          label="Interview conv."
          value={`${(kpis.interviewConversion * 100).toFixed(1)}%`}
          delta={interviewDelta}
          href={bagchaseHref.pipeline()}
        />
        <Stat
          label="Follow-up adherence"
          value={
            kpis.followUpAdherencePct !== null
              ? `${kpis.followUpAdherencePct}%`
              : "—"
          }
          sub={
            goals.hasGoals
              ? `${goals.weeklyApps.done}/${goals.weeklyApps.target} wk apps`
              : "Set weekly goals"
          }
          href={bagchaseHref.goals()}
        />
      </div>
    </div>
  );
}
