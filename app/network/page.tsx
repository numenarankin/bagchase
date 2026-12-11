import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { NetworkSkeleton } from "@/components/network/network-skeleton";
import { NetworkWorkspace } from "@/components/network/network-workspace";
import { loadNetworkWorkspaceData } from "@/lib/network/queries";

export const metadata: Metadata = {
  title: "Network",
};

async function NetworkDataLoader() {
  await connection();
  const initialData = await loadNetworkWorkspaceData();
  return <NetworkWorkspace initialData={initialData} />;
}

export default function NetworkPage() {
  return (
    <Suspense fallback={<NetworkSkeleton />}>
      <NetworkDataLoader />
    </Suspense>
  );
}
