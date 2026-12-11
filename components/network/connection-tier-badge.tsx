"use client";

import type { AffinityReason, ConnectionTier } from "@/lib/network/types";
import { cn } from "@/lib/utils";

interface ConnectionTierBadgeProps {
  tier: ConnectionTier;
  affinityReasons?: AffinityReason[];
  affinityScore?: number;
  compact?: boolean;
  className?: string;
}

export function ConnectionTierBadge({
  tier,
  affinityReasons = [],
  affinityScore,
  compact = false,
  className,
}: ConnectionTierBadgeProps) {
  if (tier === "direct_1st") {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-sm border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-600 dark:text-emerald-400",
          className
        )}
      >
        <span className="size-1.5 rounded-full bg-emerald-500" />
        <span>{compact ? "1st-deg" : "1st-Degree"}</span>
      </span>
    );
  }

  if (tier === "inferred_2nd_bridge") {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-sm border border-primary/35 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary",
          className
        )}
      >
        <span className="size-1.5 rounded-full bg-primary" />
        <span>{compact ? "2nd-deg" : "2nd-Degree Bridge"}</span>
      </span>
    );
  }

  if (tier === "shared_affinity") {
    const topLabel = affinityReasons[0]?.label;
    const text = topLabel
      ? compact
        ? topLabel
        : `Shared Affinity · ${topLabel}`
      : "Shared Affinity";
    return (
      <span
        title={
          affinityReasons[0]?.detail ??
          (affinityScore ? `Affinity score ${affinityScore}/100` : "Shared background affiliation")
        }
        className={cn(
          "inline-flex max-w-[180px] shrink-0 items-center gap-1 truncate rounded-sm border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300",
          className
        )}
      >
        <span className="size-1.5 shrink-0 rounded-full bg-amber-500" />
        <span className="truncate">{text}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-sm border border-border/70 bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground",
        className
      )}
    >
      <span className="size-1.5 rounded-full bg-muted-foreground/50" />
      <span>Cold</span>
    </span>
  );
}
