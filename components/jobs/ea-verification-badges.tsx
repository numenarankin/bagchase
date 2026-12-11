"use client";

import { cn } from "@/lib/utils";
import { formatUsdRange } from "@/lib/jobs/comp";
import type {
  ConnectionTier,
  DiscoveredJob,
  EmployerKind,
  EmploymentType,
  HealthcareStatus,
  RemoteVerification,
} from "@/lib/jobs/types";

const PILL_BASE =
  "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10.5px] leading-none font-medium whitespace-nowrap";

export function RemoteVerificationPill({
  verification,
  remoteStatus,
  compact = false,
}: {
  verification: RemoteVerification;
  remoteStatus: string;
  compact?: boolean;
}) {
  if (verification === "true_remote") {
    return (
      <span
        className={cn(
          PILL_BASE,
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        )}
      >
        {compact ? "Remote" : "True Remote"}
      </span>
    );
  }
  if (verification === "state_restricted") {
    return (
      <span
        title="State-restricted remote"
        className={cn(
          PILL_BASE,
          "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400"
        )}
      >
        {compact ? "State-Ltd" : "State-Restricted"}
      </span>
    );
  }
  if (verification === "hybrid_disguised") {
    return (
      <span
        title="Hybrid / in-office requirement detected"
        className={cn(
          PILL_BASE,
          "border-destructive/40 bg-destructive/10 text-destructive"
        )}
      >
        Hybrid Trap
      </span>
    );
  }
  if (verification === "onsite" || remoteStatus === "On-site") {
    return (
      <span
        className={cn(
          PILL_BASE,
          "border-border/70 bg-muted/50 text-muted-foreground"
        )}
      >
        On-site
      </span>
    );
  }
  return (
    <span
      className={cn(
        PILL_BASE,
        "border-border/70 bg-muted/40 text-muted-foreground"
      )}
    >
      {remoteStatus}
    </span>
  );
}

export function EmploymentHealthcarePill({
  employmentType,
  healthcareStatus,
  benefitsSummary,
  compact = false,
}: {
  employmentType: EmploymentType;
  healthcareStatus: HealthcareStatus;
  benefitsSummary?: string | null;
  compact?: boolean;
}) {
  if (employmentType === "contract_1099") {
    return (
      <span
        title={benefitsSummary ?? "1099 Independent Contractor"}
        className={cn(
          PILL_BASE,
          "border-destructive/40 bg-destructive/10 text-destructive"
        )}
      >
        {compact ? "1099" : "1099 · No Benefits"}
      </span>
    );
  }
  if (employmentType === "fractional") {
    return (
      <span
        title={benefitsSummary ?? "Fractional engagement"}
        className={cn(
          PILL_BASE,
          "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400"
        )}
      >
        Fractional
      </span>
    );
  }

  if (healthcareStatus === "confirmed") {
    return (
      <span
        title={benefitsSummary ?? "Healthcare coverage confirmed"}
        className={cn(
          PILL_BASE,
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        )}
      >
        {compact
          ? employmentType === "w2_part_time"
            ? "W-2 PT+HC"
            : "W-2 + HC"
          : `${employmentType === "w2_part_time" ? "W-2 PT" : "W-2"} + Healthcare`}
      </span>
    );
  }

  if (healthcareStatus === "none") {
    return (
      <span
        title={benefitsSummary ?? "No healthcare offered"}
        className={cn(
          PILL_BASE,
          "border-destructive/40 bg-destructive/10 text-destructive"
        )}
      >
        {compact ? "No HC" : "No Healthcare"}
      </span>
    );
  }

  return (
    <span
      title={benefitsSummary ?? "Benefits not explicitly listed"}
      className={cn(
        PILL_BASE,
        "border-border/70 bg-muted/40 text-muted-foreground"
      )}
    >
      {compact
        ? employmentType === "w2_full_time"
          ? "W-2"
          : "HC Unlisted"
        : employmentType === "w2_full_time"
          ? "W-2 · Unlisted"
          : "Benefits Unlisted"}
    </span>
  );
}

