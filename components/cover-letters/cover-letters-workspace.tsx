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
  HistoryIcon,
  Loader2Icon,
  PlusIcon,
  PrinterIcon,
  SparklesIcon,
  SquareIcon,
  Trash2Icon,
  UploadIcon,
  Wand2Icon,
  XIcon,
} from "lucide-react";
import { BrowserPromptGenerator } from "@/components/applications/browser-prompt-generator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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
import { Textarea } from "@/components/ui/textarea";
import { EMPHASIS_OPTIONS, STYLE_PROFILES } from "@/lib/cover-letters/data";
import {
  analyzeVoiceAndDraft,
  countWords,
  generateCoverLetter,
  scrubClichesFromText,
} from "@/lib/cover-letters/engine";
import type {
  CoverLetterTemplate,
  CoverLetterVersion,
  CoverLettersWorkspaceData,
  DraftStatus,
  GroundingMeta,
  LearnedVoiceRule,
  SampleSourceType,
  SavedDraft,
  StyleIntensity,
  StyleProfileId,
  TargetJob,
  TemplateKind,
  WritingSample,
} from "@/lib/cover-letters/types";
import { cn } from "@/lib/utils";

type CoverLettersTab = "letters" | "templates" | "voice" | "browser-prompts";

const CUSTOM_JOB_ID = "__custom__";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_EMPHASIS_IDS = [
  "quantified-impact",
  "company-hook",
  "exec-partnership",
];

let previewLocalIdSeq = 0;
function nextPreviewLocalId(prefix: string): string {
  previewLocalIdSeq += 1;
  return `${prefix}-${previewLocalIdSeq}`;
}

