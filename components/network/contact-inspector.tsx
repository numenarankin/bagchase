"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  CheckCircle,
  Copy01,
  Mail01,
  RefreshCw02,
  Route,
  Send01,
  ShieldTick,
  Stars02,
} from "@untitledui/icons";
import { ConnectionTierBadge } from "@/components/network/connection-tier-badge";
import { EmailVerificationBadge } from "@/components/network/email-verification-badge";
import { Button } from "@/components/ui/button";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import { sanitizeLinkedInUrl } from "@/lib/linkedin/types";
import {
  getLinkedInUrl,
  type CandidateNode,
  type NetworkContact,
  type NetworkOpportunityOption,
  type OutreachMode,
  type OutreachStatus,
  type WarmPathSummary,
} from "@/lib/network/data";
import { cn } from "@/lib/utils";

interface ContactInspectorProps {
  candidateNode: CandidateNode;
  contact: NetworkContact | null;
  warmPath: WarmPathSummary;
  opportunities: NetworkOpportunityOption[];
  verifyingContactId: string | null;
  onSelectBridge: (bridgeId: string) => void;
  onVerifyEmail: (contact: NetworkContact, force?: boolean) => Promise<void>;
  onOpenOutreach: (contact: NetworkContact, mode: OutreachMode) => void;
  onUpdateStatus: (contactId: string, status: OutreachStatus) => Promise<void>;
}

