"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  Loader2Icon,
  ShieldCheckIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  getMissingApplicationProfileFields,
  updatePromptMarkdownQuestions,
} from "@/lib/applications/prompt-template";
import {
  DEFAULT_APPLICATION_PROFILE,
  type ApplicationProfile,
  type ApplicationPromptRecord,
  type BrowserPromptResumeOption,
  type BrowserPromptTargetOption,
  type PreansweredQuestion,
} from "@/lib/applications/types";
import { cn } from "@/lib/utils";

type InputMode = "url" | "jd" | "pipeline";

export interface BrowserPromptGeneratorProps {
  configured?: boolean;
  authenticated?: boolean;
  candidateName?: string;
  candidateEmail?: string;
  applicationProfile?: ApplicationProfile;
  resumeOptions?: BrowserPromptResumeOption[];
  targetOptions?: BrowserPromptTargetOption[];
  initialPrompts?: ApplicationPromptRecord[];
  /** Pre-selected context when invoked from a card drawer or deep link */
  initialOpportunityId?: string | null;
  initialDiscoveredJobId?: string | null;
  initialSourceUrl?: string;
  initialCompany?: string;
  initialRole?: string;
  initialResumeVariantId?: string | null;
  showHistory?: boolean;
  compact?: boolean;
  onPromptCreated?: (prompt: ApplicationPromptRecord) => void;
  onPromptDeleted?: (id: string) => void;
  onMarkedApplied?: (opportunityId: string | null) => void;
}

export function BrowserPromptGenerator(props: BrowserPromptGeneratorProps) {
  const targetResetKey = [
    props.initialOpportunityId ?? "",
    props.initialDiscoveredJobId ?? "",
    props.initialSourceUrl ?? "",
    props.initialCompany ?? "",
    props.initialRole ?? "",
    props.initialResumeVariantId ?? "",
  ].join("::");

  return <BrowserPromptGeneratorInner key={targetResetKey} {...props} />;
}

