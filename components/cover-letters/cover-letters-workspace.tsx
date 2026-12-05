"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams, type ReadonlyURLSearchParams } from "next/navigation";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  PlusIcon,
  PrinterIcon,
  RefreshCwIcon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  bagchaseHref,
  CANONICAL_OPPORTUNITIES,
  CANONICAL_RESUME_VARIANTS,
} from "@/lib/bagchase/canonical";
import {
  INITIAL_SAVED_DRAFTS,
  INITIAL_TEMPLATES,
  INITIAL_WRITING_SAMPLES,
  STYLE_PROFILES,
  TARGET_JOBS,
} from "@/lib/cover-letters/data";
import {
  analyzeVoiceAndDraft,
  countWords,
  generateCoverLetter,
  scrubClichesFromText,
} from "@/lib/cover-letters/engine";
import type {
  CoverLetterTemplate,
  DraftStatus,
  SampleSourceType,
  SavedDraft,
  StyleIntensity,
  StyleProfileId,
  TargetJob,
  TemplateKind,
  WritingSample,
} from "@/lib/cover-letters/types";
import { cn } from "@/lib/utils";

type CoverLettersTab = "letters" | "templates" | "voice";

const DEFAULT_EMPHASIS_IDS = ["metrics", "product-hook", "systems-depth"];
const CUSTOM_JOB_ID = "__custom__";

const OPP_TO_JOB_ID: Record<string, string> = {
  "opp-stripe": "stripe-staff-product",
  "opp-anthropic": "anthropic-product-eng",
  "opp-linear": "linear-senior-fe",
  "opp-vercel": "vercel-staff-dx",
  "opp-figma": "figma-staff-design-sys",
};

let nextLetterSeq = 1;

function formatTodayLabel(): string {
  return new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

function nextDraftStatus(status: DraftStatus): DraftStatus {
  if (status === "Polishing") return "Ready";
  if (status === "Ready") return "Sent";
  return "Polishing";
}

function deriveTitleFromFileName(fileName: string): string {
  return fileName
    .replace(/\.(pdf|docx|md|markdown|txt)$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function buildCustomTargetJob(
  company: string,
  role: string,
  hiringManager: string
): TargetJob {
  const cleanCompany = company.trim() || "Target Company";
  const cleanRole = role.trim() || "Staff Software Engineer";
  const cleanManager = hiringManager.trim() || "Hiring Team";

  return {
    id: CUSTOM_JOB_ID,
    company: cleanCompany,
    role: cleanRole,
    team: "Engineering",
    location: "Remote / Hybrid",
    remoteStatus: "Hybrid",
    hiringManager: cleanManager,
    matchScore: 90,
    resumeVariant: CANONICAL_RESUME_VARIANTS[0].name,
    keySignals: [
      "End-to-end systems ownership",
      "High-craft product execution",
      "Measured reliability & latency",
    ],
    productObservation: `${cleanCompany}'s focus on tight execution and clear user workflows is rare—especially when scaling complex engineering surfaces without losing speed.`,
    proofAngle:
      "Most recently I architected revenue-critical product and platform workflows that cut p95 latency by 60%+ while lifting customer adoption across thousands of accounts.",
    technicalDepth:
      "I pair pragmatic distributed systems design with crisp TypeScript/React craft, owning reliability, telemetry, and developer ergonomics end-to-end.",
  };
}

function resolveInboxHref(
  jobId: string,
  company: string,
  role: string
): string {
  const normJob = jobId.toLowerCase();
  const normCompany = company.trim().toLowerCase();
  const opp = CANONICAL_OPPORTUNITIES.find(
    (o) =>
      o.coverLetterJobId?.toLowerCase() === normJob ||
      o.id.toLowerCase() === normJob ||
      (normCompany.length > 0 && o.company.toLowerCase() === normCompany)
  );
  if (opp) {
    return bagchaseHref.inbox({ opportunity: opp.id });
  }
  return bagchaseHref.inbox({ role: `${company} — ${role}` });
}

interface InitialStudioState {
  studioOpen: boolean;
  activeDraftId: string | null;
  selectedJobId: string;
  customCompany: string;
  customRole: string;
  customHiringManager: string;
  selectedTemplateId: string;
  selectedProfileId: StyleProfileId;
  intensity: StyleIntensity;
  draftTitle: string;
  draftContent: string;
}

function resolveInitialStudioState(
  searchParams: ReadonlyURLSearchParams
): InitialStudioState {
  const defaultState: InitialStudioState = {
    studioOpen: false,
    activeDraftId: null,
    selectedJobId: TARGET_JOBS[0].id,
    customCompany: "",
    customRole: "",
    customHiringManager: "",
    selectedTemplateId: INITIAL_TEMPLATES[0].id,
    selectedProfileId: "crisp-operator",
    intensity: "balanced",
    draftTitle: "",
    draftContent: "",
  };

  const draftParam = searchParams.get("draft")?.trim();
  if (draftParam) {
    const foundDraft = INITIAL_SAVED_DRAFTS.find(
      (d) => d.id.toLowerCase() === draftParam.toLowerCase()
    );
    if (foundDraft) {
      const hasKnownJob = TARGET_JOBS.some((j) => j.id === foundDraft.jobId);
      return {
        studioOpen: true,
        activeDraftId: foundDraft.id,
        selectedJobId: hasKnownJob ? foundDraft.jobId : CUSTOM_JOB_ID,
        customCompany: hasKnownJob ? "" : foundDraft.company,
        customRole: hasKnownJob ? "" : foundDraft.role,
        customHiringManager: "",
        selectedTemplateId: INITIAL_TEMPLATES.some(
          (t) => t.id === foundDraft.templateId
        )
          ? foundDraft.templateId
          : INITIAL_TEMPLATES[0].id,
        selectedProfileId: foundDraft.styleProfileId,
        intensity: foundDraft.intensity,
        draftTitle: foundDraft.title,
        draftContent: foundDraft.content,
      };
    }
  }

  const jobParam = searchParams.get("job")?.trim();
  if (jobParam) {
    const norm = jobParam.toLowerCase();
    const mappedId = OPP_TO_JOB_ID[norm];
    const opp = CANONICAL_OPPORTUNITIES.find(
      (o) =>
        o.id.toLowerCase() === norm ||
        o.coverLetterJobId?.toLowerCase() === norm ||
        o.resumeRoleId?.toLowerCase() === norm ||
        o.company.toLowerCase() === norm
    );

    const matchedJob =
      TARGET_JOBS.find((j) => j.id.toLowerCase() === norm) ??
      (mappedId ? TARGET_JOBS.find((j) => j.id === mappedId) : undefined) ??
      (opp?.coverLetterJobId
        ? TARGET_JOBS.find((j) => j.id === opp.coverLetterJobId)
        : undefined) ??
      TARGET_JOBS.find(
        (j) =>
          j.company.toLowerCase() === norm ||
          (opp ? j.company.toLowerCase() === opp.company.toLowerCase() : false)
      );

    const activeSamples = INITIAL_WRITING_SAMPLES.filter((s) => s.active);
    const tpl = INITIAL_TEMPLATES[0];
    const profile = STYLE_PROFILES[0];

    if (matchedJob) {
      const generated = generateCoverLetter({
        job: matchedJob,
        template: tpl,
        profile,
        intensity: "balanced",
        emphasisIds: DEFAULT_EMPHASIS_IDS,
        customPoints: "",
        activeSamples,
      });
      return {
        ...defaultState,
        studioOpen: true,
        selectedJobId: matchedJob.id,
        draftTitle: `${matchedJob.company} — ${matchedJob.role}`,
        draftContent: generated,
      };
    }

    if (opp) {
      const customJob = buildCustomTargetJob(
        opp.company,
        opp.role,
        opp.primaryContact
      );
      const generated = generateCoverLetter({
        job: customJob,
        template: tpl,
        profile,
        intensity: "balanced",
        emphasisIds: DEFAULT_EMPHASIS_IDS,
        customPoints: "",
        activeSamples,
      });
      return {
        ...defaultState,
        studioOpen: true,
        selectedJobId: CUSTOM_JOB_ID,
        customCompany: opp.company,
        customRole: opp.role,
        customHiringManager: opp.primaryContact,
        draftTitle: `${opp.company} — ${opp.role}`,
        draftContent: generated,
      };
    }
  }

  return defaultState;
}

function StatBox({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[0.15rem] border border-border/70 px-4 py-3.5">
      <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "text-xl font-medium tracking-tight tabular-nums",
          accent ? "text-primary" : "text-foreground"
        )}
      >
        {value}
      </span>
    </div>
  );
}

function TabButton({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "-mb-px inline-flex cursor-pointer items-center gap-2 border-b-2 px-0.5 pb-2.5 text-[13px] font-medium transition-colors",
        active
          ? "border-primary text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground"
      )}
    >
      <span>{children}</span>
      <span
        className={cn(
          "font-mono text-[11px] tabular-nums",
          active ? "text-primary" : "text-muted-foreground/70"
        )}
      >
        {count}
      </span>
    </button>
  );
}

