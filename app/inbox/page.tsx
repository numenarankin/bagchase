import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { InboxSkeleton } from "@/components/inbox/inbox-skeleton";
import { InboxWorkspace } from "@/components/inbox/inbox-workspace";
import { loadInboxWorkspaceData } from "@/lib/gmail/queries";

export const metadata: Metadata = {
  title: "Inbox",
};

async function InboxServerLoader() {
  await connection();
  const initialData = await loadInboxWorkspaceData();
  return <InboxWorkspace initialData={initialData} />;
}

export default function InboxPage() {
  return (
    <Suspense fallback={<InboxSkeleton />}>
      <InboxServerLoader />
    </Suspense>
  );
}
