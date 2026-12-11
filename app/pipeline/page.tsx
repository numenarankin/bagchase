import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { PipelineBoard } from "@/components/pipeline/pipeline-board";
import { PipelineSkeleton } from "@/components/pipeline/pipeline-skeleton";
import { loadPipelineBoardData } from "@/lib/pipeline/queries";

export const metadata: Metadata = {
  title: "Pipeline",
};

async function PipelineDataLoader() {
  await connection();
  const initialData = await loadPipelineBoardData();
  return <PipelineBoard initialData={initialData} />;
}

export default function PipelinePage() {
  return (
    <Suspense fallback={<PipelineSkeleton />}>
      <PipelineDataLoader />
    </Suspense>
  );
}
