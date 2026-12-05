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
} from "@/lib/bagchase/canonical";
import {
  INITIAL_CONTEXT_ITEMS,
  INITIAL_RESUME_VARIANTS,
  TARGET_ROLES,
} from "@/lib/resumes/data";
import {
  createTailoredVariant,
  rankVariantsForRole,
  resumeToMarkdown,
} from "@/lib/resumes/scoring";
import type {
  CandidateContextItem,
  ContextCategory,
  ResumeVariant,
  TargetRole,
} from "@/lib/resumes/types";
import { NewResumeDialog } from "./new-resume-dialog";
import { cn } from "@/lib/utils";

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

let nextResumeSeq = 1;

function resolveRoleId(param: string | null): string | null {
  if (!param) return null;
  const norm = param.trim().toLowerCase();
  if (!norm) return null;

  const direct = TARGET_ROLES.find((r) => r.id.toLowerCase() === norm);
  if (direct) return direct.id;

  const opp = CANONICAL_OPPORTUNITIES.find(
    (o) =>
      o.id.toLowerCase() === norm ||
      o.resumeRoleId?.toLowerCase() === norm ||
      o.coverLetterJobId?.toLowerCase() === norm ||
      o.company.toLowerCase() === norm
  );
  if (opp) {
    const byOppCompany = TARGET_ROLES.find(
      (r) => r.company.toLowerCase() === opp.company.toLowerCase()
    );
    if (byOppCompany) return byOppCompany.id;
  }

  const byCompany = TARGET_ROLES.find(
    (r) =>
      r.company.toLowerCase() === norm || norm.includes(r.company.toLowerCase())
  );
  return byCompany?.id ?? null;
}

function resolveVariantId(param: string | null): string | null {
  if (!param) return null;
  const norm = param.trim().toLowerCase();
  if (!norm) return null;

  const match = INITIAL_RESUME_VARIANTS.find(
    (v) => v.id.toLowerCase() === norm || v.name.toLowerCase() === norm
  );
  return match?.id ?? null;
}

function resolveCoverLetterJobParam(role: TargetRole): string {
  const opp = CANONICAL_OPPORTUNITIES.find(
    (o) => o.company.toLowerCase() === role.company.toLowerCase()
  );
  return opp?.coverLetterJobId ?? opp?.id ?? role.company.toLowerCase();
}

