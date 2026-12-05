import { DashboardOverview } from "@/components/dashboard/dashboard-overview";
import { MorningBrief } from "@/components/dashboard/morning-brief";
import { getDashboardSnapshot } from "@/lib/dashboard/data";

export const metadata = { title: "Dashboard" };

export default function DashboardPage() {
  const snapshot = getDashboardSnapshot();

  return (
    <div className="flex flex-1 flex-col gap-6 pb-8">
      <MorningBrief summary={snapshot.briefSummary} />
      <DashboardOverview snapshot={snapshot} />
    </div>
  );
}