export function EmployerKindPill({ employerKind }: { employerKind: EmployerKind }) {
  if (employerKind === "direct_hire") {
    return (
      <span
        className={cn(
          PILL_BASE,
          "border-emerald-500/25 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400"
        )}
      >
        Direct Hire
      </span>
    );
  }
  if (employerKind === "va_agency") {
    return (
      <span
        className={cn(
          PILL_BASE,
          "border-destructive/45 bg-destructive/10 text-destructive"
        )}
      >
        VA Agency
      </span>
    );
  }
  return (
    <span
      className={cn(
        PILL_BASE,
        "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
      )}
    >
      Agency
    </span>
  );
}

export function ConnectionTierPill({
  tier,
  summary,
  compact = false,
}: {
  tier: ConnectionTier;
  summary: string | null;
  compact?: boolean;
}) {
  if (tier === "direct_1st") {
    return (
      <span
        title={summary ?? "1st-degree warm contact"}
        className={cn(
          PILL_BASE,
          "max-w-[220px] truncate border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
        )}
      >
        <span className="truncate">
          {compact ? "1st" : summary || "1st-Degree Contact"}
        </span>
      </span>
    );
  }
  if (tier === "inferred_2nd_bridge") {
    return (
      <span
        title={summary ?? "2nd-degree warm bridge"}
        className={cn(
          PILL_BASE,
          "max-w-[220px] truncate border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-400"
        )}
      >
        <span className="truncate">
          {compact ? "2nd Bridge" : summary || "2nd-Degree Bridge"}
        </span>
      </span>
    );
  }
  if (tier === "shared_affinity") {
    return (
      <span
        title={summary ?? "Shared background affinity"}
        className={cn(
          PILL_BASE,
          "max-w-[220px] truncate border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-400"
        )}
      >
        <span className="truncate">
          {compact
            ? "Affinity"
            : summary
              ? `Affinity · ${summary}`
              : "Shared Affinity"}
        </span>
      </span>
    );
  }
  if (compact) return null;
  return (
    <span
      className={cn(
        PILL_BASE,
        "border-border/60 bg-transparent text-muted-foreground/80"
      )}
    >
      Cold
    </span>
  );
}

export function CompPill({
  salaryMinUsd,
  salaryMaxUsd,
  compRawText,
}: {
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
  compRawText?: string | null;
}) {
  const formatted = formatUsdRange(salaryMinUsd, salaryMaxUsd);
  const isListed = salaryMinUsd !== null || salaryMaxUsd !== null;
  return (
    <span
      title={
        compRawText
          ? `Normalized from: ${compRawText}`
          : isListed
            ? `Annualized USD: ${formatted}`
            : "Compensation not listed in posting"
      }
      className={cn(
        PILL_BASE,
        "font-mono tabular-nums",
        isListed
          ? "border-border/80 bg-muted/50 text-foreground"
          : "border-border/50 bg-transparent text-muted-foreground/75"
      )}
    >
      {formatted}
    </span>
  );
}

export function DualScoreBadge({ job }: { job: DiscoveredJob }) {
  const high = job.priorityScore >= 85;
  const mid = job.priorityScore >= 70;
  return (
    <div
      className="w-[68px] shrink-0 text-left"
      title={`Priority ${job.priorityScore} · Fit ${job.fitScore} · Conversion ${job.conversionScore}`}
    >
      <div
        className={cn(
          "font-mono text-sm leading-tight font-semibold tabular-nums",
          high
            ? "text-primary"
            : mid
              ? "text-foreground"
              : "text-muted-foreground"
        )}
      >
        {job.priorityScore}
      </div>
      <div className="font-mono text-[10px] leading-tight text-muted-foreground/80 tabular-nums">
        F {job.fitScore} · C {job.conversionScore}
      </div>
    </div>
  );
}
