import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { CoverLettersSkeleton } from "@/components/cover-letters/cover-letters-skeleton";
import { CoverLettersWorkspace } from "@/components/cover-letters/cover-letters-workspace";
import { loadCoverLettersWorkspaceData } from "@/lib/cover-letters/server";

export const metadata: Metadata = {
  title: "Cover Letters & Browser Prompts",
};

async function CoverLettersLoader() {
  await connection();
  const initialData = await loadCoverLettersWorkspaceData();
  return <CoverLettersWorkspace initialData={initialData} />;
}

export default function CoverLettersPage() {
  return (
    <Suspense fallback={<CoverLettersSkeleton />}>
      <CoverLettersLoader />
    </Suspense>
  );
}
