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
import {
  EMPLOYMENT_TYPE_OPTIONS,
  HEALTHCARE_STATUS_OPTIONS,
  hourlyToAnnualUsd,
  PIPELINE_COLUMNS,
  PRIORITY_LEVELS,
  REMOTE_STATUSES,
  REMOTE_VERIFICATION_OPTIONS,
  type EmploymentTypeKind,
  type HealthcareCoverageStatus,
  type KanbanStage,
  type PipelineCard,
  type PipelineTrackKey,
  type PriorityLevel,
  type RemoteStatus,
  type RemoteVerificationStatus,
  type ResumeVariantOption,
  type SearchTrack,
} from "@/lib/pipeline/types";

function titleCase(str: string): string {
  return str
    .split(/[\s-_]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function parseJobUrlFallback(raw: string): {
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
  tracks,
  resumeVariants,
  onClose,
  onCreate,
}: {
  defaultStage: KanbanStage;
  tracks: SearchTrack[];
  resumeVariants: ResumeVariantOption[];
  onClose: () => void;
  onCreate: (card: PipelineCard) => void;
}) {
  const defaultTrackKey =
    tracks.find((t) => t.isDefault)?.key ?? tracks[0]?.key ?? "c-suite-ea";
  const defaultResumeId =
    resumeVariants.find((r) => r.isDefault)?.id ?? resumeVariants[0]?.id ?? "";

  const [jobUrl, setJobUrl] = useState("");
  const [autoFillHint, setAutoFillHint] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [company, setCompany] = useState("");
  const [companyDomain, setCompanyDomain] = useState("");
  const [role, setRole] = useState("");
  const [stage, setStage] = useState<KanbanStage>(defaultStage);
  const [trackKey, setTrackKey] = useState<PipelineTrackKey>(defaultTrackKey);
  const [remoteStatus, setRemoteStatus] = useState<RemoteStatus>("Remote");
  const [remoteVerification, setRemoteVerification] =
    useState<RemoteVerificationStatus>("true_remote");
  const [employmentType, setEmploymentType] =
    useState<EmploymentTypeKind>("w2_full_time");
  const [healthcareStatus, setHealthcareStatus] =
    useState<HealthcareCoverageStatus>("confirmed");
  const [location, setLocation] = useState("Remote (US)");
  const [priority, setPriority] = useState<PriorityLevel>("High");
  const [resumeVariantId, setResumeVariantId] = useState<string>(defaultResumeId);

  const [compMode, setCompMode] = useState<"annual" | "hourly">("annual");
  const [minCompInput, setMinCompInput] = useState("95000");
  const [maxCompInput, setMaxCompInput] = useState("120000");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleAutoFillFromUrl() {
    const trimmed = jobUrl.trim();
    if (!trimmed) return;

    const normalizedUrl = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    setPreviewLoading(true);
    setAutoFillHint("Fetching posting details...");

    try {
      const res = await fetch("/api/jobs/preview-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: normalizedUrl }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        preview?: Record<string, unknown>;
        job?: Record<string, unknown>;
        error?: string;
        company?: string;
        companyDomain?: string;
        title?: string;
        role?: string;
        location?: string;
        remoteStatus?: RemoteStatus;
        remoteVerification?: RemoteVerificationStatus;
        employmentType?: EmploymentTypeKind;
        healthcareStatus?: HealthcareCoverageStatus;
        salaryMinUsd?: number | null;
        salaryMaxUsd?: number | null;
      };

      if (res.ok) {
        const p = (data.preview ?? data.job ?? data) as Record<string, unknown>;
        const detectedCompany =
          typeof p.company === "string" ? p.company : undefined;
        const detectedRole =
          typeof p.title === "string"
            ? p.title
            : typeof p.role === "string"
              ? p.role
              : undefined;
        const detectedDomain =
          typeof p.companyDomain === "string"
            ? p.companyDomain
            : typeof p.company_domain === "string"
              ? p.company_domain
              : undefined;
        const detectedLocation =
          typeof p.location === "string" ? p.location : undefined;
        const detectedMin =
          typeof p.salaryMinUsd === "number"
            ? p.salaryMinUsd
            : typeof p.salary_min_usd === "number"
              ? p.salary_min_usd
              : null;
        const detectedMax =
          typeof p.salaryMaxUsd === "number"
            ? p.salaryMaxUsd
            : typeof p.salary_max_usd === "number"
              ? p.salary_max_usd
              : null;

        if (detectedCompany) setCompany(detectedCompany);
        if (detectedDomain) setCompanyDomain(detectedDomain);
        if (detectedRole) setRole(detectedRole);
        if (detectedLocation) setLocation(detectedLocation);
        if (
          p.remoteStatus === "Remote" ||
          p.remoteStatus === "Hybrid" ||
          p.remoteStatus === "On-site"
        ) {
          setRemoteStatus(p.remoteStatus);
        }
        if (typeof p.remoteVerification === "string") {
          setRemoteVerification(p.remoteVerification as RemoteVerificationStatus);
        }
        if (typeof p.employmentType === "string") {
          setEmploymentType(p.employmentType as EmploymentTypeKind);
        }
        if (typeof p.healthcareStatus === "string") {
          setHealthcareStatus(p.healthcareStatus as HealthcareCoverageStatus);
        }
        if (detectedMin && detectedMin > 0) {
          setCompMode("annual");
          setMinCompInput(String(Math.round(detectedMin)));
        }
        if (detectedMax && detectedMax > 0) {
          setCompMode("annual");
          setMaxCompInput(String(Math.round(detectedMax)));
        }

        setJobUrl(normalizedUrl);
        setAutoFillHint(
          detectedCompany || detectedRole
            ? `Auto-filled from ${detectedCompany ?? "posting URL"}`
            : "URL parsed — fill in any missing fields below."
        );
        setPreviewLoading(false);
        return;
      }

      const fallback = parseJobUrlFallback(normalizedUrl);
      if (fallback && (fallback.company || fallback.role)) {
        if (fallback.company && !company.trim()) setCompany(fallback.company);
        if (fallback.role && !role.trim()) setRole(fallback.role);
        setAutoFillHint(
          `Detected ${fallback.company ?? "company"} from URL (${data.error ?? "live preview unavailable"}).`
        );
      } else {
        setAutoFillHint(
          data.error ?? "Could not extract details — fill in company & role below."
        );
      }
      setPreviewLoading(false);
      return;
    } catch {
      // Fall back to lightweight client URL parse below
    }

    const fallback = parseJobUrlFallback(normalizedUrl);
    if (!fallback) {
      setAutoFillHint("Enter a valid http(s) posting URL to auto-fill.");
    } else {
      if (fallback.company && !company.trim()) setCompany(fallback.company);
      if (fallback.role && !role.trim()) setRole(fallback.role);
      setAutoFillHint(
        fallback.company || fallback.role
          ? `Detected ${fallback.company ?? "company"} from URL`
          : "URL linked — add company & role below."
      );
    }
    setPreviewLoading(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanCompany = company.trim();
    const cleanRole = role.trim();
    if (!cleanCompany || !cleanRole || submitting) return;

    setSubmitting(true);
    setErrorMsg(null);

    const parsedMin = Number.parseFloat(minCompInput);
    const parsedMax = Number.parseFloat(maxCompInput);

    let salaryMinUsd: number | null = null;
    let salaryMaxUsd: number | null = null;

    if (Number.isFinite(parsedMin) && parsedMin > 0) {
      salaryMinUsd =
        compMode === "hourly"
          ? hourlyToAnnualUsd(parsedMin)
          : Math.round(parsedMin);
    }
    if (Number.isFinite(parsedMax) && parsedMax > 0) {
      salaryMaxUsd =
        compMode === "hourly"
          ? hourlyToAnnualUsd(parsedMax)
          : Math.round(parsedMax);
    }

    const normalizedUrl = jobUrl.trim()
      ? /^https?:\/\//i.test(jobUrl.trim())
        ? jobUrl.trim()
        : `https://${jobUrl.trim()}`
      : "";

    try {
      const res = await fetch("/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company: cleanCompany,
          companyDomain: companyDomain.trim() || undefined,
          role: cleanRole,
          jobUrl: normalizedUrl,
          stage,
          trackKey,
          remoteStatus,
          remoteVerification,
          employmentType,
          healthcareStatus,
          location: location.trim() || "Remote (US)",
          priority,
          resumeVariantId: resumeVariantId || null,
          salaryMinUsd,
          salaryMaxUsd,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        card?: PipelineCard;
        error?: string;
      };

      if (!res.ok || !payload.card) {
        setErrorMsg(payload.error || "Could not create opportunity.");
        setSubmitting(false);
        return;
      }

      onCreate(payload.card);
      onClose();
    } catch {
      setErrorMsg("Network error while creating opportunity.");
      setSubmitting(false);
    }
  }

  const selectedStageLabel =
    PIPELINE_COLUMNS.find((c) => c.id === stage)?.title ?? stage;
  const selectedTrackLabel =
    tracks.find((t) => t.key === trackKey)?.name ?? trackKey;
  const selectedRemoteVerifyLabel =
    REMOTE_VERIFICATION_OPTIONS.find((o) => o.value === remoteVerification)
      ?.label ?? remoteVerification;
  const selectedEmploymentLabel =
    EMPLOYMENT_TYPE_OPTIONS.find((o) => o.value === employmentType)?.label ??
    employmentType;
  const selectedHealthcareLabel =
    HEALTHCARE_STATUS_OPTIONS.find((o) => o.value === healthcareStatus)
      ?.label ?? healthcareStatus;
  const selectedResumeLabel = resumeVariantId
    ? (resumeVariants.find((v) => v.id === resumeVariantId)?.name ??
      "Unassigned")
    : resumeVariants.length === 0
      ? "None uploaded"
      : "Unassigned";

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {errorMsg && (
        <div className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">
            Job URL{" "}
            <span className="font-normal opacity-60">(optional)</span>
          </span>
          <button
            type="button"
            onClick={handleAutoFillFromUrl}
            disabled={!jobUrl.trim() || previewLoading}
            className="cursor-pointer font-mono text-[10px] tracking-wider text-primary uppercase transition-opacity hover:underline disabled:cursor-not-allowed disabled:opacity-40"
          >
            {previewLoading ? "Extracting..." : "Auto-fill"}
          </button>
        </div>
        <input
          type="text"
          inputMode="url"
          value={jobUrl}
          onChange={(e) => {
            setJobUrl(e.target.value);
            setAutoFillHint(null);
            setErrorMsg(null);
          }}
          placeholder="https://boards.greenhouse.io/company/jobs/..."
          className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
        />
        <p className="text-[11px] text-muted-foreground/80">
          {autoFillHint ??
            "Paste a posting link and click Auto-fill to extract role, comp & EA flags."}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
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
            placeholder="e.g. Stripe"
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
            placeholder="e.g. Executive Assistant to CEO"
            className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />
        </label>
      </div>

      {/* Compensation (Full USD or Hourly -> Annual USD) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">
            Compensation ({compMode === "annual" ? "Annual USD" : "Hourly USD"})
          </span>
          <div className="inline-flex rounded border border-border/70 p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => {
                setCompMode("annual");
                setMinCompInput("95000");
                setMaxCompInput("120000");
              }}
              className={`cursor-pointer rounded-xs px-1.5 py-0.5 ${
                compMode === "annual"
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              Annual
            </button>
            <button
              type="button"
              onClick={() => {
                setCompMode("hourly");
                setMinCompInput("45");
                setMaxCompInput("58");
              }}
              className={`cursor-pointer rounded-xs px-1.5 py-0.5 ${
                compMode === "hourly"
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              Hourly
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <input
            type="number"
            min={0}
            step={compMode === "annual" ? 1000 : 1}
            value={minCompInput}
            onChange={(e) => setMinCompInput(e.target.value)}
            placeholder={compMode === "annual" ? "95000" : "45"}
            aria-label="Minimum compensation"
            className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 font-mono text-sm text-foreground tabular-nums focus:border-ring focus:outline-none"
          />
          <input
            type="number"
            min={0}
            step={compMode === "annual" ? 1000 : 1}
            value={maxCompInput}
            onChange={(e) => setMaxCompInput(e.target.value)}
            placeholder={compMode === "annual" ? "120000" : "58"}
            aria-label="Maximum compensation"
            className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 font-mono text-sm text-foreground tabular-nums focus:border-ring focus:outline-none"
          />
        </div>
      </div>

      {/* Stage & Track */}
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
              <SelectValue>{selectedStageLabel}</SelectValue>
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
              if (val) setTrackKey(val);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-xs">
              <SelectValue>{selectedTrackLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {tracks.map((t) => (
                <SelectItem key={t.key} value={t.key}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* EA Verification fields */}
      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground">
            Remote verify
          </span>
          <Select
            value={remoteVerification}
            onValueChange={(val) => {
              if (val) setRemoteVerification(val as RemoteVerificationStatus);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-[11px]">
              <SelectValue>{selectedRemoteVerifyLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {REMOTE_VERIFICATION_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground">
            Employment
          </span>
          <Select
            value={employmentType}
            onValueChange={(val) => {
              if (val) setEmploymentType(val as EmploymentTypeKind);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-[11px]">
              <SelectValue>{selectedEmploymentLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {EMPLOYMENT_TYPE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground">
            Healthcare
          </span>
          <Select
            value={healthcareStatus}
            onValueChange={(val) => {
              if (val) setHealthcareStatus(val as HealthcareCoverageStatus);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-[11px]">
              <SelectValue>{selectedHealthcareLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {HEALTHCARE_STATUS_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Work arrangement & Location */}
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
              <SelectValue>{remoteStatus}</SelectValue>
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

      {/* Priority & Resume Variant */}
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
              <SelectValue>{priority}</SelectValue>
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
            value={resumeVariantId || "__none__"}
            onValueChange={(val) => {
              if (val) setResumeVariantId(val === "__none__" ? "" : val);
            }}
          >
            <SelectTrigger size="sm" className="w-full text-xs">
              <SelectValue>{selectedResumeLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">
                {resumeVariants.length === 0
                  ? "None uploaded"
                  : "Unassigned"}
              </SelectItem>
              {resumeVariants.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.name}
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
        <Button
          type="submit"
          disabled={!company.trim() || !role.trim() || submitting}
        >
          {submitting ? "Creating..." : "Create opportunity"}
        </Button>
      </div>
    </form>
  );
}

export function AddOpportunityDialog({
  open,
  defaultStage,
  tracks,
  resumeVariants,
  onClose,
  onCreate,
  reducedMotion,
}: {
  open: boolean;
  defaultStage: KanbanStage;
  tracks: SearchTrack[];
  resumeVariants: ResumeVariantOption[];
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
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-border bg-popover p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-heading text-base font-semibold text-foreground">
                  Add opportunity
                </h2>
                <p className="text-xs text-muted-foreground">
                  Allocates an atomic BC code and persists to your pipeline.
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
              tracks={tracks}
              resumeVariants={resumeVariants}
              onClose={onClose}
              onCreate={onCreate}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
