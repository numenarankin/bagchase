"use client";

import {
  ArrowRight,
  Dataflow03,
  RefreshCw02,
  Send01,
  UserCheck01,
} from "@untitledui/icons";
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
  onInspectInGraph: (contactId: string) => void;
  onOpenOutreach: (contact: NetworkContact, mode: OutreachMode) => void;
  onResetFilters: () => void;
}

function StatusCell({ status }: { status: OutreachStatus }) {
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
  onInspectInGraph,
  onOpenOutreach,
  onResetFilters,
}: DirectoryTableProps) {
  if (contacts.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center">
        <p className="text-sm font-medium text-foreground">
          No contacts match your current filters
        </p>
        <p className="max-w-xs text-xs text-muted-foreground">
          Clear search or adjust company, degree, or role filters to view your
          network.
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

  return (
    <div className="quiet-scrollbar min-h-0 flex-1 overflow-auto bg-background">
      <table className="w-full min-w-[820px] border-collapse text-left">
        <thead className="sticky top-0 z-10 border-b border-border/60 bg-background/95 backdrop-blur-sm">
          <tr className="h-9 text-[11px] font-medium text-muted-foreground">
            <th className="pr-3 pl-4 font-medium md:pl-6">Person</th>
            <th className="px-3 font-medium">Company</th>
            <th className="px-3 font-medium">Role</th>
            <th className="px-3 font-medium">Degree</th>
            <th className="px-3 font-medium">Warm path</th>
            <th className="px-3 font-medium">Strength</th>
            <th className="px-3 font-medium">Status</th>
            <th className="pr-4 pl-3 text-right font-medium md:pr-6">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-border/50 text-xs">
          {contacts.map((contact) => {
            const path = resolveWarmPath(contact, contactsById);
            const isSelected = selectedId === contact.id;

            return (
              <tr
                key={contact.id}
                data-state={isSelected ? "selected" : undefined}
                className={cn(
                  "group transition-colors hover:bg-muted/35",
                  isSelected && "bg-primary/[0.04] hover:bg-primary/[0.06]"
                )}
              >
                {/* Person */}
                <td className="py-2.5 pr-3 pl-4 md:pl-6">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-[10px] font-medium text-muted-foreground">
                      {contact.initials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {contact.name}
                      </p>
                      <p className="max-w-52 truncate text-[11px] text-muted-foreground">
                        {contact.title}
                      </p>
                    </div>
                  </div>
                </td>

                {/* Company */}
                <td className="px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-foreground/90">
                      {contact.company}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {contact.location}
                    </p>
                  </div>
                </td>

                {/* Role Category */}
                <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                  {contact.roleCategory}
                </td>

                {/* Degree */}
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <span
                    className={cn(
                      "font-mono text-[11px] tabular-nums",
                      contact.degree === 1
                        ? "font-medium text-primary"
                        : "text-muted-foreground"
                    )}
                  >
                    {contact.degree === 1 ? "1st" : "2nd"}
                  </span>
                </td>

                {/* Warm Path */}
                <td className="px-3 py-2.5">
                  {path.bridge ? (
                    <div className="flex items-center gap-1 text-[11px] whitespace-nowrap">
                      <span className="font-mono text-muted-foreground">
                        You
                      </span>
                      <ArrowRight
                        className="size-3 shrink-0 text-primary/80"
                        strokeWidth={1.6}
                      />
                      <span className="font-medium text-foreground">
                        {path.bridge.name}
                      </span>
                      <ArrowRight
                        className="size-3 shrink-0 text-primary/80"
                        strokeWidth={1.6}
                      />
                      <span className="text-muted-foreground">
                        {contact.name.split(" ")[0]}
                      </span>
                      {path.alternateBridges.length > 1 && (
                        <span className="ml-1 font-mono text-[10px] text-primary tabular-nums">
                          +{path.alternateBridges.length - 1}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="shrink-0 font-mono text-primary">
                        Direct
                      </span>
                      <span className="opacity-35">·</span>
                      <span className="max-w-44 truncate text-muted-foreground">
                        {contact.sharedContext}
                      </span>
                    </div>
                  )}
                </td>

                {/* Strength */}
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "w-5 font-mono text-[11px] tabular-nums",
                        contact.strength >= 90
                          ? "font-medium text-primary"
                          : "text-foreground/85"
                      )}
                    >
                      {contact.strength}
                    </span>
                    <div className="h-1 w-12 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary/85"
                        style={{ width: `${contact.strength}%` }}
                      />
                    </div>
                  </div>
                </td>

                {/* Status */}
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <StatusCell status={contact.outreachStatus} />
                </td>

                {/* Hover-revealed actions */}
                <td className="py-2.5 pr-4 pl-3 text-right whitespace-nowrap md:pr-6">
                  <div
                    className={cn(
                      "inline-flex items-center justify-end gap-1 transition-opacity",
                      isSelected
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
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
                      Graph
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        onOpenOutreach(
                          contact,
                          contact.degree === 2 ? "warm-intro" : "referral"
                        )
                      }
                      className="h-6 cursor-pointer gap-1 px-2 text-[11px] text-primary hover:bg-primary/10 hover:text-primary"
                    >
                      {contact.degree === 2 ? (
                        <>
                          <Send01 className="size-3" strokeWidth={1.7} />
                          Intro
                        </>
                      ) : (
                        <>
                          <UserCheck01 className="size-3" strokeWidth={1.7} />
                          Referral
                        </>
                      )}
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
