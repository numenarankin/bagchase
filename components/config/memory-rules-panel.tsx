"use client";

import { useState } from "react";
import {
  CheckIcon,
  PencilIcon,
  PlusIcon,
  ShieldAlertIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { MemoryRuleCategory, MemoryRuleItem } from "@/lib/config/types";
import { cn } from "@/lib/utils";

interface MemoryRulesPanelProps {
  category: MemoryRuleCategory;
  rules: MemoryRuleItem[];
  placeholder: string;
  emptyText: string;
  onAdd: (input: {
    category: MemoryRuleCategory;
    sentiment: "positive" | "negative";
    summary: string;
  }) => Promise<boolean | void> | boolean | void;
  onToggle: (id: string, active: boolean) => Promise<void> | void;
  onEdit: (id: string, summary: string) => Promise<boolean | void> | boolean | void;
  onDelete: (id: string) => Promise<void> | void;
  onPromoteToDealbreaker?: (id: string) => Promise<void> | void;
}

export function MemoryRulesPanel({
  category,
  rules,
  placeholder,
  emptyText,
  onAdd,
  onToggle,
  onEdit,
  onDelete,
  onPromoteToDealbreaker,
}: MemoryRulesPanelProps) {
  const [newSummary, setNewSummary] = useState("");
  const [newSentiment, setNewSentiment] = useState<"positive" | "negative">(
    "positive"
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isVoice = category === "outbound_voice";

  async function handleAdd() {
    const cleaned = newSummary.trim();
    if (!cleaned || submitting) return;
    setSubmitting(true);
    try {
      const ok = await onAdd({
        category,
        sentiment: newSentiment,
        summary: cleaned,
      });
      if (ok !== false) {
        setNewSummary("");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function commitEdit(id: string) {
    const cleaned = editingText.trim();
    if (!cleaned) {
      setEditingId(null);
      return;
    }
    const ok = await onEdit(id, cleaned);
    if (ok !== false) {
      setEditingId(null);
    }
  }

  function formatOrigin(rule: MemoryRuleItem): string {
    if (rule.origin === "draft_edit") {
      return `Learned from ${rule.evidenceCount} draft edit${rule.evidenceCount === 1 ? "" : "s"}`;
    }
    if (rule.origin === "job_feedback") {
      return `Learned from ${rule.evidenceCount} job rating${rule.evidenceCount === 1 ? "" : "s"}`;
    }
    if (rule.evidenceCount > 1) {
      return `${rule.source} · ${rule.evidenceCount} signals`;
    }
    return rule.source;
  }

  return (
    <div className="space-y-3">
      <div className="divide-y divide-border/50 rounded-[0.15rem] border border-border/70">
        {rules.length === 0 ? (
          <div className="px-3 py-4 text-[12.5px] text-muted-foreground">
            {emptyText}
          </div>
        ) : (
          rules.map((rule) => {
            const isEditing = editingId === rule.id;
            const canPromote =
              !isVoice &&
              Boolean(onPromoteToDealbreaker) &&
              rule.sentiment === "negative" &&
              rule.evidenceCount >= 3 &&
              rule.active;

            return (
              <div
                key={rule.id}
                className="flex items-start justify-between gap-3 px-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Switch
                    checked={rule.active}
                    onCheckedChange={(checked) => onToggle(rule.id, checked)}
                    aria-label={`Toggle memory rule ${rule.summary}`}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void commitEdit(rule.id);
                            } else if (e.key === "Escape") {
                              setEditingId(null);
                            }
                          }}
                          className="h-7 rounded-[0.15rem] border-border/70 text-[12.5px]"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => void commitEdit(rule.id)}
                          aria-label="Save edit"
                          className="cursor-pointer p-1 text-primary hover:opacity-80"
                        >
                          <CheckIcon className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="Cancel edit"
                          className="cursor-pointer p-1 text-muted-foreground hover:text-foreground"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "text-[13px] leading-snug",
                          !rule.active && "text-muted-foreground line-through"
                        )}
                      >
                        {rule.summary}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      <span
                        className={
                          rule.sentiment === "positive"
                            ? "text-primary"
                            : "text-destructive"
                        }
                      >
                        {isVoice
                          ? rule.sentiment === "positive"
                            ? "Do"
                            : "Don't"
                          : rule.sentiment === "positive"
                            ? "+ Boost"
                            : "− Penalty"}
                      </span>
                      <span>·</span>
                      <span>{formatOrigin(rule)}</span>
                      {canPromote && onPromoteToDealbreaker ? (
                        <button
                          type="button"
                          onClick={() => void onPromoteToDealbreaker(rule.id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-[0.15rem] border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive hover:bg-destructive/15"
                        >
                          <ShieldAlertIcon className="size-2.5" />
                          Promote to Dealbreaker
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {!isEditing ? (
                    <button
                      type="button"
                      aria-label={`Edit rule ${rule.summary}`}
                      onClick={() => {
                        setEditingId(rule.id);
                        setEditingText(rule.summary);
                      }}
                      className="cursor-pointer p-1 text-muted-foreground hover:text-foreground"
                    >
                      <PencilIcon className="size-3.5" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Delete memory rule ${rule.summary}`}
                    onClick={() => void onDelete(rule.id)}
                    className="cursor-pointer p-1 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={newSummary}
          onChange={(e) => setNewSummary(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void handleAdd();
            }
          }}
          placeholder={placeholder}
          className="h-8 min-w-[240px] flex-1 rounded-[0.15rem] border-border/70 text-[13px]"
        />
        <div
          role="radiogroup"
          aria-label="Rule sentiment"
          className="inline-flex items-center gap-1"
        >
          {(["positive", "negative"] as const).map((sentiment) => {
            const active = newSentiment === sentiment;
            return (
              <button
                key={sentiment}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setNewSentiment(sentiment)}
                className={cn(
                  "cursor-pointer rounded-[0.15rem] border px-2.5 py-1 font-mono text-[11px] transition-colors",
                  active
                    ? "border-primary/70 bg-primary/10 font-medium text-primary"
                    : "border-border/70 text-muted-foreground hover:text-foreground"
                )}
              >
                {isVoice
                  ? sentiment === "positive"
                    ? "Do"
                    : "Don't"
                  : sentiment === "positive"
                    ? "+ Boost"
                    : "− Penalty"}
              </button>
            );
          })}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleAdd()}
          disabled={!newSummary.trim() || submitting}
          className="h-8 rounded-[0.15rem] border-border/70 font-mono text-[11px]"
        >
          <PlusIcon className="mr-1 size-3" />
          Add rule
        </Button>
      </div>
    </div>
  );
}
