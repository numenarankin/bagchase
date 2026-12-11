"use client";

import Link from "next/link";
import { ArrowUpRightIcon } from "lucide-react";
import { SearchActivityChart } from "@/components/dashboard/activity-chart";
import { DashboardWorkPanel } from "@/components/dashboard/dashboard-work-panel";
import { PipelineBreakdownPie } from "@/components/dashboard/pipeline-breakdown-pie";
import { SummaryStats } from "@/components/dashboard/summary-stats";
import type { DashboardSnapshot } from "@/lib/dashboard/types";

export function DashboardOverview({
  snapshot,
}: {
  snapshot: DashboardSnapshot;
}) {
  if (snapshot.mode === "unauthenticated") {
    return (
      <div className="max-w-xl space-y-3 rounded-[0.15rem] border border-border/70 p-6">
        <h2 className="text-sm font-medium text-foreground">
          Sign in to view your live Dashboard
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Your Morning Brief, overnight Fit × Conversion job matches, Gmail
          reply tracking, and GTM pipeline KPIs appear here once signed in.
        </p>
        <Link
          href="/auth"
          className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-primary-foreground transition-opacity hover:opacity-90"
        >
          Sign in
          <ArrowUpRightIcon className="size-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <>
      <SummaryStats kpis={snapshot.kpis} goals={snapshot.goals} />

      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
        <SearchActivityChart
          dailyByTrack={snapshot.dailyByTrack}
          monthlyAll={snapshot.monthlyAll}
          hasActivityData={snapshot.hasActivityData}
          className="lg:col-span-2"
        />
        <PipelineBreakdownPie
          opportunities={snapshot.opportunities}
          tracks={snapshot.tracks}
        />
      </div>

      <DashboardWorkPanel
        initialJobs={snapshot.discoveredJobs}
        initialTasks={snapshot.tasks}
        mode={snapshot.mode}
        setupHints={snapshot.setupHints}
      />
    </>
  );
}
