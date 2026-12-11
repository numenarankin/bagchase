"use client";

import { useState } from "react";
import {
  CheckIcon,
  Loader2Icon,
  PlusIcon,
  RefreshCwIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { DreamJobRubric } from "@/lib/config/types";
import { cn } from "@/lib/utils";

interface DreamJobCardProps {
  prompt: string;
  rubric: DreamJobRubric;
  hasEmbedding?: boolean;
  configVersion: number;
  onPromptChange: (nextPrompt: string) => void;
  onRubricChange: (nextRubric: DreamJobRubric) => void;
  onDistillComplete: (result: {
    rubric: DreamJobRubric;
    hasEmbedding: boolean;
    configVersion?: number;
    mode?: string;
    warning?: string;
  }) => void;
}

const RUBRIC_BUCKETS: {
  key: keyof DreamJobRubric;
  label: string;
  placeholder: string;
  tone: "positive" | "default" | "negative" | "mono";
}[] = [
  {
    key: "mustHaves",
    label: "Must-haves",
    placeholder: "e.g. 100% US Remote, W-2 + Healthcare",
    tone: "positive",
  },
  {
    key: "idealTraits",
    label: "Ideal traits",
    placeholder: "e.g. 1:1 Founder/CEO support, high trust",
    tone: "default",
  },
  {
    key: "redFlags",
    label: "Red flags",
    placeholder: "e.g. VA agency, 1099 without benefits",
    tone: "negative",
  },
  {
    key: "searchQueries",
    label: "Search queries",
    placeholder: "e.g. Remote Executive Assistant W-2 benefits",
    tone: "mono",
  },
];

export function DreamJobCard({
  prompt,
  rubric,
  hasEmbedding = false,
  configVersion,
  onPromptChange,
  onRubricChange,
  onDistillComplete,
}: DreamJobCardProps) {
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<keyof DreamJobRubric, string>>({
    mustHaves: "",
    idealTraits: "",
    redFlags: "",
    searchQueries: "",
  });

  async function handleAnalyze() {
    const cleaned = prompt.trim();
    if (cleaned.length < 10) {
      setWarningMessage(
        "Write at least a sentence describing your ideal role before analyzing."
      );
      return;
    }

    setAnalyzing(true);
    setStatusMessage(null);
    setWarningMessage(null);

    try {
      const res = await fetch("/api/config/dream-job", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dreamJobPrompt: cleaned }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        rubric?: DreamJobRubric;
        hasEmbedding?: boolean;
        configVersion?: number;
        mode?: string;
        warning?: string;
        error?: string;
      };

      if (!res.ok || !data.rubric) {
        setWarningMessage(
          data.error ||
            `Could not analyze Dream Job prompt right now (HTTP ${res.status}).`
        );
        return;
      }

      onDistillComplete({
        rubric: data.rubric,
        hasEmbedding: Boolean(data.hasEmbedding),
        configVersion: data.configVersion,
        mode: data.mode,
        warning: data.warning,
      });

      setStatusMessage(
        data.mode === "openrouter"
          ? `Rubric distilled${data.hasEmbedding ? " & embedded (1536d)" : ""}`
          : "Starter rubric distilled (fallback mode)"
      );
      if (data.warning) {
        setWarningMessage(data.warning);
      }
    } catch {
      setWarningMessage("Network error while analyzing Dream Job prompt.");
    } finally {
      setAnalyzing(false);
    }
  }

  function addChip(key: keyof DreamJobRubric) {
    const value = drafts[key].trim();
    if (!value) return;
    if (rubric[key].some((item) => item.toLowerCase() === value.toLowerCase())) {
      setDrafts((prev) => ({ ...prev, [key]: "" }));
      return;
    }
    onRubricChange({
      ...rubric,
      [key]: [...rubric[key], value],
    });
    setDrafts((prev) => ({ ...prev, [key]: "" }));
  }

  function removeChip(key: keyof DreamJobRubric, value: string) {
    onRubricChange({
      ...rubric,
      [key]: rubric[key].filter((item) => item !== value),
    });
  }

  const totalChips =
    rubric.mustHaves.length +
    rubric.idealTraits.length +
    rubric.redFlags.length +
    rubric.searchQueries.length;

  return (
    <section
      aria-label="My Dream Job"
      className="rounded-[0.15rem] border border-primary/30 bg-card/70 p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <SparklesIcon className="size-4 text-primary" />
            <h2 className="font-heading text-[15px] font-semibold tracking-tight text-foreground">
              My Dream Job
            </h2>
            <span className="rounded-[0.15rem] border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              v{configVersion}
            </span>
            {hasEmbedding ? (
              <span className="inline-flex items-center gap-1 rounded-[0.15rem] border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-primary">
                <CheckIcon className="size-2.5" />
                pgvector embedded
              </span>
            ) : null}
          </div>
          <p className="max-w-2xl text-[12.5px] leading-relaxed text-muted-foreground">
            Describe your ideal role in plain English. BagChase distills this
            into transparent must-haves, red flags, search queries, and a
            semantic vector used across ATS, LinkedIn Jobs, and Exa discovery.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={handleAnalyze}
            disabled={analyzing || prompt.trim().length < 10}
            className="h-8 rounded-[0.15rem] font-mono text-[11px]"
          >
            {analyzing ? (
              <>
                <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                Analyzing…
              </>
            ) : (
              <>
                <RefreshCwIcon className="mr-1.5 size-3" />
                {totalChips > 0 ? "Re-analyze" : "Save & Analyze"}
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="mt-3.5 space-y-3">
        <Textarea
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          rows={4}
          aria-label="My Dream Job prompt"
          placeholder="e.g. 100% US remote W-2 full-time Executive Assistant supporting a founder or C-suite exec, $95,000–$130,000+ with medical/dental/vision benefits, direct hire only (no VA/staffing agencies)..."
          className="rounded-[0.15rem] border-border/70 bg-background/60 text-[13px] leading-relaxed"
        />

        {statusMessage ? (
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-primary">
            <CheckIcon className="size-3.5" />
            <span>{statusMessage}</span>
          </div>
        ) : null}

        {warningMessage ? (
          <div className="rounded-[0.15rem] border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
            {warningMessage}
          </div>
        ) : null}

        {/* Distilled Editable Rubric List Cards (2x2 Grid) */}
        <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-2">
          {RUBRIC_BUCKETS.map((bucket) => {
            const items = rubric[bucket.key];
            return (
              <div
                key={bucket.key}
                className="flex flex-col justify-between gap-2.5 rounded-[0.15rem] border border-border/70 bg-background/40 p-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          bucket.tone === "positive" && "bg-primary",
                          bucket.tone === "negative" && "bg-destructive",
                          bucket.tone === "mono" && "bg-violet-500",
                          bucket.tone === "default" && "bg-sky-500"
                        )}
                      />
                      <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                        {bucket.label}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground/80">
                      {items.length}
                    </span>
                  </div>
                  {items.length === 0 ? (
                    <div className="rounded-[0.15rem] border border-dashed border-border/60 px-2.5 py-2 font-mono text-[11px] text-muted-foreground/70">
                      None yet — click Re-analyze or add manually
                    </div>
                  ) : (
                    <ul className="divide-y divide-border/50 rounded-[0.15rem] border border-border/60 bg-background/70">
                      {items.map((item) => (
                        <li
                          key={item}
                          className="flex items-start justify-between gap-2 px-2.5 py-1.5 text-[12px] leading-snug"
                        >
                          <span
                            className={cn(
                              "text-foreground",
                              bucket.tone === "mono" && "font-mono text-[11px]"
                            )}
                          >
                            {item}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${item}`}
                            onClick={() => removeChip(bucket.key, item)}
                            className="mt-0.5 shrink-0 cursor-pointer text-muted-foreground transition-colors hover:text-destructive"
                          >
                            <XIcon className="size-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <Input
                    value={drafts[bucket.key]}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [bucket.key]: e.target.value,
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addChip(bucket.key);
                      }
                    }}
                    placeholder={bucket.placeholder}
                    className="h-7 rounded-[0.15rem] border-border/60 text-[12px]"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addChip(bucket.key)}
                    disabled={!drafts[bucket.key].trim()}
                    aria-label={`Add to ${bucket.label}`}
                    className="h-7 shrink-0 rounded-[0.15rem] border-border/70 px-2 font-mono text-[10px]"
                  >
                    <PlusIcon className="size-3" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