function StatusCue({ status }: { status: OutreachStatus }) {
  const dotClass =
    status === "Replied"
      ? "bg-emerald-500"
      : status === "Intro Requested" || status === "Sequenced"
        ? "bg-amber-400"
        : status === "Draft Ready"
          ? "bg-primary"
          : status === "Bounced"
            ? "bg-destructive"
            : "bg-muted-foreground/40";
  const textClass =
    status === "Replied"
      ? "text-emerald-600 dark:text-emerald-400"
      : status === "Intro Requested" || status === "Sequenced"
        ? "text-amber-600 dark:text-amber-300"
        : status === "Draft Ready"
          ? "text-primary"
          : status === "Bounced"
            ? "text-destructive"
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
  candidateNode,
  contact,
  warmPath,
  opportunities,
  verifyingContactId,
  onSelectBridge,
  onVerifyEmail,
  onOpenOutreach,
  onUpdateStatus,
}: ContactInspectorProps) {
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [renderedAtMs] = useState(() => Date.now());

  if (!contact) {
    return (
      <aside className="flex w-full shrink-0 flex-col items-center justify-center border-t border-border/60 bg-background p-8 text-center lg:w-[376px] lg:border-t-0 lg:border-l">
        <Route
          className="mb-2.5 size-5 text-muted-foreground/45"
          strokeWidth={1.5}
        />
        <p className="text-xs font-medium text-foreground">
          No contact selected
        </p>
        <p className="mt-1 max-w-56 text-[11px] text-muted-foreground">
          Click a node in the graph to inspect 4-tier affinity reasons, verified
          emails, and warm outreach paths.
        </p>
      </aside>
    );
  }

  const linkedOpp = contact.opportunityId
    ? opportunities.find((o) => o.id === contact.opportunityId)
    : opportunities.find(
        (o) =>
          o.company.toLowerCase() === contact.targetCompany.toLowerCase() ||
          o.company.toLowerCase() === contact.company.toLowerCase()
      );

  const linkedinUrl = sanitizeLinkedInUrl(
    contact.linkedinUrl ?? getLinkedInUrl(contact.linkedinHandle),
    contact.linkedinHandle
  );
  const isVerifying = verifyingContactId === contact.id;

  const isEmailStale = (() => {
    if (!contact.hunterVerifiedAt) return true;
    const ms = Date.parse(contact.hunterVerifiedAt);
    if (Number.isNaN(ms)) return true;
    return renderedAtMs - ms > 30 * 24 * 60 * 60 * 1000;
  })();

  const defaultOutreachMode: OutreachMode =
    contact.connectionTier === "direct_1st"
      ? "referral"
      : contact.connectionTier === "inferred_2nd_bridge" && warmPath.bridge
        ? "warm-intro"
        : contact.connectionTier === "shared_affinity"
          ? "shared-affinity"
          : "direct";

  const nextQuickStatus: OutreachStatus =
    contact.outreachStatus === "Not Contacted"
      ? "Intro Requested"
      : contact.outreachStatus === "Draft Ready"
        ? "Intro Requested"
        : contact.outreachStatus === "Intro Requested" ||
            contact.outreachStatus === "Sequenced"
          ? "Replied"
          : "Not Contacted";

  const outboundQueueHref = `/inbox?folder=outbound&contact=${encodeURIComponent(contact.id)}`;

  const handleCopyEmail = async () => {
    if (!contact.email) return;
    try {
      await navigator.clipboard.writeText(contact.email);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <aside className="flex max-h-[48vh] min-h-0 w-full shrink-0 flex-col overflow-hidden border-t border-border/60 bg-background lg:max-h-none lg:w-[376px] lg:border-t-0 lg:border-l">
      {/* Scrollable Inspector Body */}
      <div className="quiet-scrollbar flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {/* Identity & 4-Tier Badge */}
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-[11px] font-medium text-foreground">
                {contact.initials}
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold tracking-tight text-foreground">
                  {contact.name}
                </h2>
                <p className="truncate text-xs text-muted-foreground">
                  {contact.title || contact.roleCategory}
                </p>
              </div>
            </div>
            <StatusCue status={contact.outreachStatus} />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <ConnectionTierBadge
              tier={contact.connectionTier}
              affinityReasons={contact.affinityReasons}
              affinityScore={contact.affinityScore}
            />
            {contact.affinityScore > 0 && (
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                Affinity {contact.affinityScore}/100
              </span>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground/90">
              {contact.company || contact.targetCompany}
            </span>
            <span className="mx-1.5 opacity-40">·</span>
            <span>{contact.roleCategory}</span>
            {contact.location && (
              <>
                <span className="mx-1.5 opacity-40">·</span>
                <span>{contact.location}</span>
              </>
            )}
          </p>

          {(linkedOpp || contact.targetRole) && (
            <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px]">
              <span className="text-muted-foreground">Target Role</span>
              <Link
                href={bagchaseHref.pipeline(linkedOpp?.id)}
                className="truncate text-foreground/90 transition-colors hover:text-primary hover:underline"
              >
                {linkedOpp?.role || contact.targetRole}
                <span className="mx-1 text-muted-foreground/50">·</span>
                <span className="text-muted-foreground">
                  {linkedOpp?.company || contact.targetCompany}
                </span>
              </Link>
            </div>
          )}
        </div>

        {/* Email & Hunter.io Verification Block */}
        <div className="space-y-2 rounded-md border border-border/60 bg-muted/20 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              Work Email
            </span>
            <EmailVerificationBadge
              status={contact.emailVerificationStatus}
              confidence={contact.hunterConfidence}
            />
          </div>

          {contact.email ? (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-xs text-foreground">
                {contact.email}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyEmail()}
                aria-label="Copy email address"
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {copiedEmail ? (
                  <>
                    <Check className="size-3 text-emerald-500" strokeWidth={2} />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy01 className="size-3" strokeWidth={1.6} />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              No email found yet — run Hunter.io waterfall to resolve &amp;
              verify.
            </p>
          )}

          {(!contact.email ||
            contact.emailVerificationStatus === "unverified" ||
            isEmailStale) && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={isVerifying}
              onClick={() =>
                void onVerifyEmail(
                  contact,
                  Boolean(contact.email && isEmailStale)
                )
              }
              className="mt-1 h-7 w-full cursor-pointer gap-1.5 text-xs"
            >
              {isVerifying ? (
                <RefreshCw02
                  className="size-3 animate-spin text-primary"
                  strokeWidth={1.8}
                />
              ) : (
                <ShieldTick className="size-3 text-primary" strokeWidth={1.8} />
              )}
              <span>
                {isVerifying
                  ? "Finding & verifying email…"
                  : contact.email
                    ? "Verify Email (Hunter.io)"
                    : "Find & Verify Email"}
              </span>
            </Button>
          )}
        </div>

        {/* 4-Tier Warm Path & Shared Affinity Reasons */}
        <div className="space-y-2.5 border-t border-border/50 pt-3.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Connection path</span>
            <span className="font-mono text-primary">{warmPath.tierLabel}</span>
          </div>

          <div className="flex flex-col">
            {/* Step 1: You */}
            <div className="flex items-center gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded bg-primary/12 font-mono text-[9.5px] font-semibold text-primary">
                {candidateNode.initials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-foreground">
                  {candidateNode.name}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {warmPath.bridge
                    ? warmPath.bridge.sharedContext
                    : warmPath.affinityReason
                      ? warmPath.affinityReason.detail
                      : contact.sharedContext || "Direct outreach"}
                </p>
              </div>
            </div>

            {/* Step 2a: Human 1st-degree bridge */}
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

            {/* Step 2b: Shared Affinity Bridge (e.g., SMU) */}
            {!warmPath.bridge &&
              contact.connectionTier === "shared_affinity" &&
              warmPath.affinityReason && (
                <>
                  <div className="my-1 ml-2.5 h-3.5 w-px border-l border-dashed border-amber-500/70" />
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-5 shrink-0 items-center justify-center rounded border border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300">
                      <Stars02 className="size-3" strokeWidth={1.8} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-amber-700 dark:text-amber-300">
                        {warmPath.affinityReason.label}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {warmPath.affinityReason.detail}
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
                  {contact.title || contact.roleCategory}
                </p>
              </div>
            </div>
          </div>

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

        {/* Shared Affinities Breakdown */}
        {contact.affinityReasons.length > 0 && (
          <div className="space-y-2 border-t border-border/50 pt-3.5">
            <span className="text-[11px] text-muted-foreground">
              Affinity &amp; icebreaker angles
            </span>
            <ul className="space-y-1.5">
              {contact.affinityReasons.map((reason, idx) => (
                <li
                  key={`${reason.kind}-${idx}`}
                  className="rounded border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5 text-xs"
                >
                  <p className="font-medium text-foreground">{reason.label}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {reason.detail}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Exa Signals & Provenance */}
        <div className="space-y-2 border-t border-border/50 pt-3.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Context &amp; signals</span>
            <span className="font-mono text-[10px] text-muted-foreground/80">
              {contact.sources.join(" · ")}
            </span>
          </div>

          {contact.sharedContext && (
            <p className="border-l-2 border-primary/50 pl-2.5 text-xs leading-relaxed text-foreground/90">
              {contact.sharedContext}
            </p>
          )}

          {contact.signals.length > 0 && (
            <ul className="space-y-1.5 pt-0.5">
              {contact.signals.map((signal, idx) => (
                <li
                  key={`${signal}-${idx}`}
                  className="flex items-start gap-2 text-xs leading-snug text-muted-foreground"
                >
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/45" />
                  <span>{signal}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Provenance footer */}
        <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-3 text-[11px] text-muted-foreground/80">
          {linkedinUrl ? (
            <a
              href={linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="truncate font-mono transition-colors hover:text-primary hover:underline"
            >
              {contact.linkedinHandle || "LinkedIn Profile"}
            </a>
          ) : (
            <span className="font-mono text-muted-foreground/60">
              No LinkedIn URL
            </span>
          )}
          <span className="shrink-0">{contact.lastTouchpoint}</span>
        </div>
      </div>

      {/* Pinned Action Footer */}
      <div className="shrink-0 space-y-1.5 border-t border-border/60 px-5 py-3">
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => onOpenOutreach(contact, defaultOutreachMode)}
            className="h-8 cursor-pointer gap-1.5 text-xs"
          >
            <Send01 className="size-3.5" strokeWidth={1.7} />
            Draft Outreach
          </Button>
          <Link
            href={outboundQueueHref}
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
          >
            <Mail01 className="size-3.5 text-primary" strokeWidth={1.6} />
            Outbound Queue
          </Link>
        </div>

        <button
          type="button"
          disabled={updatingStatus}
          onClick={async () => {
            if (updatingStatus) return;
            setUpdatingStatus(true);
            try {
              await onUpdateStatus(contact.id, nextQuickStatus);
            } finally {
              setUpdatingStatus(false);
            }
          }}
          className="flex h-6 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md text-[11px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          {updatingStatus ? (
            <RefreshCw02 className="size-3 animate-spin" strokeWidth={1.7} />
          ) : (
            <CheckCircle className="size-3" strokeWidth={1.6} />
          )}
          <span>
            {updatingStatus ? "Updating status…" : `Mark as “${nextQuickStatus}”`}
          </span>
        </button>
      </div>
    </aside>
  );
}
