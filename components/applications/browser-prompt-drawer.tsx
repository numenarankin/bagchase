"use client";

import * as React from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DEFAULT_APPLICATION_PROFILE,
  type ApplicationProfile,
  type ApplicationPromptRecord,
  type BrowserPromptResumeOption,
  type BrowserPromptTargetOption,
} from "@/lib/applications/types";
import { BrowserPromptGenerator } from "./browser-prompt-generator";

export interface BrowserPromptDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  opportunityId?: string | null;
  discoveredJobId?: string | null;
  sourceUrl?: string;
  company?: string;
  role?: string;
  resumeVariantId?: string | null;
  candidateName?: string;
  candidateEmail?: string;
  applicationProfile?: ApplicationProfile;
  resumeOptions?: BrowserPromptResumeOption[];
  targetOptions?: BrowserPromptTargetOption[];
  initialPrompts?: ApplicationPromptRecord[];
  configured?: boolean;
  authenticated?: boolean;
  onMarkedApplied?: (opportunityId: string | null) => void;
}

/**
 * Reusable AI Browser Application Prompt Sheet/Drawer.
 * Can be mounted on `/resumes`, `/cover-letters`, `/jobs`, or `/pipeline` cards.
 */
export function BrowserPromptDrawer({
  open,
  onOpenChange,
  opportunityId = null,
  discoveredJobId = null,
  sourceUrl = "",
  company = "",
  role = "",
  resumeVariantId = null,
  candidateName = "",
  candidateEmail = "",
  applicationProfile = DEFAULT_APPLICATION_PROFILE,
  resumeOptions = [],
  targetOptions = [],
  initialPrompts = [],
  configured = true,
  authenticated = true,
  onMarkedApplied,
}: BrowserPromptDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-3xl overflow-y-auto p-0"
      >
        <SheetHeader className="border-b border-border px-5 py-4">
          <SheetTitle className="text-base font-semibold">
            AI Browser Application Prompt
          </SheetTitle>
          <SheetDescription className="text-xs">
            {company
              ? `Ready-to-paste portal instructions for ${company}${role ? ` — ${role}` : ""} with verified facts and a mandatory STOP before Submit.`
              : "Generate verified, copy-ready instructions for an AI browser to complete any hiring portal form and stop before Submit."}
          </SheetDescription>
        </SheetHeader>
        <div className="p-5">
          <BrowserPromptGenerator
            configured={configured}
            authenticated={authenticated}
            candidateName={candidateName}
            candidateEmail={candidateEmail}
            applicationProfile={applicationProfile}
            resumeOptions={resumeOptions}
            targetOptions={targetOptions}
            initialPrompts={initialPrompts}
            initialOpportunityId={opportunityId}
            initialDiscoveredJobId={discoveredJobId}
            initialSourceUrl={sourceUrl}
            initialCompany={company}
            initialRole={role}
            initialResumeVariantId={resumeVariantId}
            showHistory={false}
            compact
            onMarkedApplied={onMarkedApplied}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
