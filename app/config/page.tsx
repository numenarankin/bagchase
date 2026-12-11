import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { ConfigSkeleton } from "@/components/config/config-skeleton";
import { ConfigWorkspace } from "@/components/config/config-workspace";
import { loadConfigWorkspaceData } from "@/lib/config/dream-job";

export const metadata: Metadata = {
  title: "Search Config",
};

async function ConfigDataLoader() {
  await connection();
  const initialData = await loadConfigWorkspaceData();
  return <ConfigWorkspace initialData={initialData} />;
}

export default function ConfigPage() {
  return (
    <Suspense fallback={<ConfigSkeleton />}>
      <ConfigDataLoader />
    </Suspense>
  );
}
