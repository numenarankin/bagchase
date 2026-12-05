"use client";

import Link from "next/link";
import {
  CheckCircle,
  MessageTextSquare01,
  Route,
  Send01,
  UserCheck01,
} from "@untitledui/icons";
import { Button } from "@/components/ui/button";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import {
  CANDIDATE_NODE,
  findCanonicalOpportunity,
  getLinkedInUrl,
  type NetworkContact,
  type OutreachMode,
  type OutreachStatus,
  type WarmPathSummary,
} from "@/lib/network/data";
import { cn } from "@/lib/utils";

interface ContactInspectorProps {
  contact: NetworkContact | null;
  warmPath: WarmPathSummary;
  onSelectBridge: (bridgeId: string) => void;
  onOpenOutreach: (contact: NetworkContact, mode: OutreachMode) => void;
  onUpdateStatus: (contactId: string, status: OutreachStatus) => void;
}

function StatusCue({ status }: { status: OutreachStatus }) {
  const dotClass =
    status === "Replied"
      ? "bg-primary"
      : status === "Intro Requested"
        ? "bg-amber-400"
        : "bg-muted-foreground/40";
  const textClass =
    status === "Replied"
      ? "text-primary"
      : status === "Intro Requested"
        ? "text-amber-500 dark:text-amber-300"
        : "text-muted-foreground";

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-[11px]",
        textClass
      )}
    >
      <span className={cn("size-1.5 rounded-full", dotClass)} />
      <span>{status}</span>
    </span>
  );
}

