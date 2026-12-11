"use client";

import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Dataflow03,
  Mail01,
  Plus,
  RefreshCw02,
  Send01,
  ShieldTick,
  UploadCloud01,
} from "@untitledui/icons";
import { ConnectionTierBadge } from "@/components/network/connection-tier-badge";
import { EmailVerificationBadge } from "@/components/network/email-verification-badge";
import { Button } from "@/components/ui/button";
import {
  resolveWarmPath,
  type NetworkContact,
  type OutreachMode,
  type OutreachStatus,
} from "@/lib/network/data";
import { cn } from "@/lib/utils";

interface DirectoryTableProps {
  contacts: NetworkContact[];
  contactsById: Map<string, NetworkContact>;
  selectedId: string | null;
  loading: boolean;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  totalContactsCount: number;
  verifyingContactId: string | null;
  onPageChange: (nextPage: number) => void;
  onInspectInGraph: (contactId: string) => void;
  onVerifyEmail: (contact: NetworkContact) => Promise<void>;
  onOpenOutreach: (contact: NetworkContact, mode: OutreachMode) => void;
  onResetFilters: () => void;
  onOpenIntegrations: () => void;
  onOpenAddContact: () => void;
}

function StatusCell({ status }: { status: OutreachStatus }) {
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
    <span className={cn("inline-flex items-center gap-1.5 text-xs", textClass)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
      <span>{status}</span>
    </span>
  );
}

