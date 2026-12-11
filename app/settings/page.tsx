import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { SettingsWorkspace } from "@/components/settings/settings-workspace";
import { Skeleton } from "@/components/ui/skeleton";
import { loadSettingsWorkspaceData } from "@/lib/config/dream-job";

export const metadata: Metadata = {
  title: "Settings",
};

function SettingsSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-6 pb-10">
      <div className="max-w-2xl space-y-2 pt-2">
        <Skeleton className="h-6 w-32 rounded-[0.15rem]" />
        <Skeleton className="h-4 w-96 max-w-full rounded-[0.15rem]" />
      </div>
      <div className="flex gap-6 border-b border-border/70 pb-2.5">
        <Skeleton className="h-4 w-16 rounded-[0.15rem]" />
        <Skeleton className="h-4 w-16 rounded-[0.15rem]" />
        <Skeleton className="h-4 w-24 rounded-[0.15rem]" />
        <Skeleton className="h-4 w-20 rounded-[0.15rem]" />
        <Skeleton className="h-4 w-20 rounded-[0.15rem]" />
      </div>
      <div className="max-w-3xl space-y-4">
        <Skeleton className="h-14 w-full rounded-[0.15rem]" />
        <Skeleton className="h-14 w-full rounded-[0.15rem]" />
        <Skeleton className="h-14 w-full rounded-[0.15rem]" />
        <Skeleton className="h-14 w-full rounded-[0.15rem]" />
      </div>
    </div>
  );
}

async function SettingsDataLoader() {
  await connection();
  const initialData = await loadSettingsWorkspaceData();
  return <SettingsWorkspace initialData={initialData} />;
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <SettingsDataLoader />
    </Suspense>
  );
}
