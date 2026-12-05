import type { Metadata } from "next";
import { OrionWorkspace } from "@/components/ai/orion-workspace";
import { CANDIDATE_PROFILE } from "@/lib/bagchase/canonical";

export const metadata: Metadata = {
  title: "Orion",
};

const FIRST_NAME = CANDIDATE_PROFILE.name.split(" ")[0];

export default function OrionPage() {
  return <OrionWorkspace firstName={FIRST_NAME} />;
}
