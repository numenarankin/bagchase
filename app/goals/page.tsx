import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { GoalsSkeleton } from "@/components/goals/goals-skeleton";
import { GoalsWorkspace } from "@/components/goals/goals-workspace";
import { loadGoalsWorkspaceData } from "@/lib/goals/queries";

export const metadata: Metadata = { title: "Goals" };

async function GoalsLoader() {
  await connection();
  const initialData = await loadGoalsWorkspaceData();
  return <GoalsWorkspace initialData={initialData} />;
}

export default function GoalsPage() {
  return (
    <Suspense fallback={<GoalsSkeleton />}>
      <GoalsLoader />
    </Suspense>
  );
}
