import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { JobsSkeleton } from "@/components/jobs/jobs-skeleton";
import { JobsWorkspace } from "@/components/jobs/jobs-workspace";
import { loadJobsWorkspaceData } from "@/lib/jobs/queries";

export const metadata: Metadata = {
  title: "Jobs",
};

interface JobsPageProps {
  searchParams: Promise<{ job?: string; status?: string }>;
}

async function JobsDataLoader({ searchParams }: JobsPageProps) {
  await connection();
  const [initialData, resolvedParams] = await Promise.all([
    loadJobsWorkspaceData(),
    searchParams,
  ]);

  return (
    <JobsWorkspace
      initialData={initialData}
      initialJobParam={resolvedParams.job ?? null}
      initialStatusParam={resolvedParams.status ?? null}
    />
  );
}

export default function JobsPage({ searchParams }: JobsPageProps) {
  return (
    <Suspense fallback={<JobsSkeleton />}>
      <JobsDataLoader searchParams={searchParams} />
    </Suspense>
  );
}