export function CoverLettersWorkspace() {
  const searchParams = useSearchParams();
  return (
    <CoverLettersWorkspaceInner
      key={searchParams.toString()}
      searchParams={searchParams}
    />
  );
}

function CoverLettersWorkspaceInner({
  searchParams,
}: {
  searchParams: ReadonlyURLSearchParams;
}) {
  const initialStudio = React.useMemo(
    () => resolveInitialStudioState(searchParams),
    [searchParams]
  );

  const [activeTab, setActiveTab] = React.useState<CoverLettersTab>("letters");

  // Full libraries
  const [savedDrafts, setSavedDrafts] =
    React.useState<SavedDraft[]>(INITIAL_SAVED_DRAFTS);
  const [templates, setTemplates] =
    React.useState<CoverLetterTemplate[]>(INITIAL_TEMPLATES);
  const [samples, setSamples] = React.useState<WritingSample[]>(
    INITIAL_WRITING_SAMPLES
  );
  const [avoidedCliches, setAvoidedCliches] = React.useState<string[]>(
    STYLE_PROFILES[0].avoidedCliches
  );

  // Studio view state (initialized cleanly from URL params if present)
  const [studioOpen, setStudioOpen] = React.useState(initialStudio.studioOpen);
  const [activeDraftId, setActiveDraftId] = React.useState<string | null>(
    initialStudio.activeDraftId
  );
  const [selectedJobId, setSelectedJobId] = React.useState<string>(
    initialStudio.selectedJobId
  );
  const [customCompany, setCustomCompany] = React.useState(
    initialStudio.customCompany
  );
  const [customRole, setCustomRole] = React.useState(initialStudio.customRole);
  const [customHiringManager, setCustomHiringManager] = React.useState(
    initialStudio.customHiringManager
  );
  const [selectedTemplateId, setSelectedTemplateId] = React.useState<string>(
    initialStudio.selectedTemplateId
  );
  const [selectedProfileId, setSelectedProfileId] =
    React.useState<StyleProfileId>(initialStudio.selectedProfileId);
  const [intensity, setIntensity] = React.useState<StyleIntensity>(
    initialStudio.intensity
  );
  const [customPoints, setCustomPoints] = React.useState("");
  const [draftTitle, setDraftTitle] = React.useState(initialStudio.draftTitle);
  const [draftContent, setDraftContent] = React.useState(
    initialStudio.draftContent
  );
  const [lastGeneratedContent, setLastGeneratedContent] = React.useState(
    initialStudio.draftContent
  );
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [justSaved, setJustSaved] = React.useState(false);

  // Templates tab state
  const [expandedTemplateId, setExpandedTemplateId] = React.useState<
    string | null
  >(null);
  const [addingTemplate, setAddingTemplate] = React.useState(false);
  const [draftTplName, setDraftTplName] = React.useState("");
  const [draftTplKind, setDraftTplKind] =
    React.useState<TemplateKind>("template");
  const [draftTplBody, setDraftTplBody] = React.useState("");
  const tplFileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Voice tab state
  const [expandedSampleId, setExpandedSampleId] = React.useState<string | null>(
    null
  );
  const [addingSample, setAddingSample] = React.useState(false);
  const [draftSampleTitle, setDraftSampleTitle] = React.useState("");
  const [draftSampleType, setDraftSampleType] =
    React.useState<SampleSourceType>("Cover Letter");
  const [draftSampleText, setDraftSampleText] = React.useState("");
  const [draftCliche, setDraftCliche] = React.useState("");
  const sampleFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const isCustomJob = selectedJobId === CUSTOM_JOB_ID;
  const selectedJob = React.useMemo(
    () =>
      isCustomJob
        ? buildCustomTargetJob(customCompany, customRole, customHiringManager)
        : (TARGET_JOBS.find((j) => j.id === selectedJobId) ?? TARGET_JOBS[0]),
    [isCustomJob, customCompany, customRole, customHiringManager, selectedJobId]
  );

  const selectedTemplate =
    templates.find((t) => t.id === selectedTemplateId) ?? templates[0];
  const selectedProfile =
    STYLE_PROFILES.find((p) => p.id === selectedProfileId) ?? STYLE_PROFILES[0];

  const activeSamples = React.useMemo(
    () => samples.filter((s) => s.active),
    [samples]
  );

  const voiceAnalysis = React.useMemo(
    () =>
      analyzeVoiceAndDraft(
        samples,
        selectedProfile,
        intensity,
        draftContent,
        avoidedCliches
      ),
    [samples, selectedProfile, intensity, draftContent, avoidedCliches]
  );

  const avgVoiceMatch = React.useMemo(() => {
    if (savedDrafts.length === 0) return 0;
    return Math.round(
      savedDrafts.reduce((sum, d) => sum + d.voiceMatchPct, 0) /
        savedDrafts.length
    );
  }, [savedDrafts]);

  const isDirty = draftContent !== lastGeneratedContent;

  function resolveJobForSynthesis(
    jobIdOverride?: string,
    companyOverride?: string,
    roleOverride?: string,
    managerOverride?: string
  ): TargetJob {
    const id = jobIdOverride ?? selectedJobId;
    if (id === CUSTOM_JOB_ID) {
      return buildCustomTargetJob(
        companyOverride ?? customCompany,
        roleOverride ?? customRole,
        managerOverride ?? customHiringManager
      );
    }
    return TARGET_JOBS.find((j) => j.id === id) ?? TARGET_JOBS[0];
  }

  function synthesize(overrides?: {
    jobId?: string;
    customCompany?: string;
    customRole?: string;
    customHiringManager?: string;
    templateId?: string;
    profileId?: StyleProfileId;
    intensity?: StyleIntensity;
    points?: string;
    force?: boolean;
  }) {
    if (isDirty && !overrides?.force) {
      return;
    }

    const job = resolveJobForSynthesis(
      overrides?.jobId,
      overrides?.customCompany,
      overrides?.customRole,
      overrides?.customHiringManager
    );
    const tpl =
      templates.find(
        (t) => t.id === (overrides?.templateId ?? selectedTemplateId)
      ) ?? templates[0];
    const profile =
      STYLE_PROFILES.find(
        (p) => p.id === (overrides?.profileId ?? selectedProfileId)
      ) ?? STYLE_PROFILES[0];
    const nextIntensity = overrides?.intensity ?? intensity;
    const nextPoints = overrides?.points ?? customPoints;

    const generated = generateCoverLetter({
      job,
      template: tpl,
      profile,
      intensity: nextIntensity,
      emphasisIds: DEFAULT_EMPHASIS_IDS,
      customPoints: nextPoints,
      activeSamples,
    });
    setDraftTitle(`${job.company} — ${job.role}`);
    setDraftContent(generated);
    setLastGeneratedContent(generated);
  }

  function openNewLetter(templateIdOverride?: string) {
    const tplId = templateIdOverride ?? templates[0].id;
    setActiveDraftId(null);
    setSelectedJobId(TARGET_JOBS[0].id);
    setCustomCompany("");
    setCustomRole("");
    setCustomHiringManager("");
    setSelectedTemplateId(tplId);
    setCustomPoints("");
    synthesize({
      jobId: TARGET_JOBS[0].id,
      templateId: tplId,
      points: "",
      force: true,
    });
    setStudioOpen(true);
  }

  function openExistingDraft(draft: SavedDraft) {
    const hasKnownJob = TARGET_JOBS.some((j) => j.id === draft.jobId);
    setActiveDraftId(draft.id);
    setSelectedJobId(hasKnownJob ? draft.jobId : CUSTOM_JOB_ID);
    setCustomCompany(hasKnownJob ? "" : draft.company);
    setCustomRole(hasKnownJob ? "" : draft.role);
    setCustomHiringManager("");
    if (templates.some((t) => t.id === draft.templateId)) {
      setSelectedTemplateId(draft.templateId);
    }
    setSelectedProfileId(draft.styleProfileId);
    setIntensity(draft.intensity);
    setDraftTitle(draft.title);
    setDraftContent(draft.content);
    setLastGeneratedContent(draft.content);
    setCustomPoints("");
    setStudioOpen(true);
  }

  function handleSaveDraft() {
    const words = countWords(draftContent);
    const today = formatTodayLabel();

    if (activeDraftId) {
      setSavedDrafts((prev) =>
        prev.map((d) =>
          d.id === activeDraftId
            ? {
                ...d,
                title:
                  draftTitle.trim() ||
                  `${selectedJob.company} — ${selectedJob.role}`,
                jobId: selectedJob.id,
                company: selectedJob.company,
                role: selectedJob.role,
                templateId: selectedTemplate.id,
                templateName: selectedTemplate.name,
                styleProfileId: selectedProfile.id,
                intensity,
                content: draftContent,
                voiceMatchPct: voiceAnalysis.voiceMatchPct,
                wordCount: words,
                savedAt: today,
              }
            : d
        )
      );
    } else {
      const seq = nextLetterSeq++;
      const created: SavedDraft = {
        id: `draft-custom-${seq}`,
        title:
          draftTitle.trim() || `${selectedJob.company} — ${selectedJob.role}`,
        jobId: selectedJob.id,
        company: selectedJob.company,
        role: selectedJob.role,
        templateId: selectedTemplate.id,
        templateName: selectedTemplate.name,
        styleProfileId: selectedProfile.id,
        intensity,
        content: draftContent,
        voiceMatchPct: voiceAnalysis.voiceMatchPct,
        wordCount: words,
        savedAt: today,
        status: "Ready",
      };
      setSavedDrafts((prev) => [created, ...prev]);
      setActiveDraftId(created.id);
    }

    setLastGeneratedContent(draftContent);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1600);
  }

  function handleCopyText(id: string, text: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1600);
  }

  function handleDownloadMd() {
    const slug = (draftTitle || "cover-letter")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    const blob = new Blob([`# ${draftTitle}\n\n${draftContent}\n`], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function handleUploadForForm(
    event: React.ChangeEvent<HTMLInputElement>,
    target: "template" | "sample"
  ) {
    const file = event.target.files?.[0];
    if (!file) return;
    const derived = deriveTitleFromFileName(file.name);
    const isRichDoc = /\.(pdf|docx)$/i.test(file.name);

    if (target === "template") {
      if (!draftTplName.trim()) setDraftTplName(derived);
    } else {
      if (!draftSampleTitle.trim()) setDraftSampleTitle(derived);
    }

    if (isRichDoc) {
      const placeholder =
        target === "template"
          ? `Hi {{hiring_manager}},\n\n[Imported template structure from ${file.name}]\n\n{{product_observation}}\n\n{{proof_angle}}\n\nBest,\nAlex Rivera`
          : `Imported writing sample from ${file.name}. Review or paste your favorite opening paragraph and metric-anchored proof points here so voice mirroring captures your exact cadence.`;
      if (target === "template") {
        setDraftTplBody(placeholder);
      } else {
        setDraftSampleText(placeholder);
      }
      event.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result.trim() : "";
      if (!text) return;
      if (target === "template") {
        setDraftTplBody(text);
      } else {
        setDraftSampleText(text);
      }
    };
    reader.readAsText(file);
    event.target.value = "";
  }

  function handleAddTemplate(e: React.FormEvent) {
    e.preventDefault();
    const name = draftTplName.trim();
    const body = draftTplBody.trim();
    if (!name || !body) return;
    const seq = nextLetterSeq++;
    const created: CoverLetterTemplate = {
      id: `custom-tpl-${seq}`,
      name,
      kind: draftTplKind,
      description: body.slice(0, 90),
      structure: ["Hook", "Proof", "Close"],
      tags: [],
      wordTarget: `${countWords(body)}w`,
      useCount: 0,
      updatedAt: formatTodayLabel(),
      body,
    };
    setTemplates((prev) => [created, ...prev]);
    setDraftTplName("");
    setDraftTplBody("");
    setAddingTemplate(false);
  }

  function handleAddSample(e: React.FormEvent) {
    e.preventDefault();
    const title = draftSampleTitle.trim();
    const fullText = draftSampleText.trim();
    if (!title || !fullText) return;
    const seq = nextLetterSeq++;
    const words = countWords(fullText);
    const sentences = Math.max(
      1,
      fullText.split(/[.!?]+/).filter((s) => s.trim().length > 0).length
    );
    const created: WritingSample = {
      id: `sample-custom-${seq}`,
      title,
      sourceType: draftSampleType,
      active: true,
      addedAt: "Just now",
      excerpt: fullText.slice(0, 120),
      fullText,
      avgSentenceWords: Math.round(words / sentences),
      directnessScore: 86,
      wordCount: words,
      detectedPatterns: ["Direct opening"],
    };
    setSamples((prev) => [created, ...prev]);
    setDraftSampleTitle("");
    setDraftSampleText("");
    setAddingSample(false);
  }

  function handleAddCliche(e: React.FormEvent) {
    e.preventDefault();
    const phrase = draftCliche.trim().toLowerCase();
    if (!phrase) return;
    setAvoidedCliches((prev) =>
      prev.includes(phrase) ? prev : [...prev, phrase]
    );
    setDraftCliche("");
  }

  // Full Draft Studio view (opened explicitly from a letter, "+ New letter", or URL param)
  if (studioOpen) {
    const studioInboxHref = resolveInboxHref(
      selectedJob.id,
      selectedJob.company,
      selectedJob.role
    );

    return (
      <div className="flex flex-1 flex-col gap-6 pb-10">
        {/* Top navigation + quiet save/export actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3 pt-1 print:hidden">
          <button
            type="button"
            onClick={() => setStudioOpen(false)}
            className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeftIcon className="size-3.5" />
            All letters
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={studioInboxHref}
              className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-primary"
            >
              Open in Inbox →
            </Link>
            <button
              type="button"
              onClick={() => handleCopyText("studio", draftContent)}
              className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              {copiedId === "studio" ? (
                <CheckIcon className="size-3 text-primary" />
              ) : (
                <CopyIcon className="size-3" />
              )}
              {copiedId === "studio" ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              onClick={handleDownloadMd}
              className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              <DownloadIcon className="size-3" />
              Export .md
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              <PrinterIcon className="size-3" />
              Print / PDF
            </button>
            <button
              type="button"
              onClick={handleSaveDraft}
              className="h-7 cursor-pointer rounded-sm bg-primary px-3 font-mono text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              {justSaved ? "Saved" : "Save letter"}
            </button>
          </div>
        </div>

        {/* Minimal single-row generator controls */}
        <div className="flex flex-col gap-3 rounded-[0.15rem] border border-border/70 px-4 py-3 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                value={selectedJobId}
                onValueChange={(v) => {
                  if (!v) return;
                  setSelectedJobId(v);
                  if (!isDirty) {
                    synthesize({ jobId: v });
                  }
                }}
              >
                <SelectTrigger size="sm" className="w-56 text-xs">
                  <span className="truncate">
                    {isCustomJob
                      ? customCompany.trim() || customRole.trim()
                        ? `${customCompany.trim() || "Custom"} · ${customRole.trim() || "Role"}`
                        : "Custom role…"
                      : `${selectedJob.company} · ${selectedJob.role}`}
                  </span>
                </SelectTrigger>
                <SelectContent align="start">
                  {TARGET_JOBS.map((job) => (
                    <SelectItem key={job.id} value={job.id}>
                      {job.company} · {job.role}
                    </SelectItem>
                  ))}
                  <SelectItem value={CUSTOM_JOB_ID}>Custom role…</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={selectedTemplate.id}
                onValueChange={(v) => {
                  if (!v) return;
                  setSelectedTemplateId(v);
                  if (!isDirty) {
                    synthesize({ templateId: v });
                  }
                }}
              >
                <SelectTrigger size="sm" className="w-48 text-xs">
                  <span className="truncate">{selectedTemplate.name}</span>
                </SelectTrigger>
                <SelectContent align="start">
                  {templates.map((tpl) => (
                    <SelectItem key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={selectedProfile.id}
                onValueChange={(v) => {
                  if (!v) return;
                  const nextId = v as StyleProfileId;
                  setSelectedProfileId(nextId);
                  if (!isDirty) {
                    synthesize({ profileId: nextId });
                  }
                }}
              >
                <SelectTrigger size="sm" className="w-40 text-xs">
                  <span className="truncate">{selectedProfile.name}</span>
                </SelectTrigger>
                <SelectContent align="start">
                  {STYLE_PROFILES.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <div className="inline-flex items-center gap-2.5 pl-1">
                {(["subtle", "balanced", "strict"] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => {
                      setIntensity(lvl);
                      if (!isDirty) {
                        synthesize({ intensity: lvl });
                      }
                    }}
                    className={cn(
                      "cursor-pointer font-mono text-[10px] uppercase tracking-wider transition-colors",
                      intensity === lvl
                        ? "font-medium text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              {isDirty ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  <span>Edited</span>
                  <span className="opacity-40">·</span>
                  <button
                    type="button"
                    onClick={() => setDraftContent(lastGeneratedContent)}
                    className="cursor-pointer text-foreground/80 hover:text-primary hover:underline"
                  >
                    Reset
                  </button>
                </span>
              ) : null}

              <button
                type="button"
                onClick={() => synthesize({ force: true })}
                className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline"
              >
                <RefreshCwIcon className="size-3" />
                Regenerate
              </button>
            </div>
          </div>

          {isCustomJob ? (
            <div className="flex flex-wrap items-center gap-4 border-t border-border/50 pt-2.5">
              <input
                type="text"
                value={customCompany}
                onChange={(e) => setCustomCompany(e.target.value)}
                placeholder="Company (e.g. Modal)"
                aria-label="Custom company"
                className="h-6 min-w-36 flex-1 border-b border-border/60 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none"
              />
              <input
                type="text"
                value={customRole}
                onChange={(e) => setCustomRole(e.target.value)}
                placeholder="Role title (e.g. Senior Full-Stack Engineer)"
                aria-label="Custom role"
                className="h-6 min-w-48 flex-1 border-b border-border/60 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none"
              />
              <input
                type="text"
                value={customHiringManager}
                onChange={(e) => setCustomHiringManager(e.target.value)}
                placeholder="Hiring manager (optional)"
                aria-label="Custom hiring manager"
                className="h-6 min-w-36 flex-1 border-b border-border/60 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none"
              />
            </div>
          ) : null}
        </div>

        {/* Centered clean writing canvas */}
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
          <input
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            aria-label="Letter title"
            placeholder="Untitled cover letter"
            className="w-full bg-transparent font-heading text-lg font-medium tracking-tight text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
          />

          <div className="mt-1 mb-5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
            <span>To {selectedJob.hiringManager}</span>
            <span className="opacity-40">·</span>
            <span>{selectedJob.company}</span>
            <span className="opacity-40">·</span>
            <span className="text-primary">
              {voiceAnalysis.voiceMatchPct}% voice match
            </span>
            <span className="opacity-40">·</span>
            <span>{voiceAnalysis.wordCount} words</span>
            {voiceAnalysis.detectedCliches.length > 0 ? (
              <>
                <span className="opacity-40">·</span>
                <button
                  type="button"
                  onClick={() =>
                    setDraftContent(
                      scrubClichesFromText(draftContent, avoidedCliches)
                    )
                  }
                  className="cursor-pointer text-destructive hover:underline print:hidden"
                >
                  Scrub {voiceAnalysis.detectedCliches.length} cliché
                  {voiceAnalysis.detectedCliches.length > 1 ? "s" : ""}
                </button>
              </>
            ) : null}
          </div>

          <input
            type="text"
            value={customPoints}
            onChange={(e) => setCustomPoints(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                synthesize({ points: customPoints, force: true });
              }
            }}
            placeholder="Optional talking point to weave in (press Enter to regenerate)…"
            className="mb-6 border-b border-border/60 bg-transparent pb-2 text-xs text-muted-foreground placeholder:text-muted-foreground/55 focus:border-primary/60 focus:text-foreground focus:outline-none print:hidden"
          />

          <textarea
            value={draftContent}
            onChange={(e) => setDraftContent(e.target.value)}
            aria-label="Cover letter prose"
            rows={15}
            className="w-full flex-1 resize-none bg-transparent text-[14px] leading-[1.85] text-foreground/95 focus:outline-none"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-6 pb-8">
      {/* Header */}
      <div className="pt-2">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          Cover Letters
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          Manage saved cover letters, reusable templates and past examples, and
          the writing samples that guide prose style mirroring.
        </p>
      </div>

      {/* Quiet KPI summary strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatBox label="Saved letters" value={String(savedDrafts.length)} />
        <StatBox
          label="Avg voice match"
          value={`${avgVoiceMatch}%`}
          accent={avgVoiceMatch >= 90}
        />
        <StatBox
          label="Templates & examples"
          value={String(templates.length)}
        />
        <StatBox
          label="Active samples"
          value={`${activeSamples.length}/${samples.length}`}
        />
      </div>

      {/* Tab Bar + Content */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-border/70">
          <div role="tablist" className="flex items-center gap-6">
            <TabButton
              active={activeTab === "letters"}
              count={savedDrafts.length}
              onClick={() => setActiveTab("letters")}
            >
              Letters
            </TabButton>
            <TabButton
              active={activeTab === "templates"}
              count={templates.length}
              onClick={() => setActiveTab("templates")}
            >
              Templates
            </TabButton>
            <TabButton
              active={activeTab === "voice"}
              count={activeSamples.length}
              onClick={() => setActiveTab("voice")}
            >
              Voice
            </TabButton>
          </div>

          {activeTab === "letters" ? (
            <button
              type="button"
              onClick={() => openNewLetter()}
              className="mb-1.5 inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-primary transition-opacity hover:opacity-80"
            >
              <PlusIcon className="size-3" />
              New letter
            </button>
          ) : activeTab === "templates" ? (
            <button
              type="button"
              onClick={() => setAddingTemplate(true)}
              className="mb-1.5 inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
            >
              <PlusIcon className="size-3" />
              Add template
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAddingSample(true)}
              className="mb-1.5 inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
            >
              <PlusIcon className="size-3" />
              Add sample
            </button>
          )}
        </div>

        {/* LETTERS TAB */}
        {activeTab === "letters" && (
          <Table className="text-[13px]">
            <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
              <TableRow className="hover:bg-transparent">
                <TableHead>Role</TableHead>
                <TableHead className="w-44 pl-4">Template</TableHead>
                <TableHead className="w-16 text-right">Words</TableHead>
                <TableHead className="w-16 text-right">Voice</TableHead>
                <TableHead className="w-20 text-right">Status</TableHead>
                <TableHead className="w-24 text-right">Updated</TableHead>
                <TableHead className="w-36 text-right" aria-label="Actions" />
              </TableRow>
            </TableHeader>
            <TableBody className="[&_tr]:border-border/50">
              {savedDrafts.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={7}
                    className="h-24 text-center text-xs text-muted-foreground"
                  >
                    No saved cover letters yet.
                  </TableCell>
                </TableRow>
              ) : (
                savedDrafts.map((draft) => (
                  <TableRow
                    key={draft.id}
                    className="group hover:bg-muted/25 [&>td]:py-4"
                  >
                    <TableCell className="px-0">
                      <button
                        type="button"
                        onClick={() => openExistingDraft(draft)}
                        className="cursor-pointer text-left font-medium text-foreground hover:text-primary"
                      >
                        {draft.company}{" "}
                        <span className="font-normal text-muted-foreground">
                          · {draft.role}
                        </span>
                      </button>
                    </TableCell>

                    <TableCell className="pl-4 pr-0 text-xs text-muted-foreground">
                      {draft.templateName}
                    </TableCell>

                    <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {draft.wordCount}
                    </TableCell>

                    <TableCell className="px-0 text-right font-mono text-xs font-medium tabular-nums text-primary">
                      {draft.voiceMatchPct}%
                    </TableCell>

                    <TableCell className="px-0 text-right">
                      <button
                        type="button"
                        title="Click to cycle status"
                        onClick={() =>
                          setSavedDrafts((prev) =>
                            prev.map((d) =>
                              d.id === draft.id
                                ? { ...d, status: nextDraftStatus(d.status) }
                                : d
                            )
                          )
                        }
                        className={cn(
                          "cursor-pointer font-mono text-[11px] transition-colors",
                          draft.status === "Ready"
                            ? "text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {draft.status}
                      </button>
                    </TableCell>

                    <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {draft.savedAt}
                    </TableCell>

                    <TableCell className="px-0 text-right">
                      <span className="inline-flex items-center justify-end gap-2.5">
                        <Link
                          href={resolveInboxHref(
                            draft.jobId,
                            draft.company,
                            draft.role
                          )}
                          className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-primary"
                        >
                          Open in Inbox →
                        </Link>
                        <button
                          type="button"
                          aria-label={`Copy ${draft.title}`}
                          title="Copy letter"
                          onClick={() => handleCopyText(draft.id, draft.content)}
                          className="cursor-pointer text-muted-foreground/70 hover:text-foreground"
                        >
                          {copiedId === draft.id ? (
                            <CheckIcon className="size-3.5 text-primary" />
                          ) : (
                            <CopyIcon className="size-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${draft.title}`}
                          onClick={() =>
                            setSavedDrafts((prev) =>
                              prev.filter((d) => d.id !== draft.id)
                            )
                          }
                          className="cursor-pointer text-muted-foreground/50 opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </span>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}

        {/* TEMPLATES & EXAMPLES TAB */}
        {activeTab === "templates" && (
          <Table className="text-[13px]">
            <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
              <TableRow className="hover:bg-transparent">
                <TableHead>Template</TableHead>
                <TableHead className="w-28 pl-4">Kind</TableHead>
                <TableHead className="w-24 text-right">Length</TableHead>
                <TableHead className="w-16 text-right">Uses</TableHead>
                <TableHead className="w-28 text-right" aria-label="Actions" />
              </TableRow>
            </TableHeader>
            <TableBody className="[&_tr]:border-border/50">
              {addingTemplate ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={5} className="px-0 py-3">
                    <form
                      onSubmit={handleAddTemplate}
                      className="flex flex-col gap-2.5"
                    >
                      <input
                        ref={tplFileInputRef}
                        type="file"
                        accept=".pdf,.docx,.md,.txt"
                        onChange={(e) => handleUploadForForm(e, "template")}
                        className="hidden"
                      />
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          autoFocus
                          type="text"
                          value={draftTplName}
                          onChange={(e) => setDraftTplName(e.target.value)}
                          placeholder="Template or example name…"
                          className="h-7 min-w-48 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                        />
                        <Select
                          value={draftTplKind}
                          onValueChange={(v) => {
                            if (v) setDraftTplKind(v as TemplateKind);
                          }}
                        >
                          <SelectTrigger size="sm" className="w-32 text-xs">
                            <span>
                              {draftTplKind === "template"
                                ? "Template"
                                : "Past example"}
                            </span>
                          </SelectTrigger>
                          <SelectContent align="end">
                            <SelectItem value="template">Template</SelectItem>
                            <SelectItem value="example">
                              Past example
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        <button
                          type="button"
                          onClick={() => tplFileInputRef.current?.click()}
                          className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground"
                        >
                          <UploadIcon className="size-3" />
                          Upload file
                        </button>
                        <button
                          type="submit"
                          disabled={
                            !draftTplName.trim() || !draftTplBody.trim()
                          }
                          className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline disabled:opacity-40"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingTemplate(false)}
                          className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                        >
                          Cancel
                        </button>
                      </div>
                      <textarea
                        value={draftTplBody}
                        onChange={(e) => setDraftTplBody(e.target.value)}
                        rows={3}
                        placeholder="Paste template structure or upload a .pdf, .docx, .md, or .txt file…"
                        className="w-full resize-none rounded-sm border border-border/60 bg-transparent px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none"
                      />
                    </form>
                  </TableCell>
                </TableRow>
              ) : null}

              {templates.map((tpl) => {
                const expanded = expandedTemplateId === tpl.id;
                return (
                  <React.Fragment key={tpl.id}>
                    <TableRow className="group hover:bg-muted/25 [&>td]:py-4">
                      <TableCell className="px-0">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTemplateId(expanded ? null : tpl.id)
                          }
                          className="inline-flex cursor-pointer items-center gap-1.5 text-left font-medium text-foreground hover:text-primary"
                        >
                          <span>{tpl.name}</span>
                          <ChevronDownIcon
                            className={cn(
                              "size-3 text-muted-foreground transition-transform",
                              expanded && "rotate-180"
                            )}
                          />
                        </button>
                      </TableCell>

                      <TableCell className="pl-4 pr-0 font-mono text-[11px] text-muted-foreground">
                        {tpl.kind === "template" ? "Template" : "Example"}
                      </TableCell>

                      <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                        {tpl.wordTarget}
                      </TableCell>

                      <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                        {tpl.useCount}
                      </TableCell>

                      <TableCell className="px-0 text-right">
                        <span className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openNewLetter(tpl.id)}
                            className="cursor-pointer font-mono text-[10px] font-medium uppercase tracking-wider text-primary hover:underline"
                          >
                            Use
                          </button>
                          {templates.length > 1 ? (
                            <button
                              type="button"
                              aria-label={`Delete ${tpl.name}`}
                              onClick={() =>
                                setTemplates((prev) =>
                                  prev.filter((t) => t.id !== tpl.id)
                                )
                              }
                              className="cursor-pointer text-muted-foreground/50 opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <XIcon className="size-3.5" />
                            </button>
                          ) : null}
                        </span>
                      </TableCell>
                    </TableRow>

                    {expanded ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={5} className="px-0 pt-0 pb-4">
                          <pre className="whitespace-pre-wrap border-l-2 border-primary/40 pl-3.5 font-sans text-xs leading-relaxed text-muted-foreground">
                            {tpl.body}
                          </pre>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}

        {/* VOICE / STYLE MIRRORING TAB */}
        {activeTab === "voice" && (
          <div className="flex flex-col gap-6 pt-2">
            {/* Default voice profile selector + compact Voice DNA summary */}
            <div className="flex flex-col gap-2.5 rounded-[0.15rem] border border-border/70 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Default voice
                  </span>
                  {STYLE_PROFILES.map((profile) => {
                    const active = profile.id === selectedProfile.id;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => setSelectedProfileId(profile.id)}
                        className={cn(
                          "cursor-pointer font-mono text-xs transition-colors",
                          active
                            ? "font-medium text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {profile.name}
                      </button>
                    );
                  })}
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  ~{selectedProfile.targetSentenceLength}w / sentence ·{" "}
                  {selectedProfile.cadenceLabel}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-border/50 pt-2.5 font-mono text-[11px] text-muted-foreground">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground/80">
                  Voice DNA
                </span>
                <span className="opacity-35">·</span>
                <span className="tabular-nums text-foreground">
                  {voiceAnalysis.activeSampleCount}/
                  {voiceAnalysis.totalSampleCount} samples
                </span>
                <span className="opacity-35">·</span>
                <span className="tabular-nums">
                  {voiceAnalysis.corpusWordCount}w corpus
                </span>
                <span className="opacity-35">·</span>
                <span className="tabular-nums text-primary">
                  {voiceAnalysis.toneDirectness}% directness
                </span>
                {voiceAnalysis.signaturePatterns.length > 0 ? (
                  <>
                    <span className="opacity-35">·</span>
                    <span className="truncate text-muted-foreground/90">
                      {voiceAnalysis.signaturePatterns.slice(0, 3).join(" · ")}
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            {/* Writing samples table */}
            <Table className="text-[13px]">
              <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12" aria-label="Active" />
                  <TableHead>Writing sample</TableHead>
                  <TableHead className="w-32 pl-4">Source</TableHead>
                  <TableHead className="w-24 text-right">Cadence</TableHead>
                  <TableHead className="w-20 text-right">Words</TableHead>
                  <TableHead className="w-8 text-right" aria-label="Remove" />
                </TableRow>
              </TableHeader>
              <TableBody className="[&_tr]:border-border/50">
                {addingSample ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="px-0 py-3">
                      <form
                        onSubmit={handleAddSample}
                        className="flex flex-col gap-2.5"
                      >
                        <input
                          ref={sampleFileInputRef}
                          type="file"
                          accept=".pdf,.docx,.md,.txt"
                          onChange={(e) => handleUploadForForm(e, "sample")}
                          className="hidden"
                        />
                        <div className="flex flex-wrap items-center gap-3">
                          <input
                            autoFocus
                            type="text"
                            value={draftSampleTitle}
                            onChange={(e) =>
                              setDraftSampleTitle(e.target.value)
                            }
                            placeholder="Writing sample title…"
                            className="h-7 min-w-48 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                          />
                          <Select
                            value={draftSampleType}
                            onValueChange={(v) => {
                              if (v) setDraftSampleType(v as SampleSourceType);
                            }}
                          >
                            <SelectTrigger size="sm" className="w-36 text-xs">
                              <span>{draftSampleType}</span>
                            </SelectTrigger>
                            <SelectContent align="end">
                              {(
                                [
                                  "Cover Letter",
                                  "Essay",
                                  "Email",
                                  "Technical Note",
                                ] as const
                              ).map((t) => (
                                <SelectItem key={t} value={t}>
                                  {t}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <button
                            type="button"
                            onClick={() => sampleFileInputRef.current?.click()}
                            className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground"
                          >
                            <UploadIcon className="size-3" />
                            Upload file
                          </button>
                          <button
                            type="submit"
                            disabled={
                              !draftSampleTitle.trim() ||
                              !draftSampleText.trim()
                            }
                            className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline disabled:opacity-40"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddingSample(false)}
                            className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </div>
                        <textarea
                          value={draftSampleText}
                          onChange={(e) => setDraftSampleText(e.target.value)}
                          rows={3}
                          placeholder="Paste a paragraph of your own writing or upload a .pdf, .docx, .md, or .txt file…"
                          className="w-full resize-none rounded-sm border border-border/60 bg-transparent px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none"
                        />
                      </form>
                    </TableCell>
                  </TableRow>
                ) : null}

                {samples.map((sample) => {
                  const expanded = expandedSampleId === sample.id;
                  return (
                    <React.Fragment key={sample.id}>
                      <TableRow
                        className={cn(
                          "group hover:bg-muted/25 [&>td]:py-4",
                          !sample.active && "opacity-55"
                        )}
                      >
                        <TableCell className="px-0">
                          <Switch
                            checked={sample.active}
                            onCheckedChange={(checked) =>
                              setSamples((prev) =>
                                prev.map((s) =>
                                  s.id === sample.id
                                    ? { ...s, active: checked }
                                    : s
                                )
                              )
                            }
                            aria-label={`Toggle ${sample.title}`}
                          />
                        </TableCell>
                        <TableCell className="max-w-0 truncate px-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSampleId(expanded ? null : sample.id)
                            }
                            className="flex w-full cursor-pointer flex-col gap-0.5 text-left"
                          >
                            <span className="inline-flex items-center gap-1.5 truncate font-medium text-foreground hover:text-primary">
                              <span className="truncate">{sample.title}</span>
                              <ChevronDownIcon
                                className={cn(
                                  "size-3 shrink-0 text-muted-foreground transition-transform",
                                  expanded && "rotate-180"
                                )}
                              />
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              {sample.excerpt}
                            </span>
                          </button>
                        </TableCell>
                        <TableCell className="pl-4 pr-0 font-mono text-[11px] text-muted-foreground">
                          {sample.sourceType}
                        </TableCell>
                        <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {sample.avgSentenceWords} w/s
                        </TableCell>
                        <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {sample.wordCount}
                        </TableCell>
                        <TableCell className="px-0 text-right">
                          <button
                            type="button"
                            aria-label={`Delete ${sample.title}`}
                            onClick={() =>
                              setSamples((prev) =>
                                prev.filter((s) => s.id !== sample.id)
                              )
                            }
                            className="cursor-pointer text-muted-foreground/50 opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <XIcon className="size-3.5" />
                          </button>
                        </TableCell>
                      </TableRow>

                      {expanded ? (
                        <TableRow className="hover:bg-transparent">
                          <TableCell />
                          <TableCell colSpan={5} className="px-0 pt-0 pb-4">
                            <div className="space-y-2 border-l-2 border-primary/40 pl-3.5">
                              <p className="text-xs leading-relaxed text-foreground/90">
                                {sample.fullText}
                              </p>
                              {sample.detectedPatterns.length > 0 ? (
                                <p className="font-mono text-[10px] text-muted-foreground">
                                  {sample.detectedPatterns.join(" · ")}
                                </p>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>

            {/* Avoided clichés */}
            <div className="flex flex-col gap-2.5 border-t border-border/60 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Avoided clichés
                </span>
                <form
                  onSubmit={handleAddCliche}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={draftCliche}
                    onChange={(e) => setDraftCliche(e.target.value)}
                    placeholder="Add phrase to block…"
                    className="h-6 w-44 border-b border-border/70 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!draftCliche.trim()}
                    className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-primary hover:underline disabled:opacity-40"
                  >
                    Add
                  </button>
                </form>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {avoidedCliches.map((phrase) => (
                  <span
                    key={phrase}
                    className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground"
                  >
                    <span>“{phrase}”</span>
                    <button
                      type="button"
                      aria-label={`Remove ${phrase}`}
                      onClick={() =>
                        setAvoidedCliches((prev) =>
                          prev.filter((p) => p !== phrase)
                        )
                      }
                      className="cursor-pointer text-muted-foreground/50 hover:text-foreground"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