export function DirectoryTable({
  contacts,
  contactsById,
  selectedId,
  loading,
  page,
  pageSize,
  totalCount,
  totalPages,
  totalContactsCount,
  verifyingContactId,
  onPageChange,
  onInspectInGraph,
  onVerifyEmail,
  onOpenOutreach,
  onResetFilters,
  onOpenIntegrations,
  onOpenAddContact,
}: DirectoryTableProps) {
  if (!loading && contacts.length === 0) {
    if (totalContactsCount === 0) {
      return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-background p-8 text-center">
          <div className="flex size-10 items-center justify-center rounded-md border border-border/70 bg-muted/40 text-primary">
            <UploadCloud01 className="size-5" strokeWidth={1.6} />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              Your network directory is empty
            </p>
            <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
              Import your LinkedIn <code>Connections.csv</code> (zero ban risk),
              add a key contact manually, or click{" "}
              <strong>Enrich Decision Makers</strong> in the toolbar.
            </p>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={onOpenIntegrations}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <UploadCloud01 className="size-3.5" strokeWidth={1.7} />
              Import Connections.csv
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenAddContact}
              className="h-8 cursor-pointer gap-1.5 text-xs"
            >
              <Plus className="size-3.5" strokeWidth={1.8} />
              Add Contact
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center">
        <p className="text-sm font-medium text-foreground">
          No contacts match your current filters
        </p>
        <p className="max-w-xs text-xs text-muted-foreground">
          Clear search or adjust company, connection tier, or role filters to
          view your network directory.
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onResetFilters}
          className="mt-1 h-7 cursor-pointer gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <RefreshCw02 className="size-3.5" strokeWidth={1.6} />
          Reset filters
        </Button>
      </div>
    );
  }

  const rangeStart = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(totalCount, page * pageSize);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="quiet-scrollbar min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[780px] border-collapse text-left">
          <thead className="sticky top-0 z-10 border-b border-border/60 bg-background/95 backdrop-blur-sm">
            <tr className="h-9 text-[11px] font-medium text-muted-foreground">
              <th className="pr-3 pl-4 font-medium md:pl-6">Name &amp; Title</th>
              <th className="px-3 font-medium">Company</th>
              <th className="px-3 font-medium">Connection Tier</th>
              <th className="px-3 font-medium">Email &amp; Verification</th>
              <th className="px-3 font-medium">Status</th>
              <th className="pr-4 pl-3 text-right font-medium md:pr-6">
                Actions
              </th>
            </tr>
          </thead>

          <tbody
            className={cn(
              "divide-y divide-border/50 text-xs transition-opacity",
              loading && "opacity-60"
            )}
          >
            {contacts.map((contact) => {
              const path = resolveWarmPath(contact, contactsById);
              const isSelected = selectedId === contact.id;
              const isVerifying = verifyingContactId === contact.id;
              const defaultMode: OutreachMode =
                contact.connectionTier === "direct_1st"
                  ? "referral"
                  : contact.connectionTier === "inferred_2nd_bridge" &&
                      path.bridge
                    ? "warm-intro"
                    : contact.connectionTier === "shared_affinity"
                      ? "shared-affinity"
                      : "direct";

              const companySubtitle = path.bridge
                ? `Bridge via ${path.bridge.name}`
                : contact.location || contact.roleCategory;

              return (
                <tr
                  key={contact.id}
                  data-state={isSelected ? "selected" : undefined}
                  className={cn(
                    "group transition-colors hover:bg-muted/35",
                    isSelected && "bg-primary/[0.04] hover:bg-primary/[0.06]"
                  )}
                >
                  {/* 1. Name & Title */}
                  <td className="py-2.5 pr-3 pl-4 md:pl-6">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-muted font-mono text-[10px] font-medium text-muted-foreground">
                        {contact.initials}
                      </span>
                      <div className="min-w-0">
                        <p className="max-w-56 truncate font-medium text-foreground">
                          {contact.name}
                        </p>
                        <p className="max-w-56 truncate text-[11px] text-muted-foreground">
                          {contact.title || contact.roleCategory}
                        </p>
                      </div>
                    </div>
                  </td>

                  {/* 2. Company */}
                  <td className="px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="max-w-44 truncate font-medium text-foreground/90">
                        {contact.company || contact.targetCompany || "—"}
                      </p>
                      <p className="max-w-44 truncate text-[11px] text-muted-foreground">
                        {companySubtitle}
                      </p>
                    </div>
                  </td>

                  {/* 3. Connection Tier */}
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <ConnectionTierBadge
                      tier={contact.connectionTier}
                      affinityReasons={contact.affinityReasons}
                      affinityScore={contact.affinityScore}
                    />
                  </td>

                  {/* 4. Email & Verification */}
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <EmailVerificationBadge
                        status={contact.emailVerificationStatus}
                        confidence={contact.hunterConfidence}
                        compact
                      />
                      {contact.email ? (
                        <span className="max-w-44 truncate font-mono text-[11px] text-muted-foreground">
                          {contact.email}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isVerifying}
                          onClick={() => void onVerifyEmail(contact)}
                          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                        >
                          {isVerifying ? (
                            <RefreshCw02
                              className="size-3 animate-spin"
                              strokeWidth={1.8}
                            />
                          ) : (
                            <ShieldTick className="size-3" strokeWidth={1.7} />
                          )}
                          <span>
                            {isVerifying ? "Finding…" : "Find & verify"}
                          </span>
                        </button>
                      )}
                    </div>
                  </td>

                  {/* 5. Status */}
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <StatusCell status={contact.outreachStatus} />
                  </td>

                  {/* 6. Actions */}
                  <td className="py-2.5 pr-4 pl-3 text-right whitespace-nowrap md:pr-6">
                    <div
                      className={cn(
                        "inline-flex items-center justify-end gap-1 transition-opacity",
                        isSelected
                          ? "opacity-100"
                          : "opacity-75 group-hover:opacity-100 focus-within:opacity-100"
                      )}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => onInspectInGraph(contact.id)}
                        className="h-6 cursor-pointer gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        <Dataflow03 className="size-3" strokeWidth={1.6} />
                        Inspect
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => onOpenOutreach(contact, defaultMode)}
                        className="h-6 cursor-pointer gap-1 px-2 text-[11px] text-primary hover:bg-primary/10 hover:text-primary"
                      >
                        <Send01 className="size-3" strokeWidth={1.7} />
                        Draft
                      </Button>
                      <Link
                        href={`/inbox?folder=outbound&contact=${encodeURIComponent(contact.id)}`}
                        className="inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="Open in Outbound Queue"
                        aria-label={`Open ${contact.name} in Outbound Queue`}
                      >
                        <Mail01 className="size-3" strokeWidth={1.6} />
                      </Link>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Server-Backed Pagination Bar */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/60 px-4 py-2 text-xs text-muted-foreground md:px-6">
        <span className="font-mono text-[11px] tabular-nums">
          Showing {rangeStart.toLocaleString()}–{rangeEnd.toLocaleString()} of{" "}
          {totalCount.toLocaleString()} contacts
        </span>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={page <= 1 || loading}
            onClick={() => onPageChange(page - 1)}
            className="h-7 cursor-pointer gap-1 px-2 text-xs"
          >
            <ChevronLeft className="size-3.5" strokeWidth={1.7} />
            Prev
          </Button>
          <span className="px-1.5 font-mono text-[11px] tabular-nums">
            {page} / {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={page >= totalPages || loading}
            onClick={() => onPageChange(page + 1)}
            className="h-7 cursor-pointer gap-1 px-2 text-xs"
          >
            Next
            <ChevronRight className="size-3.5" strokeWidth={1.7} />
          </Button>
        </div>
      </div>
    </div>
  );
}
