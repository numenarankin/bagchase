"use client";

import Link from "next/link";
import { Check, Loading01 } from "@untitledui/icons";
import { AlertCircle, RotateCcw } from "lucide-react";
import type {
  OrionActionProposal,
  ProposalKind,
} from "@/components/ai/orion-types";
import { cn } from "@/lib/utils";

const PROPOSAL_KIND_LABEL: Record<ProposalKind, string> = {
  pipeline: "Pipeline",
  inbox: "Inbox",
  resume: "Resumes",
  memory: "Memory",
  network: "Network",
};

export function ActionProposalCard({
  proposal,
  resolving = false,
  compact = false,
  onResolve,
}: {
  proposal: OrionActionProposal;
  resolving?: boolean;
  compact?: boolean;
  onResolve: (targetStatus: "approved" | "dismissed" | "pending") => void;
}) {
  const isApplied =
    proposal.status === "approved" || proposal.status === "auto_applied";
  const isDismissed = proposal.status === "dismissed";
  const isFailed = proposal.status === "failed";

  return (
    <div
      className={cn(
        "mt-2.5 w-full rounded-sm border transition-colors",
        compact ? "px-3 py-2.5" : "px-3.5 py-3",
        isApplied && "border-primary/35 bg-primary/[0.06]",
        isDismissed && "border-border/55 bg-muted/30 opacity-75",
        isFailed && "border-destructive/40 bg-destructive/[0.05]",
        !isApplied && !isDismissed && !isFailed && "border-border/80 bg-card/70"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          <span
            className={cn(
              "size-1.5 rounded-full",
              isApplied
                ? "bg-primary"
                : isFailed
                  ? "bg-destructive"
                  : isDismissed
                    ? "bg-muted-foreground/50"
                    : "bg-primary/80"
            )}
            aria-hidden
          />
          <span>
            {proposal.status === "auto_applied" ? "Auto-applied" : "Proposed action"}
          </span>
          <span className="text-border">·</span>
          <span>{PROPOSAL_KIND_LABEL[proposal.kind]}</span>
        </div>

        {proposal.status === "approved" && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-primary">
            <Check className="size-3" strokeWidth={2.2} />
            Approved
          </span>
        )}
        {proposal.status === "auto_applied" && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-primary">
            <Check className="size-3" strokeWidth={2.2} />
            Auto-applied
          </span>
        )}
        {isDismissed && (
          <span className="font-mono text-[11px] text-muted-foreground">
            Dismissed
          </span>
        )}
        {isFailed && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-destructive">
            <AlertCircle className="size-3" />
            Failed
          </span>
        )}
      </div>

      <p
        className={cn(
          "mt-1.5 font-medium text-foreground",
          compact ? "text-[12.5px]" : "text-[13.5px]"
        )}
      >
        {proposal.label}
      </p>
      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
        {proposal.detail}
      </p>

      {proposal.executionSummary && isApplied && (
        <p className="mt-1.5 rounded-sm bg-primary/[0.07] px-2 py-1 font-mono text-[11px] text-foreground/90">
          {proposal.executionSummary}
        </p>
      )}

      {proposal.errorMessage && (
        <p className="mt-1.5 rounded-sm bg-destructive/10 px-2 py-1 font-mono text-[11px] text-destructive">
          {proposal.errorMessage}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {proposal.status === "pending" || proposal.status === "undone" ? (
          <>
            <button
              type="button"
              disabled={resolving}
              onClick={() => onResolve("approved")}
              className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
            >
              {resolving ? (
                <Loading01 className="size-3.5 animate-spin" strokeWidth={2} />
              ) : (
                <Check className="size-3.5" strokeWidth={2} />
              )}
              Approve
            </button>
            <button
              type="button"
              disabled={resolving}
              onClick={() => onResolve("dismissed")}
              className="inline-flex items-center rounded-sm border border-border bg-transparent px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-60"
            >
              Dismiss
            </button>
          </>
        ) : isFailed ? (
          <>
            <button
              type="button"
              disabled={resolving}
              onClick={() => onResolve("approved")}
              className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
            >
              {resolving && (
                <Loading01 className="size-3.5 animate-spin" strokeWidth={2} />
              )}
              Retry
            </button>
            <button
              type="button"
              disabled={resolving}
              onClick={() => onResolve("dismissed")}
              className="inline-flex items-center rounded-sm border border-border bg-transparent px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-60"
            >
              Dismiss
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={resolving}
            onClick={() => onResolve("pending")}
            className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline disabled:opacity-60"
          >
            {resolving ? (
              <Loading01 className="size-3 animate-spin" strokeWidth={1.8} />
            ) : (
              <RotateCcw className="size-3" />
            )}
            {isDismissed ? "Restore" : "Undo"}
          </button>
        )}

        {proposal.deepLinkHref && proposal.deepLinkLabel && (
          <Link
            href={proposal.deepLinkHref}
            className="ml-auto inline-flex items-center gap-1 font-mono text-[11px] text-primary transition-colors hover:underline"
          >
            {proposal.deepLinkLabel}
            <span aria-hidden>→</span>
          </Link>
        )}
      </div>
    </div>
  );
}
