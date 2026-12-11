import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { ResumesSkeleton } from "@/components/resumes/resumes-skeleton";
import { ResumesWorkspace } from "@/components/resumes/resumes-workspace";
import { loadResumesWorkspaceData } from "@/lib/resumes/server";

export const metadata: Metadata = {
  title: "Resumes",
};

async function ResumesLoader() {
  await connection();
  const initialData = await loadResumesWorkspaceData();
  return <ResumesWorkspace initialData={initialData} />;
}

export default function ResumesPage() {
  return (
    <Suspense fallback={<ResumesSkeleton />}>
      <ResumesLoader />
    </Suspense>
  );
}
