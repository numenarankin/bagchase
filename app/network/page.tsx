import { Suspense } from "react";
import { NetworkWorkspace } from "@/components/network/network-workspace";

export const metadata = {
  title: "Network",
};

export default function NetworkPage() {
  return (
    <Suspense fallback={null}>
      <NetworkWorkspace />
    </Suspense>
  );
}
