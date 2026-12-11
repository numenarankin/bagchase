"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams, type ReadonlyURLSearchParams } from "next/navigation";
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  DownloadIcon,
  HistoryIcon,
  Loader2Icon,
  PlusIcon,
  PrinterIcon,
  RefreshCwIcon,
  SparklesIcon,
  StarIcon,
  Trash2Icon,
  Wand2Icon,
} from "lucide-react";
import { BrowserPromptDrawer } from "@/components/applications/browser-prompt-drawer";
import {
  DEFAULT_APPLICATION_PROFILE,
  type BrowserPromptResumeOption,
  type BrowserPromptTargetOption,
} from "@/lib/applications/types";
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
import {
  CONTEXT_CATEGORY_META,
  SUGGESTED_ARCHETYPES,
} from "@/lib/resumes/data";
import {
  createTailoredVariant,
  rankVariantsForRole,
  resumeToMarkdown,
} from "@/lib/resumes/scoring";
import type {
  CandidateContextItem,
  ContextCategory,
  MatchEvaluation,
  ResumeRevision,
  ResumeTweak,
  ResumeVariant,
  ResumesWorkspaceData,
} from "@/lib/resumes/types";
import { cn } from "@/lib/utils";
import { NewResumeDialog } from "./new-resume-dialog";

type ResumesTab = "variants" | "tailor" | "context";
type ContextFilter = "all" | ContextCategory;

const CONTEXT_CATEGORIES: ContextCategory[] = [
  "highlights",
  "skills",
  "preferences",
  "dealbreakers",
  "goals",
  "notes",
];

