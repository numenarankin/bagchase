"use client";

import { AlertCircle, CheckCircle, HelpCircle, XCircle } from "@untitledui/icons";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { EmailVerificationStatus } from "@/lib/network/types";
import { cn } from "@/lib/utils";

interface EmailVerificationBadgeProps {
  status: EmailVerificationStatus;
  confidence?: number | null;
  compact?: boolean;
  className?: string;
}

export function EmailVerificationBadge({
  status,
  confidence,
  compact = false,
  className,
}: EmailVerificationBadgeProps) {
  let label: string;
  let tooltip: string;
  let pillClass: string;
  let icon: React.ReactNode;

  switch (status) {
    case "valid":
      label =
        !compact && typeof confidence === "number"
          ? `Verified (${confidence}%)`
          : "Verified";
      tooltip = `Hunter verified deliverable email${typeof confidence === "number" ? ` (${confidence}% confidence)` : ""}.`;
      pillClass =
        "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
      icon = <CheckCircle className="size-2.5 shrink-0" strokeWidth={2} />;
      break;
    case "accept_all":
      label = "Accept-all";
      tooltip =
        "Domain accepts all addresses (catch-all). Deliverability cannot be guaranteed — monitor bounces.";
      pillClass =
        "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300";
      icon = <AlertCircle className="size-2.5 shrink-0" strokeWidth={2} />;
      break;
    case "invalid":
      label = "Invalid";
      tooltip =
        "Hunter marked this address invalid. Automated outbound sending is blocked to protect your Gmail reputation.";
      pillClass = "border-destructive/35 bg-destructive/10 text-destructive";
      icon = <XCircle className="size-2.5 shrink-0" strokeWidth={2} />;
      break;
    case "bounced":
      label = "Bounced";
      tooltip =
        "A previous email to this address bounced. Outbound sequences are stopped.";
      pillClass = "border-destructive/35 bg-destructive/10 text-destructive";
      icon = <XCircle className="size-2.5 shrink-0" strokeWidth={2} />;
      break;
    case "unverified":
    default:
      label = "Unverified";
      tooltip = "Click Find & Verify Email to validate via Hunter.io before sending.";
      pillClass = "border-border/70 bg-muted/40 text-muted-foreground";
      icon = <HelpCircle className="size-2.5 shrink-0" strokeWidth={1.8} />;
      break;
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium",
              pillClass,
              className
            )}
          />
        }
      >
        {icon}
        <span>{label}</span>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}
