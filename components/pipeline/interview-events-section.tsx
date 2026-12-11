"use client";

import { useState } from "react";
import {
  Calendar,
  Check,
  Copy01,
  Edit03,
  LinkExternal01,
  Plus,
  Trash01,
} from "@untitledui/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import {
  INTERVIEW_ROUND_TYPE_OPTIONS,
  INTERVIEW_STATUS_OPTIONS,
  type InterviewEvent,
  type InterviewEventStatus,
  type InterviewRoundType,
} from "@/lib/pipeline/types";

interface InterviewEventsSectionProps {
  opportunityId: string;
  events: InterviewEvent[];
  onEventsChange: (nextEvents: InterviewEvent[]) => void;
  onAnnounce: (msg: string) => void;
}

function toLocalDatetimeInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function InterviewEventsSection({
  opportunityId,
  events,
  onEventsChange,
  onAnnounce,
}: InterviewEventsSectionProps) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [roundType, setRoundType] = useState<InterviewRoundType>("executive");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("45");
  const [interviewerNames, setInterviewerNames] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [prepNotes, setPrepNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const [prepLoadingId, setPrepLoadingId] = useState<string | null>(null);
  const [expandedBriefId, setExpandedBriefId] = useState<string | null>(null);
  const [copiedBriefId, setCopiedBriefId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function resetForm() {
    setTitle("");
    setRoundType("executive");
    setScheduledLocal("");
    setDurationMinutes("45");
    setInterviewerNames("");
    setMeetingUrl("");
    setPrepNotes("");
    setAdding(false);
    setEditingId(null);
    setErrorMsg(null);
  }

  function startEdit(ev: InterviewEvent) {
    setEditingId(ev.id);
    setAdding(false);
    setTitle(ev.title);
    setRoundType(ev.roundType);
    setScheduledLocal(toLocalDatetimeInputValue(ev.scheduledAt));
    setDurationMinutes(String(ev.durationMinutes || 45));
    setInterviewerNames(
      ev.interviewers
        .map((i) => (i.title ? `${i.name} (${i.title})` : i.name))
        .join(", ")
    );
    setMeetingUrl(ev.meetingUrl ?? "");
    setPrepNotes(ev.prepNotes ?? "");
    setErrorMsg(null);
  }

  function parseInterviewersInput(raw: string) {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => {
        const match = entry.match(/^(.+?)\s*\((.+)\)$/);
        if (match) {
          return { name: match[1].trim(), title: match[2].trim() };
        }
        return { name: entry };
      });
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || saving) return;

    setSaving(true);
    setErrorMsg(null);

    const rawUrl = meetingUrl.trim();
    const normalizedMeetingUrl = rawUrl
      ? /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : `https://${rawUrl}`
      : null;

    const scheduledAt = scheduledLocal
      ? new Date(scheduledLocal).toISOString()
      : null;
    const payload = {
      title: trimmedTitle,
      roundType,
      scheduledAt,
      durationMinutes: Math.max(15, Number.parseInt(durationMinutes, 10) || 45),
      interviewers: parseInterviewersInput(interviewerNames),
      meetingUrl: normalizedMeetingUrl,
      prepNotes: prepNotes.trim(),
    };

    try {
      const url = editingId
        ? `/api/opportunities/${opportunityId}/interviews/${editingId}`
        : `/api/opportunities/${opportunityId}/interviews`;
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        interview?: InterviewEvent;
        error?: string;
      };

      if (!res.ok || !data.interview) {
        setErrorMsg(data.error || "Could not save interview round.");
        setSaving(false);
        return;
      }

      if (editingId) {
        onEventsChange(
          events.map((ev) => (ev.id === editingId ? data.interview! : ev))
        );
        onAnnounce(`Updated interview round "${data.interview.title}"`);
      } else {
        onEventsChange([...events, data.interview]);
        onAnnounce(`Added interview round "${data.interview.title}"`);
      }
      resetForm();
    } catch {
      setErrorMsg("Network error saving interview round.");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(
    eventId: string,
    status: InterviewEventStatus
  ) {
    const prev = events;
    setErrorMsg(null);
    onEventsChange(
      events.map((ev) => (ev.id === eventId ? { ...ev, status } : ev))
    );
    try {
      const res = await fetch(
        `/api/opportunities/${opportunityId}/interviews/${eventId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        interview?: InterviewEvent;
        error?: string;
      };
      if (!res.ok || !data.interview) {
        onEventsChange(prev);
        setErrorMsg(data.error || "Could not update interview status.");
        return;
      }
      onEventsChange(
        prev.map((ev) => (ev.id === eventId ? data.interview! : ev))
      );
    } catch {
      onEventsChange(prev);
      setErrorMsg("Network error updating interview status.");
    }
  }

  async function handleDelete(eventId: string) {
    const prev = events;
    setErrorMsg(null);
    onEventsChange(events.filter((ev) => ev.id !== eventId));
    try {
      const res = await fetch(
        `/api/opportunities/${opportunityId}/interviews/${eventId}`,
        { method: "DELETE" }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onEventsChange(prev);
        setErrorMsg(data.error || "Could not delete interview round.");
      } else {
        onAnnounce("Removed interview round");
      }
    } catch {
      onEventsChange(prev);
      setErrorMsg("Network error deleting interview round.");
    }
  }

  async function handleGeneratePrepBrief(eventId: string) {
    setPrepLoadingId(eventId);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/opportunities/${opportunityId}/interviews/${eventId}/prep`,
        { method: "POST" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        interview?: InterviewEvent;
        error?: string;
      };
      if (!res.ok || !data.interview) {
        setErrorMsg(data.error || "Failed to generate prep brief.");
        return;
      }
      onEventsChange(
        events.map((ev) => (ev.id === eventId ? data.interview! : ev))
      );
      setExpandedBriefId(eventId);
      onAnnounce("Generated Orion interview prep brief");
    } catch {
      setErrorMsg("Network error generating prep brief.");
    } finally {
      setPrepLoadingId(null);
    }
  }

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <Calendar className="size-3.5" strokeWidth={1.7} />
          <span>Interview Rounds ({events.length})</span>
        </h3>
        {!adding && !editingId && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setAdding(true);
            }}
            className="inline-flex cursor-pointer items-center gap-0.5 text-xs font-medium text-primary hover:underline"
          >
            <Plus className="size-3" strokeWidth={2} />
            <span>Add round</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {errorMsg}
        </div>
      )}

      {(adding || editingId) && (
        <form
          onSubmit={handleSaveForm}
          className="space-y-2 rounded-lg border border-border bg-card/70 p-3 text-xs"
        >
          <input
            type="text"
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Round title (e.g. Executive 1:1 with CEO)"
            className="h-7 w-full rounded-sm border border-input bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />

          <div className="grid grid-cols-2 gap-2">
            <Select
              value={roundType}
              onValueChange={(v) => {
                if (v) setRoundType(v as InterviewRoundType);
              }}
            >
              <SelectTrigger size="sm" className="h-7 w-full text-xs">
                <SelectValue>
                  {INTERVIEW_ROUND_TYPE_OPTIONS.find(
                    (o) => o.value === roundType
                  )?.label ?? roundType}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {INTERVIEW_ROUND_TYPE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <input
              type="number"
              min={15}
              max={480}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              placeholder="Minutes"
              aria-label="Duration in minutes"
              className="h-7 w-full rounded-sm border border-input bg-background px-2 font-mono text-xs text-foreground focus:border-ring focus:outline-none"
            />
          </div>

          <input
            type="datetime-local"
            value={scheduledLocal}
            onChange={(e) => setScheduledLocal(e.target.value)}
            aria-label="Scheduled date and time"
            className="h-7 w-full rounded-sm border border-input bg-background px-2 font-mono text-[11px] text-foreground focus:border-ring focus:outline-none"
          />

          <input
            type="text"
            value={interviewerNames}
            onChange={(e) => setInterviewerNames(e.target.value)}
            placeholder="Interviewers (e.g. Jane Doe (CEO), Alex Smith (CoS))"
            className="h-7 w-full rounded-sm border border-input bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />

          <input
            type="text"
            inputMode="url"
            value={meetingUrl}
            onChange={(e) => setMeetingUrl(e.target.value)}
            placeholder="Meeting URL (Zoom / Meet, optional)"
            className="h-7 w-full rounded-sm border border-input bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />

          <textarea
            rows={2}
            value={prepNotes}
            onChange={(e) => setPrepNotes(e.target.value)}
            placeholder="Round focus, questions, or debrief notes..."
            className="w-full rounded-sm border border-input bg-background p-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />

          <div className="flex items-center justify-end gap-1.5">
            <Button type="button" variant="ghost" size="xs" onClick={resetForm}>
              Cancel
            </Button>
            <Button type="submit" size="xs" disabled={!title.trim() || saving}>
              {saving ? "Saving..." : editingId ? "Save round" : "Add round"}
            </Button>
          </div>
        </form>
      )}

      {events.length === 0 && !adding ? (
        <p className="text-xs text-muted-foreground">
          No interview rounds logged yet.
        </p>
      ) : (
        <div className="space-y-2">
          {events.map((ev) => {
            const isGenerating = prepLoadingId === ev.id;
            const briefExpanded = expandedBriefId === ev.id;
            return (
              <div
                key={ev.id}
                className="space-y-2 rounded-lg border border-border/80 bg-card/50 p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">
                        {ev.title}
                      </span>
                      <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {ev.durationMinutes}m
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {ev.scheduledLabel}
                      {ev.interviewers.length > 0 && (
                        <>
                          {" · "}
                          {ev.interviewers.map((i) => i.name).join(", ")}
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Select
                      value={ev.status}
                      onValueChange={(v) => {
                        if (v)
                          handleStatusChange(ev.id, v as InterviewEventStatus);
                      }}
                    >
                      <SelectTrigger
                        size="sm"
                        className="h-6 w-24 px-1.5 text-[10px]"
                      >
                        <SelectValue>
                          {INTERVIEW_STATUS_OPTIONS.find(
                            (st) => st.value === ev.status
                          )?.label ?? ev.status}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {INTERVIEW_STATUS_OPTIONS.map((st) => (
                          <SelectItem key={st.value} value={st.value}>
                            {st.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <button
                      type="button"
                      onClick={() => startEdit(ev)}
                      aria-label={`Edit ${ev.title}`}
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <Edit03 className="size-3" strokeWidth={1.7} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ev.id)}
                      aria-label={`Delete ${ev.title}`}
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash01 className="size-3" strokeWidth={1.7} />
                    </button>
                  </div>
                </div>

                {ev.prepNotes && (
                  <p className="rounded bg-muted/40 px-2 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
                    {ev.prepNotes}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={isGenerating}
                      onClick={() => handleGeneratePrepBrief(ev.id)}
                      className="h-6 gap-1 px-2 text-[11px]"
                    >
                      <SparkleIcon className="size-3 text-primary" />
                      <span>
                        {isGenerating
                          ? "Generating brief..."
                          : ev.orionBriefMarkdown
                            ? "Regenerate Prep Brief"
                            : "Generate Prep Brief"}
                      </span>
                    </Button>

                    {ev.orionBriefMarkdown && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBriefId(briefExpanded ? null : ev.id)
                        }
                        className="cursor-pointer text-[11px] font-medium text-primary hover:underline"
                      >
                        {briefExpanded ? "Hide brief" : "View brief"}
                      </button>
                    )}
                  </div>

                  {ev.meetingUrl && (
                    <a
                      href={ev.meetingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[11px] text-primary hover:underline"
                    >
                      <span>Join</span>
                      <LinkExternal01 className="size-3" strokeWidth={1.7} />
                    </a>
                  )}
                </div>

                {ev.orionBriefMarkdown && briefExpanded && (
                  <div className="space-y-1.5 rounded-md border border-primary/25 bg-background/80 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-primary">
                        Orion Deep Prep Brief
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard
                            ?.writeText(ev.orionBriefMarkdown ?? "")
                            .catch(() => {});
                          setCopiedBriefId(ev.id);
                          window.setTimeout(() => setCopiedBriefId(null), 1500);
                        }}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {copiedBriefId === ev.id ? (
                          <>
                            <Check className="size-3 text-primary" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy01 className="size-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="max-h-64 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-foreground/90">
                      {ev.orionBriefMarkdown}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