function BrowserPromptGeneratorInner({
  configured = true,
  authenticated = true,
  candidateName = "",
  candidateEmail = "",
  applicationProfile: initialAppProfile = DEFAULT_APPLICATION_PROFILE,
  resumeOptions = [],
  targetOptions = [],
  initialPrompts = [],
  initialOpportunityId = null,
  initialDiscoveredJobId = null,
  initialSourceUrl = "",
  initialCompany = "",
  initialRole = "",
  initialResumeVariantId = null,
  showHistory = true,
  compact = false,
  onPromptCreated,
  onPromptDeleted,
  onMarkedApplied,
}: BrowserPromptGeneratorProps) {
  const matchedInitialTarget = React.useMemo(() => {
    if (initialOpportunityId) {
      return (
        targetOptions.find(
          (t) =>
            t.opportunityId === initialOpportunityId ||
            t.id === initialOpportunityId
        ) ?? null
      );
    }
    if (initialDiscoveredJobId) {
      return (
        targetOptions.find(
          (t) =>
            t.discoveredJobId === initialDiscoveredJobId ||
            t.id === initialDiscoveredJobId
        ) ?? null
      );
    }
    return null;
  }, [initialOpportunityId, initialDiscoveredJobId, targetOptions]);

  const [mode, setMode] = React.useState<InputMode>(
    matchedInitialTarget || initialOpportunityId || initialDiscoveredJobId
      ? "pipeline"
      : initialSourceUrl
        ? "url"
        : targetOptions.length > 0
          ? "pipeline"
          : "url"
  );

  const [selectedTargetId, setSelectedTargetId] = React.useState<string>(
    matchedInitialTarget?.id ?? targetOptions[0]?.id ?? ""
  );
  const [sourceUrl, setSourceUrl] = React.useState(
    initialSourceUrl || matchedInitialTarget?.sourceUrl || ""
  );
  const [company, setCompany] = React.useState(
    initialCompany || matchedInitialTarget?.company || ""
  );
  const [role, setRole] = React.useState(
    initialRole || matchedInitialTarget?.role || ""
  );
  const [rawJobDescription, setRawJobDescription] = React.useState("");
  const [extraQuestions, setExtraQuestions] = React.useState("");
  const [salaryOverride, setSalaryOverride] = React.useState("");
  const [saveToPipeline, setSaveToPipeline] = React.useState(false);

  const defaultResumeId =
    initialResumeVariantId ||
    matchedInitialTarget?.resumeVariantId ||
    resumeOptions.find((r) => r.isDefault)?.id ||
    resumeOptions[0]?.id ||
    "";
  const [selectedResumeId, setSelectedResumeId] =
    React.useState<string>(defaultResumeId);

  const [appProfile, setAppProfile] =
    React.useState<ApplicationProfile>(initialAppProfile);
  const [showProfileQuickEdit, setShowProfileQuickEdit] = React.useState(false);
  const [savingProfile, setSavingProfile] = React.useState(false);

  const [prompts, setPrompts] =
    React.useState<ApplicationPromptRecord[]>(initialPrompts);
  const [activePrompt, setActivePrompt] =
    React.useState<ApplicationPromptRecord | null>(() => {
      if (initialOpportunityId) {
        return (
          initialPrompts.find(
            (p) => p.opportunityId === initialOpportunityId
          ) ?? null
        );
      }
      if (initialDiscoveredJobId) {
        return (
          initialPrompts.find(
            (p) => p.discoveredJobId === initialDiscoveredJobId
          ) ?? null
        );
      }
      return initialPrompts[0] ?? null;
    });

  const [generating, setGenerating] = React.useState(false);
  const [savingEdits, setSavingEdits] = React.useState(false);
  const [markingAppliedId, setMarkingAppliedId] = React.useState<string | null>(
    null
  );
  const [deletingPromptId, setDeletingPromptId] = React.useState<string | null>(
    null
  );
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [statusNotice, setStatusNotice] = React.useState<string | null>(null);

  const missingProfileFields = React.useMemo(
    () =>
      getMissingApplicationProfileFields(
        appProfile,
        candidateName,
        candidateEmail
      ),
    [appProfile, candidateName, candidateEmail]
  );

  const selectedResume =
    resumeOptions.find((r) => r.id === selectedResumeId) ?? null;

  async function handleSaveQuickProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    try {
      const res = await fetch("/api/applications/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(appProfile),
      });
      const json = (await res.json()) as {
        applicationProfile?: ApplicationProfile;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to update application profile");
      }
      if (json.applicationProfile) {
        setAppProfile(json.applicationProfile);
      }
      setShowProfileQuickEdit(false);
      setStatusNotice("Application profile saved.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save application profile"
      );
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusNotice(null);

    if (!configured) {
      setError("Supabase env vars are not configured yet.");
      return;
    }
    if (!authenticated) {
      setError("Sign in to generate and save AI Browser Application Prompts.");
      return;
    }

    const selectedTarget =
      mode === "pipeline"
        ? targetOptions.find((t) => t.id === selectedTargetId) ?? null
        : null;

    if (mode === "url" && !sourceUrl.trim()) {
      setError("Paste a hiring portal URL (Greenhouse, Ashby, Lever, Workday, or LinkedIn).");
      return;
    }
    if (mode === "jd" && !rawJobDescription.trim() && !company.trim()) {
      setError("Paste a job description or enter the target company.");
      return;
    }
    if (mode === "pipeline" && !selectedTarget && !initialOpportunityId && !initialDiscoveredJobId) {
      setError("Select a pipeline opportunity or switch to Paste Portal URL.");
      return;
    }

    setGenerating(true);
    try {
      const payload = {
        opportunityId:
          mode === "pipeline"
            ? selectedTarget?.opportunityId ?? initialOpportunityId ?? null
            : null,
        discoveredJobId:
          mode === "pipeline"
            ? selectedTarget?.discoveredJobId ?? initialDiscoveredJobId ?? null
            : null,
        sourceUrl:
          mode === "pipeline"
            ? selectedTarget?.sourceUrl || sourceUrl.trim() || null
            : sourceUrl.trim() || null,
        rawJobDescription:
          mode === "jd" ? rawJobDescription.trim() || null : null,
        company:
          mode === "pipeline"
            ? selectedTarget?.company || company.trim() || null
            : company.trim() || null,
        role:
          mode === "pipeline"
            ? selectedTarget?.role || role.trim() || null
            : role.trim() || null,
        resumeVariantId: selectedResumeId || null,
        salaryExpectationOverride: salaryOverride.trim() || null,
        extraQuestions: extraQuestions.trim() || null,
        saveToPipeline: mode !== "pipeline" ? saveToPipeline : false,
      };

      const res = await fetch("/api/applications/browser-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = (await res.json()) as {
        prompt?: ApplicationPromptRecord;
        error?: string;
        setupRequired?: boolean;
      };

      if (!res.ok || !json.prompt) {
        throw new Error(json.error || "Failed to generate AI Browser Prompt");
      }

      const created = json.prompt;
      setActivePrompt(created);
      setPrompts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      setStatusNotice(
        "AI Browser Prompt generated with verified facts & mandatory STOP-before-Submit guardrails."
      );
      onPromptCreated?.(created);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not generate browser prompt"
      );
    } finally {
      setGenerating(false);
    }
  }

  function handleEditQuestionAnswer(qId: string, nextAnswer: string) {
    if (!activePrompt) return;
    const nextQuestions: PreansweredQuestion[] =
      activePrompt.preansweredQuestions.map((q) =>
        q.id === qId ? { ...q, answer: nextAnswer } : q
      );
    const nextMarkdown = updatePromptMarkdownQuestions(
      activePrompt.promptMarkdown,
      nextQuestions,
      activePrompt.resumeExportFilename
    );
    const updated: ApplicationPromptRecord = {
      ...activePrompt,
      preansweredQuestions: nextQuestions,
      promptMarkdown: nextMarkdown,
    };
    setActivePrompt(updated);
    setPrompts((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p))
    );
  }

  async function handlePersistQuestionEdits() {
    if (!activePrompt) return;
    setSavingEdits(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/applications/browser-prompt/${activePrompt.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            preansweredQuestions: activePrompt.preansweredQuestions,
          }),
        }
      );
      const json = (await res.json()) as {
        prompt?: ApplicationPromptRecord;
        error?: string;
      };
      if (!res.ok || !json.prompt) {
        throw new Error(json.error || "Failed to save edited answers");
      }
      setActivePrompt(json.prompt);
      setPrompts((prev) =>
        prev.map((p) => (p.id === json.prompt!.id ? json.prompt! : p))
      );
      setStatusNotice("Edited screening answers saved (safety guardrails preserved).");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save edits");
    } finally {
      setSavingEdits(false);
    }
  }

  async function handleCopyPrompt(target: ApplicationPromptRecord) {
    try {
      await navigator.clipboard.writeText(target.promptMarkdown);
      setCopiedId(target.id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === target.id ? null : cur));
      }, 2000);

      if (configured && authenticated) {
        const res = await fetch(
          `/api/applications/browser-prompt/${target.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ markCopied: true }),
          }
        );
        if (res.ok) {
          const json = (await res.json()) as { prompt?: ApplicationPromptRecord };
          if (json.prompt) {
            if (activePrompt?.id === target.id) setActivePrompt(json.prompt);
            setPrompts((prev) =>
              prev.map((p) => (p.id === json.prompt!.id ? json.prompt! : p))
            );
          }
        }
      }
    } catch {
      setError("Clipboard permission denied — copy directly from the prompt preview box.");
    }
  }

  async function handleMarkApplied(target: ApplicationPromptRecord) {
    setMarkingAppliedId(target.id);
    setError(null);
    setStatusNotice(null);
    try {
      const res = await fetch(
        `/api/applications/browser-prompt/${target.id}/mark-applied`,
        {
          method: "POST",
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        prompt?: ApplicationPromptRecord;
        opportunityId?: string | null;
        error?: string;
      };
      if (!res.ok || !json.prompt) {
        throw new Error(json.error || "Failed to mark application as submitted");
      }
      if (activePrompt?.id === target.id) setActivePrompt(json.prompt);
      setPrompts((prev) =>
        prev.map((p) => (p.id === json.prompt!.id ? json.prompt! : p))
      );
      setStatusNotice(
        `Marked Applied (Touch 0) for ${target.company}. Opportunity synced to Applied in Pipeline.`
      );
      onMarkedApplied?.(json.opportunityId ?? null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to mark applied"
      );
    } finally {
      setMarkingAppliedId(null);
    }
  }

  async function handleDeletePrompt(id: string) {
    setDeletingPromptId(id);
    setError(null);
    setStatusNotice(null);
    try {
      const res = await fetch(`/api/applications/browser-prompt/${id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Failed to delete browser prompt");
      }
      setPrompts((prev) => prev.filter((p) => p.id !== id));
      if (activePrompt?.id === id) {
        setActivePrompt(null);
      }
      setStatusNotice("Browser prompt deleted.");
      onPromptDeleted?.(id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete browser prompt"
      );
    } finally {
      setDeletingPromptId(null);
    }
  }

  return (
    <div className={cn("space-y-5", compact && "space-y-4")}>
      {!configured && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
          Supabase env vars are not configured yet. Connect `.env.local` to persist prompts and sync Touch 0 applications to Pipeline.
        </div>
      )}

      {/* Missing application profile fields quick-fill */}
      {configured && authenticated && missingProfileFields.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangleIcon className="size-4 shrink-0" />
              <span>
                Application profile missing:{" "}
                <strong className="font-medium">
                  {missingProfileFields.join(", ")}
                </strong>
                . Add them once so AI browser forms auto-fill cleanly.
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setShowProfileQuickEdit((v) => !v)}
            >
              {showProfileQuickEdit ? "Close" : "Quick-fill profile"}
            </Button>
          </div>

          {showProfileQuickEdit && (
            <form
              onSubmit={handleSaveQuickProfile}
              className="mt-3 grid grid-cols-1 gap-2.5 border-t border-border/60 pt-3 sm:grid-cols-3"
            >
              <Input
                placeholder="Phone (e.g. 214-555-0199)"
                value={appProfile.phone}
                onChange={(e) =>
                  setAppProfile((p) => ({ ...p, phone: e.target.value }))
                }
              />
              <Input
                placeholder="City (e.g. Dallas)"
                value={appProfile.city}
                onChange={(e) =>
                  setAppProfile((p) => ({ ...p, city: e.target.value }))
                }
              />
              <Input
                placeholder="State (e.g. TX)"
                value={appProfile.state}
                onChange={(e) =>
                  setAppProfile((p) => ({ ...p, state: e.target.value }))
                }
              />
              <Input
                placeholder="ZIP"
                value={appProfile.zip}
                onChange={(e) =>
                  setAppProfile((p) => ({ ...p, zip: e.target.value }))
                }
              />
              <Input
                placeholder="LinkedIn URL (https://linkedin.com/in/...)"
                className="sm:col-span-2"
                value={appProfile.linkedinUrl}
                onChange={(e) =>
                  setAppProfile((p) => ({ ...p, linkedinUrl: e.target.value }))
                }
              />
              <div className="sm:col-span-3 flex justify-end">
                <Button type="submit" size="sm" disabled={savingProfile}>
                  {savingProfile && (
                    <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                  )}
                  Save application profile
                </Button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Generator Form Card */}
      <form
        onSubmit={handleGenerate}
        className="rounded-xl border border-border bg-card p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              AI Browser Application Prompt Generator
            </h3>
            <p className="text-xs text-muted-foreground">
              Paste any hiring portal URL or pick a Pipeline role. Outputs a copy-ready prompt for Comet, Operator, or Claude in Chrome with strict fact-only &amp; STOP-before-Submit guardrails.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
            {(
              [
                ["url", "Paste Portal URL"],
                ["jd", "Paste Raw JD"],
                ["pipeline", "From Pipeline"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  "cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors",
                  mode === m
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {mode === "pipeline" ? (
          targetOptions.length === 0 &&
          !initialOpportunityId &&
          !initialDiscoveredJobId ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-foreground">
                  No tracked pipeline opportunities or inbox jobs yet
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Paste any hiring portal URL or raw job description to generate a prompt right away.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setMode("url")}
                >
                  Paste Portal URL
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setMode("jd")}
                >
                  Paste Raw JD
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Target Opportunity / Inbox Job
                </span>
                <Select
                  value={selectedTargetId}
                  onValueChange={(val) => {
                    if (!val) return;
                    setSelectedTargetId(val);
                    const found = targetOptions.find((t) => t.id === val);
                    if (found) {
                      setSourceUrl(found.sourceUrl);
                      setCompany(found.company);
                      setRole(found.role);
                      if (found.resumeVariantId) {
                        setSelectedResumeId(found.resumeVariantId);
                      }
                    }
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose a tracked role">
                      {(() => {
                        const found = targetOptions.find(
                          (t) => t.id === selectedTargetId
                        );
                        return found
                          ? `${found.company} — ${found.role}`
                          : "Choose a tracked role";
                      })()}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {targetOptions.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.company} — {t.role} ({t.stage})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Portal URL Override (optional)
                </span>
                <Input
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://boards.greenhouse.io/..."
                />
              </label>
            </div>
          )
        ) : mode === "url" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-muted-foreground">
                Hiring Portal URL (Greenhouse, Ashby, Lever, Workday, LinkedIn)
              </span>
              <Input
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://boards.greenhouse.io/company/jobs/12345"
                type="url"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Company (optional — auto-detected from URL)
              </span>
              <Input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Acme Corp"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Role Title (optional — auto-detected)
              </span>
              <Input
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Executive Assistant to the CEO"
              />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Company
              </span>
              <Input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Acme Corp"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Role Title
              </span>
              <Input
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Senior Executive Assistant"
              />
            </label>
            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-muted-foreground">
                Raw Job Description
              </span>
              <Textarea
                rows={4}
                value={rawJobDescription}
                onChange={(e) => setRawJobDescription(e.target.value)}
                placeholder="Paste the full job description here..."
              />
            </label>
          </div>
        )}

        {/* Resume selector + salary override + extra portal questions */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Resume File to Upload
            </span>
            {resumeOptions.length === 0 ? (
              <div className="flex h-8 items-center justify-between rounded-lg border border-dashed border-border bg-muted/20 px-2.5 text-xs text-muted-foreground">
                <span>No resume uploaded yet</span>
                <Link
                  href="/resumes"
                  className="font-medium text-foreground underline underline-offset-2"
                >
                  Upload →
                </Link>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Select
                  value={selectedResumeId}
                  onValueChange={(v) => v && setSelectedResumeId(v)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select resume variant">
                      {selectedResume
                        ? `${selectedResume.name} (${selectedResume.version})`
                        : "Default Resume"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {resumeOptions.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name} ({r.version})
                        {r.isDefault ? " · Default" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedResume && (
                  <a
                    href={`/api/resumes/${selectedResume.id}/export?format=docx`}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                    title={`Download ${selectedResume.exportFilename}`}
                  >
                    <DownloadIcon className="size-3.5" />
                    DOCX
                  </a>
                )}
              </div>
            )}
          </div>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Salary Expectation Override (optional)
            </span>
            <Input
              value={salaryOverride}
              onChange={(e) => setSalaryOverride(e.target.value)}
              placeholder="Auto-calibrated from JD & search config"
            />
          </label>

          <label className="space-y-1.5 sm:col-span-2">
            <span className="text-xs font-medium text-muted-foreground">
              Extra Portal Screening Questions (optional, one per line)
            </span>
            <Textarea
              rows={2}
              value={extraQuestions}
              onChange={(e) => setExtraQuestions(e.target.value)}
              placeholder="e.g. Describe a time you managed conflicting C-suite calendars across 3+ time zones."
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {mode !== "pipeline" ? (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={saveToPipeline}
                onChange={(e) => setSaveToPipeline(e.target.checked)}
                className="rounded border-border"
              />
              Also save as Opportunity in Pipeline
            </label>
          ) : (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheckIcon className="size-3.5 text-emerald-600" />
              Mandatory fact-only &amp; STOP-before-Submit guardrails enforced
            </div>
          )}

          <Button type="submit" size="sm" disabled={generating || !configured}>
            {generating ? (
              <>
                <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                Generating prompt…
              </>
            ) : (
              <>
                <SparklesIcon className="mr-1.5 size-3.5" />
                Generate AI Browser Prompt
              </>
            )}
          </Button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
          {error}
        </div>
      )}

      {statusNotice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <span>{statusNotice}</span>
          {activePrompt?.opportunityId && activePrompt.markedAppliedAt && (
            <Link
              href={`/pipeline?card=${encodeURIComponent(activePrompt.opportunityId)}`}
              className="inline-flex items-center gap-1 font-medium underline underline-offset-2"
            >
              Open in Pipeline
              <ExternalLinkIcon className="size-3" />
            </Link>
          )}
        </div>
      )}

      {/* Active Generated Prompt Output */}
      {activePrompt && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3">
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold text-foreground">
                  {activePrompt.company} — {activePrompt.role}
                </h4>
                {activePrompt.markedAppliedAt ? (
                  <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px]">
                    Applied (Touch 0)
                  </Badge>
                ) : activePrompt.copiedAt ? (
                  <Badge variant="outline" className="text-[11px]">
                    Copied
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[11px]">
                    Ready
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Resume file: <code className="font-mono text-foreground">{activePrompt.resumeExportFilename}</code>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activePrompt.resumeExportUrl && (
                <a
                  href={activePrompt.resumeExportUrl}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <DownloadIcon className="size-3.5" />
                  Download Resume
                </a>
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => handleCopyPrompt(activePrompt)}
              >
                {copiedId === activePrompt.id ? (
                  <>
                    <CheckIcon className="mr-1.5 size-3.5" />
                    Copied Prompt
                  </>
                ) : (
                  <>
                    <CopyIcon className="mr-1.5 size-3.5" />
                    Copy AI Browser Prompt
                  </>
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activePrompt.markedAppliedAt ? "outline" : "secondary"}
                disabled={markingAppliedId === activePrompt.id}
                onClick={() => handleMarkApplied(activePrompt)}
              >
                {markingAppliedId === activePrompt.id ? (
                  <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <CheckCircle2Icon className="mr-1.5 size-3.5" />
                )}
                {activePrompt.markedAppliedAt
                  ? "Marked Applied"
                  : "Mark Applied (Touch 0)"}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-2">
            {/* Editable Pre-Answered Screening Questions */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Pre-Answered Screening Questions (Editable)
                </h5>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={savingEdits}
                  onClick={handlePersistQuestionEdits}
                >
                  {savingEdits ? "Saving…" : "Save edits"}
                </Button>
              </div>
              <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                {activePrompt.preansweredQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="rounded-lg border border-border bg-muted/20 p-3 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-medium text-foreground">
                        {idx + 1}. {q.question}
                      </p>
                    </div>
                    <Textarea
                      rows={3}
                      value={q.answer}
                      onChange={(e) =>
                        handleEditQuestionAnswer(q.id, e.target.value)
                      }
                      className="text-xs bg-background"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Grounded in: {q.groundingSource}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Deterministic Prompt Preview + Guardrail Callout */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Copy-Ready AI Browser Prompt
                </h5>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <ShieldCheckIcon className="size-3" />
                  STOP before Submit locked
                </span>
              </div>
              <pre className="max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/30 p-3 font-mono text-[11.5px] leading-relaxed text-foreground">
                {activePrompt.promptMarkdown}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* History Table */}
      {showHistory && prompts.length > 0 && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="border-b border-border bg-muted/20 px-4 py-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Recent Browser Application Prompts ({prompts.length})
            </h4>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Target Role</TableHead>
                <TableHead className="hidden md:table-cell">Resume File</TableHead>
                <TableHead className="w-24">Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {prompts.map((item) => {
                const isMarking = markingAppliedId === item.id;
                const isDeleting = deletingPromptId === item.id;
                return (
                  <TableRow
                    key={item.id}
                    className={cn(activePrompt?.id === item.id && "bg-muted/40")}
                  >
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setActivePrompt(item)}
                        className="cursor-pointer text-left group max-w-md"
                      >
                        <p className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
                          {item.company} — {item.role}
                        </p>
                        {item.sourceUrl && (
                          <p className="text-[11px] text-muted-foreground truncate max-w-sm">
                            {item.sourceUrl}
                          </p>
                        )}
                      </button>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <code className="font-mono text-[11px] text-muted-foreground">
                        {item.resumeExportFilename}
                      </code>
                    </TableCell>
                    <TableCell>
                      {item.markedAppliedAt ? (
                        <Badge
                          variant="secondary"
                          className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]"
                        >
                          Applied
                        </Badge>
                      ) : item.copiedAt ? (
                        <Badge variant="outline" className="text-[10px]">
                          Copied
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px]">
                          Drafted
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => handleCopyPrompt(item)}
                        >
                          {copiedId === item.id ? "Copied" : "Copy"}
                        </Button>
                        {!item.markedAppliedAt && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={isMarking}
                            onClick={() => handleMarkApplied(item)}
                          >
                            {isMarking && (
                              <Loader2Icon className="mr-1 size-3 animate-spin" />
                            )}
                            Mark Applied
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          disabled={isDeleting}
                          onClick={() => handleDeletePrompt(item.id)}
                          aria-label="Delete prompt"
                        >
                          {isDeleting ? (
                            <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
                          ) : (
                            <Trash2Icon className="size-3.5 text-muted-foreground" />
                          )}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
