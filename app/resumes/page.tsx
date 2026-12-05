import { Suspense } from "react";
import type { Metadata } from "next";
import { ResumesWorkspace } from "@/components/resumes/resumes-workspace";

export const metadata: Metadata = {
  title: "Resumes",
};

export default function ResumesPage() {
  return (
    <Suspense fallback={null}>
      <ResumesWorkspace />
    </Suspense>
  );
}
