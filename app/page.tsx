import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { DashboardOverview } from "@/components/dashboard/dashboard-overview";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { MorningBrief } from "@/components/dashboard/morning-brief";
import { loadDashboardData } from "@/lib/dashboard/queries";

export const metadata: Metadata = { title: "Dashboard" };

async function DashboardLoader() {
  await connection();
  const snapshot = await loadDashboardData();

  return (
    <div className="flex flex-1 flex-col gap-6 pb-8">
      <MorningBrief brief={snapshot.brief} timezone={snapshot.timezone} />
      <DashboardOverview snapshot={snapshot} />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardLoader />
    </Suspense>
  );
}