function resolveInitialTab(searchParams: ReadonlyURLSearchParams): ResumesTab {
  const tab = searchParams.get("tab");
  if (tab === "variants" || tab === "tailor" || tab === "context") {
    return tab;
  }
  if (searchParams.get("role")) {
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

function buildInitialCheckedTweaks(
  roles: TargetRole[]
): Record<string, string[]> {
  const initial: Record<string, string[]> = {};
  for (const role of roles) {
    initial[role.id] = role.tweaks.slice(0, 2).map((tw) => tw.id);
  }
  return initial;
}

export function ResumesWorkspace() {
  const searchParams = useSearchParams();
  return (
    <ResumesWorkspaceInner
      key={searchParams.toString()}
      searchParams={searchParams}
    />
  );
}

function ResumesWorkspaceInner({
  searchParams,
}: {
  searchParams: ReadonlyURLSearchParams;
}) {
  const [activeTab, setActiveTab] = React.useState<ResumesTab>(() =>
    resolveInitialTab(searchParams)
  );
  const [variants, setVariants] = React.useState<ResumeVariant[]>(
    INITIAL_RESUME_VARIANTS
  );
  const [contextItems, setContextItems] = React.useState<
    CandidateContextItem[]
  >(INITIAL_CONTEXT_ITEMS);

  // Selected variant opened in clean full-width reader/editor
  const [inspectingVariantId, setInspectingVariantId] = React.useState<
    string | null
  >(() => resolveVariantId(searchParams.get("variant")));
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [newResumeOpen, setNewResumeOpen] = React.useState(false);

  // Inline viewer edit states
  const [editingBullet, setEditingBullet] = React.useState<{
    expId: string;
    idx: number;
  } | null>(null);
  const [editingBulletText, setEditingBulletText] = React.useState("");
  const [editingSkills, setEditingSkills] = React.useState(false);
  const [editingSkillsText, setEditingSkillsText] = React.useState("");

  // Tailor tab state
  const [selectedRoleId, setSelectedRoleId] = React.useState<string>(
    () => resolveRoleId(searchParams.get("role")) ?? TARGET_ROLES[0].id
  );
  const [selectedBaseId, setSelectedBaseId] = React.useState<string | null>(
    null
  );
  const [checkedByRole, setCheckedByRole] = React.useState<
    Record<string, string[]>
  >(() => buildInitialCheckedTweaks(TARGET_ROLES));
  const [expandedTweakId, setExpandedTweakId] = React.useState<string | null>(
    null
  );
  const [justGenerated, setJustGenerated] =
    React.useState<ResumeVariant | null>(null);

  // Context tab state (filter, add, inline edit)
  const [contextFilter, setContextFilter] =
    React.useState<ContextFilter>("all");
  const [addingContext, setAddingContext] = React.useState(false);
  const [draftCtxTitle, setDraftCtxTitle] = React.useState("");
  const [draftCtxDetail, setDraftCtxDetail] = React.useState("");
  const [draftCtxCategory, setDraftCtxCategory] =
    React.useState<ContextCategory>("highlights");
  const [editingCtxId, setEditingCtxId] = React.useState<string | null>(null);
  const [editCtxTitle, setEditCtxTitle] = React.useState("");
  const [editCtxDetail, setEditCtxDetail] = React.useState("");
  const [editCtxCategory, setEditCtxCategory] =
    React.useState<ContextCategory>("highlights");

  const inspectingVariant =
    variants.find((v) => v.id === inspectingVariantId) ?? null;

  const selectedRole =
    TARGET_ROLES.find((r) => r.id === selectedRoleId) ?? TARGET_ROLES[0];

  const rankedVariants = React.useMemo(
    () => rankVariantsForRole(variants, selectedRole, contextItems),
    [variants, selectedRole, contextItems]
  );

  const recommendedEntry = rankedVariants[0];
  const activeEntry =
    rankedVariants.find((e) => e.variant.id === selectedBaseId) ??
    recommendedEntry;

  const checkedIds = checkedByRole[selectedRole.id] ?? [];
  const checkedTweaks = selectedRole.tweaks.filter((tw) =>
    checkedIds.includes(tw.id)
  );
  const rawLift = checkedTweaks.reduce((sum, tw) => sum + tw.scoreLift, 0);
  const projectedScore = Math.min(
    99,
    activeEntry.evaluation.overallScore + rawLift
  );
  const activeContextCount = contextItems.filter((c) => c.active).length;

  const visibleContextItems = React.useMemo(
    () =>
      contextFilter === "all"
        ? contextItems
        : contextItems.filter((item) => item.category === contextFilter),
    [contextItems, contextFilter]
  );

  function updateInspectingVariant(
    updater: (variant: ResumeVariant) => ResumeVariant
  ) {
    if (!inspectingVariant) return;
    const targetId = inspectingVariant.id;
    setVariants((prev) =>
      prev.map((v) =>
        v.id === targetId ? { ...updater(v), updatedAt: "Just now" } : v
      )
    );
  }

  function commitBulletEdit(expId: string, idx: number) {
    const trimmed = editingBulletText.trim();
    updateInspectingVariant((v) => ({
      ...v,
      experience: v.experience.map((exp) => {
        if (exp.id !== expId) return exp;
        const nextBullets = [...exp.bullets];
        if (!trimmed) {
          nextBullets.splice(idx, 1);
        } else {
          nextBullets[idx] = trimmed;
        }
        return { ...exp, bullets: nextBullets };
      }),
    }));
    setEditingBullet(null);
    setEditingBulletText("");
  }

  function handleAddBullet(expId: string) {
    if (!inspectingVariant) return;
    const exp = inspectingVariant.experience.find((e) => e.id === expId);
    if (!exp) return;
    const nextIdx = exp.bullets.length;
    updateInspectingVariant((v) => ({
      ...v,
      experience: v.experience.map((e) =>
        e.id === expId ? { ...e, bullets: [...e.bullets, ""] } : e
      ),
    }));
    setEditingBullet({ expId, idx: nextIdx });
    setEditingBulletText("");
  }

  function handleRemoveBullet(expId: string, idx: number) {
    updateInspectingVariant((v) => ({
      ...v,
      experience: v.experience.map((e) =>
        e.id === expId
          ? { ...e, bullets: e.bullets.filter((_, i) => i !== idx) }
          : e
      ),
    }));
    if (editingBullet?.expId === expId && editingBullet.idx === idx) {
      setEditingBullet(null);
      setEditingBulletText("");
    }
  }

  function commitSkillsEdit() {
    const parsed = editingSkillsText
      .split(/[·,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length > 0) {
      updateInspectingVariant((v) => ({ ...v, skills: parsed }));
    }
    setEditingSkills(false);
  }

  function handleCopy(variant: ResumeVariant) {
    const md = resumeToMarkdown(variant);
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(md);
    }
    setCopiedId(variant.id);
    window.setTimeout(() => setCopiedId(null), 1600);
  }

  function handleDownload(variant: ResumeVariant) {
    const md = resumeToMarkdown(variant);
    const slug = `${variant.name}-${variant.version}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function handleToggleTweak(tweakId: string) {
    setCheckedByRole((prev) => {
      const current = prev[selectedRole.id] ?? [];
      const next = current.includes(tweakId)
        ? current.filter((id) => id !== tweakId)
        : [...current, tweakId];
      return { ...prev, [selectedRole.id]: next };
    });
  }

  function handleGenerateTailored() {
    if (checkedTweaks.length === 0) return;
    const seq = nextResumeSeq++;
    const tailored = createTailoredVariant({
      baseVariant: activeEntry.variant,
      role: selectedRole,
      tweaks: checkedTweaks,
      projectedScore,
      existingVariants: variants,
      createdLabel: "Just now",
      uniqueId: `var-tailored-${seq}`,
    });
    setVariants((prev) => [tailored, ...prev]);
    setJustGenerated(tailored);
  }

  function handleDeleteVariant(id: string) {
    setVariants((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((v) => v.id !== id);
    });
    if (inspectingVariantId === id) setInspectingVariantId(null);
  }

  function handleAddContext(e: React.FormEvent) {
    e.preventDefault();
    const title = draftCtxTitle.trim();
    if (!title) return;
    const seq = nextResumeSeq++;
    const item: CandidateContextItem = {
      id: `ctx-custom-${seq}`,
      category: draftCtxCategory,
      title,
      detail: draftCtxDetail.trim() || "Personal candidate context note.",
      tags: [],
      active: true,
      matchKeywords: title
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3),
      impactWeight: 2,
      updatedAt: "Just now",
    };
    setContextItems((prev) => [item, ...prev]);
    setDraftCtxTitle("");
    setDraftCtxDetail("");
    setAddingContext(false);
  }

  function startEditingContext(item: CandidateContextItem) {
    setEditingCtxId(item.id);
    setEditCtxTitle(item.title);
    setEditCtxDetail(item.detail);
    setEditCtxCategory(item.category);
  }

  function handleSaveContextEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCtxId) return;
    const title = editCtxTitle.trim();
    if (!title) return;
    setContextItems((prev) =>
      prev.map((c) =>
        c.id === editingCtxId
          ? {
              ...c,
              title,
              detail: editCtxDetail.trim() || c.detail,
              category: editCtxCategory,
              updatedAt: "Just now",
            }
          : c
      )
    );
    setEditingCtxId(null);
  }

  // Clean distraction-free document reader & inline editor when inspecting a resume variant
  if (inspectingVariant) {
    return (
      <div className="flex flex-1 flex-col gap-6 pb-10">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3 pt-1 print:hidden">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setInspectingVariantId(null);
                setEditingBullet(null);
                setEditingSkills(false);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftIcon className="size-3.5" />
              All resumes
            </button>
            <span className="hidden font-mono text-[11px] text-muted-foreground/65 sm:inline">
              Click any section to edit
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedBaseId(inspectingVariant.id);
                setInspectingVariantId(null);
                setActiveTab("tailor");
              }}
              className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-primary hover:underline"
            >
              Tailor for role
            </button>
            <button
              type="button"
              onClick={() => handleCopy(inspectingVariant)}
              className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              {copiedId === inspectingVariant.id ? (
                <CheckIcon className="size-3 text-primary" />
              ) : (
                <CopyIcon className="size-3" />
              )}
              {copiedId === inspectingVariant.id ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              onClick={() => handleDownload(inspectingVariant)}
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
          </div>
        </div>

        <article className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <header className="space-y-1.5 border-b border-border/60 pb-5">
            <div className="flex items-baseline justify-between gap-4">
              <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
                {inspectingVariant.name}
              </h1>
              <span className="font-mono text-xs text-muted-foreground">
                {inspectingVariant.version} · {inspectingVariant.updatedAt}
              </span>
            </div>
            <input
              type="text"
              value={inspectingVariant.headline}
              onChange={(e) => {
                const next = e.target.value;
                updateInspectingVariant((v) => ({ ...v, headline: next }));
              }}
              aria-label="Resume headline"
              className="w-full border-b border-transparent bg-transparent pb-0.5 text-sm text-muted-foreground transition-colors hover:border-border/60 focus:border-primary/50 focus:text-foreground focus:outline-none"
            />
            <p className="font-mono text-[11px] text-muted-foreground/80">
              {inspectingVariant.candidateName} ·{" "}
              {inspectingVariant.contactLine}
            </p>
          </header>

          <section className="space-y-2">
            <h2 className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Summary
            </h2>
            <textarea
              value={inspectingVariant.summary}
              onChange={(e) => {
                const next = e.target.value;
                updateInspectingVariant((v) => ({ ...v, summary: next }));
              }}
              rows={3}
              aria-label="Resume summary"
              className="w-full resize-none border-b border-transparent bg-transparent text-sm leading-relaxed text-foreground/90 transition-colors hover:border-border/50 focus:border-primary/40 focus:outline-none"
            />
          </section>

          <section className="space-y-4">
            <h2 className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Experience
            </h2>
            <div className="space-y-5">
              {inspectingVariant.experience.map((exp) => (
                <div key={exp.id} className="space-y-2">
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-sm font-medium text-foreground">
                      {exp.role}{" "}
                      <span className="font-normal text-muted-foreground">
                        · {exp.company}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {exp.period}
                    </span>
                  </div>
                  <ul className="list-disc space-y-1.5 pl-4 text-[13px] leading-relaxed text-muted-foreground">
                    {exp.bullets.map((bullet, idx) => {
                      const isEditing =
                        editingBullet?.expId === exp.id &&
                        editingBullet.idx === idx;
                      return (
                        <li
                          key={`${exp.id}-b-${idx}`}
                          className="group/bullet pr-5"
                        >
                          {isEditing ? (
                            <textarea
                              autoFocus
                              rows={2}
                              value={editingBulletText}
                              onChange={(e) =>
                                setEditingBulletText(e.target.value)
                              }
                              onBlur={() => commitBulletEdit(exp.id, idx)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                  e.preventDefault();
                                  commitBulletEdit(exp.id, idx);
                                } else if (e.key === "Escape") {
                                  setEditingBullet(null);
                                  if (!bullet.trim()) {
                                    handleRemoveBullet(exp.id, idx);
                                  }
                                }
                              }}
                              aria-label="Edit experience bullet"
                              placeholder="Describe measurable impact…"
                              className="w-full resize-none border-b border-primary/50 bg-transparent text-[13px] leading-relaxed text-foreground focus:outline-none"
                            />
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingBullet({ expId: exp.id, idx });
                                  setEditingBulletText(bullet);
                                }}
                                className="flex-1 cursor-text text-left transition-colors hover:text-foreground"
                              >
                                {bullet}
                              </button>
                              <button
                                type="button"
                                aria-label="Remove bullet"
                                onClick={() => handleRemoveBullet(exp.id, idx)}
                                className="mt-0.5 shrink-0 cursor-pointer text-muted-foreground/45 opacity-0 transition-opacity hover:text-foreground group-hover/bullet:opacity-100 focus-visible:opacity-100 print:hidden"
                              >
                                <XIcon className="size-3" />
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    onClick={() => handleAddBullet(exp.id)}
                    className="inline-flex cursor-pointer items-center gap-1 pl-4 font-mono text-[10px] uppercase tracking-wider text-muted-foreground/70 transition-colors hover:text-primary print:hidden"
                  >
                    <PlusIcon className="size-2.5" />
                    Add bullet
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-2 border-t border-border/60 pt-5">
            <h2 className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
              Skills
            </h2>
            {editingSkills ? (
              <input
                autoFocus
                type="text"
                value={editingSkillsText}
                onChange={(e) => setEditingSkillsText(e.target.value)}
                onBlur={commitSkillsEdit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitSkillsEdit();
                  } else if (e.key === "Escape") {
                    setEditingSkills(false);
                  }
                }}
                aria-label="Edit skills"
                placeholder="Comma or dot separated skills…"
                className="w-full border-b border-primary/50 bg-transparent pb-0.5 font-mono text-xs leading-relaxed text-foreground focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingSkillsText(inspectingVariant.skills.join(" · "));
                  setEditingSkills(true);
                }}
                className="w-full cursor-text text-left font-mono text-xs leading-relaxed text-muted-foreground transition-colors hover:text-foreground"
              >
                {inspectingVariant.skills.join(" · ")}
              </button>
            )}
          </section>
        </article>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-6 pb-8">
      {/* Header */}
      <div className="pt-2">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          Resumes
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          Keep base resume variants clean, tailor targeted edits for a role, and
          manage the personal context behind your match scores.
        </p>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 border-b border-border/70">
          <div role="tablist" className="flex items-center gap-6">
            <TabButton
              active={activeTab === "variants"}
              count={variants.length}
              onClick={() => setActiveTab("variants")}
            >
              Variants
            </TabButton>
            <TabButton
              active={activeTab === "tailor"}
              count={checkedTweaks.length}
              onClick={() => setActiveTab("tailor")}
            >
              Tailor
            </TabButton>
            <TabButton
              active={activeTab === "context"}
              count={activeContextCount}
              onClick={() => setActiveTab("context")}
            >
              Context
            </TabButton>
          </div>

          {activeTab === "variants" ? (
            <button
              type="button"
              onClick={() => setNewResumeOpen(true)}
              className="mb-1.5 inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
            >
              <PlusIcon className="size-3" />
              New resume
            </button>
          ) : activeTab === "context" ? (
            <div className="mb-1.5 flex items-center gap-3">
              <Select
                value={contextFilter}
                onValueChange={(v) => {
                  if (v) setContextFilter(v as ContextFilter);
                }}
              >
                <SelectTrigger
                  size="sm"
                  aria-label="Filter context by category"
                  className="h-6 w-32 border-border/60 font-mono text-[10px] uppercase tracking-wider"
                >
                  <span>
                    {contextFilter === "all" ? "All types" : contextFilter}
                  </span>
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="all">All</SelectItem>
                  {CONTEXT_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      <span className="capitalize">{cat}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button
                type="button"
                onClick={() => setAddingContext(true)}
                className="inline-flex cursor-pointer items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground"
              >
                <PlusIcon className="size-3" />
                Add context
              </button>
            </div>
          ) : null}
        </div>

        {/* VARIANTS TAB */}
        {activeTab === "variants" && (
          <Table className="text-[13px]">
            <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
              <TableRow className="hover:bg-transparent">
                <TableHead>Resume</TableHead>
                <TableHead className="w-48 pl-4">Focus</TableHead>
                <TableHead className="w-24 text-right">Version</TableHead>
                <TableHead className="w-28 text-right">Updated</TableHead>
                <TableHead className="w-28 text-right" aria-label="Actions" />
              </TableRow>
            </TableHeader>
            <TableBody className="[&_tr]:border-border/50">
              {variants.map((variant) => (
                <TableRow
                  key={variant.id}
                  className="group hover:bg-muted/25 [&>td]:py-4"
                >
                  <TableCell className="px-0">
                    <button
                      type="button"
                      onClick={() => setInspectingVariantId(variant.id)}
                      className="inline-flex cursor-pointer items-center gap-2 text-left font-medium text-foreground hover:text-primary"
                    >
                      <span>{variant.name}</span>
                      {variant.isDefault ? (
                        <span
                          title="Default resume"
                          className="inline-block size-1.5 shrink-0 rounded-full bg-primary"
                        />
                      ) : null}
                    </button>
                  </TableCell>

                  <TableCell className="pl-4 pr-0 text-xs text-muted-foreground">
                    {variant.lineage
                      ? `Tailored · ${variant.lineage.targetCompany}`
                      : variant.archetype}
                  </TableCell>

                  <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                    {variant.version}
                  </TableCell>

                  <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                    {variant.updatedAt}
                  </TableCell>

                  <TableCell className="px-0 text-right">
                    <span className="inline-flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBaseId(variant.id);
                          setActiveTab("tailor");
                        }}
                        className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-primary"
                      >
                        Tailor
                      </button>
                      <button
                        type="button"
                        aria-label={`Copy ${variant.name}`}
                        title="Copy markdown"
                        onClick={() => handleCopy(variant)}
                        className="cursor-pointer text-muted-foreground/70 hover:text-foreground"
                      >
                        {copiedId === variant.id ? (
                          <CheckIcon className="size-3.5 text-primary" />
                        ) : (
                          <CopyIcon className="size-3.5" />
                        )}
                      </button>
                      {variants.length > 1 ? (
                        <button
                          type="button"
                          aria-label={`Delete ${variant.name}`}
                          onClick={() => handleDeleteVariant(variant.id)}
                          className="cursor-pointer text-muted-foreground/50 opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      ) : null}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {/* TAILOR TAB */}
        {activeTab === "tailor" && (
          <div className="flex flex-col gap-5 pt-2">
            {/* Calm horizontal selection bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[0.15rem] border border-border/70 px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Role
                  </span>
                  <Select
                    value={selectedRole.id}
                    onValueChange={(v) => {
                      if (v) {
                        setSelectedRoleId(v);
                        setSelectedBaseId(null);
                        setJustGenerated(null);
                        setExpandedTweakId(null);
                      }
                    }}
                  >
                    <SelectTrigger size="sm" className="w-60 text-xs">
                      <span className="truncate">
                        {selectedRole.company} · {selectedRole.title}
                      </span>
                    </SelectTrigger>
                    <SelectContent align="start">
                      {TARGET_ROLES.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.company} · {r.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Resume
                  </span>
                  <Select
                    value={activeEntry.variant.id}
                    onValueChange={(v) => {
                      if (v) setSelectedBaseId(v);
                    }}
                  >
                    <SelectTrigger size="sm" className="w-52 text-xs">
                      <span className="truncate">
                        {activeEntry.variant.name}
                        {activeEntry.variant.id === recommendedEntry.variant.id
                          ? " (Best)"
                          : ""}
                      </span>
                    </SelectTrigger>
                    <SelectContent align="start">
                      {rankedVariants.map((entry, idx) => (
                        <SelectItem
                          key={entry.variant.id}
                          value={entry.variant.id}
                        >
                          {entry.variant.name} ({entry.evaluation.overallScore}%
                          {idx === 0 ? " · Best" : ""})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="flex items-baseline gap-1.5 font-mono text-xs tabular-nums">
                  <span className="text-muted-foreground">
                    {activeEntry.evaluation.overallScore}%
                  </span>
                  {projectedScore > activeEntry.evaluation.overallScore ? (
                    <>
                      <span className="text-muted-foreground/50">→</span>
                      <span className="font-medium text-primary">
                        {projectedScore}%
                      </span>
                    </>
                  ) : null}
                </div>

                <button
                  type="button"
                  disabled={checkedTweaks.length === 0}
                  onClick={handleGenerateTailored}
                  className="h-7 cursor-pointer rounded-sm bg-primary px-3 font-mono text-[11px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Generate ({checkedTweaks.length})
                </button>
              </div>
            </div>

            {justGenerated ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/30 pb-2.5 text-xs">
                <span className="text-foreground">
                  Saved{" "}
                  <strong className="font-medium text-primary">
                    {justGenerated.name}
                  </strong>{" "}
                  ({justGenerated.version}) to your variants.
                </span>
                <div className="flex items-center gap-4">
                  <Link
                    href={bagchaseHref.coverLetters({
                      job: resolveCoverLetterJobParam(selectedRole),
                    })}
                    className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground transition-colors hover:text-primary"
                  >
                    Write cover letter →
                  </Link>
                  <button
                    type="button"
                    onClick={() => setInspectingVariantId(justGenerated.id)}
                    className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-primary hover:underline"
                  >
                    Open
                  </button>
                </div>
              </div>
            ) : null}

            {/* Compact, calm 2-column hairline Strengths & Gaps strip */}
            <div className="rounded-[0.15rem] border border-border/60 px-4 py-3.5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
                <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Strengths &amp; Gaps
                </span>
                <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                  <span>
                    Technical{" "}
                    <strong className="font-medium text-foreground">
                      {activeEntry.evaluation.technicalScore}%
                    </strong>
                  </span>
                  <span className="opacity-35">·</span>
                  <span>
                    Scope{" "}
                    <strong className="font-medium text-foreground">
                      {activeEntry.evaluation.scopeScore}%
                    </strong>
                  </span>
                  <span className="opacity-35">·</span>
                  <span>
                    Context{" "}
                    <strong className="font-medium text-foreground">
                      {activeEntry.evaluation.contextScore}%
                    </strong>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
                <div className="space-y-1.5">
                  <span className="block font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground/80">
                    Strengths
                  </span>
                  <ul className="space-y-1.5">
                    {activeEntry.evaluation.strengths.slice(0, 3).map((item) => (
                      <li
                        key={item.id}
                        className="flex items-start gap-2 text-xs leading-relaxed text-foreground/90"
                      >
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                        <span>{item.title}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1.5 md:border-l md:border-border/50 md:pl-6">
                  <span className="block font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground/80">
                    Gaps
                  </span>
                  {activeEntry.evaluation.gaps.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No critical gaps detected for this role.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {activeEntry.evaluation.gaps.slice(0, 3).map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"
                        >
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-500/80" />
                          <span>{item.title}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            {/* Clean expandable checklist of tweaks */}
            <Table className="text-[13px]">
              <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-8" aria-label="Include" />
                  <TableHead>
                    <div className="flex items-center gap-3">
                      <span>Suggested edit</span>
                      <span className="inline-flex items-center gap-2 font-mono text-[10px] font-normal tracking-wider">
                        <button
                          type="button"
                          onClick={() =>
                            setCheckedByRole((prev) => ({
                              ...prev,
                              [selectedRole.id]: selectedRole.tweaks.map(
                                (tw) => tw.id
                              ),
                            }))
                          }
                          className="cursor-pointer text-muted-foreground/80 transition-colors hover:text-primary"
                        >
                          Select all
                        </button>
                        <span className="opacity-35">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            setCheckedByRole((prev) => ({
                              ...prev,
                              [selectedRole.id]: [],
                            }))
                          }
                          className="cursor-pointer text-muted-foreground/80 transition-colors hover:text-foreground"
                        >
                          Clear
                        </button>
                      </span>
                    </div>
                  </TableHead>
                  <TableHead className="w-32 pl-4">Section</TableHead>
                  <TableHead className="w-16 text-right">Lift</TableHead>
                  <TableHead className="w-14 text-right" aria-label="Diff" />
                </TableRow>
              </TableHeader>
              <TableBody className="[&_tr]:border-border/50">
                {selectedRole.tweaks.map((tw) => {
                  const checked = checkedIds.includes(tw.id);
                  const expanded = expandedTweakId === tw.id;
                  return (
                    <React.Fragment key={tw.id}>
                      <TableRow className="hover:bg-muted/25 [&>td]:py-4">
                        <TableCell className="px-0">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            aria-label={`Include ${tw.title}`}
                            onClick={() => handleToggleTweak(tw.id)}
                            className={cn(
                              "flex size-3.5 cursor-pointer items-center justify-center rounded-[3px] border transition-colors",
                              checked
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-input bg-transparent hover:border-primary"
                            )}
                          >
                            {checked ? (
                              <CheckIcon className="size-2.5 stroke-[2.75]" />
                            ) : null}
                          </button>
                        </TableCell>

                        <TableCell className="px-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTweakId(expanded ? null : tw.id)
                            }
                            className="cursor-pointer text-left font-medium text-foreground/95 hover:text-foreground"
                          >
                            {tw.title}
                          </button>
                        </TableCell>

                        <TableCell className="pl-4 pr-0 font-mono text-[11px] text-muted-foreground">
                          {tw.sectionLabel}
                        </TableCell>

                        <TableCell className="px-0 text-right font-mono text-xs tabular-nums text-primary">
                          +{tw.scoreLift}%
                        </TableCell>

                        <TableCell className="px-0 text-right">
                          <button
                            type="button"
                            aria-label={expanded ? "Hide diff" : "Preview diff"}
                            onClick={() =>
                              setExpandedTweakId(expanded ? null : tw.id)
                            }
                            className="inline-flex cursor-pointer items-center gap-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                          >
                            Diff
                            <ChevronDownIcon
                              className={cn(
                                "size-3 transition-transform",
                                expanded && "rotate-180"
                              )}
                            />
                          </button>
                        </TableCell>
                      </TableRow>

                      {expanded ? (
                        <TableRow className="hover:bg-transparent">
                          <TableCell />
                          <TableCell colSpan={4} className="px-0 pt-0 pb-4">
                            <div className="space-y-2 border-l-2 border-primary/40 pl-3.5 text-xs leading-relaxed">
                              <p className="text-muted-foreground line-through decoration-muted-foreground/50">
                                {tw.before}
                              </p>
                              <p className="text-foreground">{tw.after}</p>
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {/* CONTEXT TAB */}
        {activeTab === "context" && (
          <Table className="text-[13px]">
            <TableHeader className="[&_tr]:border-border/60 [&_th]:h-10 [&_th]:px-0 [&_th]:font-mono [&_th]:text-[10px] [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-widest [&_th]:text-muted-foreground/80">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12" aria-label="Active" />
                <TableHead>Context</TableHead>
                <TableHead className="w-28 text-right">Type</TableHead>
                <TableHead className="w-8 text-right" aria-label="Remove" />
              </TableRow>
            </TableHeader>
            <TableBody className="[&_tr]:border-border/50">
              {addingContext ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={4} className="px-0 py-3">
                    <form
                      onSubmit={handleAddContext}
                      className="flex flex-wrap items-center gap-3"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={draftCtxTitle}
                        onChange={(e) => setDraftCtxTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setAddingContext(false);
                        }}
                        placeholder="Title (e.g. Prefer remote-first teams)"
                        className="h-7 min-w-44 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                      />
                      <input
                        type="text"
                        value={draftCtxDetail}
                        onChange={(e) => setDraftCtxDetail(e.target.value)}
                        placeholder="Short note (optional)"
                        className="h-7 min-w-48 flex-1 bg-transparent text-xs text-muted-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                      />
                      <Select
                        value={draftCtxCategory}
                        onValueChange={(v) => {
                          if (v) setDraftCtxCategory(v as ContextCategory);
                        }}
                      >
                        <SelectTrigger size="sm" className="w-28 text-xs">
                          <span className="capitalize">{draftCtxCategory}</span>
                        </SelectTrigger>
                        <SelectContent align="end">
                          {CONTEXT_CATEGORIES.map((cat) => (
                            <SelectItem key={cat} value={cat}>
                              <span className="capitalize">{cat}</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <button
                        type="submit"
                        disabled={!draftCtxTitle.trim()}
                        className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline disabled:opacity-40"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingContext(false)}
                        className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                      >
                        Cancel
                      </button>
                    </form>
                  </TableCell>
                </TableRow>
              ) : null}

              {visibleContextItems.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={4}
                    className="h-20 text-center text-xs text-muted-foreground"
                  >
                    No context items in this category.
                  </TableCell>
                </TableRow>
              ) : (
                visibleContextItems.map((item) => {
                  const isEditing = editingCtxId === item.id;
                  return (
                    <TableRow
                      key={item.id}
                      className={cn(
                        "group hover:bg-muted/25 [&>td]:py-4",
                        !item.active && !isEditing && "opacity-55"
                      )}
                    >
                      {isEditing ? (
                        <TableCell colSpan={4} className="px-0 py-3">
                          <form
                            onSubmit={handleSaveContextEdit}
                            className="flex flex-wrap items-center gap-3"
                          >
                            <input
                              autoFocus
                              type="text"
                              value={editCtxTitle}
                              onChange={(e) => setEditCtxTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setEditingCtxId(null);
                              }}
                              aria-label="Edit context title"
                              className="h-7 min-w-44 flex-1 border-b border-primary/40 bg-transparent text-[13px] font-medium text-foreground focus:outline-none"
                            />
                            <input
                              type="text"
                              value={editCtxDetail}
                              onChange={(e) => setEditCtxDetail(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setEditingCtxId(null);
                              }}
                              aria-label="Edit context detail"
                              className="h-7 min-w-52 flex-1 border-b border-border/60 bg-transparent text-xs text-muted-foreground focus:border-primary/40 focus:text-foreground focus:outline-none"
                            />
                            <Select
                              value={editCtxCategory}
                              onValueChange={(v) => {
                                if (v) setEditCtxCategory(v as ContextCategory);
                              }}
                            >
                              <SelectTrigger size="sm" className="w-28 text-xs">
                                <span className="capitalize">
                                  {editCtxCategory}
                                </span>
                              </SelectTrigger>
                              <SelectContent align="end">
                                {CONTEXT_CATEGORIES.map((cat) => (
                                  <SelectItem key={cat} value={cat}>
                                    <span className="capitalize">{cat}</span>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <button
                              type="submit"
                              disabled={!editCtxTitle.trim()}
                              className="cursor-pointer font-mono text-[11px] font-medium uppercase tracking-wider text-primary hover:underline disabled:opacity-40"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCtxId(null)}
                              className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
                            >
                              Cancel
                            </button>
                          </form>
                        </TableCell>
                      ) : (
                        <>
                          <TableCell className="px-0">
                            <Switch
                              checked={item.active}
                              onCheckedChange={(checked) =>
                                setContextItems((prev) =>
                                  prev.map((c) =>
                                    c.id === item.id
                                      ? { ...c, active: checked }
                                      : c
                                  )
                                )
                              }
                              aria-label={`Toggle ${item.title}`}
                            />
                          </TableCell>
                          <TableCell className="max-w-0 truncate px-0">
                            <button
                              type="button"
                              onClick={() => startEditingContext(item)}
                              title="Click to edit"
                              className="flex w-full cursor-pointer flex-col gap-0.5 text-left"
                            >
                              <span className="truncate font-medium text-foreground transition-colors hover:text-primary">
                                {item.title}
                              </span>
                              <span className="truncate text-xs text-muted-foreground">
                                {item.detail}
                              </span>
                            </button>
                          </TableCell>
                          <TableCell
                            className={cn(
                              "px-0 text-right font-mono text-[10px] uppercase tracking-wider",
                              item.category === "dealbreakers"
                                ? "text-destructive"
                                : "text-muted-foreground"
                            )}
                          >
                            {item.category}
                          </TableCell>
                          <TableCell className="px-0 text-right">
                            <button
                              type="button"
                              aria-label={`Remove ${item.title}`}
                              onClick={() =>
                                setContextItems((prev) =>
                                  prev.filter((c) => c.id !== item.id)
                                )
                              }
                              className="cursor-pointer text-muted-foreground/50 opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <XIcon className="size-3.5" />
                            </button>
                          </TableCell>
                        </>
                      )}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}
      </div>

      <NewResumeDialog
        open={newResumeOpen}
        onOpenChange={setNewResumeOpen}
        onCreate={(created) => {
          setVariants((prev) => [created, ...prev]);
          setInspectingVariantId(created.id);
        }}
      />
    </div>
  );
}
