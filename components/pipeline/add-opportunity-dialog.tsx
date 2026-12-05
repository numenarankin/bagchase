"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { XClose } from "@untitledui/icons";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { RemoteStatus } from "@/lib/dashboard/data";
import {
  PIPELINE_COLUMNS,
  PIPELINE_TRACKS,
  PRIORITY_LEVELS,
  REMOTE_STATUSES,
  RESUME_VARIANTS,
  type KanbanStage,
  type PipelineCard,
  type PipelineResumeVariant,
  type PipelineTrackKey,
  type PriorityLevel,
} from "@/lib/pipeline/data";

function titleCase(str: string): string {
  return str
    .split(/[\s-_]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function parseJobUrl(raw: string): {
  company?: string;
  role?: string;
  normalizedUrl: string;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalizedUrl = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(normalizedUrl);
    const host = parsed.hostname.replace(/^www\./, "");
    const segments = parsed.pathname.split("/").filter(Boolean);
    const isBoardHost =
      host.includes("greenhouse.io") ||
      host.includes("ashbyhq.com") ||
      host.includes("lever.co");
    const companySlug = isBoardHost ? segments[0] : host.split(".")[0];
    const lastSeg = segments[segments.length - 1];
    const roleSlug =
      lastSeg && !/^\d+$/.test(lastSeg) && lastSeg !== companySlug
        ? lastSeg
        : undefined;
    return {
      company: companySlug ? titleCase(companySlug) : undefined,
      role: roleSlug ? titleCase(roleSlug) : undefined,
      normalizedUrl,
    };
  } catch {
    return null;
  }
}

function AddOpportunityForm({
  defaultStage,
  nextCodeNumber,
  onClose,
  onCreate,
}: {
  defaultStage: KanbanStage;
  nextCodeNumber: number;
  onClose: () => void;
  onCreate: (card: PipelineCard) => void;
}) {
  const [jobUrl, setJobUrl] = useState("");
  const [autoFillHint, setAutoFillHint] = useState<string | null>(null);
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [stage, setStage] = useState<KanbanStage>(defaultStage);
  const [trackKey, setTrackKey] = useState<PipelineTrackKey>("ai-infra");
  const [remoteStatus, setRemoteStatus] = useState<RemoteStatus>("Remote");
  const [location, setLocation] = useState("Remote (US)");
  const [priority, setPriority] = useState<PriorityLevel>("High");
  const [resumeVariant, setResumeVariant] = useState<PipelineResumeVariant>(
    "Staff Systems Engineer"
  );
  const [minCompK, setMinCompK] = useState("220");
  const [maxCompK, setMaxCompK] = useState("255");

  function handleAutoFillFromUrl() {
    const parsed = parseJobUrl(jobUrl);
    if (!parsed) {
      setAutoFillHint("Enter a valid posting URL to auto-fill.");
      return;
    }
    if (parsed.company && !company.trim()) setCompany(parsed.company);
    if (parsed.role && !role.trim()) setRole(parsed.role);
    setAutoFillHint(
      parsed.company || parsed.role
        ? `Auto-filled from ${parsed.company ?? "URL"}`
        : "URL linked — add company & role below."
    );
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanCompany = company.trim();
    const cleanRole = role.trim();
    if (!cleanCompany || !cleanRole) return;

    const minVal = Math.max(50, Number.parseInt(minCompK, 10) || 215);
    const maxVal = Math.max(minVal, Number.parseInt(maxCompK, 10) || minVal + 30);
    const salaryMin = minVal * 1000;
    const salaryMax = maxVal * 1000;
    const targetComp = Math.round((salaryMin + salaryMax) / 2);
    const parsedUrl = parseJobUrl(jobUrl);
    const fallbackUrl = `https://${cleanCompany.toLowerCase().replace(/[^a-z0-9]/g, "")}.com/careers`;

    const card: PipelineCard = {
      id: `opp-${Date.now()}`,
      code: `BC-${nextCodeNumber}`,
      trackKey,
      company: cleanCompany,
      companyDomain: `${cleanCompany.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
      role: cleanRole,
      location: location.trim() || "Remote (US)",
      remoteStatus,
      stage,
      priority,
      matchScore: 88,
      strengths: [
        "Added manually — run Orion match analysis to score resume alignment",
      ],
      gaps: [
        "No tailored resume variant generated yet",
      ],
      resumeVariant,
      tailoredResumeReady: false,
      coverLetterStatus: "None",
      salaryMin,
      salaryMax,
      targetComp,
      warmPaths: 0,
      topConnection: "Not enriched yet",
      contacts: [],
      gmailSynced: false,
      responded: false,
      lastActivityLabel: "Just now",
      followUp: null,
      tags: [remoteStatus, "New"],
      subtasks: [
        { id: `st-${Date.now()}-1`, title: `Tailor ${resumeVariant} resume`, done: false },
        { id: `st-${Date.now()}-2`, title: "Check LinkedIn warm intro paths", done: false },
      ],
      activity: [
        {
          id: `act-${Date.now()}`,
          kind: "stage",
          actor: "You",
          message: `Added ${cleanCompany} — ${cleanRole} to ${stage}.`,
          timestamp: "Just now",
        },
      ],
      jobUrl: parsedUrl?.normalizedUrl ?? fallbackUrl,
    };

    onCreate(card);
    onClose();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">
            Job URL{" "}
            <span className="font-normal opacity-60">(optional)</span>
          </span>
          <button
            type="button"
            onClick={handleAutoFillFromUrl}
            disabled={!jobUrl.trim()}
            className="cursor-pointer font-mono text-[10px] tracking-wider text-primary uppercase transition-opacity hover:underline disabled:cursor-not-allowed disabled:opacity-40"
          >
            Auto-fill
          </button>
        </div>
        <input
          type="url"
          value={jobUrl}
          onChange={(e) => {
            setJobUrl(e.target.value);
            setAutoFillHint(null);
          }}
          placeholder="https://boards.greenhouse.io/company/jobs/..."
          className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
        />
        <p className="text-[11px] text-muted-foreground/80">
          {autoFillHint ??
            "Paste a posting link and click Auto-fill to detect company & role."}
        </p>
      </div>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted-foreground">
          Company
        </span>
        <input
          type="text"
          required
          autoFocus
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          placeholder="e.g. OpenAI"
          className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-muted-foreground">
          Role title
        </span>
        <input
          type="text"
          required
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="e.g. Staff Product Engineer"
          className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">
            Min comp ($k)
          </span>
          <input
            type="number"
            min={50}
            max={999}
            value={minCompK}
            onChange={(e) => setMinCompK(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 font-mono text-sm text-foreground tabular-nums focus:border-ring focus:outline-none"
          />
        </label>

        <label className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">
            Max comp ($k)
          </span>
          <input
            type="number"
            min={50}
            max={999}
            value={maxCompK}
            onChange={(e) => setMaxCompK(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 font-mono text-sm text-foreground tabular-nums focus:border-ring focus:outline-none"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">
            Stage
          </span>
          <Select
            value={stage}
            onValueChange={(val) => {
              if (val) setStage(val as KanbanStage);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PIPELINE_COLUMNS.map((col) => (
                <SelectItem key={col.id} value={col.id}>
                  {col.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">
            Track
          </span>
          <Select
            value={trackKey}
            onValueChange={(val) => {
              if (val) setTrackKey(val as PipelineTrackKey);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PIPELINE_TRACKS.map((t) => (
                <SelectItem key={t.key} value={t.key}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">
            Work arrangement
          </span>
          <Select
            value={remoteStatus}
            onValueChange={(val) => {
              if (val) setRemoteStatus(val as RemoteStatus);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REMOTE_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">
            Location
          </span>
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Remote (US)"
            className="h-7 w-full rounded-sm border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">
            Priority
          </span>
          <Select
            value={priority}
            onValueChange={(val) => {
              if (val) setPriority(val as PriorityLevel);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITY_LEVELS.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">
            Resume variant
          </span>
          <Select
            value={resumeVariant}
            onValueChange={(val) => {
              if (val) setResumeVariant(val as PipelineResumeVariant);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RESUME_VARIANTS.map((v) => (
                <SelectItem key={v} value={v}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!company.trim() || !role.trim()}>
          Create opportunity
        </Button>
      </div>
    </form>
  );
}

export function AddOpportunityDialog({
  open,
  defaultStage,
  nextCodeNumber,
  onClose,
  onCreate,
  reducedMotion,
}: {
  open: boolean;
  defaultStage: KanbanStage;
  nextCodeNumber: number;
  onClose: () => void;
  onCreate: (card: PipelineCard) => void;
  reducedMotion: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.14 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Add pipeline opportunity"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 8 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
            className="w-full max-w-md rounded-xl border border-border bg-popover p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-heading text-base font-semibold text-foreground">
                  Add opportunity
                </h2>
                <p className="text-xs text-muted-foreground">
                  Create a role card in your BagChase pipeline.
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onClose}
                aria-label="Close modal"
              >
                <XClose className="size-4" strokeWidth={1.7} />
              </Button>
            </div>

            <AddOpportunityForm
              key={defaultStage}
              defaultStage={defaultStage}
              nextCodeNumber={nextCodeNumber}
              onClose={onClose}
              onCreate={onCreate}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