function resolveInitialTab(searchParams: ReadonlyURLSearchParams): ResumesTab {
  const tab = searchParams.get("tab");
  if (tab === "variants" || tab === "tailor" || tab === "context") {
    return tab;
  }
  if (
    searchParams.get("role") ||
    searchParams.get("job") ||
    searchParams.get("opportunity")
  ) {
    return "tailor";
  }
  return "variants";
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

interface ResumesWorkspaceProps {
  initialData: ResumesWorkspaceData;
}

export function ResumesWorkspace({ initialData }: ResumesWorkspaceProps) {
  const searchParams = useSearchParams();
  const { configured, authenticated, profile } = initialData;
  const canPersist = configured && authenticated;

  const [variants, setVariants] = React.useState<ResumeVariant[]>(
    initialData.variants
  );
  const [contextItems, setContextItems] = React.useState<
    CandidateContextItem[]
  >(initialData.contextItems);
  const targetRoles = initialData.targetRoles;

  const searchParamsKey = searchParams.toString();
  const urlTab = resolveInitialTab(searchParams);
  const urlVariantParam = searchParams.get("variant");
  const urlVariantId =
    urlVariantParam && variants.some((v) => v.id === urlVariantParam)
      ? urlVariantParam
      : null;
  const urlRoleParam =
    searchParams.get("role") ||
    searchParams.get("job") ||
    searchParams.get("opportunity");
  const urlRoleId = React.useMemo(() => {
    if (urlRoleParam) {
      const match = targetRoles.find(
        (r) =>
          r.id === urlRoleParam ||
          r.opportunityId === urlRoleParam ||
          r.discoveredJobId === urlRoleParam
      );
      if (match) return match.id;
    }
    return targetRoles[0]?.id ?? "";
  }, [urlRoleParam, targetRoles]);

  const [tabState, setTabState] = React.useState<{
    paramKey: string;
    value: ResumesTab;
  }>(() => ({ paramKey: searchParamsKey, value: urlTab }));
  const activeTab: ResumesTab =
    tabState.paramKey === searchParamsKey ? tabState.value : urlTab;
  const setActiveTab = React.useCallback(
    (next: ResumesTab) => {
      setTabState({ paramKey: searchParamsKey, value: next });
    },
    [searchParamsKey]
  );

  const [savedTweaksByKey, setSavedTweaksByKey] = React.useState<
    Record<string, ResumeTweak[]>
  >(initialData.savedTweaksByKey);
  const [cachedScoresByKey, setCachedScoresByKey] = React.useState<
    Record<string, MatchEvaluation>
  >(initialData.cachedScoresByKey);

  // Dialog & Drawer state
  const [newDialogOpen, setNewDialogOpen] = React.useState(false);
  const [browserDrawerOpen, setBrowserDrawerOpen] = React.useState(false);
  const [browserDrawerVariantId, setBrowserDrawerVariantId] = React.useState<
    string | null
  >(null);

  // Inspecting / editing variant
  const [inspectingState, setInspectingState] = React.useState<{
    paramKey: string;
    value: string | null;
  }>(() => ({ paramKey: searchParamsKey, value: urlVariantId }));
  const inspectingId =
    inspectingState.paramKey === searchParamsKey
      ? inspectingState.value
      : urlVariantId;
  const setInspectingId = React.useCallback(
    (next: string | null) => {
      setInspectingState({ paramKey: searchParamsKey, value: next });
    },
    [searchParamsKey]
  );

  const inspectingVariant = React.useMemo(
    () => variants.find((v) => v.id === inspectingId) ?? null,
    [variants, inspectingId]
  );

  const [editDraftState, setEditDraftState] = React.useState<{
    source: ResumeVariant | null;
    draft: ResumeVariant | null;
  }>({ source: null, draft: null });
  const editDraft: ResumeVariant | null = !inspectingVariant
    ? null
    : editDraftState.source === inspectingVariant
      ? editDraftState.draft
      : inspectingVariant;
  const setEditDraft = React.useCallback(
    (next: ResumeVariant | null) => {
      setEditDraftState({ source: inspectingVariant, draft: next });
    },
    [inspectingVariant]
  );

  const [savingEdit, setSavingEdit] = React.useState(false);
  const [skillsDraftState, setSkillsDraftState] = React.useState<{
    source: ResumeVariant | null;
    text: string;
  }>({ source: null, text: "" });
  const skillsDraftText = !inspectingVariant
    ? ""
    : skillsDraftState.source === inspectingVariant
      ? skillsDraftState.text
      : inspectingVariant.skills.join(", ");
  const setSkillsDraftText = React.useCallback(
    (text: string) => {
      setSkillsDraftState({ source: inspectingVariant, text });
    },
    [inspectingVariant]
  );

  const [settingDefaultId, setSettingDefaultId] = React.useState<string | null>(
    null
  );
  const [deletingVariantId, setDeletingVariantId] = React.useState<
    string | null
  >(null);
  const [restoringRevisionId, setRestoringRevisionId] = React.useState<
    string | null
  >(null);
  const [deletingContextId, setDeletingContextId] = React.useState<
    string | null
  >(null);
  const [revisionsState, setRevisionsState] = React.useState<{
    variantId: string | null;
    open: boolean;
    items: ResumeRevision[];
  }>({ variantId: null, open: false, items: [] });
  const revisionsOpen =
    revisionsState.variantId === inspectingId ? revisionsState.open : false;
  const revisions =
    revisionsState.variantId === inspectingId ? revisionsState.items : [];
  const setRevisionsOpen = React.useCallback(
    (open: boolean) => {
      setRevisionsState((prev) => ({
        variantId: inspectingId,
        open,
        items: prev.variantId === inspectingId ? prev.items : [],
      }));
    },
    [inspectingId]
  );
  const setRevisions = React.useCallback(
    (items: ResumeRevision[]) => {
      setRevisionsState((prev) => ({
        variantId: inspectingId,
        open: prev.variantId === inspectingId ? prev.open : false,
        items,
      }));
    },
    [inspectingId]
  );
  const [loadingRevisions, setLoadingRevisions] = React.useState(false);

  // Tailor tab state
  const [tailorMode, setTailorMode] = React.useState<"pipeline" | "custom">(
    targetRoles.length > 0 ? "pipeline" : "custom"
  );
  const [customTailorCompany, setCustomTailorCompany] = React.useState("");
  const [customTailorTitle, setCustomTailorTitle] = React.useState("");
  const [customTailorJd, setCustomTailorJd] = React.useState("");
  const [selectedRoleState, setSelectedRoleState] = React.useState<{
    paramKey: string;
    value: string;
  }>(() => ({ paramKey: searchParamsKey, value: urlRoleId }));
  const selectedRoleId =
    selectedRoleState.paramKey === searchParamsKey
      ? selectedRoleState.value
      : urlRoleId;
  const setSelectedRoleId = React.useCallback(
    (next: string) => {
      setSelectedRoleState({ paramKey: searchParamsKey, value: next });
    },
    [searchParamsKey]
  );

  const [selectedBaseVariantId, setSelectedBaseVariantId] =
    React.useState<string>(
      variants.find((v) => v.isDefault)?.id ?? variants[0]?.id ?? ""
    );
  const [expandedTweakId, setExpandedTweakId] = React.useState<string | null>(
    null
  );
  const [generatingTweaks, setGeneratingTweaks] = React.useState(false);
  const [scoringAi, setScoringAi] = React.useState(false);
  const [applyingTweaks, setApplyingTweaks] = React.useState(false);
  const [justTailoredVariant, setJustTailoredVariant] =
    React.useState<ResumeVariant | null>(null);

  // Context tab state
  const [contextFilter, setContextFilter] =
    React.useState<ContextFilter>("all");
  const [addingContext, setAddingContext] = React.useState(false);
  const [newCtxCategory, setNewCtxCategory] =
    React.useState<ContextCategory>("highlights");
  const [newCtxTitle, setNewCtxTitle] = React.useState("");
  const [newCtxDetail, setNewCtxDetail] = React.useState("");
  const [newCtxTags, setNewCtxTags] = React.useState("");
  const [newCtxWeight, setNewCtxWeight] = React.useState(3);
  const [newCtxSeverity, setNewCtxSeverity] = React.useState<"hard" | "soft">(
    "soft"
  );
  const [savingCtx, setSavingCtx] = React.useState(false);

  // Feedback banners
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const selectedRole = React.useMemo(() => {
    if (tailorMode === "custom") {
      return {
        id: "__custom__",
        opportunityId: null,
        discoveredJobId: null,
        isInboxJob: false,
        company: customTailorCompany.trim() || "Target Company",
        title: customTailorTitle.trim() || "Executive Assistant",
        location: "Remote",
        remoteMode: "Remote" as const,
        compRange: "Comp unlisted",
        compMidK: 100,
        stage: "Saved" as const,
        recommendedArchetype: "C-Suite Executive Assistant",
        preferredVariantId: selectedBaseVariantId,
        requiredSkills: [],
        preferredSignals: [],
        roleSummary: customTailorJd.trim().slice(0, 360),
        description: customTailorJd.trim(),
        tweaks: [],
      };
    }
    return targetRoles.find((r) => r.id === selectedRoleId) ?? targetRoles[0] ?? null;
  }, [
    tailorMode,
    customTailorCompany,
    customTailorTitle,
    customTailorJd,
    selectedBaseVariantId,
    targetRoles,
    selectedRoleId,
  ]);

  const rankedForRole = React.useMemo(() => {
    if (!selectedRole || variants.length === 0) return [];
    return rankVariantsForRole(
      variants,
      selectedRole,
      contextItems,
      cachedScoresByKey
    );
  }, [variants, selectedRole, contextItems, cachedScoresByKey]);

  const activeBaseVariant =
    variants.find((v) => v.id === selectedBaseVariantId) ??
    rankedForRole[0]?.variant ??
    variants[0] ??
    null;

  const activeEvaluation =
    rankedForRole.find((r) => r.variant.id === activeBaseVariant?.id)
      ?.evaluation ?? null;

  const tweakKey =
    activeBaseVariant && selectedRole
      ? `${activeBaseVariant.id}::${selectedRole.id}`
      : "";
  const activeTweaks = React.useMemo(
    () => (tweakKey ? (savedTweaksByKey[tweakKey] ?? []) : []),
    [tweakKey, savedTweaksByKey]
  );

  const activeTweakIdsKey = React.useMemo(
    () => `${tweakKey}::${activeTweaks.map((t) => t.id).join(",")}`,
    [tweakKey, activeTweaks]
  );

  const [checkedTweaksState, setCheckedTweaksState] = React.useState<{
    key: string;
    ids: string[];
  }>({ key: "", ids: [] });

  const checkedTweakIds = React.useMemo(
    () =>
      checkedTweaksState.key === activeTweakIdsKey
        ? checkedTweaksState.ids
        : activeTweaks.map((t) => t.id),
    [checkedTweaksState, activeTweakIdsKey, activeTweaks]
  );

  const setCheckedTweakIds = React.useCallback(
    (next: string[] | ((prev: string[]) => string[])) => {
      setCheckedTweaksState((prev) => {
        const currentIds =
          prev.key === activeTweakIdsKey
            ? prev.ids
            : activeTweaks.map((t) => t.id);
        const nextIds =
          typeof next === "function" ? next(currentIds) : next;
        return { key: activeTweakIdsKey, ids: nextIds };
      });
    },
    [activeTweakIdsKey, activeTweaks]
  );

  const existingArchetypes = React.useMemo(
    () => Array.from(new Set(variants.map((v) => v.archetype).filter(Boolean))),
    [variants]
  );

  const browserResumeOptions: BrowserPromptResumeOption[] = React.useMemo(
    () =>
      variants.map((v) => ({
        id: v.id,
        name: v.name,
        version: v.version,
        archetype: v.archetype,
        isDefault: Boolean(v.isDefault),
        exportFilename: `${(v.candidateName || "Candidate").replace(/[^a-zA-Z0-9]+/g, "_")}_${v.name.replace(/[^a-zA-Z0-9]+/g, "_")}.docx`,
      })),
    [variants]
  );

  const browserTargetOptions: BrowserPromptTargetOption[] = React.useMemo(
    () =>
      targetRoles.map((r) => ({
        id: r.id,
        opportunityId: r.opportunityId ?? null,
        discoveredJobId: r.discoveredJobId ?? null,
        company: r.company,
        role: r.title,
        stage: r.stage,
        sourceUrl: r.jobUrl ?? "",
        resumeVariantId: r.tailoredResumeId ?? r.preferredVariantId ?? null,
        salaryMinUsd: r.salaryMinUsd ?? null,
        salaryMaxUsd: r.salaryMaxUsd ?? null,
      })),
    [targetRoles]
  );

  async function handleCopyMarkdown(variant: ResumeVariant) {
    try {
      await navigator.clipboard.writeText(resumeToMarkdown(variant));
      setCopiedId(variant.id);
      setTimeout(() => setCopiedId((c) => (c === variant.id ? null : c)), 1800);
    } catch {
      setError("Could not copy to clipboard.");
    }
  }

  async function handleSetDefault(variantId: string) {
    setError(null);
    setNotice(null);
    if (!canPersist) {
      setVariants((prev) =>
        prev.map((v) => ({ ...v, isDefault: v.id === variantId }))
      );
      setNotice("Default resume updated.");
      return;
    }
    setSettingDefaultId(variantId);
    try {
      const res = await fetch(`/api/resumes/${variantId}/default`, {
        method: "PATCH",
      });
      const json = (await res.json().catch(() => ({}))) as {
        variant?: ResumeVariant;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Failed to set default");
      setVariants((prev) =>
        prev.map((v) => ({ ...v, isDefault: v.id === variantId }))
      );
      setNotice("Default resume updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to set default");
    } finally {
      setSettingDefaultId(null);
    }
  }

  async function handleDeleteVariant(variantId: string) {
    setError(null);
    setNotice(null);
    const targetVariant = variants.find((v) => v.id === variantId);
    if (!canPersist) {
      setVariants((prev) => prev.filter((v) => v.id !== variantId));
      if (inspectingId === variantId) setInspectingId(null);
      setNotice("Resume variant deleted.");
      return;
    }
    setDeletingVariantId(variantId);
    try {
      const res = await fetch(`/api/resumes/${variantId}`, {
        method: "DELETE",
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(j.error || "Failed to delete variant");
      }
      setVariants((prev) => {
        const remaining = prev.filter((v) => v.id !== variantId);
        if (targetVariant?.isDefault && remaining.length > 0 && !remaining.some((v) => v.isDefault)) {
          return remaining.map((v, idx) =>
            idx === 0 ? { ...v, isDefault: true } : v
          );
        }
        return remaining;
      });
      if (inspectingId === variantId) setInspectingId(null);
      setNotice("Resume variant deleted.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete");
    } finally {
      setDeletingVariantId(null);
    }
  }

  async function handleSaveInlineEdit(createRevision: boolean) {
    if (!editDraft) return;
    setError(null);
    setNotice(null);

    if (!editDraft.name.trim()) {
      setError("Variant name cannot be empty.");
      return;
    }

    const cleanedSkills = skillsDraftText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const cleanedExperience = editDraft.experience
      .map((exp) => ({
        ...exp,
        company: exp.company.trim(),
        role: exp.role.trim(),
        period: exp.period.trim(),
        location: exp.location.trim(),
        bullets: exp.bullets.map((b) => b.trim()).filter(Boolean),
      }))
      .filter((exp) => exp.company || exp.role || exp.bullets.length > 0);

    const cleanedEducation = editDraft.education
      .map((edu) => ({
        ...edu,
        school: edu.school.trim(),
        degree: edu.degree.trim(),
        year: edu.year.trim(),
      }))
      .filter((edu) => edu.school);

    const cleanedHighlights = editDraft.highlights
      .map((h) => h.trim())
      .filter(Boolean);

    const sanitizedDraft: ResumeVariant = {
      ...editDraft,
      name: editDraft.name.trim(),
      version: editDraft.version.trim() || "v1.0",
      archetype: editDraft.archetype.trim() || "C-Suite Executive Assistant",
      skills: cleanedSkills,
      highlights: cleanedHighlights,
      experience: cleanedExperience,
      education: cleanedEducation,
    };

    if (!canPersist) {
      setVariants((prev) =>
        prev.map((v) =>
          v.id === sanitizedDraft.id
            ? { ...sanitizedDraft, updatedAt: "Just now" }
            : v
        )
      );
      setNotice("Changes saved locally (preview mode).");
      return;
    }

    setSavingEdit(true);
    try {
      const res = await fetch(`/api/resumes/${sanitizedDraft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: sanitizedDraft.name,
          version: sanitizedDraft.version,
          archetype: sanitizedDraft.archetype,
          candidateName: sanitizedDraft.candidateName,
          headline: sanitizedDraft.headline,
          contactLine: sanitizedDraft.contactLine,
          summary: sanitizedDraft.summary,
          skills: sanitizedDraft.skills,
          highlights: sanitizedDraft.highlights,
          experience: sanitizedDraft.experience,
          education: sanitizedDraft.education,
          createRevision,
          changeSummary: createRevision ? "Manual revision snapshot" : "Inline edit",
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        variant?: ResumeVariant;
        error?: string;
      };
      if (!res.ok || !json.variant) {
        throw new Error(json.error || "Failed to save resume changes");
      }
      setVariants((prev) =>
        prev.map((v) => (v.id === json.variant!.id ? json.variant! : v))
      );
      setNotice(
        createRevision
          ? `Saved revision #${json.variant.revisionNumber ?? ""}.`
          : "Resume edits saved."
      );
      if (revisionsOpen) {
        void loadRevisions(json.variant.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save edits");
    } finally {
      setSavingEdit(false);
    }
  }

  async function loadRevisions(variantId: string) {
    if (!canPersist) return;
    setLoadingRevisions(true);
    try {
      const res = await fetch(`/api/resumes/${variantId}/revisions`);
      const json = (await res.json().catch(() => ({}))) as {
        revisions?: ResumeRevision[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to load revision history");
      }
      if (json.revisions) {
        setRevisions(json.revisions);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load revision history"
      );
    } finally {
      setLoadingRevisions(false);
    }
  }

  async function handleRestoreRevision(variantId: string, revisionId: string) {
    if (!canPersist) return;
    setError(null);
    setRestoringRevisionId(revisionId);
    try {
      const res = await fetch(`/api/resumes/${variantId}/revisions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revisionId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        variant?: ResumeVariant;
        error?: string;
      };
      if (!res.ok || !json.variant) {
        throw new Error(json.error || "Failed to restore revision");
      }
      setVariants((prev) =>
        prev.map((v) => (v.id === json.variant!.id ? json.variant! : v))
      );
      setNotice("Revision restored.");
      void loadRevisions(variantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restore");
    } finally {
      setRestoringRevisionId(null);
    }
  }

  async function handleRefreshAiScore() {
    if (!activeBaseVariant || !selectedRole || !canPersist) return;
    setScoringAi(true);
    setError(null);
    try {
      const res = await fetch("/api/resumes/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variantId: activeBaseVariant.id,
          opportunityId: selectedRole.opportunityId ?? null,
          discoveredJobId: selectedRole.opportunityId
            ? null
            : selectedRole.discoveredJobId ?? null,
          useAi: true,
        }),
      });
      const json = (await res.json()) as {
        evaluation?: MatchEvaluation;
        error?: string;
      };
      if (!res.ok || !json.evaluation) {
        throw new Error(json.error || "Failed to compute AI match score");
      }
      const key = `${activeBaseVariant.id}::${selectedRole.id}`;
      setCachedScoresByKey((prev) => ({ ...prev, [key]: json.evaluation! }));
      setNotice("Resume match rubric refreshed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scoring failed");
    } finally {
      setScoringAi(false);
    }
  }

  async function handleGenerateAiTweaks(forceRegenerate = false) {
    if (!activeBaseVariant || !selectedRole) return;
    setError(null);
    setNotice(null);

    if (tailorMode === "custom") {
      if (!customTailorCompany.trim() || !customTailorTitle.trim()) {
        setError("Enter both a Company and Role title before generating tailoring tweaks.");
        return;
      }
      if (customTailorJd.trim().length < 20) {
        setError("Paste at least 20 characters of the job description to generate grounded tweaks.");
        return;
      }
    }

    if (!canPersist) {
      setError(
        "Connect Supabase & OPENROUTER_API_KEY in .env.local to generate grounded AI resume tweaks."
      );
      return;
    }

    setGeneratingTweaks(true);
    try {
      const res = await fetch("/api/resumes/tailor/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          tailorMode === "custom"
            ? {
                baseVariantId: activeBaseVariant.id,
                customJob: {
                  company: customTailorCompany.trim(),
                  title: customTailorTitle.trim(),
                  description: customTailorJd.trim(),
                },
                forceRegenerate: true,
              }
            : {
                baseVariantId: activeBaseVariant.id,
                opportunityId: selectedRole.opportunityId ?? null,
                discoveredJobId: selectedRole.opportunityId
                  ? null
                  : selectedRole.discoveredJobId ?? null,
                forceRegenerate,
              }
        ),
      });
      const json = (await res.json().catch(() => ({}))) as {
        tweaks?: ResumeTweak[];
        evaluation?: MatchEvaluation;
        error?: string;
      };
      if (!res.ok || !json.tweaks) {
        throw new Error(json.error || "Failed to generate AI tailoring tweaks");
      }
      const key = `${activeBaseVariant.id}::${selectedRole.id}`;
      setSavedTweaksByKey((prev) => ({ ...prev, [key]: json.tweaks! }));
      if (json.evaluation) {
        setCachedScoresByKey((prev) => ({ ...prev, [key]: json.evaluation! }));
      }
      setCheckedTweakIds(json.tweaks.map((t) => t.id));
      setExpandedTweakId(json.tweaks[0]?.id ?? null);
      setNotice(
        `Generated ${json.tweaks.length} grounded edits citing only your verified resume & active context notes.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tailoring failed");
    } finally {
      setGeneratingTweaks(false);
    }
  }

  async function handleApplySelectedTweaks() {
    if (!activeBaseVariant || !selectedRole || checkedTweakIds.length === 0) {
      return;
    }
    setError(null);
    setNotice(null);

    const selectedTweaks = activeTweaks.filter((t) =>
      checkedTweakIds.includes(t.id)
    );
    if (selectedTweaks.length === 0) return;

    if (!canPersist) {
      const cloned = createTailoredVariant({
        baseVariant: activeBaseVariant,
        role: selectedRole,
        tweaks: selectedTweaks,
        projectedScore: Math.min(
          98,
          (activeEvaluation?.overallScore ?? 80) +
            selectedTweaks.reduce((s, t) => s + t.scoreLift, 0)
        ),
        existingVariants: variants,
        createdLabel: "Just now",
        uniqueId: `preview-tailored-${Date.now()}`,
      });
      setVariants((prev) => [cloned, ...prev]);
      setJustTailoredVariant(cloned);
      return;
    }

    setApplyingTweaks(true);
    try {
      const res = await fetch("/api/resumes/tailor/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          tailorMode === "custom"
            ? {
                baseVariantId: activeBaseVariant.id,
                customJob: {
                  company: customTailorCompany.trim() || selectedRole.company,
                  title: customTailorTitle.trim() || selectedRole.title,
                  description: customTailorJd.trim(),
                },
                customTweaks: selectedTweaks,
              }
            : {
                baseVariantId: activeBaseVariant.id,
                opportunityId: selectedRole.opportunityId ?? null,
                discoveredJobId: selectedRole.opportunityId
                  ? null
                  : selectedRole.discoveredJobId ?? null,
                tweakIds: checkedTweakIds,
              }
        ),
      });
      const json = (await res.json().catch(() => ({}))) as {
        variant?: ResumeVariant;
        error?: string;
      };
      if (!res.ok || !json.variant) {
        throw new Error(json.error || "Failed to apply tweaks");
      }
      setVariants((prev) => [json.variant!, ...prev]);
      setJustTailoredVariant(json.variant);
      setNotice(
        tailorMode === "custom"
          ? `Created tailored resume "${json.variant.name}" (${json.variant.version}) for ${selectedRole.company}.`
          : `Created tailored resume "${json.variant.name}" (${json.variant.version}) and linked it to ${selectedRole.company}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply tweaks");
    } finally {
      setApplyingTweaks(false);
    }
  }

  // Context note CRUD
  async function handleToggleContext(item: CandidateContextItem) {
    const nextActive = !item.active;
    setError(null);
    setContextItems((prev) =>
      prev.map((c) => (c.id === item.id ? { ...c, active: nextActive } : c))
    );
    if (!canPersist) return;
    try {
      const res = await fetch(`/api/resumes/context/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: nextActive }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to update context note");
      }
    } catch (err) {
      // revert on failure
      setContextItems((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, active: item.active } : c))
      );
      setError(
        err instanceof Error ? err.message : "Failed to update context note"
      );
    }
  }

  async function handleCreateContextNote(e: React.FormEvent) {
    e.preventDefault();
    if (!newCtxTitle.trim()) return;
    const tags = newCtxTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    if (!canPersist) {
      const localItem: CandidateContextItem = {
        id: `ctx-preview-${Date.now()}`,
        category: newCtxCategory,
        title: newCtxTitle.trim(),
        detail: newCtxDetail.trim(),
        tags,
        active: true,
        matchKeywords: tags.map((t) => t.toLowerCase()),
        impactWeight: newCtxWeight,
        severity: newCtxSeverity,
        updatedAt: "Just now",
      };
      setContextItems((prev) => [localItem, ...prev]);
      setNewCtxTitle("");
      setNewCtxDetail("");
      setNewCtxTags("");
      setAddingContext(false);
      return;
    }

    setSavingCtx(true);
    setError(null);
    try {
      const res = await fetch("/api/resumes/context", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: newCtxCategory,
          title: newCtxTitle.trim(),
          detail: newCtxDetail.trim(),
          tags,
          impactWeight: newCtxWeight,
          severity: newCtxSeverity,
          active: true,
        }),
      });
      const json = (await res.json()) as {
        item?: CandidateContextItem;
        error?: string;
      };
      if (!res.ok || !json.item) {
        throw new Error(json.error || "Failed to add context note");
      }
      setContextItems((prev) => [json.item!, ...prev]);
      setNewCtxTitle("");
      setNewCtxDetail("");
      setNewCtxTags("");
      setAddingContext(false);
      setNotice("Context note added and synced with Config & Job Scoring.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save note");
    } finally {
      setSavingCtx(false);
    }
  }

  async function handleDeleteContextNote(id: string) {
    setError(null);
    if (!canPersist) {
      setContextItems((prev) => prev.filter((c) => c.id !== id));
      setNotice("Context note deleted.");
      return;
    }
    setDeletingContextId(id);
    try {
      const res = await fetch(`/api/resumes/context/${id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Failed to delete context note");
      }
      setContextItems((prev) => prev.filter((c) => c.id !== id));
      setNotice("Context note deleted.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete context note"
      );
    } finally {
      setDeletingContextId(null);
    }
  }

  const filteredContextItems =
    contextFilter === "all"
      ? contextItems
      : contextItems.filter((c) => c.category === contextFilter);
  const activeContextCount = contextItems.filter((c) => c.active).length;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Resumes
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Upload real PDF/DOCX resumes, organize freeform archetypes, tailor truthfully per opportunity, and export ATS-clean files.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" onClick={() => setNewDialogOpen(true)}>
            <PlusIcon className="mr-1.5 size-3.5" />
            Upload / New Resume
          </Button>
        </div>
      </div>

      {!configured && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          Preview mode — Supabase environment variables are not configured yet. Add keys to <code className="font-mono">.env.local</code> to enable PDF/DOCX uploads, database persistence, and AI tailoring.
        </div>
      )}

      {configured && !authenticated && (
        <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground flex items-center justify-between gap-3">
          <span>Sign in to access and manage your saved resume library.</span>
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

      {/* Tabs */}
      <div
        role="tablist"
        className="flex items-center gap-6 border-b border-border"
      >
        <TabButton
          active={activeTab === "variants"}
          count={variants.length}
          onClick={() => {
            setActiveTab("variants");
            setInspectingId(null);
          }}
        >
          Variants
        </TabButton>
        <TabButton
          active={activeTab === "tailor"}
          count={targetRoles.length}
          onClick={() => {
            setActiveTab("tailor");
            setInspectingId(null);
          }}
        >
          Tailor
        </TabButton>
        <TabButton
          active={activeTab === "context"}
          count={activeContextCount}
          onClick={() => {
            setActiveTab("context");
            setInspectingId(null);
          }}
        >
          Context Bank
        </TabButton>
      </div>

      {/* TAB 1: VARIANTS (Table or Distraction-Free Inline Editor) */}
      {activeTab === "variants" &&
        (editDraft ? (
          <div className="space-y-4">
            {/* Editor Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setInspectingId(null)}
                >
                  <ArrowLeftIcon className="mr-1.5 size-3.5" />
                  All variants
                </Button>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {editDraft.version}
                </Badge>
                {editDraft.isDefault && (
                  <Badge variant="secondary" className="text-[11px]">
                    Default
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canPersist && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const next = !revisionsOpen;
                      setRevisionsOpen(next);
                      if (next) void loadRevisions(editDraft.id);
                    }}
                  >
                    <HistoryIcon className="mr-1.5 size-3.5" />
                    Revisions
                  </Button>
                )}

                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<Button type="button" size="sm" variant="outline" />}
                  >
                    <DownloadIcon className="mr-1.5 size-3.5" />
                    Export
                    <ChevronDownIcon className="ml-1 size-3" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {canPersist ? (
                      <>
                        <DropdownMenuItem
                          render={
                            <a
                              href={`/api/resumes/${editDraft.id}/export?format=docx`}
                            />
                          }
                        >
                          Download Word (.docx)
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          render={
                            <a
                              href={`/api/resumes/${editDraft.id}/export?format=md`}
                            />
                          }
                        >
                          Download Markdown (.md)
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          render={
                            <a
                              href={`/api/resumes/${editDraft.id}/export?format=pdf&print=1`}
                              target="_blank"
                              rel="noreferrer"
                            />
                          }
                        >
                          <PrinterIcon className="mr-1.5 size-3.5" />
                          Printable PDF
                        </DropdownMenuItem>
                      </>
                    ) : (
                      <DropdownMenuItem
                        onClick={() => handleCopyMarkdown(editDraft)}
                      >
                        Copy Markdown
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingEdit}
                  onClick={() => handleSaveInlineEdit(true)}
                >
                  Save revision
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingEdit}
                  onClick={() => handleSaveInlineEdit(false)}
                >
                  {savingEdit && (
                    <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                  )}
                  Save changes
                </Button>
              </div>
            </div>

            {/* Revision History Panel */}
            {revisionsOpen && (
              <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Revision History
                  </h3>
                  {loadingRevisions && (
                    <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
                  )}
                </div>
                {revisions.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No saved revisions yet. Click &ldquo;Save revision&rdquo; to snapshot this resume.
                  </p>
                ) : (
                  <div className="divide-y divide-border rounded-lg border border-border bg-card">
                    {revisions.map((rev) => (
                      <div
                        key={rev.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-medium">
                            Rev #{rev.revisionNumber}
                          </span>{" "}
                          <span className="text-muted-foreground">
                            · {rev.changeSummary} · {rev.createdAt}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={restoringRevisionId === rev.id}
                          onClick={() =>
                            handleRestoreRevision(editDraft.id, rev.id)
                          }
                        >
                          {restoringRevisionId === rev.id && (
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

            {/* Full Inline Structured Editor */}
            <div className="rounded-xl border border-border bg-card p-5 space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Variant Name
                  </span>
                  <Input
                    value={editDraft.name}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, name: e.target.value })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Archetype (freeform)
                  </span>
                  <Input
                    list="editor-archetypes"
                    value={editDraft.archetype}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, archetype: e.target.value })
                    }
                  />
                  <datalist id="editor-archetypes">
                    {Array.from(
                      new Set([...SUGGESTED_ARCHETYPES, ...existingArchetypes])
                    ).map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Version
                  </span>
                  <Input
                    className="font-mono"
                    value={editDraft.version}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, version: e.target.value })
                    }
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Candidate Name
                  </span>
                  <Input
                    value={editDraft.candidateName}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        candidateName: e.target.value,
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Contact Line
                  </span>
                  <Input
                    value={editDraft.contactLine}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        contactLine: e.target.value,
                      })
                    }
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Headline
                  </span>
                  <Input
                    value={editDraft.headline}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, headline: e.target.value })
                    }
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Summary
                </span>
                <Textarea
                  rows={3}
                  value={editDraft.summary}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, summary: e.target.value })
                  }
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Core Skills (comma-separated)
                </span>
                <Input
                  value={skillsDraftText}
                  onChange={(e) => setSkillsDraftText(e.target.value)}
                  onBlur={() =>
                    setEditDraft({
                      ...editDraft,
                      skills: skillsDraftText
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="Executive Calendar Management, Board Prep, Travel Logistics, Notion"
                />
              </label>

              {/* Experience Blocks */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Experience
                  </h3>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      setEditDraft({
                        ...editDraft,
                        experience: [
                          ...editDraft.experience,
                          {
                            id: `exp-${Date.now()}`,
                            company: "",
                            role: "",
                            period: "",
                            location: "",
                            bullets: [""],
                          },
                        ],
                      })
                    }
                  >
                    <PlusIcon className="mr-1 size-3" />
                    Add role
                  </Button>
                </div>

                {editDraft.experience.map((exp) => (
                  <div
                    key={exp.id}
                    className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <Input
                        value={exp.role}
                        placeholder="Role title"
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            experience: editDraft.experience.map((item) =>
                              item.id === exp.id
                                ? { ...item, role: e.target.value }
                                : item
                            ),
                          })
                        }
                      />
                      <Input
                        value={exp.company}
                        placeholder="Company"
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            experience: editDraft.experience.map((item) =>
                              item.id === exp.id
                                ? { ...item, company: e.target.value }
                                : item
                            ),
                          })
                        }
                      />
                      <Input
                        value={exp.period}
                        placeholder="Period"
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            experience: editDraft.experience.map((item) =>
                              item.id === exp.id
                                ? { ...item, period: e.target.value }
                                : item
                            ),
                          })
                        }
                      />
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={exp.location}
                          placeholder="Location"
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              experience: editDraft.experience.map((item) =>
                                item.id === exp.id
                                  ? { ...item, location: e.target.value }
                                  : item
                              ),
                            })
                          }
                        />
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          onClick={() =>
                            setEditDraft({
                              ...editDraft,
                              experience: editDraft.experience.filter(
                                (item) => item.id !== exp.id
                              ),
                            })
                          }
                        >
                          <Trash2Icon className="size-3.5 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>
                    <Textarea
                      rows={Math.max(3, exp.bullets.length + 1)}
                      value={exp.bullets.join("\n")}
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          experience: editDraft.experience.map((item) =>
                            item.id === exp.id
                              ? {
                                  ...item,
                                  bullets: e.target.value.split(/\r?\n/),
                                }
                              : item
                          ),
                        })
                      }
                      placeholder="One bullet per line…"
                    />
                  </div>
                ))}
              </div>

              {/* Education */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Education
                  </h3>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      setEditDraft({
                        ...editDraft,
                        education: [
                          ...editDraft.education,
                          {
                            id: `edu-${Date.now()}`,
                            school: "",
                            degree: "",
                            year: "",
                          },
                        ],
                      })
                    }
                  >
                    <PlusIcon className="mr-1 size-3" />
                    Add education
                  </Button>
                </div>
                {editDraft.education.map((edu, idx) => (
                  <div
                    key={edu.id ?? idx}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-6 items-center"
                  >
                    <Input
                      className="sm:col-span-2"
                      value={edu.school}
                      placeholder="School"
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          education: editDraft.education.map((item, i) =>
                            i === idx
                              ? { ...item, school: e.target.value }
                              : item
                          ),
                        })
                      }
                    />
                    <Input
                      className="sm:col-span-3"
                      value={edu.degree}
                      placeholder="Degree"
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          education: editDraft.education.map((item, i) =>
                            i === idx
                              ? { ...item, degree: e.target.value }
                              : item
                          ),
                        })
                      }
                    />
                    <div className="flex items-center gap-1">
                      <Input
                        value={edu.year}
                        placeholder="Year"
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            education: editDraft.education.map((item, i) =>
                              i === idx
                                ? { ...item, year: e.target.value }
                                : item
                            ),
                          })
                        }
                      />
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() =>
                          setEditDraft({
                            ...editDraft,
                            education: editDraft.education.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                      >
                        <Trash2Icon className="size-3.5 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : variants.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center space-y-3">
            <h2 className="text-sm font-semibold text-foreground">
              Upload your first resume to get started
            </h2>
            <p className="mx-auto max-w-md text-xs text-muted-foreground">
              Drop a .pdf or .docx resume and BagChase extracts your experience, skills, and education cleanly so you can tailor versions for every opportunity.
            </p>
            <Button type="button" size="sm" onClick={() => setNewDialogOpen(true)}>
              <PlusIcon className="mr-1.5 size-3.5" />
              Upload resume (PDF / DOCX)
            </Button>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Resume Variant</TableHead>
                  <TableHead>Archetype / Target</TableHead>
                  <TableHead className="w-28">Version</TableHead>
                  <TableHead className="w-32">Updated</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {variants.map((variant) => (
                  <TableRow key={variant.id}>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setInspectingId(variant.id)}
                        className="cursor-pointer text-left group"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
                            {variant.name}
                          </span>
                          {variant.isDefault && (
                            <Badge variant="secondary" className="text-[10px]">
                              Default
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate max-w-sm">
                          {variant.headline || variant.summary.slice(0, 80)}
                        </p>
                      </button>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-0.5">
                        <span className="text-xs text-foreground">
                          {variant.archetype}
                        </span>
                        {variant.lineage?.targetCompany && (
                          <p className="text-[11px] text-muted-foreground">
                            Tailored for{" "}
                            {variant.targetOpportunityId ? (
                              <Link
                                href={`/pipeline?card=${encodeURIComponent(variant.targetOpportunityId)}`}
                                className="underline underline-offset-2 hover:text-foreground"
                              >
                                {variant.lineage.targetCompany}
                              </Link>
                            ) : (
                              variant.lineage.targetCompany
                            )}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {variant.version}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {variant.updatedAt}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        {!variant.isDefault && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            title="Set as default resume"
                            disabled={settingDefaultId === variant.id}
                            onClick={() => handleSetDefault(variant.id)}
                          >
                            {settingDefaultId === variant.id ? (
                              <Loader2Icon className="size-3.5 animate-spin" />
                            ) : (
                              <StarIcon className="size-3.5" />
                            )}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            setSelectedBaseVariantId(variant.id);
                            setActiveTab("tailor");
                          }}
                        >
                          Tailor
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button type="button" size="xs" variant="outline" />
                            }
                          >
                            Export
                            <ChevronDownIcon className="ml-1 size-3" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {canPersist && (
                              <>
                                <DropdownMenuItem
                                  render={
                                    <a
                                      href={`/api/resumes/${variant.id}/export?format=docx`}
                                    />
                                  }
                                >
                                  Word (.docx)
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  render={
                                    <a
                                      href={`/api/resumes/${variant.id}/export?format=md`}
                                    />
                                  }
                                >
                                  Markdown (.md)
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  render={
                                    <a
                                      href={`/api/resumes/${variant.id}/export?format=pdf&print=1`}
                                      target="_blank"
                                      rel="noreferrer"
                                    />
                                  }
                                >
                                  Printable PDF
                                </DropdownMenuItem>
                              </>
                            )}
                            <DropdownMenuItem
                              onClick={() => handleCopyMarkdown(variant)}
                            >
                              {copiedId === variant.id
                                ? "Copied!"
                                : "Copy Markdown"}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label="Delete variant"
                          disabled={deletingVariantId === variant.id}
                          onClick={() => handleDeleteVariant(variant.id)}
                        >
                          {deletingVariantId === variant.id ? (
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

      {/* TAB 2: TAILOR (Grounded OpenRouter Diffs & Score) */}
      {activeTab === "tailor" && (
        <div className="space-y-5">
          {variants.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center space-y-2.5">
              <p className="text-sm font-medium text-foreground">
                Upload a base resume variant first to unlock AI tailoring.
              </p>
              <p className="mx-auto max-w-md text-xs text-muted-foreground">
                Once you have a base resume, you can tailor it against any Pipeline opportunity or a pasted job description.
              </p>
              <div className="flex justify-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setNewDialogOpen(true)}
                >
                  <PlusIcon className="mr-1.5 size-3.5" />
                  Upload resume
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Target Mode & Selectors */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setTailorMode("pipeline");
                        setJustTailoredVariant(null);
                      }}
                      className={cn(
                        "cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors",
                        tailorMode === "pipeline"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      From Pipeline ({targetRoles.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTailorMode("custom");
                        setJustTailoredVariant(null);
                      }}
                      className={cn(
                        "cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors",
                        tailorMode === "custom"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Paste Custom JD
                    </button>
                  </div>

                  {targetRoles.length === 0 && (
                    <Link
                      href="/jobs"
                      className="text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-2"
                    >
                      Discover jobs in Jobs Inbox →
                    </Link>
                  )}
                </div>

                {tailorMode === "pipeline" && targetRoles.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border bg-muted/20 p-5 text-center space-y-2.5">
                    <p className="text-xs font-medium text-foreground">
                      No saved Pipeline opportunities or Jobs Inbox listings yet
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Switch to Paste Custom JD to tailor immediately, or discover roles in Jobs.
                    </p>
                    <div className="flex justify-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        size="xs"
                        onClick={() => setTailorMode("custom")}
                      >
                        Paste Custom JD
                      </Button>
                      <Link
                        href="/jobs"
                        className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        Browse Jobs →
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {tailorMode === "pipeline" && selectedRole ? (
                      <div className="space-y-1.5">
                        <span className="text-xs font-medium text-muted-foreground">
                          Target Opportunity / Inbox Job
                        </span>
                        <Select
                          value={selectedRole.id}
                          onValueChange={(v) => {
                            if (v) {
                              setSelectedRoleId(v);
                              setJustTailoredVariant(null);
                            }
                          }}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue>
                              {selectedRole.company} — {selectedRole.title}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {targetRoles.map((r) => (
                              <SelectItem key={r.id} value={r.id}>
                                {r.company} — {r.title} ({r.isInboxJob ? "Inbox" : r.stage})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <label className="space-y-1">
                          <span className="text-xs font-medium text-muted-foreground">
                            Company
                          </span>
                          <Input
                            placeholder="e.g. Stripe"
                            value={customTailorCompany}
                            onChange={(e) => setCustomTailorCompany(e.target.value)}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-xs font-medium text-muted-foreground">
                            Role Title
                          </span>
                          <Input
                            placeholder="e.g. Executive Assistant to CEO"
                            value={customTailorTitle}
                            onChange={(e) => setCustomTailorTitle(e.target.value)}
                          />
                        </label>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        Base Resume Variant
                      </span>
                      <Select
                        value={activeBaseVariant?.id ?? ""}
                        onValueChange={(v) => {
                          if (v) {
                            setSelectedBaseVariantId(v);
                            setJustTailoredVariant(null);
                          }
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue>
                            {activeBaseVariant
                              ? `${activeBaseVariant.name} (${activeBaseVariant.version})`
                              : "Select resume"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {(rankedForRole.length > 0
                            ? rankedForRole.map(({ variant, evaluation }) => ({
                                variant,
                                score: evaluation.overallScore,
                              }))
                            : variants.map((variant) => ({
                                variant,
                                score: null,
                              }))
                          ).map(({ variant, score }) => (
                            <SelectItem key={variant.id} value={variant.id}>
                              {variant.name} ({variant.version})
                              {score !== null ? ` · ${score}%` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {tailorMode === "custom" && (
                      <label className="space-y-1.5 sm:col-span-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Job Description
                        </span>
                        <Textarea
                          rows={4}
                          value={customTailorJd}
                          onChange={(e) => setCustomTailorJd(e.target.value)}
                          placeholder="Paste the job description here to get grounded, truthful resume tailoring suggestions…"
                        />
                      </label>
                    )}
                  </div>
                )}
              </div>

              {selectedRole && (
                <>
                  {/* Role-Agnostic Evaluation Strip */}
                  {activeEvaluation && (
                    <div className="rounded-xl border border-border bg-card p-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            {selectedRole.company} · {selectedRole.title}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {selectedRole.remoteMode} · {selectedRole.location} ·{" "}
                            {selectedRole.compRange}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="text-[11px]">
                            {activeEvaluation.evaluatorKind === "llm"
                              ? "AI Rubric Score"
                              : "Live Preview Score"}
                          </Badge>
                          {canPersist && tailorMode === "pipeline" && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={scoringAi}
                              onClick={handleRefreshAiScore}
                            >
                              {scoringAi ? (
                                <Loader2Icon className="mr-1 size-3 animate-spin" />
                              ) : (
                                <RefreshCwIcon className="mr-1 size-3" />
                              )}
                              AI Score
                            </Button>
                          )}
                        </div>
                      </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ["Overall Fit", activeEvaluation.overallScore],
                      ["Skills & Domain", activeEvaluation.skillsScore],
                      ["Scope & Impact", activeEvaluation.scopeScore],
                      ["Context Fit", activeEvaluation.contextScore],
                    ].map(([label, score]) => (
                      <div
                        key={String(label)}
                        className="rounded-lg border border-border bg-muted/20 px-3 py-2"
                      >
                        <p className="text-[11px] text-muted-foreground">
                          {label}
                        </p>
                        <p className="font-mono text-lg font-semibold text-foreground tabular-nums">
                          {score}%
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                    <div className="space-y-1.5">
                      <p className="font-medium text-emerald-700 dark:text-emerald-300">
                        Verified Strengths
                      </p>
                      {activeEvaluation.strengths.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-md bg-emerald-500/5 px-2.5 py-1.5"
                        >
                          <p className="font-medium text-foreground">{s.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {s.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <p className="font-medium text-amber-700 dark:text-amber-300">
                        Gaps to Surface
                      </p>
                      {activeEvaluation.gaps.map((g) => (
                        <div
                          key={g.id}
                          className="rounded-md bg-amber-500/5 px-2.5 py-1.5"
                        >
                          <p className="font-medium text-foreground">{g.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {g.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Post-Tailor Confirmation Strip */}
              {justTailoredVariant && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-100">
                      Tailored variant ready: {justTailoredVariant.name} (
                      {justTailoredVariant.version})
                    </p>
                    <p className="text-[11px] text-emerald-800/80 dark:text-emerald-200/80">
                      Linked to {selectedRole.company}. Ready to export, write a cover letter, or generate an AI Browser Application Prompt.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        setInspectingId(justTailoredVariant.id);
                        setActiveTab("variants");
                      }}
                    >
                      Open resume
                    </Button>
                    {canPersist && (
                      <a
                        href={`/api/resumes/${justTailoredVariant.id}/export?format=docx`}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium"
                      >
                        <DownloadIcon className="size-3" />
                        Download DOCX
                      </a>
                    )}
                    <Link
                      href={
                        tailorMode === "custom"
                          ? `/cover-letters?company=${encodeURIComponent(selectedRole.company)}&role=${encodeURIComponent(selectedRole.title)}`
                          : `/cover-letters?opportunity=${encodeURIComponent(selectedRole.opportunityId ?? selectedRole.id)}`
                      }
                      className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium"
                    >
                      Write cover letter →
                    </Link>
                    <Button
                      type="button"
                      size="xs"
                      onClick={() => {
                        setBrowserDrawerVariantId(justTailoredVariant.id);
                        setBrowserDrawerOpen(true);
                      }}
                    >
                      <SparklesIcon className="mr-1 size-3" />
                      AI Browser Prompt
                    </Button>
                  </div>
                </div>
              )}

              {/* Grounded AI Tweaks Studio */}
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 px-4 py-3">
                  <div>
                    <h3 className="text-xs font-semibold text-foreground">
                      Grounded AI Tailoring Suggestions
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Mode:{" "}
                      <span className="capitalize font-medium text-foreground">
                        {initialData.tailoringAggressiveness}
                      </span>{" "}
                      · Grounded in {activeContextCount} active context notes (zero fabricated claims).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={generatingTweaks}
                      onClick={() =>
                        handleGenerateAiTweaks(activeTweaks.length > 0)
                      }
                    >
                      {generatingTweaks ? (
                        <>
                          <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                          Generating…
                        </>
                      ) : (
                        <>
                          <Wand2Icon className="mr-1.5 size-3.5" />
                          {activeTweaks.length > 0
                            ? "Regenerate tweaks"
                            : "Generate AI tweaks"}
                        </>
                      )}
                    </Button>
                    {activeTweaks.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={
                          applyingTweaks || checkedTweakIds.length === 0
                        }
                        onClick={handleApplySelectedTweaks}
                      >
                        {applyingTweaks && (
                          <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                        )}
                        Create tailored version ({checkedTweakIds.length})
                      </Button>
                    )}
                  </div>
                </div>

                {activeTweaks.length === 0 ? (
                  <div className="p-8 text-center text-xs text-muted-foreground">
                    Click <strong className="text-foreground">Generate AI tweaks</strong> to compare{" "}
                    <strong className="text-foreground">{activeBaseVariant?.name}</strong>{" "}
                    against {selectedRole.company}&apos;s job description and your active Context Bank.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {activeTweaks.map((tweak) => {
                      const checked = checkedTweakIds.includes(tweak.id);
                      const expanded = expandedTweakId === tweak.id;
                      return (
                        <div key={tweak.id} className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setCheckedTweakIds((prev) =>
                                    e.target.checked
                                      ? [...prev, tweak.id]
                                      : prev.filter((id) => id !== tweak.id)
                                  );
                                }}
                                className="mt-1 rounded border-border"
                              />
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-semibold text-foreground">
                                    {tweak.title}
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className="text-[10px]"
                                  >
                                    {tweak.sectionLabel}
                                  </Badge>
                                  <Badge
                                    variant="secondary"
                                    className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300"
                                  >
                                    +{tweak.scoreLift}%
                                  </Badge>
                                </div>
                                <p className="text-[11px] text-muted-foreground">
                                  {tweak.rationale}
                                </p>
                                <p className="text-[11px] text-primary">
                                  Grounded in: {tweak.groundedIn}
                                </p>
                              </div>
                            </label>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                setExpandedTweakId(expanded ? null : tweak.id)
                              }
                            >
                              {expanded ? "Hide diff" : "View diff"}
                            </Button>
                          </div>

                          {expanded && (
                            <div className="grid grid-cols-1 gap-2.5 pl-6 sm:grid-cols-2 text-xs">
                              <div className="rounded-md border border-border bg-muted/30 p-2.5">
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                                  Before
                                </p>
                                <p className="text-muted-foreground whitespace-pre-wrap">
                                  {tweak.before}
                                </p>
                              </div>
                              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300 mb-1">
                                  Proposed (Truthful)
                                </p>
                                <p className="text-foreground whitespace-pre-wrap">
                                  {tweak.after}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: CONTEXT BANK (Unified candidate_context_notes) */}
      {activeTab === "context" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setContextFilter("all")}
                className={cn(
                  "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  contextFilter === "all"
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                All ({contextItems.length})
              </button>
              {CONTEXT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setContextFilter(cat)}
                  className={cn(
                    "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    contextFilter === cat
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground"
                  )}
                >
                  {CONTEXT_CATEGORY_META[cat].shortLabel}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Link
                href="/config?section=context"
                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
              >
                Synced with Config →
              </Link>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAddingContext((v) => !v)}
              >
                <PlusIcon className="mr-1.5 size-3.5" />
                Add note
              </Button>
            </div>
          </div>

          {addingContext && (
            <form
              onSubmit={handleCreateContextNote}
              className="rounded-xl border border-border bg-card p-4 space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Select
                  value={newCtxCategory}
                  onValueChange={(v) =>
                    v && setNewCtxCategory(v as ContextCategory)
                  }
                >
                  <SelectTrigger>
                    <SelectValue>
                      {CONTEXT_CATEGORY_META[newCtxCategory].label}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {CONTEXT_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {CONTEXT_CATEGORY_META[cat].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  className="sm:col-span-2"
                  placeholder="Title (e.g. Managed quarterly Board of Directors meetings)"
                  value={newCtxTitle}
                  onChange={(e) => setNewCtxTitle(e.target.value)}
                  required
                />
              </div>
              <Textarea
                rows={2}
                placeholder="Verified facts, metrics, tools, or constraints…"
                value={newCtxDetail}
                onChange={(e) => setNewCtxDetail(e.target.value)}
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-center">
                <Input
                  placeholder="Tags (comma-separated)"
                  value={newCtxTags}
                  onChange={(e) => setNewCtxTags(e.target.value)}
                />
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>Weight:</span>
                  <Input
                    type="number"
                    min={1}
                    max={4}
                    className="w-16"
                    value={newCtxWeight}
                    onChange={(e) => setNewCtxWeight(Number(e.target.value) || 2)}
                  />
                  {newCtxCategory === "dealbreakers" && (
                    <Select
                      value={newCtxSeverity}
                      onValueChange={(v) =>
                        v && setNewCtxSeverity(v as "hard" | "soft")
                      }
                    >
                      <SelectTrigger className="w-24">
                        <SelectValue>{newCtxSeverity}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="hard">Hard</SelectItem>
                        <SelectItem value="soft">Soft</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setAddingContext(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={savingCtx}>
                    {savingCtx && (
                      <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                    )}
                    Save note
                  </Button>
                </div>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">Active</TableHead>
                  <TableHead>Context Note</TableHead>
                  <TableHead className="w-32">Category</TableHead>
                  <TableHead className="w-20 text-right">Weight</TableHead>
                  <TableHead className="w-14" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredContextItems.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-xs text-muted-foreground"
                    >
                      No context notes in this category yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredContextItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <Switch
                          checked={item.active}
                          onCheckedChange={() => handleToggleContext(item)}
                        />
                      </TableCell>
                      <TableCell>
                        <p className="text-xs font-medium text-foreground">
                          {item.title}
                        </p>
                        {item.detail && (
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {item.detail}
                          </p>
                        )}
                        {item.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {item.tags.slice(0, 4).map((tag) => (
                              <Badge
                                key={tag}
                                variant="secondary"
                                className="text-[10px]"
                              >
                                {tag}
                              </Badge>
                            ))}
                            {item.tags.length > 4 && (
                              <span className="text-[10px] text-muted-foreground self-center pl-0.5">
                                +{item.tags.length - 4}
                              </span>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {CONTEXT_CATEGORY_META[item.category].shortLabel}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {item.impactWeight}/4
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          disabled={deletingContextId === item.id}
                          onClick={() => handleDeleteContextNote(item.id)}
                          aria-label="Delete context note"
                        >
                          {deletingContextId === item.id ? (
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
      )}

      {/* New / Upload Resume Dialog */}
      <NewResumeDialog
        open={newDialogOpen}
        onOpenChange={setNewDialogOpen}
        profile={profile}
        existingArchetypes={existingArchetypes}
        configured={configured}
        authenticated={authenticated}
        onCreate={(created) => {
          setVariants((prev) => [created, ...prev]);
          setSelectedBaseVariantId(created.id);
          setNotice(`Saved resume variant "${created.name}".`);
        }}
      />

      {/* Reusable AI Browser Application Prompt Drawer */}
      <BrowserPromptDrawer
        open={browserDrawerOpen}
        onOpenChange={setBrowserDrawerOpen}
        opportunityId={selectedRole?.opportunityId ?? null}
        discoveredJobId={selectedRole?.discoveredJobId ?? null}
        sourceUrl={selectedRole?.jobUrl ?? ""}
        company={selectedRole?.company ?? ""}
        role={selectedRole?.title ?? ""}
        resumeVariantId={
          browserDrawerVariantId ??
          justTailoredVariant?.id ??
          activeBaseVariant?.id ??
          null
        }
        candidateName={profile.fullName}
        candidateEmail={profile.replyToEmail}
        applicationProfile={
          initialData.applicationProfile ?? DEFAULT_APPLICATION_PROFILE
        }
        resumeOptions={browserResumeOptions}
        targetOptions={browserTargetOptions}
        configured={configured}
        authenticated={authenticated}
      />
    </div>
  );
}