function resolveInitialTab(
  searchParams: ReadonlyURLSearchParams
): CoverLettersTab {
  const tab = searchParams.get("tab");
  if (tab === "browser-prompts" || tab === "browser-prompt") {
    return "browser-prompts";
  }
  if (tab === "letters" || tab === "templates" || tab === "voice") {
    return tab;
  }
  return "letters";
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

interface CoverLettersWorkspaceProps {
  initialData: CoverLettersWorkspaceData;
}

export function CoverLettersWorkspace({
  initialData,
}: CoverLettersWorkspaceProps) {
  const searchParams = useSearchParams();
  const { configured, authenticated } = initialData;
  const canPersist = configured && authenticated;

  const searchParamsKey = searchParams.toString();
  const urlTab = resolveInitialTab(searchParams);
  const [tabState, setTabState] = React.useState<{
    paramKey: string;
    tab: CoverLettersTab;
  }>(() => ({ paramKey: searchParamsKey, tab: urlTab }));
  const activeTab: CoverLettersTab =
    tabState.paramKey === searchParamsKey ? tabState.tab : urlTab;
  const setActiveTab = React.useCallback(
    (next: CoverLettersTab) => {
      setTabState({ paramKey: searchParamsKey, tab: next });
    },
    [searchParamsKey]
  );

  // Domain state
  const [drafts, setDrafts] = React.useState<SavedDraft[]>(initialData.drafts);
  const [templates, setTemplates] = React.useState<CoverLetterTemplate[]>(
    initialData.templates
  );
  const [samples, setSamples] = React.useState<WritingSample[]>(
    initialData.samples
  );
  const [voiceRules, setVoiceRules] = React.useState<LearnedVoiceRule[]>(
    initialData.voiceRules
  );
  const [avoidPhrases, setAvoidPhrases] = React.useState<string[]>(
    initialData.avoidPhrases
  );
  const [newAvoidPhrase, setNewAvoidPhrase] = React.useState("");
  const [savingAvoidPhrases, setSavingAvoidPhrases] = React.useState(false);
  const [promptCount, setPromptCount] = React.useState(
    initialData.applicationPrompts.length
  );
  const targetJobs = initialData.targetJobs;

  // Studio state
  const initialOppParam =
    searchParams.get("opportunity") || searchParams.get("job");
  const initialDraftParam = searchParams.get("draft");
  const initialCompanyParam = searchParams.get("company");
  const initialRoleParam = searchParams.get("role");

  const matchedInitialDraft = React.useMemo(() => {
    if (initialDraftParam) {
      return drafts.find((d) => d.id === initialDraftParam) ?? null;
    }
    if (initialOppParam) {
      return (
        drafts.find(
          (d) =>
            d.opportunityId === initialOppParam ||
            d.discoveredJobId === initialOppParam ||
            d.jobId === initialOppParam
        ) ?? null
      );
    }
    return null;
  }, [initialDraftParam, initialOppParam, drafts]);

  const [studioOpen, setStudioOpen] = React.useState<boolean>(() =>
    Boolean(
      (initialOppParam ||
        initialDraftParam ||
        initialCompanyParam ||
        initialRoleParam) &&
        resolveInitialTab(searchParams) === "letters"
    )
  );
  const [activeDraftId, setActiveDraftId] = React.useState<string | null>(
    matchedInitialDraft?.id ?? null
  );
  const [selectedJobId, setSelectedJobId] = React.useState<string>(() => {
    if (matchedInitialDraft) {
      const matchedTarget = targetJobs.find(
        (j) =>
          j.id === matchedInitialDraft.jobId ||
          (matchedInitialDraft.opportunityId &&
            j.opportunityId === matchedInitialDraft.opportunityId) ||
          (matchedInitialDraft.discoveredJobId &&
            j.discoveredJobId === matchedInitialDraft.discoveredJobId)
      );
      return matchedTarget ? matchedTarget.id : CUSTOM_JOB_ID;
    }
    if (initialOppParam) {
      const m = targetJobs.find(
        (j) =>
          j.id === initialOppParam ||
          j.opportunityId === initialOppParam ||
          j.discoveredJobId === initialOppParam
      );
      if (m) return m.id;
    }
    if (initialCompanyParam || initialRoleParam) {
      return CUSTOM_JOB_ID;
    }
    return targetJobs[0]?.id ?? CUSTOM_JOB_ID;
  });
  const [customCompany, setCustomCompany] = React.useState(
    matchedInitialDraft?.company ?? initialCompanyParam ?? ""
  );
  const [customRole, setCustomRole] = React.useState(
    matchedInitialDraft?.role ?? initialRoleParam ?? ""
  );
  const [customJobDescription, setCustomJobDescription] = React.useState("");
  const [hiringManager, setHiringManager] = React.useState(
    matchedInitialDraft?.hiringManager ?? "Hiring Team"
  );
  const [selectedResumeId, setSelectedResumeId] = React.useState<string>(
    matchedInitialDraft?.resumeVariantId ??
      initialData.resumeOptions.find((r) => r.isDefault)?.id ??
      initialData.resumeOptions[0]?.id ??
      ""
  );
  const [selectedTemplateId, setSelectedTemplateId] = React.useState<string>(
    matchedInitialDraft?.templateId || templates[0]?.id || ""
  );
  const [selectedProfileId, setSelectedProfileId] =
    React.useState<StyleProfileId>(
      matchedInitialDraft?.styleProfileId ?? "crisp-operator"
    );
  const [intensity, setIntensity] = React.useState<StyleIntensity>(
    matchedInitialDraft?.intensity ?? initialData.defaultIntensity
  );
  const [emphasisIds, setEmphasisIds] = React.useState<string[]>(
    matchedInitialDraft?.emphasisIds?.length
      ? matchedInitialDraft.emphasisIds
      : DEFAULT_EMPHASIS_IDS
  );
  const [customPoints, setCustomPoints] = React.useState(
    matchedInitialDraft?.customPoints ?? ""
  );
  const [draftContent, setDraftContent] = React.useState(
    matchedInitialDraft?.content ?? ""
  );
  const [originalAiContent, setOriginalAiContent] = React.useState<
    string | null
  >(matchedInitialDraft?.originalAiContent ?? null);
  const [draftStatus, setDraftStatus] = React.useState<DraftStatus>(
    matchedInitialDraft?.status ?? "Polishing"
  );
  const [groundingMeta, setGroundingMeta] = React.useState<GroundingMeta | null>(
    matchedInitialDraft?.groundingMeta ?? null
  );

  // Streaming & action states
  const [streaming, setStreaming] = React.useState(false);
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const studioRef = React.useRef<HTMLDivElement | null>(null);
  const companyInputRef = React.useRef<HTMLInputElement | null>(null);
  const [polishing, setPolishing] = React.useState(false);
  const [savingDraft, setSavingDraft] = React.useState(false);
  const [deletingDraftId, setDeletingDraftId] = React.useState<string | null>(
    null
  );
  const [restoringVersionId, setRestoringVersionId] = React.useState<
    string | null
  >(null);
  const [deletingTemplateId, setDeletingTemplateId] = React.useState<
    string | null
  >(null);
  const [deletingSampleId, setDeletingSampleId] = React.useState<string | null>(
    null
  );
  const [deletingRuleId, setDeletingRuleId] = React.useState<string | null>(
    null
  );
  const [versionsOpen, setVersionsOpen] = React.useState(false);
  const [versions, setVersions] = React.useState<CoverLetterVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = React.useState(false);

  // Template creation/upload state
  const [addingTemplate, setAddingTemplate] = React.useState(false);
  const [tplName, setTplName] = React.useState("");
  const [tplKind, setTplKind] = React.useState<TemplateKind>("template");
  const [tplDesc, setTplDesc] = React.useState("");
  const [tplBody, setTplBody] = React.useState("");
  const [tplStoragePath, setTplStoragePath] = React.useState<string | null>(
    null
  );
  const [tplFileName, setTplFileName] = React.useState<string | null>(null);
  const [uploadingTemplate, setUploadingTemplate] = React.useState(false);
  const [savingTemplate, setSavingTemplate] = React.useState(false);
  const tplFileRef = React.useRef<HTMLInputElement | null>(null);

  // Writing sample creation/upload state
  const [addingSample, setAddingSample] = React.useState(false);
  const [sampleTitle, setSampleTitle] = React.useState("");
  const [sampleType, setSampleType] =
    React.useState<SampleSourceType>("Cover Letter");
  const [sampleText, setSampleText] = React.useState("");
  const [sampleStoragePath, setSampleStoragePath] = React.useState<
    string | null
  >(null);
  const [sampleFileName, setSampleFileName] = React.useState<string | null>(
    null
  );
  const [uploadingSample, setUploadingSample] = React.useState(false);
  const [savingSample, setSavingSample] = React.useState(false);
  const sampleFileRef = React.useRef<HTMLInputElement | null>(null);

  // Feedback
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const matchedSelectedJob = React.useMemo(
    () =>
      selectedJobId !== CUSTOM_JOB_ID
        ? (targetJobs.find((j) => j.id === selectedJobId) ?? null)
        : null,
    [selectedJobId, targetJobs]
  );

  const isCustomTarget = !matchedSelectedJob;

  const activeTargetJob: TargetJob = React.useMemo(() => {
    if (matchedSelectedJob) return matchedSelectedJob;
    return {
      id: CUSTOM_JOB_ID,
      company: customCompany.trim() || "Target Company",
      role: customRole.trim() || "Executive Assistant",
      team: "Executive Office",
      location: "US Remote",
      remoteStatus: "Remote",
      hiringManager: hiringManager.trim() || "Hiring Team",
      matchScore: 88,
      resumeVariant:
        initialData.resumeOptions.find((r) => r.id === selectedResumeId)
          ?.name ?? "Default Resume",
      resumeVariantId: selectedResumeId || null,
      keySignals: [],
      productObservation: "",
      proofAngle: "",
      technicalDepth: "",
      description: customJobDescription.trim() || undefined,
    };
  }, [
    matchedSelectedJob,
    customCompany,
    customRole,
    customJobDescription,
    hiringManager,
    selectedResumeId,
    initialData.resumeOptions,
  ]);

  const activeProfilePreset =
    STYLE_PROFILES.find(
      (p) =>
        p.id === selectedProfileId ||
        (selectedProfileId === "technical-memo" && p.id === "executive-brief")
    ) ?? STYLE_PROFILES[0];

  const activeTemplate =
    templates.find((t) => t.id === selectedTemplateId) ?? templates[0] ?? null;

  const liveTelemetry = React.useMemo(
    () =>
      analyzeVoiceAndDraft(
        samples,
        activeProfilePreset,
        intensity,
        draftContent,
        avoidPhrases
      ),
    [samples, activeProfilePreset, intensity, draftContent, avoidPhrases]
  );

  function openDraftInStudio(draft: SavedDraft) {
    abortControllerRef.current?.abort();
    setError(null);
    setNotice(null);
    setActiveDraftId(draft.id);
    const matchedTarget = targetJobs.find(
      (j) =>
        j.id === draft.jobId ||
        (draft.opportunityId && j.opportunityId === draft.opportunityId) ||
        (draft.discoveredJobId && j.discoveredJobId === draft.discoveredJobId)
    );
    setSelectedJobId(matchedTarget ? matchedTarget.id : CUSTOM_JOB_ID);
    setCustomCompany(draft.company);
    setCustomRole(draft.role);
    setCustomJobDescription("");
    setHiringManager(draft.hiringManager || "Hiring Team");
    if (draft.resumeVariantId) setSelectedResumeId(draft.resumeVariantId);
    if (draft.templateId) setSelectedTemplateId(draft.templateId);
    setSelectedProfileId(draft.styleProfileId);
    setIntensity(draft.intensity);
    if (draft.emphasisIds?.length) setEmphasisIds(draft.emphasisIds);
    setCustomPoints(draft.customPoints ?? "");
    setDraftContent(draft.content);
    setOriginalAiContent(draft.originalAiContent ?? null);
    setDraftStatus(draft.status);
    setGroundingMeta(draft.groundingMeta ?? null);
    setVersionsOpen(false);
    setVersions([]);
    setStudioOpen(true);
    setActiveTab("letters");
    requestAnimationFrame(() => {
      studioRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function startNewDraft() {
    abortControllerRef.current?.abort();
    setError(null);
    setNotice(null);
    setActiveDraftId(null);
    setDraftContent("");
    setOriginalAiContent(null);
    setDraftStatus("Polishing");
    setGroundingMeta(null);
    setVersionsOpen(false);
    setVersions([]);
    setCustomPoints("");
    setCustomJobDescription("");

    if (targetJobs.length > 0) {
      const first = targetJobs[0];
      setSelectedJobId(first.id);
      setCustomCompany(first.company);
      setCustomRole(first.role);
      setHiringManager(first.hiringManager || "Hiring Team");
      if (first.resumeVariantId) setSelectedResumeId(first.resumeVariantId);
    } else {
      setSelectedJobId(CUSTOM_JOB_ID);
      setCustomCompany("");
      setCustomRole("");
      setHiringManager("Hiring Team");
    }

    setStudioOpen(true);
    setActiveTab("letters");
    requestAnimationFrame(() => {
      studioRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (targetJobs.length === 0) {
        companyInputRef.current?.focus();
      }
    });
  }

  async function handleStreamGenerate() {
    setError(null);
    setNotice(null);

    if (isCustomTarget && (!customCompany.trim() || !customRole.trim())) {
      setError(
        "Enter both a Company and Role title (or select a tracked opportunity) before generating."
      );
      companyInputRef.current?.focus();
      return;
    }

    if (!canPersist || !initialData.openRouterConfigured) {
      // Deterministic offline fallback when env keys aren't configured yet
      const fallback = generateCoverLetter({
        job: activeTargetJob,
        template:
          activeTemplate ?? {
            id: "fallback",
            name: "Executive Partner Brief",
            kind: "template",
            description: "",
            structure: [],
            tags: [],
            wordTarget: "180–220 words",
            useCount: 0,
            updatedAt: "Now",
            body: "",
          },
        profile: activeProfilePreset,
        intensity,
        emphasisIds,
        customPoints,
        activeSamples: samples.filter((s) => s.active),
        candidateName: initialData.candidateName || "Your Name",
      });
      setDraftContent(fallback);
      setOriginalAiContent(fallback);
      setNotice(
        !canPersist
          ? "Generated preview draft. Sign in with Supabase configured for live AI streaming."
          : "Generated preview draft. Add OPENROUTER_API_KEY in .env.local for live streaming AI."
      );
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setStreaming(true);
    setDraftContent("");

    try {
      const validTemplateId =
        activeTemplate && UUID_RE.test(activeTemplate.id)
          ? activeTemplate.id
          : null;
      const validResumeId =
        selectedResumeId && UUID_RE.test(selectedResumeId)
          ? selectedResumeId
          : null;

      const res = await fetch("/api/cover-letters/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          opportunityId: activeTargetJob.opportunityId ?? null,
          discoveredJobId: activeTargetJob.discoveredJobId ?? null,
          resumeVariantId: validResumeId,
          templateId: validTemplateId,
          templateBody: activeTemplate?.body,
          company: activeTargetJob.company,
          role: activeTargetJob.role,
          hiringManager: hiringManager.trim() || activeTargetJob.hiringManager,
          jobDescription:
            activeTargetJob.description || customJobDescription.trim() || undefined,
          styleProfileId: activeProfilePreset.id,
          intensity,
          emphasisIds,
          customPoints,
          avoidPhrases,
        }),
      });

      if (!res.ok || !res.body) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errJson.error || `Failed to stream cover letter (${res.status})`
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";
      let finishedWithText = "";

      const processEvent = (evt: string) => {
        const lines = evt.split(/\r?\n/);
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          let msg: {
            type: "meta" | "delta" | "done" | "error";
            text?: string;
            fullText?: string;
            groundingMeta?: GroundingMeta;
            error?: string;
          };
          try {
            msg = JSON.parse(jsonStr) as typeof msg;
          } catch {
            continue;
          }
          if (msg.type === "meta" && msg.groundingMeta) {
            setGroundingMeta(msg.groundingMeta);
          } else if (msg.type === "delta" && msg.text) {
            accumulated += msg.text;
            setDraftContent(accumulated);
          } else if (msg.type === "done") {
            const finalText = (msg.fullText || accumulated).trim();
            finishedWithText = finalText;
            if (finalText) {
              setDraftContent(finalText);
              setOriginalAiContent(finalText);
            }
            if (msg.groundingMeta) setGroundingMeta(msg.groundingMeta);
          } else if (msg.type === "error") {
            throw new Error(msg.error || "Streaming error");
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? "";
        for (const evt of events) {
          processEvent(evt);
        }
      }

      // Flush any trailing frame remaining in buffer
      buffer += decoder.decode();
      if (buffer.trim()) {
        processEvent(buffer);
      }

      const finalOutput = (finishedWithText || accumulated).trim();
      if (!finalOutput) {
        throw new Error(
          "No cover letter prose was returned by the model. Please try generating again."
        );
      }
      setNotice(
        `Draft generated for ${activeTargetJob.company} — review, tweak if needed, and click Save draft.`
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(
          err instanceof Error ? err.message : "Failed to generate cover letter"
        );
      }
    } finally {
      setStreaming(false);
      abortControllerRef.current = null;
    }
  }

  async function handlePolishCliches() {
    if (!draftContent.trim()) return;
    setError(null);
    if (!canPersist) {
      setDraftContent(scrubClichesFromText(draftContent, avoidPhrases));
      setNotice("Scrubbed clichés locally.");
      return;
    }
    setPolishing(true);
    try {
      const res = await fetch("/api/cover-letters/polish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: draftContent,
          avoidPhrases,
          styleProfileId: activeProfilePreset.id,
        }),
      });
      const json = (await res.json()) as {
        content?: string;
        aiUsed?: boolean;
        error?: string;
      };
      if (!res.ok || !json.content) {
        throw new Error(json.error || "Failed to polish draft");
      }
      setDraftContent(json.content);
      setNotice(
        json.aiUsed
          ? "Polished with AI to remove clichés while keeping all facts intact."
          : "Scrubbed listed clichés."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Polish failed");
    } finally {
      setPolishing(false);
    }
  }

  async function handleSaveDraft(nextStatusOverride?: DraftStatus) {
    if (!draftContent.trim()) {
      setError("Generate or write cover letter prose before saving.");
      return;
    }
    setError(null);
    setNotice(null);

    const statusToSave = nextStatusOverride ?? draftStatus;
    const title = `${activeTargetJob.company} — ${activeTargetJob.role}`;

    if (!canPersist) {
      const localDraft: SavedDraft = {
        id: activeDraftId ?? nextPreviewLocalId("preview-cl"),
        title,
        jobId: activeTargetJob.id,
        company: activeTargetJob.company,
        role: activeTargetJob.role,
        hiringManager,
        templateId: activeTemplate?.id ?? "",
        templateName: activeTemplate?.name ?? "",
        styleProfileId: activeProfilePreset.id,
        intensity,
        content: draftContent,
        voiceMatchPct: liveTelemetry.voiceMatchPct,
        wordCount: countWords(draftContent),
        savedAt: "Just now",
        status: statusToSave,
      };
      setDrafts((prev) => [
        localDraft,
        ...prev.filter((d) => d.id !== localDraft.id),
      ]);
      setActiveDraftId(localDraft.id);
      setDraftStatus(statusToSave);
      setNotice("Draft saved locally (preview mode).");
      return;
    }

    setSavingDraft(true);
    try {
      const validTemplateId =
        activeTemplate && UUID_RE.test(activeTemplate.id)
          ? activeTemplate.id
          : null;
      const validResumeId =
        selectedResumeId && UUID_RE.test(selectedResumeId)
          ? selectedResumeId
          : null;

      const payload = {
        opportunityId: activeTargetJob.opportunityId ?? null,
        discoveredJobId: activeTargetJob.discoveredJobId ?? null,
        resumeVariantId: validResumeId,
        templateId: validTemplateId,
        templateName: activeTemplate?.name ?? "",
        title,
        company: activeTargetJob.company,
        role: activeTargetJob.role,
        hiringManager: hiringManager.trim() || "Hiring Team",
        styleProfileId: activeProfilePreset.id,
        intensity,
        emphasisIds,
        customPoints,
        originalAiContent,
        content: draftContent,
        voiceMatchPct: liveTelemetry.voiceMatchPct,
        status: statusToSave,
        groundingMeta: groundingMeta ?? {},
        sourceKind: originalAiContent ? "ai_generated" : "manual",
        learnFromEdit: true,
      };

      const url = activeDraftId
        ? `/api/cover-letters/${activeDraftId}`
        : "/api/cover-letters";
      const method = activeDraftId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        draft?: SavedDraft;
        learnedVoiceRule?: string | null;
        error?: string;
      };
      if (!res.ok || !json.draft) {
        throw new Error(json.error || "Failed to save cover letter");
      }

      setDrafts((prev) => [
        json.draft!,
        ...prev.filter((d) => d.id !== json.draft!.id),
      ]);
      setActiveDraftId(json.draft.id);
      setDraftStatus(json.draft.status);
      setNotice(
        json.learnedVoiceRule
          ? `Saved! Learned new voice rule from your edits: "${json.learnedVoiceRule}"`
          : `Saved cover letter (${json.draft.status}).`
      );
      if (versionsOpen) void loadVersions(json.draft.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save draft");
    } finally {
      setSavingDraft(false);
    }
  }

  async function loadVersions(letterId: string) {
    if (!canPersist) return;
    setLoadingVersions(true);
    try {
      const res = await fetch(`/api/cover-letters/${letterId}/versions`);
      const json = (await res.json().catch(() => ({}))) as {
        versions?: CoverLetterVersion[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to load version history");
      }
      if (json.versions) setVersions(json.versions);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load version history"
      );
    } finally {
      setLoadingVersions(false);
    }
  }

  async function handleRestoreVersion(letterId: string, versionId: string) {
    if (!canPersist) return;
    setRestoringVersionId(versionId);
    setError(null);
    try {
      const res = await fetch(`/api/cover-letters/${letterId}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        draft?: SavedDraft;
        error?: string;
      };
      if (!res.ok || !json.draft) {
        throw new Error(json.error || "Failed to restore version");
      }
      setDraftContent(json.draft.content);
      setDrafts((prev) =>
        prev.map((d) => (d.id === json.draft!.id ? json.draft! : d))
      );
      setNotice("Version restored.");
      void loadVersions(letterId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to restore version"
      );
    } finally {
      setRestoringVersionId(null);
    }
  }

  async function handleDeleteDraft(id: string) {
    setError(null);
    setNotice(null);
    if (!canPersist) {
      setDrafts((prev) => prev.filter((d) => d.id !== id));
      if (activeDraftId === id) {
        setActiveDraftId(null);
        setStudioOpen(false);
      }
      setNotice("Draft deleted.");
      return;
    }

    setDeletingDraftId(id);
    try {
      const res = await fetch(`/api/cover-letters/${id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Failed to delete cover letter");
      }
      setDrafts((prev) => prev.filter((d) => d.id !== id));
      if (activeDraftId === id) {
        setActiveDraftId(null);
        setStudioOpen(false);
      }
      setNotice("Cover letter deleted.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete cover letter"
      );
    } finally {
      setDeletingDraftId(null);
    }
  }

  // Template upload & CRUD
  async function handleUploadTemplateFile(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!canPersist) {
      if (/\.(md|markdown|txt)$/i.test(file.name)) {
        const text = await file.text();
        setTplBody(text);
        if (!tplName) setTplName(file.name.replace(/\.[^.]+$/, ""));
      } else {
        setError("Configure Supabase & sign in for server PDF/DOCX extraction.");
      }
      return;
    }

    setUploadingTemplate(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("target", "template");
      const res = await fetch("/api/cover-letters/parse-upload", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        title?: string;
        fullText?: string;
        description?: string;
        storagePath?: string | null;
        fileName?: string;
        error?: string;
      };
      if (!res.ok || !json.fullText) {
        throw new Error(json.error || "Failed to parse uploaded template");
      }
      setTplName(json.title || file.name);
      setTplDesc(json.description || "");
      setTplBody(json.fullText);
      setTplStoragePath(json.storagePath ?? null);
      setTplFileName(json.fileName ?? file.name);
      setNotice(`Extracted template from ${file.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingTemplate(false);
      e.target.value = "";
    }
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!tplName.trim() || tplBody.trim().length < 10) {
      setError("Provide a template name and at least 10 characters of body text.");
      return;
    }
    if (!canPersist) {
      const localTpl: CoverLetterTemplate = {
        id: `preview-tpl-${Date.now()}`,
        name: tplName.trim(),
        kind: tplKind,
        description: tplDesc.trim(),
        structure: ["Opening", "Proof", "Close"],
        tags: [],
        wordTarget: "180–230 words",
        useCount: 0,
        updatedAt: "Just now",
        body: tplBody.trim(),
      };
      setTemplates((prev) => [localTpl, ...prev]);
      setAddingTemplate(false);
      setTplName("");
      setTplDesc("");
      setTplBody("");
      return;
    }

    setSavingTemplate(true);
    setError(null);
    try {
      const res = await fetch("/api/cover-letters/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: tplName.trim(),
          kind: tplKind,
          description: tplDesc.trim(),
          body: tplBody.trim(),
          sourceStoragePath: tplStoragePath,
          sourceFileName: tplFileName,
        }),
      });
      const json = (await res.json()) as {
        template?: CoverLetterTemplate;
        error?: string;
      };
      if (!res.ok || !json.template) {
        throw new Error(json.error || "Failed to save template");
      }
      setTemplates((prev) => [json.template!, ...prev]);
      setAddingTemplate(false);
      setTplName("");
      setTplDesc("");
      setTplBody("");
      setTplStoragePath(null);
      setTplFileName(null);
      setNotice("Template saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save template");
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleDeleteTemplate(id: string) {
    setError(null);
    if (!canPersist) {
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      return;
    }
    setDeletingTemplateId(id);
    try {
      const res = await fetch(`/api/cover-letters/templates/${id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Failed to delete template");
      }
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      setNotice("Template deleted.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete template"
      );
    } finally {
      setDeletingTemplateId(null);
    }
  }

  // Writing Sample upload & Voice DNA CRUD
  async function handleUploadSampleFile(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!canPersist) {
      if (/\.(md|markdown|txt)$/i.test(file.name)) {
        const text = await file.text();
        setSampleText(text);
        if (!sampleTitle) setSampleTitle(file.name.replace(/\.[^.]+$/, ""));
      } else {
        setError("Configure Supabase & sign in for server PDF/DOCX extraction.");
      }
      return;
    }

    setUploadingSample(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("target", "sample");
      const res = await fetch("/api/cover-letters/parse-upload", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        title?: string;
        fullText?: string;
        storagePath?: string | null;
        fileName?: string;
        error?: string;
      };
      if (!res.ok || !json.fullText) {
        throw new Error(json.error || "Failed to parse writing sample");
      }
      setSampleTitle(json.title || file.name);
      setSampleText(json.fullText);
      setSampleStoragePath(json.storagePath ?? null);
      setSampleFileName(json.fileName ?? file.name);
      setNotice(`Extracted text from ${file.name}. Save to run Voice DNA extraction.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingSample(false);
      e.target.value = "";
    }
  }

  async function handleSaveSample(e: React.FormEvent) {
    e.preventDefault();
    if (!sampleTitle.trim() || sampleText.trim().length < 25) {
      setError("Provide a title and at least 25 characters of sample writing.");
      return;
    }
    if (!canPersist) {
      const localSample: WritingSample = {
        id: `preview-sample-${Date.now()}`,
        title: sampleTitle.trim(),
        sourceType: sampleType,
        active: true,
        addedAt: "Just now",
        excerpt: `${sampleText.slice(0, 140)}...`,
        fullText: sampleText.trim(),
        wordCount: countWords(sampleText),
        avgSentenceWords: 15,
        directnessScore: 86,
        detectedPatterns: ["Authentic voice sample"],
      };
      setSamples((prev) => [localSample, ...prev]);
      setAddingSample(false);
      setSampleTitle("");
      setSampleText("");
      return;
    }

    setSavingSample(true);
    setError(null);
    try {
      const res = await fetch("/api/cover-letters/samples", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: sampleTitle.trim(),
          sourceType: sampleType,
          fullText: sampleText.trim(),
          active: true,
          sourceStoragePath: sampleStoragePath,
          sourceFileName: sampleFileName,
        }),
      });
      const json = (await res.json()) as {
        sample?: WritingSample;
        aiUsed?: boolean;
        error?: string;
      };
      if (!res.ok || !json.sample) {
        throw new Error(json.error || "Failed to save writing sample");
      }
      setSamples((prev) => [json.sample!, ...prev]);
      setAddingSample(false);
      setSampleTitle("");
      setSampleText("");
      setSampleStoragePath(null);
      setSampleFileName(null);
      setNotice(
        json.aiUsed
          ? "Writing sample saved with AI Voice DNA extracted."
          : "Writing sample saved."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save sample");
    } finally {
      setSavingSample(false);
    }
  }

  async function handleToggleSample(sample: WritingSample) {
    const next = !sample.active;
    setError(null);
    setSamples((prev) =>
      prev.map((s) => (s.id === sample.id ? { ...s, active: next } : s))
    );
    if (!canPersist) return;
    try {
      const res = await fetch(`/api/cover-letters/samples/${sample.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: next }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to update writing sample");
      }
    } catch (err) {
      setSamples((prev) =>
        prev.map((s) => (s.id === sample.id ? { ...s, active: sample.active } : s))
      );
      setError(
        err instanceof Error ? err.message : "Failed to update writing sample"
      );
    }
  }

  async function handleDeleteSample(id: string) {
    setError(null);
    if (!canPersist) {
      setSamples((prev) => prev.filter((s) => s.id !== id));
      return;
    }
    setDeletingSampleId(id);
    try {
      const res = await fetch(`/api/cover-letters/samples/${id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Failed to delete writing sample");
      }
      setSamples((prev) => prev.filter((s) => s.id !== id));
      setNotice("Writing sample deleted.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete writing sample"
      );
    } finally {
      setDeletingSampleId(null);
    }
  }

  async function handleToggleVoiceRule(rule: LearnedVoiceRule) {
    const next = !rule.active;
    setError(null);
    setVoiceRules((prev) =>
      prev.map((r) => (r.id === rule.id ? { ...r, active: next } : r))
    );
    if (!canPersist) return;
    try {
      const res = await fetch("/api/cover-letters/voice", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toggleRuleId: rule.id, toggleRuleActive: next }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to update voice rule");
      }
    } catch (err) {
      setVoiceRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, active: rule.active } : r))
      );
      setError(
        err instanceof Error ? err.message : "Failed to update voice rule"
      );
    }
  }

  async function handleDeleteVoiceRule(ruleId: string) {
    setError(null);
    if (!canPersist) {
      setVoiceRules((prev) => prev.filter((r) => r.id !== ruleId));
      return;
    }
    setDeletingRuleId(ruleId);
    try {
      const res = await fetch("/api/cover-letters/voice", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteRuleId: ruleId }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to delete voice rule");
      }
      setVoiceRules((prev) => prev.filter((r) => r.id !== ruleId));
      setNotice("Voice rule removed.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete voice rule"
      );
    } finally {
      setDeletingRuleId(null);
    }
  }

  async function handleUpdateAvoidPhrases(nextList: string[]) {
    const previous = avoidPhrases;
    setError(null);
    setAvoidPhrases(nextList);
    if (!canPersist) return;
    setSavingAvoidPhrases(true);
    try {
      const res = await fetch("/api/cover-letters/voice", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avoidPhrases: nextList }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to update avoided phrases");
      }
    } catch (err) {
      setAvoidPhrases(previous);
      setError(
        err instanceof Error ? err.message : "Failed to update avoided phrases"
      );
    } finally {
      setSavingAvoidPhrases(false);
    }
  }

  async function handleCopyText(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
    } catch {
      setError("Could not copy to clipboard.");
    }
  }

  const activeSamplesCount = samples.filter((s) => s.active).length;
  const activeVoiceRulesCount = voiceRules.filter((r) => r.active).length;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Cover Letters &amp; Browser Prompts
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Stream Voice-DNA cover letters grounded in Exa hooks, or generate fact-locked AI browser prompts for any hiring portal.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setActiveTab("browser-prompts")}
          >
            <SparklesIcon className="mr-1.5 size-3.5" />
            Paste-a-Job Prompt
          </Button>
          <Button type="button" size="sm" onClick={startNewDraft}>
            <PlusIcon className="mr-1.5 size-3.5" />
            New Cover Letter
          </Button>
        </div>
      </div>

      {!configured && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          Preview mode — configure Supabase &amp; OpenRouter in <code className="font-mono">.env.local</code> for streaming generation, PDF/DOCX extraction, and persistent Browser Prompts.
        </div>
      )}

      {configured && !authenticated && (
        <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground flex items-center justify-between gap-3">
          <span>Sign in to save cover letters, writing samples, and browser prompts.</span>
          <Link
            href="/auth"
            className="font-medium text-foreground underline underline-offset-2"
          >
            Sign in →
          </Link>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* 4 Tabs */}
      <div
        role="tablist"
        className="flex flex-wrap items-center gap-6 border-b border-border"
      >
        <TabButton
          active={activeTab === "letters"}
          count={drafts.length}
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
          count={activeSamplesCount + activeVoiceRulesCount}
          onClick={() => setActiveTab("voice")}
        >
          Voice DNA
        </TabButton>
        <TabButton
          active={activeTab === "browser-prompts"}
          count={promptCount}
          onClick={() => setActiveTab("browser-prompts")}
        >
          Browser Prompts (Paste-a-Job)
        </TabButton>
      </div>

      {/* TAB 1: LETTERS (Saved Drafts List or Streaming Studio) */}
      {activeTab === "letters" &&
        (studioOpen ? (
          <div ref={studioRef} className="space-y-4 scroll-mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setStudioOpen(false)}
                >
                  <ArrowLeftIcon className="mr-1.5 size-3.5" />
                  All letters
                </Button>
                <Badge variant="secondary" className="text-[11px]">
                  {activeDraftId ? "Editing Draft" : "New Cover Letter"}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeDraftId && canPersist && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const next = !versionsOpen;
                        setVersionsOpen(next);
                        if (next) void loadVersions(activeDraftId);
                      }}
                    >
                      <HistoryIcon className="mr-1.5 size-3.5" />
                      Versions
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button type="button" size="sm" variant="outline" />
                        }
                      >
                        <DownloadIcon className="mr-1.5 size-3.5" />
                        Export
                        <ChevronDownIcon className="ml-1 size-3" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          render={
                            <a
                              href={`/api/cover-letters/${activeDraftId}/export?format=docx`}
                            />
                          }
                        >
                          Word (.docx)
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          render={
                            <a
                              href={`/api/cover-letters/${activeDraftId}/export?format=md`}
                            />
                          }
                        >
                          Markdown (.md)
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          render={
                            <a
                              href={`/api/cover-letters/${activeDraftId}/export?format=pdf&print=1`}
                              target="_blank"
                              rel="noreferrer"
                            />
                          }
                        >
                          <PrinterIcon className="mr-1.5 size-3.5" />
                          Printable PDF
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}

                <Select
                  value={draftStatus}
                  onValueChange={(v) => {
                    if (v) {
                      setDraftStatus(v as DraftStatus);
                      if (activeDraftId) {
                        void handleSaveDraft(v as DraftStatus);
                      }
                    }
                  }}
                >
                  <SelectTrigger className="h-8 w-28 text-xs">
                    <SelectValue>{draftStatus}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Polishing">Polishing</SelectItem>
                    <SelectItem value="Ready">Ready</SelectItem>
                    <SelectItem value="Sent">Sent</SelectItem>
                  </SelectContent>
                </Select>

                <Button
                  type="button"
                  size="sm"
                  disabled={savingDraft || streaming}
                  onClick={() => handleSaveDraft()}
                >
                  {savingDraft && (
                    <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                  )}
                  Save draft
                </Button>
              </div>
            </div>

            {versionsOpen && activeDraftId && (
              <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Version History
                  </span>
                  {loadingVersions && (
                    <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
                  )}
                </div>
                {!loadingVersions && versions.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No saved versions yet. Save this draft to record a version snapshot.
                  </p>
                ) : (
                  <div className="divide-y divide-border rounded-lg border border-border bg-card">
                    {versions.map((ver) => (
                      <div
                        key={ver.id}
                        className="flex items-center justify-between px-3 py-2 text-xs"
                      >
                        <span>
                          <strong className="font-mono">v{ver.versionNumber}</strong>{" "}
                          · {ver.sourceKind} · {ver.wordCount}w · {ver.createdAt}
                        </span>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={restoringVersionId === ver.id}
                          onClick={() =>
                            handleRestoreVersion(activeDraftId, ver.id)
                          }
                        >
                          {restoringVersionId === ver.id && (
                            <Loader2Icon className="mr-1 size-3 animate-spin" />
                          )}
                          Restore
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Studio Controls */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Target Opportunity / Job
                  </span>
                  <Select
                    value={isCustomTarget ? CUSTOM_JOB_ID : selectedJobId}
                    onValueChange={(v) => {
                      if (!v) return;
                      setSelectedJobId(v);
                      setError(null);
                      const found = targetJobs.find((j) => j.id === v);
                      if (found) {
                        setCustomCompany(found.company);
                        setCustomRole(found.role);
                        setHiringManager(found.hiringManager);
                        if (found.resumeVariantId) {
                          setSelectedResumeId(found.resumeVariantId);
                        }
                      } else if (v === CUSTOM_JOB_ID) {
                        requestAnimationFrame(() => companyInputRef.current?.focus());
                      }
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {isCustomTarget
                          ? "Custom Role…"
                          : `${activeTargetJob.company} — ${activeTargetJob.role}`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {targetJobs.map((j) => (
                        <SelectItem key={j.id} value={j.id}>
                          {j.company} — {j.role}
                        </SelectItem>
                      ))}
                      <SelectItem value={CUSTOM_JOB_ID}>
                        Custom role / company…
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {isCustomTarget && (
                  <div className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-2.5">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Company
                      </span>
                      <Input
                        ref={companyInputRef}
                        placeholder="e.g. Stripe, Linear, or Acme Corp"
                        value={customCompany}
                        onChange={(e) => {
                          setCustomCompany(e.target.value);
                          setError(null);
                        }}
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Role title
                      </span>
                      <Input
                        placeholder="e.g. Executive Assistant to CEO"
                        value={customRole}
                        onChange={(e) => {
                          setCustomRole(e.target.value);
                          setError(null);
                        }}
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Job Description (optional — paste for tighter tailoring)
                      </span>
                      <Textarea
                        rows={3}
                        placeholder="Paste key responsibilities or the full job description…"
                        value={customJobDescription}
                        onChange={(e) => setCustomJobDescription(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Hiring Manager / Executive
                  </span>
                  <Input
                    value={hiringManager}
                    onChange={(e) => setHiringManager(e.target.value)}
                    placeholder="Hiring Team"
                  />
                </label>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Grounding Resume Variant
                  </span>
                  {initialData.resumeOptions.length === 0 ? (
                    <div className="flex items-center justify-between rounded-lg border border-dashed border-border bg-muted/20 px-2.5 py-2 text-[11px] text-muted-foreground">
                      <span>No resume uploaded yet</span>
                      <Link
                        href="/resumes"
                        className="font-medium text-foreground underline underline-offset-2"
                      >
                        Upload →
                      </Link>
                    </div>
                  ) : (
                    <Select
                      value={selectedResumeId}
                      onValueChange={(v) => v && setSelectedResumeId(v)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Default Resume">
                          {initialData.resumeOptions.find(
                            (r) => r.id === selectedResumeId
                          )?.name ?? "Default Resume"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {initialData.resumeOptions.map((r) => (
                          <SelectItem key={r.id} value={r.id}>
                            {r.name} ({r.version})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Template Structure
                  </span>
                  {templates.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border bg-muted/20 px-2.5 py-2 text-[11px] text-muted-foreground">
                      Using default Executive Partner structure.
                    </p>
                  ) : (
                    <Select
                      value={activeTemplate?.id ?? selectedTemplateId}
                      onValueChange={(v) => v && setSelectedTemplateId(v)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue>
                          {activeTemplate?.name ?? "Select template"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {templates.map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Voice Style Preset
                  </span>
                  <div className="grid grid-cols-1 gap-1.5">
                    {STYLE_PROFILES.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setSelectedProfileId(preset.id)}
                        className={cn(
                          "cursor-pointer rounded-lg border px-2.5 py-2 text-left transition-colors",
                          activeProfilePreset.id === preset.id
                            ? "border-primary bg-primary/5"
                            : "border-border hover:bg-muted/40"
                        )}
                      >
                        <p className="text-xs font-medium text-foreground">
                          {preset.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {preset.tagline}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Voice Mirroring Intensity
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/30 p-0.5 text-xs">
                    {(["subtle", "balanced", "strict"] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setIntensity(lvl)}
                        className={cn(
                          "cursor-pointer rounded-md py-1 capitalize font-medium",
                          intensity === lvl
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground"
                        )}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Emphasis
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {EMPHASIS_OPTIONS.map((opt) => {
                      const active = emphasisIds.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setEmphasisIds((prev) =>
                              active
                                ? prev.filter((id) => id !== opt.id)
                                : [...prev, opt.id]
                            )
                          }
                          className={cn(
                            "cursor-pointer rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                            active
                              ? "border-primary bg-primary/10 text-foreground font-medium"
                              : "border-border text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Specific Talking Points (optional)
                  </span>
                  <Textarea
                    rows={2}
                    value={customPoints}
                    onChange={(e) => setCustomPoints(e.target.value)}
                    placeholder="e.g. Mention SMU alumni overlap or quarterly board offsite experience…"
                  />
                </label>
              </div>

              {/* Right 2 Columns: Streaming Canvas & Live Voice Telemetry */}
              <div className="lg:col-span-2 space-y-3">
                {/* Grounding Pill Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary" className="text-[10px]">
                      {activeSamplesCount} active samples
                    </Badge>
                    <Badge variant="secondary" className="text-[10px]">
                      {activeVoiceRulesCount} learned voice rules
                    </Badge>
                    {(activeTargetJob.outreachHooks?.length ?? 0) > 0 && (
                      <Badge
                        variant="outline"
                        className="text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                      >
                        Exa hooks ready ({activeTargetJob.outreachHooks?.length})
                      </Badge>
                    )}
                    {activeTargetJob.connectionSummary && (
                      <Badge variant="outline" className="text-[10px]">
                        {activeTargetJob.connectionSummary}
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {streaming ? (
                      <>
                        <span className="inline-flex items-center gap-1 text-[11px] text-primary font-medium">
                          <Loader2Icon className="size-3 animate-spin" />
                          Streaming…
                        </span>
                        <Button
                          type="button"
                          size="xs"
                          variant="destructive"
                          onClick={() => abortControllerRef.current?.abort()}
                        >
                          <SquareIcon className="mr-1 size-3" />
                          Stop
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        onClick={handleStreamGenerate}
                      >
                        <SparklesIcon className="mr-1 size-3" />
                        {draftContent ? "Regenerate (Stream)" : "Generate (Stream)"}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Live Telemetry Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-4 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <span>
                      Voice Match:{" "}
                      <strong className="font-mono text-foreground">
                        {liveTelemetry.voiceMatchPct}%
                      </strong>
                    </span>
                    <span>
                      Words:{" "}
                      <strong className="font-mono text-foreground">
                        {liveTelemetry.wordCount}
                      </strong>{" "}
                      <span className="text-muted-foreground">
                        ({liveTelemetry.readTimeLabel})
                      </span>
                    </span>
                    <span>
                      Clichés:{" "}
                      <strong
                        className={cn(
                          "font-mono",
                          liveTelemetry.detectedCliches.length > 0
                            ? "text-amber-600"
                            : "text-emerald-600"
                        )}
                      >
                        {liveTelemetry.detectedCliches.length}
                      </strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={polishing || !draftContent.trim()}
                      onClick={handlePolishCliches}
                    >
                      {polishing ? (
                        <Loader2Icon className="mr-1 size-3 animate-spin" />
                      ) : (
                        <Wand2Icon className="mr-1 size-3" />
                      )}
                      Polish / Scrub Clichés
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={!draftContent.trim()}
                      onClick={() => handleCopyText("studio", draftContent)}
                    >
                      {copiedId === "studio" ? (
                        <CheckIcon className="mr-1 size-3" />
                      ) : (
                        <CopyIcon className="mr-1 size-3" />
                      )}
                      {copiedId === "studio" ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>

                {liveTelemetry.detectedCliches.length > 0 && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                    Detected clichés:{" "}
                    <strong>{liveTelemetry.detectedCliches.join(", ")}</strong> — click{" "}
                    <em>Polish / Scrub Clichés</em> to rewrite cleanly.
                  </div>
                )}

                <Textarea
                  rows={18}
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="Click 'Generate (Stream)' to draft a bespoke cover letter grounded in your resume, Exa company hooks, and Voice DNA — or write directly here…"
                  className="font-sans text-[13.5px] leading-relaxed bg-card min-h-[380px]"
                />
              </div>
            </div>
          </div>
        ) : drafts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center space-y-3">
            <h2 className="text-sm font-semibold text-foreground">
              Draft your first Voice-DNA cover letter
            </h2>
            <p className="mx-auto max-w-md text-xs text-muted-foreground">
              Stream a tailored letter grounded in your real resume, Exa company hooks, writing samples, and edit-learned voice rules.
            </p>
            <Button type="button" size="sm" onClick={startNewDraft}>
              <PlusIcon className="mr-1.5 size-3.5" />
              Open Cover Letter Studio
            </Button>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cover Letter</TableHead>
                  <TableHead className="w-28">Status</TableHead>
                  <TableHead className="w-24 text-right">Voice</TableHead>
                  <TableHead className="w-24 text-right">Words</TableHead>
                  <TableHead className="w-32">Updated</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {drafts.map((draft) => (
                  <TableRow key={draft.id}>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => openDraftInStudio(draft)}
                        className="cursor-pointer text-left group"
                      >
                        <p className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
                          {draft.title}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate max-w-md">
                          {draft.content.slice(0, 95)}…
                        </p>
                      </button>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px]">
                        {draft.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {draft.voiceMatchPct}%
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground">
                      {draft.wordCount}w
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {draft.savedAt}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => handleCopyText(draft.id, draft.content)}
                        >
                          {copiedId === draft.id ? "Copied" : "Copy"}
                        </Button>
                        {canPersist && (
                          <a
                            href={`/api/cover-letters/${draft.id}/export?format=docx`}
                            className="inline-flex h-7 items-center rounded-md border border-border px-2 text-xs hover:bg-muted"
                          >
                            DOCX
                          </a>
                        )}
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          disabled={deletingDraftId === draft.id}
                          onClick={() => handleDeleteDraft(draft.id)}
                          aria-label="Delete draft"
                        >
                          {deletingDraftId === draft.id ? (
                            <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
                          ) : (
                            <Trash2Icon className="size-3.5 text-muted-foreground" />
                          )}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ))}

      {/* TAB 2: TEMPLATES */}
      {activeTab === "templates" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              Reusable cover letter structures and past winning examples. Upload .pdf, .docx, .md, or .txt directly.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAddingTemplate((v) => !v)}
            >
              <PlusIcon className="mr-1.5 size-3.5" />
              Add / Upload Template
            </Button>
          </div>

          {addingTemplate && (
            <form
              onSubmit={handleSaveTemplate}
              className="rounded-xl border border-border bg-card p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2.5">
                <input
                  ref={tplFileRef}
                  type="file"
                  accept=".pdf,.docx,.md,.markdown,.txt"
                  onChange={handleUploadTemplateFile}
                  className="hidden"
                />
                <span className="text-xs text-muted-foreground">
                  {uploadingTemplate
                    ? "Extracting text via unpdf/mammoth…"
                    : tplFileName
                      ? `Loaded ${tplFileName}`
                      : "Import .pdf, .docx, .md, or .txt template"}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={uploadingTemplate}
                  onClick={() => tplFileRef.current?.click()}
                >
                  <UploadIcon className="mr-1 size-3" />
                  Upload file
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  className="sm:col-span-2"
                  placeholder="Template name"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  required
                />
                <Select
                  value={tplKind}
                  onValueChange={(v) => v && setTplKind(v as TemplateKind)}
                >
                  <SelectTrigger>
                    <SelectValue>{tplKind}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="template">Reusable Template</SelectItem>
                    <SelectItem value="example">Winning Example</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Input
                placeholder="Short description"
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
              />
              <Textarea
                rows={6}
                placeholder="Template body (supports {{hiring_manager}}, {{company}}, {{role}}, {{company_hook}}, {{proof_paragraph}})…"
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                required
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setAddingTemplate(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={savingTemplate}>
                  {savingTemplate && (
                    <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                  )}
                  Save template
                </Button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-xl border border-border bg-card p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-foreground">
                        {tpl.name}
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        {tpl.description}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-[10px] shrink-0">
                      {tpl.isSystemSeed ? "System" : tpl.kind}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground line-clamp-3 whitespace-pre-wrap rounded-md bg-muted/30 p-2">
                    {tpl.body}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-muted-foreground">
                    {tpl.wordTarget}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        setSelectedTemplateId(tpl.id);
                        setStudioOpen(true);
                        setActiveTab("letters");
                        requestAnimationFrame(() => {
                          studioRef.current?.scrollIntoView({
                            behavior: "smooth",
                            block: "start",
                          });
                        });
                      }}
                    >
                      Use in Studio
                    </Button>
                    {!tpl.isSystemSeed && (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={deletingTemplateId === tpl.id}
                        aria-label="Delete template"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                      >
                        {deletingTemplateId === tpl.id ? (
                          <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
                        ) : (
                          <Trash2Icon className="size-3.5 text-muted-foreground" />
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: VOICE DNA, WRITING SAMPLES, LEARNED RULES & AVOID PHRASES */}
      {activeTab === "voice" && (
        <div className="space-y-6">
          {/* Writing Samples */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Writing Samples &amp; Voice DNA ({samples.length})
                </h2>
                <p className="text-xs text-muted-foreground">
                  Upload past emails, letters, or memos (.pdf/.docx/.md/.txt) to extract your authentic cadence via OpenRouter.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAddingSample((v) => !v)}
              >
                <PlusIcon className="mr-1.5 size-3.5" />
                Add / Upload Sample
              </Button>
            </div>

            {addingSample && (
              <form
                onSubmit={handleSaveSample}
                className="rounded-xl border border-border bg-card p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2.5">
                  <input
                    ref={sampleFileRef}
                    type="file"
                    accept=".pdf,.docx,.md,.markdown,.txt"
                    onChange={handleUploadSampleFile}
                    className="hidden"
                  />
                  <span className="text-xs text-muted-foreground">
                    {uploadingSample
                      ? "Extracting text via unpdf/mammoth…"
                      : sampleFileName
                        ? `Loaded ${sampleFileName}`
                        : "Upload .pdf, .docx, .md, or .txt writing sample"}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={uploadingSample}
                    onClick={() => sampleFileRef.current?.click()}
                  >
                    <UploadIcon className="mr-1 size-3" />
                    Upload file
                  </Button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Input
                    className="sm:col-span-2"
                    placeholder="Sample title (e.g. Executive Follow-Up Note)"
                    value={sampleTitle}
                    onChange={(e) => setSampleTitle(e.target.value)}
                    required
                  />
                  <Select
                    value={sampleType}
                    onValueChange={(v) =>
                      v && setSampleType(v as SampleSourceType)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue>{sampleType}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Cover Letter">Cover Letter</SelectItem>
                      <SelectItem value="Email">Email</SelectItem>
                      <SelectItem value="Executive Bio">Executive Bio</SelectItem>
                      <SelectItem value="Memo / Note">Memo / Note</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <Textarea
                  rows={5}
                  placeholder="Paste your real writing sample here…"
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                  required
                />

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setAddingSample(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={savingSample}>
                    {savingSample && (
                      <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                    )}
                    Save &amp; Extract Voice DNA
                  </Button>
                </div>
              </form>
            )}

            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-16">Active</TableHead>
                    <TableHead>Sample &amp; Voice DNA</TableHead>
                    <TableHead className="w-28">Type</TableHead>
                    <TableHead className="w-28 text-right">Directness</TableHead>
                    <TableHead className="w-14" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {samples.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-8 text-center text-xs text-muted-foreground"
                      >
                        Add 1–3 writing samples so cover letters sound authentically like you.
                      </TableCell>
                    </TableRow>
                  ) : (
                    samples.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>
                          <Switch
                            checked={s.active}
                            onCheckedChange={() => handleToggleSample(s)}
                          />
                        </TableCell>
                        <TableCell>
                          <p className="text-xs font-semibold text-foreground">
                            {s.title}
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                            {s.voiceDna?.toneSummary || s.excerpt}
                          </p>
                          {s.detectedPatterns.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {s.detectedPatterns.slice(0, 3).map((p) => (
                                <Badge
                                  key={p}
                                  variant="secondary"
                                  className="text-[10px]"
                                >
                                  {p}
                                </Badge>
                              ))}
                              {s.detectedPatterns.length > 3 && (
                                <span className="text-[10px] text-muted-foreground self-center pl-0.5">
                                  +{s.detectedPatterns.length - 3}
                                </span>
                              )}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px]">
                            {s.sourceType}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {s.directnessScore}/100
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            disabled={deletingSampleId === s.id}
                            aria-label="Delete writing sample"
                            onClick={() => handleDeleteSample(s.id)}
                          >
                            {deletingSampleId === s.id ? (
                              <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
                            ) : (
                              <Trash2Icon className="size-3.5 text-muted-foreground" />
                            )}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Learned Outbound Voice Rules (agent_memory_rules) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Learned Outbound Voice Rules ({voiceRules.length})
                </h3>
                <p className="text-xs text-muted-foreground">
                  Automatically learned whenever you edit AI cover letters or outbound emails (synced with Config).
                </p>
              </div>
              <Link
                href="/config?section=voice"
                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
              >
                Manage in Config →
              </Link>
            </div>

            {voiceRules.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-5 text-xs text-muted-foreground">
                No learned voice rules yet. Edit any AI-generated cover letter and save it to teach BagChase your stylistic preferences automatically.
              </div>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border bg-card">
                {voiceRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <Switch
                        checked={rule.active}
                        onCheckedChange={() => handleToggleVoiceRule(rule)}
                      />
                      <div>
                        <p className="font-medium text-foreground">
                          {rule.summary}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {rule.sourceLabel} · {rule.evidenceCount}x observed
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={deletingRuleId === rule.id}
                      aria-label="Delete voice rule"
                      onClick={() => handleDeleteVoiceRule(rule.id)}
                    >
                      {deletingRuleId === rule.id ? (
                        <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
                      ) : (
                        <Trash2Icon className="size-3.5 text-muted-foreground" />
                      )}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Avoided Clichés (search_configs.avoid_phrases) */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Avoided Clichés &amp; Banned Phrases
              </h3>
              <p className="text-xs text-muted-foreground">
                Enforced during streaming generation and highlighted live in the Cover Letter Studio.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {avoidPhrases.map((phrase) => (
                <span
                  key={phrase}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs"
                >
                  {phrase}
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateAvoidPhrases(
                        avoidPhrases.filter((p) => p !== phrase)
                      )
                    }
                    className="cursor-pointer text-muted-foreground hover:text-foreground"
                  >
                    <XIcon className="size-3" />
                  </button>
                </span>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newAvoidPhrase.trim();
                if (!clean || avoidPhrases.includes(clean)) return;
                void handleUpdateAvoidPhrases([...avoidPhrases, clean]);
                setNewAvoidPhrase("");
              }}
              className="flex items-center gap-2 max-w-md"
            >
              <Input
                placeholder="Add phrase to ban (e.g. 'synergy')"
                value={newAvoidPhrase}
                onChange={(e) => setNewAvoidPhrase(e.target.value)}
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={savingAvoidPhrases}
              >
                {savingAvoidPhrases && (
                  <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                )}
                Add
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 4: AI BROWSER PROMPTS (PASTE-A-JOB) */}
      {activeTab === "browser-prompts" && (
        <BrowserPromptGenerator
          configured={configured}
          authenticated={authenticated}
          candidateName={initialData.candidateName}
          candidateEmail={initialData.candidateEmail}
          applicationProfile={initialData.applicationProfile}
          resumeOptions={initialData.resumeOptions}
          targetOptions={initialData.promptTargets}
          initialPrompts={initialData.applicationPrompts}
          initialOpportunityId={searchParams.get("opportunity")}
          initialDiscoveredJobId={searchParams.get("job")}
          initialSourceUrl={searchParams.get("url") ?? ""}
          showHistory
          onPromptCreated={() => setPromptCount((c) => c + 1)}
          onPromptDeleted={() => setPromptCount((c) => Math.max(0, c - 1))}
        />
      )}
    </div>
  );
}
