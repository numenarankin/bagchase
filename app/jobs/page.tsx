import { Suspense } from "react";
import type { Metadata } from "next";
import { JobsWorkspace } from "@/components/jobs/jobs-workspace";

export const metadata: Metadata = {
  title: "Jobs",
};

export default function JobsPage() {
  return (
    <Suspense fallback={null}>
      <JobsWorkspace />
    </Suspense>
  );
}
