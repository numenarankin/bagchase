import { Suspense } from "react";
import type { Metadata } from "next";
import { ConfigWorkspace } from "@/components/config/config-workspace";

export const metadata: Metadata = {
  title: "Search Config",
};

export default function ConfigPage() {
  return (
    <Suspense fallback={null}>
      <ConfigWorkspace />
    </Suspense>
  );
}