export function ContactInspector({
  contact,
  warmPath,
  onSelectBridge,
  onOpenOutreach,
  onUpdateStatus,
}: ContactInspectorProps) {
  if (!contact) {
    return (
      <aside className="flex w-full shrink-0 flex-col items-center justify-center border-t border-border/60 bg-background p-8 text-center lg:w-[360px] lg:border-t-0 lg:border-l">
        <Route
          className="mb-2.5 size-5 text-muted-foreground/45"
          strokeWidth={1.5}
        />
        <p className="text-xs font-medium text-foreground">
          No contact selected
        </p>
        <p className="mt-1 max-w-56 text-[11px] text-muted-foreground">
          Click a node in the graph to inspect shared context and trace
          warm-intro paths.
        </p>
      </aside>
    );
  }

  const canonicalOpp = findCanonicalOpportunity(contact.targetCompany);
  const linkedinUrl = getLinkedInUrl(contact.linkedinHandle);

  const nextQuickStatus: OutreachStatus =
    contact.outreachStatus === "Not Contacted"
      ? "Intro Requested"
      : contact.outreachStatus === "Intro Requested"
        ? "Replied"
        : "Not Contacted";

  return (
    <aside className="flex max-h-[45vh] min-h-0 w-full shrink-0 flex-col overflow-hidden border-t border-border/60 bg-background lg:max-h-none lg:w-[360px] lg:border-t-0 lg:border-l">
      {/* Scrollable Inspector Body */}
      <div className="quiet-scrollbar flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {/* Identity */}
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-[11px] font-medium text-foreground">
                {contact.initials}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate text-sm font-semibold tracking-tight text-foreground">
                    {contact.name}
                  </h2>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    {contact.degree === 1 ? "1st" : "2nd"}
                  </span>
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {contact.title}
                </p>
              </div>
            </div>

            <StatusCue status={contact.outreachStatus} />
          </div>

          {/* Quiet dot-separated metadata */}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground/90">
              {contact.company}
            </span>
            <span className="mx-1.5 opacity-40">·</span>
            <span>{contact.roleCategory}</span>
            <span className="mx-1.5 opacity-40">·</span>
            <span className="font-mono tabular-nums">
              {contact.mutualCount}
            </span>{" "}
            mutual
          </p>

          <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-[11px]">
            <span className="text-muted-foreground">Target</span>
            <Link
              href={bagchaseHref.pipeline(canonicalOpp?.id)}
              className="truncate text-foreground/90 transition-colors hover:text-primary hover:underline"
            >
              {contact.targetRole}
              <span className="mx-1.5 text-muted-foreground/50">·</span>
              <span className="text-muted-foreground">
                {contact.targetCompany}
              </span>
            </Link>
          </div>
        </div>

        {/* Relationship Strength */}
        <div className="space-y-2 border-t border-border/50 pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">Strength</span>
            <div className="flex items-baseline gap-1.5 text-[11px]">
              <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                {contact.strength}
                <span className="text-muted-foreground/70">/100</span>
              </span>
              <span className="text-muted-foreground/40">·</span>
              <span className="text-muted-foreground">
                {contact.responseLikelihood}
              </span>
            </div>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-200"
              style={{ width: `${contact.strength}%` }}
            />
          </div>
        </div>

        {/* Step-by-Step Warm-Intro Path */}
        <div className="space-y-3 border-t border-border/50 pt-4">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Warm-intro path</span>
            <span className="font-mono text-primary tabular-nums">
              {contact.degree === 1 ? "Direct · 1 hop" : "Warm · 2 hops"}
            </span>
          </div>

          <div className="flex flex-col">
            {/* Step 1: You */}
            <div className="flex items-center gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded bg-primary/12 font-mono text-[9.5px] font-semibold text-primary">
                {CANDIDATE_NODE.initials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-foreground">You</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {warmPath.bridge
                    ? warmPath.bridge.sharedContext
                    : contact.sharedContext}
                </p>
              </div>
            </div>

            {/* Step 2: Bridge (for 2nd-degree targets) */}
            {warmPath.bridge && (
              <>
                <div className="my-1 ml-2.5 h-3.5 w-px bg-primary/50" />
                <div className="flex items-center gap-2.5">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded border border-primary/35 bg-primary/10 font-mono text-[9.5px] font-semibold text-primary">
                    {warmPath.bridge.initials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-medium text-foreground">
                        {warmPath.bridge.name}
                      </p>
                      <span className="shrink-0 font-mono text-[10px] text-primary tabular-nums">
                        1st · {warmPath.bridge.strength}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {contact.bridgeContext ?? warmPath.bridge.title}
                    </p>
                  </div>
                </div>
              </>
            )}

            {/* Final Step: Selected contact */}
            <div className="my-1 ml-2.5 h-3.5 w-px bg-primary/50" />
            <div className="flex items-center gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded bg-primary font-mono text-[9.5px] font-semibold text-primary-foreground">
                {contact.initials}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-xs font-medium text-foreground">
                    {contact.name}
                  </p>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {contact.company}
                  </span>
                </div>
                <p className="truncate text-[11px] text-muted-foreground">
                  {contact.title}
                </p>
              </div>
            </div>
          </div>

          {/* Alternate bridge switcher */}
          {warmPath.alternateBridges.length > 1 && (
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] text-muted-foreground">
                Alternate bridges ({warmPath.alternateBridges.length})
              </span>
              <div className="flex flex-wrap gap-1">
                {warmPath.alternateBridges.map((bridge) => {
                  const isActive = warmPath.bridge?.id === bridge.id;
                  return (
                    <button
                      key={bridge.id}
                      type="button"
                      onClick={() => onSelectBridge(bridge.id)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-colors",
                        isActive
                          ? "bg-primary/12 font-medium text-primary"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <span>{bridge.name}</span>
                      <span className="font-mono text-[10px] opacity-80 tabular-nums">
                        {bridge.strength}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Shared Context & Signals */}
        <div className="space-y-2.5 border-t border-border/50 pt-4">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Context & signals</span>
            <span className="font-mono text-[10.5px] text-muted-foreground/80">
              {contact.source}
            </span>
          </div>

          <p className="border-l-2 border-primary/50 pl-2.5 text-xs leading-relaxed text-foreground/90">
            {contact.sharedContext}
          </p>

          <ul className="space-y-1.5 pt-0.5">
            {contact.signals.map((signal) => (
              <li
                key={signal}
                className="flex items-start gap-2 text-xs leading-snug text-muted-foreground"
              >
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/45" />
                <span>{signal}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Quiet provenance footer */}
        <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-3 text-[11px] text-muted-foreground/80">
          <a
            href={linkedinUrl}
            target="_blank"
            rel="noreferrer"
            className="truncate font-mono transition-colors hover:text-primary hover:underline"
          >
            {contact.linkedinHandle}
          </a>
          <span className="shrink-0">{contact.lastTouchpoint}</span>
        </div>
      </div>

      {/* Minimal Pinned Action Footer */}
      <div className="shrink-0 space-y-1.5 border-t border-border/60 px-5 py-3">
        <div className="grid grid-cols-2 gap-2">
          {contact.degree === 2 ? (
            <>
              <Button
                type="button"
                size="sm"
                onClick={() => onOpenOutreach(contact, "warm-intro")}
                className="h-7.5 cursor-pointer gap-1.5 text-xs"
              >
                <Send01 className="size-3.5" strokeWidth={1.7} />
                Warm Intro
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onOpenOutreach(contact, "referral")}
                className="h-7.5 cursor-pointer gap-1.5 text-xs"
              >
                <UserCheck01 className="size-3.5" strokeWidth={1.6} />
                Referral
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                onClick={() => onOpenOutreach(contact, "referral")}
                className="h-7.5 cursor-pointer gap-1.5 text-xs"
              >
                <UserCheck01 className="size-3.5" strokeWidth={1.7} />
                Request Referral
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onOpenOutreach(contact, "warm-intro")}
                className="h-7.5 cursor-pointer gap-1.5 text-xs"
              >
                <MessageTextSquare01 className="size-3.5" strokeWidth={1.6} />
                Check-In
              </Button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => onUpdateStatus(contact.id, nextQuickStatus)}
          className="flex h-6 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md text-[11px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <CheckCircle className="size-3" strokeWidth={1.6} />
          <span>Mark as “{nextQuickStatus}”</span>
        </button>
      </div>
    </aside>
  );
}
