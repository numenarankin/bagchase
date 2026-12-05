"use client";

import { SearchActivityChart } from "@/components/dashboard/activity-chart";
import { DashboardWorkPanel } from "@/components/dashboard/dashboard-work-panel";
import { PipelineBreakdownPie } from "@/components/dashboard/pipeline-breakdown-pie";
import { SummaryStats } from "@/components/dashboard/summary-stats";
import type { DashboardSnapshot } from "@/lib/dashboard/data";

export function DashboardOverview({
  snapshot,
}: {
  snapshot: DashboardSnapshot;
}) {
  return (
    <>
      <SummaryStats
        applications7d={snapshot.applications7d}
        applicationsChange7d={snapshot.applicationsChange7d}
        responseRate={snapshot.responseRate}
        responseChange7d={snapshot.responseChange7d}
        interviewConversion={snapshot.interviewConversion}
        interviewChange7d={snapshot.interviewChange7d}
        goals={snapshot.goals}
      />

      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
        <SearchActivityChart
          dailyByTrack={snapshot.dailyByTrack}
          monthlyAll={snapshot.monthlyAll}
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
      />
    </>
  );
}
