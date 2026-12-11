import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { GoalsSkeleton } from "@/components/goals/goals-skeleton";
import { GoalsWorkspace } from "@/components/goals/goals-workspace";
import { loadGoalsWorkspaceData } from "@/lib/goals/queries";

export const metadata: Metadata = { title: "Goals" };

interface GoalsPageProps {
  searchParams: Promise<{ action?: string }>;
}

async function GoalsLoader({
  searchParams,
}: {
  searchParams: Promise<{ action?: string }>;
}) {
  await connection();
  const [params, initialData] = await Promise.all([
    searchParams,
    loadGoalsWorkspaceData(),
  ]);
  return (
    <GoalsWorkspace
      initialData={initialData}
      initialOpenAdd={params.action === "add"}
    />
  );
}

export default function GoalsPage({ searchParams }: GoalsPageProps) {
  return (
    <Suspense fallback={<GoalsSkeleton />}>
      <GoalsLoader searchParams={searchParams} />
    </Suspense>
  );
}
