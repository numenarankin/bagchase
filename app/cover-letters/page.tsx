import { Suspense } from "react";
import type { Metadata } from "next";
import { CoverLettersWorkspace } from "@/components/cover-letters/cover-letters-workspace";

export const metadata: Metadata = {
  title: "Cover Letters",
};

export default function CoverLettersPage() {
  return (
    <Suspense fallback={null}>
      <CoverLettersWorkspace />
    </Suspense>
  );
}
