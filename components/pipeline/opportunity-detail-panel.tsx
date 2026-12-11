"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Bell01,
  Check,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy01,
  Edit03,
  File02,
  LinkExternal01,
  Mail01,
  Plus,
  Send01,
  Share07,
  Trash01,
  UserPlus01,
  XClose,
} from "@untitledui/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import {
  CONTACT_PERSONA_OPTIONS,
  COVER_LETTER_STATUSES,
  EMPLOYMENT_TYPE_OPTIONS,
  formatCompRange,
  HEALTHCARE_STATUS_OPTIONS,
  PIPELINE_COLUMNS,
  PRIORITY_LEVELS,
  REMOTE_STATUSES,
  REMOTE_VERIFICATION_OPTIONS,
  type ContactPersona,
  type CoverLetterStatus,
  type EmploymentTypeKind,
  type HealthcareCoverageStatus,
  type KanbanStage,
  type PipelineActivity,
  type PipelineCard,
  type PipelineSubtask,
  type PriorityLevel,
  type RemoteStatus,
  type RemoteVerificationStatus,
  type ResumeVariantOption,
  type SearchTrack,
} from "@/lib/pipeline/types";
import {
  CompanyMonogram,
  ConnectionTierBadge,
  EaVerificationBadges,
  HunterStatusBadge,
  matchScoreClass,
  PriorityMark,
  StageMark,
} from "@/components/pipeline/stage-icons";
import { InterviewEventsSection } from "@/components/pipeline/interview-events-section";

const FOLLOW_UP_PRESETS = ["Tomorrow", "In 2d", "Next Mon"] as const;
type FollowUpPreset = (typeof FOLLOW_UP_PRESETS)[number];

interface SearchableContact {
  id: string;
  name: string;
  title: string;
  company: string;
  email: string | null;
  connection_tier: string;
}

interface SearchableThread {
  id: string;
  opportunityId: string | null;
  subject: string;
  snippet: string;
  fromName: string;
  fromEmail: string;
  lastMessageLabel: string;
}

function OpportunityDetailContent({
  card,
  tracks,
  resumeVariants,
  onClose,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
  onReplaceCard,
  onUpdateCard,
  onDeleteCard,
  onAnnounce,
  reducedMotion,
}: {
  card: PipelineCard;
  tracks: SearchTrack[];
  resumeVariants: ResumeVariantOption[];
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onReplaceCard: (nextCard: PipelineCard) => void;
  onUpdateCard: (cardId: string, updater: (prev: PipelineCard) => PipelineCard) => void;
  onDeleteCard: (cardId: string) => Promise<void>;
  onAnnounce: (msg: string) => void;
  reducedMotion: boolean;
}) {
  const [statusBanner, setStatusBanner] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Inline edits
  const [editingRole, setEditingRole] = useState(false);
  const [roleDraft, setRoleDraft] = useState(card.role);
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationDraft, setLocationDraft] = useState(card.location);
  const [editingUrl, setEditingUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState(card.jobUrl);
  const [editingComp, setEditingComp] = useState(false);
  const [minCompDraft, setMinCompDraft] = useState(
    card.salaryMinUsd ? String(card.salaryMinUsd) : ""
  );
  const [maxCompDraft, setMaxCompDraft] = useState(
    card.salaryMaxUsd ? String(card.salaryMaxUsd) : ""
  );

  // Tags
  const [newTag, setNewTag] = useState("");
  const [addingTag, setAddingTag] = useState(false);

  // Follow-up
  const [newFollowUp, setNewFollowUp] = useState("");
  const [newFollowUpPreset, setNewFollowUpPreset] =
    useState<FollowUpPreset>("Tomorrow");
  const [newFollowUpCustomDate, setNewFollowUpCustomDate] = useState("");
  const [addingFollowUp, setAddingFollowUp] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleCustomDate, setRescheduleCustomDate] = useState("");

  // Enrich decision makers
  const [enriching, setEnriching] = useState(false);

  // Contacts CRUD
  const [contactPickerOpen, setContactPickerOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [availableContacts, setAvailableContacts] = useState<SearchableContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [contactPickerError, setContactPickerError] = useState<string | null>(null);
  const [creatingContactMode, setCreatingContactMode] = useState(false);
  const [creatingContact, setCreatingContact] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactTitle, setNewContactTitle] = useState("");
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactPersona, setNewContactPersona] =
    useState<ContactPersona>("hiring_manager");

  // Gmail Threads CRUD
  const [threadPickerOpen, setThreadPickerOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState("");
  const [availableThreads, setAvailableThreads] = useState<SearchableThread[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [threadPickerError, setThreadPickerError] = useState<string | null>(null);

  // Subtasks CRUD
  const [newSubtask, setNewSubtask] = useState("");
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [subtaskTitleDraft, setSubtaskTitleDraft] = useState("");

  // Notes CRUD
  const [newNote, setNewNote] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteMessageDraft, setNoteMessageDraft] = useState("");

  const currentTrack = tracks.find((t) => t.key === card.trackKey);

  async function patchOpportunity(
    body: Record<string, unknown>,
    optimisticUpdater?: (prev: PipelineCard) => PipelineCard,
    announceText?: string
  ) {
    const snapshot = card;
    if (optimisticUpdater) {
      onUpdateCard(card.id, optimisticUpdater);
    }
    try {
      const res = await fetch(`/api/opportunities/${card.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        card?: PipelineCard;
        error?: string;
      };
      if (!res.ok || !data.card) {
        onReplaceCard(snapshot);
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not save changes.",
        });
        return;
      }
      setStatusBanner(null);
      onReplaceCard(data.card);
      if (announceText) onAnnounce(announceText);
    } catch {
      onReplaceCard(snapshot);
      setStatusBanner({ tone: "error", text: "Network error saving changes." });
    }
  }

  function commitRoleEdit() {
    const trimmed = roleDraft.trim();
    setEditingRole(false);
    if (trimmed && trimmed !== card.role) {
      void patchOpportunity(
        { role: trimmed },
        (prev) => ({ ...prev, role: trimmed, lastActivityLabel: "Just now" }),
        `Updated role title to ${trimmed}`
      );
    } else {
      setRoleDraft(card.role);
    }
  }

  function commitLocationEdit() {
    const trimmed = locationDraft.trim();
    setEditingLocation(false);
    if (trimmed && trimmed !== card.location) {
      void patchOpportunity(
        { location: trimmed },
        (prev) => ({ ...prev, location: trimmed, lastActivityLabel: "Just now" }),
        `Updated location to ${trimmed}`
      );
    } else {
      setLocationDraft(card.location);
    }
  }

  function commitUrlEdit() {
    const trimmed = urlDraft.trim();
    setEditingUrl(false);
    if (trimmed !== card.jobUrl) {
      const normalized =
        trimmed && !/^https?:\/\//i.test(trimmed)
          ? `https://${trimmed}`
          : trimmed;
      void patchOpportunity(
        { jobUrl: normalized },
        (prev) => ({ ...prev, jobUrl: normalized }),
        "Updated job listing URL"
      );
    }
  }

  function commitCompEdit(e?: React.FormEvent) {
    e?.preventDefault();
    const parsedMin = minCompDraft.trim()
      ? Number.parseInt(minCompDraft.replace(/[^0-9]/g, ""), 10)
      : null;
    const parsedMax = maxCompDraft.trim()
      ? Number.parseInt(maxCompDraft.replace(/[^0-9]/g, ""), 10)
      : null;

    const salaryMinUsd =
      parsedMin !== null && Number.isFinite(parsedMin) && parsedMin > 0
        ? parsedMin
        : null;
    const salaryMaxUsd =
      parsedMax !== null && Number.isFinite(parsedMax) && parsedMax > 0
        ? Math.max(salaryMinUsd ?? 0, parsedMax)
        : null;
    const targetCompUsd =
      salaryMinUsd && salaryMaxUsd
        ? Math.round((salaryMinUsd + salaryMaxUsd) / 2)
        : salaryMinUsd ?? salaryMaxUsd;

    setEditingComp(false);
    void patchOpportunity(
      { salaryMinUsd, salaryMaxUsd, targetCompUsd },
      (prev) => ({
        ...prev,
        salaryMinUsd,
        salaryMaxUsd,
        targetCompUsd,
        salaryMin: salaryMinUsd ?? 0,
        salaryMax: salaryMaxUsd ?? 0,
        targetComp: targetCompUsd ?? 0,
      }),
      `Updated compensation to ${formatCompRange(salaryMinUsd, salaryMaxUsd)}`
    );
  }

  function handleAddTag(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newTag.trim();
    if (!trimmed) return;
    if (card.tags.includes(trimmed)) {
      setNewTag("");
      setAddingTag(false);
      return;
    }
    const nextTags = [...card.tags, trimmed];
    setNewTag("");
    setAddingTag(false);
    void patchOpportunity({ tags: nextTags }, (prev) => ({
      ...prev,
      tags: nextTags,
    }));
  }

  function handleRemoveTag(tag: string) {
    const nextTags = card.tags.filter((t) => t !== tag);
    void patchOpportunity({ tags: nextTags }, (prev) => ({
      ...prev,
      tags: nextTags,
    }));
  }

  function handleCopyLink() {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/pipeline?card=${card.id}`
        : `/pipeline?card=${card.id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    onAnnounce(`Copied link for ${card.company} ${card.role}`);
    window.setTimeout(() => setCopied(false), 1800);
  }

  async function handleEnrichDecisionMakers() {
    if (enriching) return;
    setEnriching(true);
    setStatusBanner({
      tone: "info",
      text: `Searching decision-makers & affinities at ${card.company}...`,
    });

    try {
      const res = await fetch("/api/network/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: card.id,
          company: card.company,
          companyDomain: card.companyDomain,
          role: card.role,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        count?: number;
        discoveredCount?: number;
      };

      if (!res.ok) {
        setStatusBanner({
          tone: "error",
          text:
            payload.error ||
            "Decision-maker discovery is not configured yet (check EXA_API_KEY / HUNTER_API_KEY).",
        });
        setEnriching(false);
        return;
      }

      // Refresh opportunity to pull any newly linked contacts/scores
      const refreshed = await fetch(`/api/opportunities/${card.id}`);
      if (refreshed.ok) {
        const refreshedData = (await refreshed.json()) as {
          card?: PipelineCard;
        };
        if (refreshedData.card) onReplaceCard(refreshedData.card);
      }

      const found = payload.discoveredCount ?? payload.count;
      setStatusBanner({
        tone: "info",
        text:
          typeof found === "number"
            ? `Enrichment complete — found ${found} contact(s) at ${card.company}.`
            : `Decision-maker enrichment finished for ${card.company}.`,
      });
      onAnnounce(`Enriched decision makers for ${card.company}`);
    } catch {
      setStatusBanner({
        tone: "error",
        text: "Network error running decision-maker enrichment.",
      });
    } finally {
      setEnriching(false);
    }
  }

  // ── Follow-Up Handlers ──────────────────────────────────────────────────
  async function sendFollowUpPatch(body: Record<string, unknown>, msg: string) {
    try {
      const res = await fetch(`/api/opportunities/${card.id}/follow-up`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        card?: PipelineCard;
        error?: string;
      };
      if (!res.ok || !data.card) {
        setStatusBanner({
          tone: "error",
          text: data.error || "Failed to update follow-up.",
        });
        return;
      }
      setStatusBanner(null);
      onReplaceCard(data.card);
      onAnnounce(msg);
    } catch {
      setStatusBanner({ tone: "error", text: "Network error updating follow-up." });
    }
  }

  function handleSaveFollowUp(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newFollowUp.trim();
    if (!trimmed) return;
    const body = newFollowUpCustomDate
      ? { action: "set", label: trimmed, customDate: newFollowUpCustomDate }
      : { action: "set", label: trimmed, preset: newFollowUpPreset };
    setNewFollowUp("");
    setNewFollowUpCustomDate("");
    setAddingFollowUp(false);
    void sendFollowUpPatch(body, `Scheduled follow-up for ${card.company}`);
  }

  function handleReschedulePreset(preset: FollowUpPreset) {
    setRescheduleOpen(false);
    void sendFollowUpPatch(
      { action: "reschedule", preset },
      `Rescheduled follow-up to ${preset}`
    );
  }

  function handleRescheduleCustomDate(isoDate: string) {
    setRescheduleCustomDate("");
    setRescheduleOpen(false);
    void sendFollowUpPatch(
      { action: "reschedule", customDate: isoDate },
      `Rescheduled follow-up to ${isoDate}`
    );
  }

  // ── Contacts CRUD ───────────────────────────────────────────────────────
  async function loadAvailableContacts(q: string) {
    setLoadingContacts(true);
    setContactPickerError(null);
    try {
      const res = await fetch(
        `/api/opportunities/${card.id}/contacts?q=${encodeURIComponent(q)}`
      );
      const data = (await res.json().catch(() => ({}))) as {
        contacts?: SearchableContact[];
        error?: string;
      };
      if (!res.ok) {
        setContactPickerError(data.error || "Could not load contacts.");
        return;
      }
      setAvailableContacts(data.contacts ?? []);
    } catch {
      setContactPickerError("Network error loading contacts.");
    } finally {
      setLoadingContacts(false);
    }
  }

  async function handleLinkExistingContact(contactId: string) {
    try {
      const res = await fetch(`/api/opportunities/${card.id}/contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId,
          persona: newContactPersona,
          isPrimary: card.contacts.length === 0,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        card?: PipelineCard;
        error?: string;
      };
      if (res.ok && data.card) {
        onReplaceCard(data.card);
        setContactPickerOpen(false);
        setStatusBanner(null);
        onAnnounce("Linked contact to opportunity");
      } else {
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not link contact.",
        });
      }
    } catch {
      setStatusBanner({
        tone: "error",
        text: "Network error linking contact.",
      });
    }
  }

  async function handleCreateAndLinkContact(e: React.FormEvent) {
    e.preventDefault();
    if (!newContactName.trim() || creatingContact) return;
    setCreatingContact(true);
    setContactPickerError(null);
    try {
      const res = await fetch(`/api/opportunities/${card.id}/contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newContact: {
            name: newContactName.trim(),
            title: newContactTitle.trim(),
            company: card.company,
            email: newContactEmail.trim() || null,
          },
          persona: newContactPersona,
          isPrimary: card.contacts.length === 0,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        card?: PipelineCard;
        error?: string;
      };
      if (res.ok && data.card) {
        onReplaceCard(data.card);
        setNewContactName("");
        setNewContactTitle("");
        setNewContactEmail("");
        setCreatingContactMode(false);
        setContactPickerOpen(false);
        setStatusBanner(null);
        onAnnounce("Created and linked contact");
      } else {
        const msg = data.error || "Could not create contact.";
        setContactPickerError(msg);
        setStatusBanner({ tone: "error", text: msg });
      }
    } catch {
      const msg = "Network error creating contact.";
      setContactPickerError(msg);
      setStatusBanner({ tone: "error", text: msg });
    } finally {
      setCreatingContact(false);
    }
  }

  async function handleUnlinkContact(contactId: string) {
    try {
      const res = await fetch(
        `/api/opportunities/${card.id}/contacts?contactId=${encodeURIComponent(contactId)}`,
        { method: "DELETE" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        card?: PipelineCard;
        error?: string;
      };
      if (res.ok && data.card) {
        onReplaceCard(data.card);
        onAnnounce("Unlinked contact");
      } else {
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not unlink contact.",
        });
      }
    } catch {
      setStatusBanner({
        tone: "error",
        text: "Network error unlinking contact.",
      });
    }
  }

  // ── Gmail Threads CRUD ──────────────────────────────────────────────────
  async function loadAvailableThreads(q: string) {
    setLoadingThreads(true);
    setThreadPickerError(null);
    try {
      const res = await fetch(
        `/api/opportunities/${card.id}/threads?q=${encodeURIComponent(q)}`
      );
      const data = (await res.json().catch(() => ({}))) as {
        threads?: SearchableThread[];
        error?: string;
      };
      if (!res.ok) {
        setThreadPickerError(data.error || "Could not load Gmail threads.");
        return;
      }
      setAvailableThreads(data.threads ?? []);
    } catch {
      setThreadPickerError("Network error loading Gmail threads.");
    } finally {
      setLoadingThreads(false);
    }
  }

  async function handleLinkThread(threadId: string) {
    try {
      const res = await fetch(`/api/opportunities/${card.id}/threads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        card?: PipelineCard;
        error?: string;
      };
      if (res.ok && data.card) {
        onReplaceCard(data.card);
        setThreadPickerOpen(false);
        setStatusBanner(null);
        onAnnounce("Linked Gmail thread");
      } else {
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not link Gmail thread.",
        });
      }
    } catch {
      setStatusBanner({
        tone: "error",
        text: "Network error linking Gmail thread.",
      });
    }
  }

  async function handleUnlinkThread(threadId: string) {
    try {
      const res = await fetch(
        `/api/opportunities/${card.id}/threads?threadId=${encodeURIComponent(threadId)}`,
        { method: "DELETE" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        card?: PipelineCard;
        error?: string;
      };
      if (res.ok && data.card) {
        onReplaceCard(data.card);
        onAnnounce("Unlinked Gmail thread");
      } else {
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not unlink Gmail thread.",
        });
      }
    } catch {
      setStatusBanner({
        tone: "error",
        text: "Network error unlinking Gmail thread.",
      });
    }
  }

  // ── Subtasks Full CRUD ──────────────────────────────────────────────────
  async function handleAddSubtask(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newSubtask.trim();
    if (!trimmed) return;
    setNewSubtask("");
    try {
      const res = await fetch(`/api/opportunities/${card.id}/subtasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        subtask?: PipelineSubtask;
        error?: string;
      };
      if (res.ok && data.subtask) {
        onUpdateCard(card.id, (prev) => ({
          ...prev,
          subtasks: [...prev.subtasks, data.subtask!],
        }));
      } else {
        setNewSubtask(trimmed);
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not add checklist item.",
        });
      }
    } catch {
      setNewSubtask(trimmed);
      setStatusBanner({
        tone: "error",
        text: "Network error adding checklist item.",
      });
    }
  }

  async function handleToggleSubtask(st: PipelineSubtask) {
    const nextDone = !st.done;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      subtasks: prev.subtasks.map((s) =>
        s.id === st.id ? { ...s, done: nextDone } : s
      ),
    }));
    try {
      const res = await fetch(
        `/api/opportunities/${card.id}/subtasks/${st.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ done: nextDone }),
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onUpdateCard(card.id, (prev) => ({
          ...prev,
          subtasks: prev.subtasks.map((s) =>
            s.id === st.id ? { ...s, done: st.done } : s
          ),
        }));
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not update checklist item.",
        });
      }
    } catch {
      onUpdateCard(card.id, (prev) => ({
        ...prev,
        subtasks: prev.subtasks.map((s) =>
          s.id === st.id ? { ...s, done: st.done } : s
        ),
      }));
      setStatusBanner({
        tone: "error",
        text: "Network error updating checklist item.",
      });
    }
  }

  async function handleSaveSubtaskTitle(subtaskId: string) {
    const trimmed = subtaskTitleDraft.trim();
    setEditingSubtaskId(null);
    if (!trimmed) return;
    const prevList = card.subtasks;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      subtasks: prev.subtasks.map((s) =>
        s.id === subtaskId ? { ...s, title: trimmed } : s
      ),
    }));
    try {
      const res = await fetch(
        `/api/opportunities/${card.id}/subtasks/${subtaskId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: trimmed }),
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onUpdateCard(card.id, (prev) => ({ ...prev, subtasks: prevList }));
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not rename checklist item.",
        });
      }
    } catch {
      onUpdateCard(card.id, (prev) => ({ ...prev, subtasks: prevList }));
      setStatusBanner({
        tone: "error",
        text: "Network error renaming checklist item.",
      });
    }
  }

  async function handleDeleteSubtask(subtaskId: string) {
    const prevList = card.subtasks;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      subtasks: prev.subtasks.filter((s) => s.id !== subtaskId),
    }));
    try {
      const res = await fetch(
        `/api/opportunities/${card.id}/subtasks/${subtaskId}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onUpdateCard(card.id, (prev) => ({ ...prev, subtasks: prevList }));
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not delete checklist item.",
        });
      }
    } catch {
      onUpdateCard(card.id, (prev) => ({ ...prev, subtasks: prevList }));
      setStatusBanner({
        tone: "error",
        text: "Network error deleting checklist item.",
      });
    }
  }

  // ── Notes Full CRUD ─────────────────────────────────────────────────────
  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newNote.trim();
    if (!trimmed) return;
    setNewNote("");
    try {
      const res = await fetch(`/api/opportunities/${card.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        activity?: PipelineActivity;
        error?: string;
      };
      if (res.ok && data.activity) {
        onUpdateCard(card.id, (prev) => ({
          ...prev,
          lastActivityLabel: "Just now",
          activity: [data.activity!, ...prev.activity],
        }));
      } else {
        setNewNote(trimmed);
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not save note.",
        });
      }
    } catch {
      setNewNote(trimmed);
      setStatusBanner({
        tone: "error",
        text: "Network error saving note.",
      });
    }
  }

  async function handleSaveNoteEdit(noteId: string) {
    const trimmed = noteMessageDraft.trim();
    setEditingNoteId(null);
    if (!trimmed) return;
    const prevAct = card.activity;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      activity: prev.activity.map((a) =>
        a.id === noteId ? { ...a, message: trimmed } : a
      ),
    }));
    try {
      const res = await fetch(`/api/opportunities/${card.id}/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onUpdateCard(card.id, (prev) => ({ ...prev, activity: prevAct }));
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not update note.",
        });
      }
    } catch {
      onUpdateCard(card.id, (prev) => ({ ...prev, activity: prevAct }));
      setStatusBanner({
        tone: "error",
        text: "Network error updating note.",
      });
    }
  }

  async function handleDeleteNote(noteId: string) {
    const prevAct = card.activity;
    onUpdateCard(card.id, (prev) => ({
      ...prev,
      activity: prev.activity.filter((a) => a.id !== noteId),
    }));
    try {
      const res = await fetch(`/api/opportunities/${card.id}/notes/${noteId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onUpdateCard(card.id, (prev) => ({ ...prev, activity: prevAct }));
        setStatusBanner({
          tone: "error",
          text: data.error || "Could not delete note.",
        });
      }
    } catch {
      onUpdateCard(card.id, (prev) => ({ ...prev, activity: prevAct }));
      setStatusBanner({
        tone: "error",
        text: "Network error deleting note.",
      });
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    await onDeleteCard(card.id);
    setDeleting(false);
  }

  const displayScore =
    card.priorityScore > 0 ? card.priorityScore : card.matchScore;

  return (
    <>
      {/* Panel Top Bar */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-mono font-medium text-foreground/90">
            {card.code}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{card.company}</span>
        </div>

        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!hasPrev}
                  onClick={onPrev}
                  aria-label="Previous opportunity (K)"
                />
              }
            >
              <ChevronUp className="size-3.5" strokeWidth={1.7} />
            </TooltipTrigger>
            <TooltipContent>Previous (K)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!hasNext}
                  onClick={onNext}
                  aria-label="Next opportunity (J)"
                />
              }
            >
              <ChevronDown className="size-3.5" strokeWidth={1.7} />
            </TooltipTrigger>
            <TooltipContent>Next (J)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={handleCopyLink}
                  aria-label="Copy link"
                />
              }
            >
              {copied ? (
                <Check className="size-3.5 text-primary" strokeWidth={2} />
              ) : (
                <Copy01 className="size-3.5" strokeWidth={1.6} />
              )}
            </TooltipTrigger>
            <TooltipContent>{copied ? "Copied" : "Copy link"}</TooltipContent>
          </Tooltip>

          {confirmDelete ? (
            <div className="flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-1.5 py-0.5">
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="cursor-pointer text-[10px] font-medium text-destructive hover:underline"
              >
                {deleting ? "..." : "Delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="cursor-pointer text-[10px] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          ) : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setConfirmDelete(true)}
                    aria-label="Remove opportunity"
                    className="text-muted-foreground hover:text-destructive"
                  />
                }
              >
                <Trash01 className="size-3.5" strokeWidth={1.6} />
              </TooltipTrigger>
              <TooltipContent>Remove card</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onClose}
                  aria-label="Close details (Esc)"
                />
              }
            >
              <XClose className="size-3.5" strokeWidth={1.7} />
            </TooltipTrigger>
            <TooltipContent>Close (Esc)</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Scrollable Body */}
      <motion.div
        initial={reducedMotion ? false : { opacity: 0.4 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.14 }}
        className="quiet-scrollbar flex-1 space-y-5 overflow-y-auto p-5"
      >
        {statusBanner && (
          <div
            className={cn(
              "flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs",
              statusBanner.tone === "error"
                ? "border-destructive/35 bg-destructive/10 text-destructive"
                : "border-primary/30 bg-primary/10 text-foreground"
            )}
          >
            <span>{statusBanner.text}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="cursor-pointer opacity-70 hover:opacity-100"
            >
              <XClose className="size-3" />
            </button>
          </div>
        )}

        {/* Role Header + Dual-Axis Score */}
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <CompanyMonogram
                company={card.company}
                tone={currentTrack?.tone}
                trackKey={card.trackKey}
                size="md"
              />
              <div className="min-w-0 flex-1">
                {editingRole ? (
                  <input
                    type="text"
                    value={roleDraft}
                    onChange={(e) => setRoleDraft(e.target.value)}
                    onBlur={commitRoleEdit}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitRoleEdit();
                      } else if (e.key === "Escape") {
                        e.stopPropagation();
                        setRoleDraft(card.role);
                        setEditingRole(false);
                      }
                    }}
                    aria-label="Edit role title"
                    autoFocus
                    className="font-heading h-7 w-full rounded-sm border border-ring bg-background px-1.5 text-base font-semibold tracking-tight text-foreground focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setRoleDraft(card.role);
                      setEditingRole(true);
                    }}
                    title="Click to edit role title"
                    className="group/role flex max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-left transition-colors hover:text-primary"
                  >
                    <h2 className="font-heading text-base leading-snug font-semibold tracking-tight text-foreground group-hover/role:text-primary">
                      {card.role}
                    </h2>
                    <Edit03
                      className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/role:opacity-100"
                      strokeWidth={1.7}
                    />
                  </button>
                )}

                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground/85">
                    {card.company}
                  </span>
                  <span>·</span>
                  {editingLocation ? (
                    <input
                      type="text"
                      value={locationDraft}
                      onChange={(e) => setLocationDraft(e.target.value)}
                      onBlur={commitLocationEdit}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitLocationEdit();
                        } else if (e.key === "Escape") {
                          e.stopPropagation();
                          setLocationDraft(card.location);
                          setEditingLocation(false);
                        }
                      }}
                      aria-label="Edit location"
                      autoFocus
                      className="h-5 w-36 rounded-sm border border-ring bg-background px-1.5 text-xs text-foreground focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setLocationDraft(card.location);
                        setEditingLocation(true);
                      }}
                      title="Click to edit location"
                      className="group/loc inline-flex cursor-pointer items-center gap-1 rounded-sm transition-colors hover:text-foreground"
                    >
                      <span className="underline decoration-transparent decoration-dotted underline-offset-2 group-hover/loc:decoration-muted-foreground/60">
                        {card.location}
                      </span>
                    </button>
                  )}

                  {editingUrl ? (
                    <input
                      type="text"
                      inputMode="url"
                      value={urlDraft}
                      onChange={(e) => setUrlDraft(e.target.value)}
                      onBlur={commitUrlEdit}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitUrlEdit();
                        } else if (e.key === "Escape") {
                          e.stopPropagation();
                          setUrlDraft(card.jobUrl);
                          setEditingUrl(false);
                        }
                      }}
                      placeholder="https://..."
                      aria-label="Edit job URL"
                      autoFocus
                      className="h-5 w-44 rounded-sm border border-ring bg-background px-1.5 text-xs text-foreground focus:outline-none"
                    />
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      {card.jobUrl ? (
                        <a
                          href={card.jobUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-primary hover:underline"
                        >
                          <span>Listing</span>
                          <LinkExternal01 className="size-3" strokeWidth={1.7} />
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setUrlDraft(card.jobUrl);
                          setEditingUrl(true);
                        }}
                        className="cursor-pointer text-[10px] text-muted-foreground hover:text-foreground"
                        title="Edit job URL"
                      >
                        {card.jobUrl ? "(edit)" : "+ URL"}
                      </button>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Dual-Axis Fit × Conversion Score Tile */}
            <div
              className={cn(
                "flex shrink-0 flex-col items-end rounded-md border px-2.5 py-1.5",
                matchScoreClass(displayScore)
              )}
              title={`Priority ${displayScore}% = Fit ${card.fitScore}% × Conversion ${card.conversionScore}%`}
            >
              <span className="font-mono text-base leading-none font-semibold tabular-nums">
                {displayScore}%
              </span>
              <span className="mt-0.5 font-mono text-[9.5px] opacity-85 tabular-nums">
                Fit {card.fitScore} · Conv {card.conversionScore}
              </span>
            </div>
          </div>

          {/* EA Verification & Connection/Affinity Badges */}
          <div className="flex flex-wrap items-center gap-1.5">
            <EaVerificationBadges
              remoteVerification={card.remoteVerification}
              employmentType={card.employmentType}
              healthcareStatus={card.healthcareStatus}
              employerKind={card.employerKind}
            />
            <ConnectionTierBadge
              tier={card.bestConnectionTier}
              summary={card.connectionSummary}
            />
          </div>

          {/* 1-Click GTM Action Strip */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={enriching}
              onClick={handleEnrichDecisionMakers}
              className="h-7 gap-1 px-2 text-[11px]"
            >
              <SparkleIcon className="size-3 text-primary" />
              <span>
                {enriching ? "Enriching..." : "Enrich Decision Makers"}
              </span>
            </Button>

            <Link
              href={`/inbox?folder=outbound&opportunity=${encodeURIComponent(card.id)}`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-secondary/70 px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-secondary"
            >
              <Send01 className="size-3 text-primary" strokeWidth={1.7} />
              <span>Open in Outbound Queue</span>
            </Link>

            <Link
              href={`/cover-letters?tab=browser-prompts&opportunity=${encodeURIComponent(card.id)}`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-transparent px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-muted/60"
            >
              <File02 className="size-3 text-muted-foreground" strokeWidth={1.7} />
              <span>AI Browser Prompt</span>
            </Link>
          </div>
        </div>

        {/* Editable Properties Grid */}
        <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-border bg-card/60 p-3">
          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Stage
            </span>
            <Select
              value={card.stage}
              onValueChange={(val) => {
                if (val && val !== card.stage) {
                  void patchOpportunity(
                    { stage: val },
                    (prev) => ({ ...prev, stage: val as KanbanStage }),
                    `Moved ${card.company} to ${val}`
                  );
                }
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  <span className="inline-flex items-center gap-1.5">
                    <StageMark stage={card.stage} />
                    <span>{card.stage}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PIPELINE_COLUMNS.map((col) => (
                  <SelectItem key={col.id} value={col.id}>
                    <span className="inline-flex items-center gap-2">
                      <StageMark stage={col.id} />
                      <span>{col.title}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Priority
            </span>
            <Select
              value={card.priority}
              onValueChange={(val) => {
                if (!val) return;
                void patchOpportunity(
                  { priority: val },
                  (prev) => ({ ...prev, priority: val as PriorityLevel })
                );
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  <span className="inline-flex items-center gap-1.5">
                    <PriorityMark priority={card.priority} />
                    <span>{card.priority}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PRIORITY_LEVELS.map((level) => (
                  <SelectItem key={level} value={level}>
                    <span className="inline-flex items-center gap-2">
                      <PriorityMark priority={level} />
                      <span>{level}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Target Track
            </span>
            <Select
              value={card.trackKey}
              onValueChange={(val) => {
                if (!val) return;
                void patchOpportunity(
                  { trackKey: val },
                  (prev) => ({ ...prev, trackKey: val })
                );
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  {tracks.find((t) => t.key === card.trackKey)?.name ??
                    card.trackKey}
                </SelectValue>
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

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Work Mode
            </span>
            <Select
              value={card.remoteStatus}
              onValueChange={(val) => {
                if (!val) return;
                void patchOpportunity(
                  { remoteStatus: val },
                  (prev) => ({ ...prev, remoteStatus: val as RemoteStatus })
                );
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>{card.remoteStatus}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {REMOTE_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Remote Verify
            </span>
            <Select
              value={card.remoteVerification}
              onValueChange={(val) => {
                if (!val) return;
                void patchOpportunity(
                  { remoteVerification: val },
                  (prev) => ({
                    ...prev,
                    remoteVerification: val as RemoteVerificationStatus,
                  })
                );
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  {REMOTE_VERIFICATION_OPTIONS.find(
                    (o) => o.value === card.remoteVerification
                  )?.label ?? card.remoteVerification}
                </SelectValue>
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
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Employment
            </span>
            <Select
              value={card.employmentType}
              onValueChange={(val) => {
                if (!val) return;
                void patchOpportunity(
                  { employmentType: val },
                  (prev) => ({
                    ...prev,
                    employmentType: val as EmploymentTypeKind,
                  })
                );
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  {EMPLOYMENT_TYPE_OPTIONS.find(
                    (o) => o.value === card.employmentType
                  )?.label ?? card.employmentType}
                </SelectValue>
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
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Healthcare
            </span>
            <Select
              value={card.healthcareStatus}
              onValueChange={(val) => {
                if (!val) return;
                void patchOpportunity(
                  { healthcareStatus: val },
                  (prev) => ({
                    ...prev,
                    healthcareStatus: val as HealthcareCoverageStatus,
                  })
                );
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  {HEALTHCARE_STATUS_OPTIONS.find(
                    (o) => o.value === card.healthcareStatus
                  )?.label ?? card.healthcareStatus}
                </SelectValue>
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

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Resume Variant
            </span>
            <Select
              value={card.resumeVariantId ?? "__none__"}
              onValueChange={(val) => {
                if (!val) return;
                const nextId = val === "__none__" ? null : val;
                const found = resumeVariants.find((r) => r.id === nextId);
                void patchOpportunity(
                  { resumeVariantId: nextId },
                  (prev) => ({
                    ...prev,
                    resumeVariantId: nextId,
                    resumeVariant: found?.name ?? "Unassigned",
                  })
                );
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>
                  {card.resumeVariantId
                    ? (resumeVariants.find((r) => r.id === card.resumeVariantId)
                        ?.name ?? card.resumeVariant)
                    : resumeVariants.length === 0
                      ? "None uploaded"
                      : "Unassigned"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  {resumeVariants.length === 0 ? "None uploaded" : "Unassigned"}
                </SelectItem>
                {resumeVariants.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Cover Letter
            </span>
            <Select
              value={card.coverLetterStatus}
              onValueChange={(val) => {
                if (!val) return;
                void patchOpportunity(
                  { coverLetterStatus: val },
                  (prev) => ({
                    ...prev,
                    coverLetterStatus: val as CoverLetterStatus,
                  })
                );
              }}
            >
              <SelectTrigger size="sm" className="w-full text-xs">
                <SelectValue>{card.coverLetterStatus}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {COVER_LETTER_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="col-span-2 border-t border-border/70 pt-2 text-xs">
            {editingComp ? (
              <form
                onSubmit={commitCompEdit}
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-muted-foreground">Annual USD</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={minCompDraft}
                    onChange={(e) => setMinCompDraft(e.target.value)}
                    placeholder="95000"
                    aria-label="Minimum annual USD salary"
                    autoFocus
                    className="h-6 w-20 rounded-sm border border-input bg-background px-1.5 font-mono text-xs text-foreground tabular-nums focus:border-ring focus:outline-none"
                  />
                  <span className="text-muted-foreground">–</span>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={maxCompDraft}
                    onChange={(e) => setMaxCompDraft(e.target.value)}
                    placeholder="120000"
                    aria-label="Maximum annual USD salary"
                    className="h-6 w-20 rounded-sm border border-input bg-background px-1.5 font-mono text-xs text-foreground tabular-nums focus:border-ring focus:outline-none"
                  />
                  <Button type="submit" size="xs" className="h-6 px-2">
                    Save
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-6 px-1.5"
                    onClick={() => setEditingComp(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  Target compensation
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMinCompDraft(
                      card.salaryMinUsd ? String(card.salaryMinUsd) : ""
                    );
                    setMaxCompDraft(
                      card.salaryMaxUsd ? String(card.salaryMaxUsd) : ""
                    );
                    setEditingComp(true);
                  }}
                  title="Click to edit annual USD compensation"
                  className="group/comp inline-flex cursor-pointer items-center gap-1.5 font-mono font-semibold text-foreground tabular-nums transition-colors hover:text-primary"
                >
                  <span>
                    {formatCompRange(card.salaryMinUsd, card.salaryMaxUsd)}
                  </span>
                  <Edit03
                    className="size-3 text-muted-foreground opacity-0 transition-opacity group-hover/comp:opacity-100"
                    strokeWidth={1.7}
                  />
                </button>
              </div>
            )}
          </div>

          {/* Tags editor */}
          <div className="col-span-2 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2">
            {card.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 text-[10px] text-secondary-foreground"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  aria-label={`Remove tag ${tag}`}
                  className="cursor-pointer opacity-60 hover:opacity-100"
                >
                  <XClose className="size-2.5" />
                </button>
              </span>
            ))}
            {addingTag ? (
              <form onSubmit={handleAddTag} className="inline-flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onBlur={() => {
                    if (!newTag.trim()) setAddingTag(false);
                  }}
                  placeholder="Tag..."
                  className="h-5 w-24 rounded-xs border border-ring bg-background px-1.5 text-[10px] text-foreground focus:outline-none"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingTag(true)}
                className="cursor-pointer rounded border border-dashed border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:border-foreground/40 hover:text-foreground"
              >
                + Tag
              </button>
            )}
          </div>
        </div>

        {/* Follow-Up Reminder Module */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Bell01 className="size-3.5" strokeWidth={1.7} />
              <span>Follow-up reminder</span>
            </h3>
            {(!card.followUp || card.followUp.state === "done") && !addingFollowUp && (
              <button
                type="button"
                onClick={() => setAddingFollowUp(true)}
                className="cursor-pointer text-xs font-medium text-primary hover:underline"
              >
                + Set reminder
              </button>
            )}
          </div>

          {card.followUp && card.followUp.state !== "done" ? (
            <div
              className={cn(
                "rounded-lg border p-3",
                card.followUp.state === "overdue"
                  ? "border-destructive/35 bg-destructive/8"
                  : card.followUp.state === "due-soon"
                    ? "border-amber-500/35 bg-amber-500/8"
                    : "border-border bg-card/70"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    {card.followUp.label}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Clock className="size-3" strokeWidth={1.7} />
                    <span>Due: {card.followUp.dueDate}</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Popover open={rescheduleOpen} onOpenChange={setRescheduleOpen}>
                    <PopoverTrigger
                      render={
                        <Button variant="outline" size="xs" type="button" />
                      }
                    >
                      Reschedule
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-56 space-y-2.5 p-3">
                      <span className="block font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                        Move reminder
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {FOLLOW_UP_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleReschedulePreset(preset)}
                            className="cursor-pointer rounded-sm border border-border/70 bg-background px-2 py-1 text-[11px] text-foreground transition-colors hover:border-primary/50 hover:bg-primary/10 hover:text-primary"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <div className="space-y-1 border-t border-border/60 pt-2">
                        <label className="block text-[10px] text-muted-foreground">
                          Custom date
                        </label>
                        <input
                          type="date"
                          value={rescheduleCustomDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRescheduleCustomDate(val);
                            if (val) handleRescheduleCustomDate(val);
                          }}
                          className="h-7 w-full rounded-sm border border-input bg-background px-2 font-mono text-[11px] text-foreground focus:border-ring focus:outline-none"
                        />
                      </div>
                    </PopoverContent>
                  </Popover>
                  <Button
                    variant="default"
                    size="xs"
                    onClick={() =>
                      void sendFollowUpPatch(
                        { action: "done" },
                        `Completed follow-up for ${card.company}`
                      )
                    }
                  >
                    Done
                  </Button>
                </div>
              </div>
            </div>
          ) : addingFollowUp ? (
            <form
              onSubmit={handleSaveFollowUp}
              className="space-y-2 rounded-lg border border-border bg-card/60 p-2.5"
            >
              <input
                type="text"
                value={newFollowUp}
                onChange={(e) => setNewFollowUp(e.target.value)}
                placeholder="e.g. Follow up with Chief of Staff on loop..."
                autoFocus
                className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {FOLLOW_UP_PRESETS.map((preset) => {
                  const active =
                    !newFollowUpCustomDate && newFollowUpPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setNewFollowUpPreset(preset);
                        setNewFollowUpCustomDate("");
                      }}
                      className={cn(
                        "cursor-pointer rounded-sm border px-2 py-1 text-[11px] transition-colors",
                        active
                          ? "border-primary/45 bg-primary/10 font-medium text-primary"
                          : "border-border/70 bg-transparent text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {preset}
                    </button>
                  );
                })}
                <input
                  type="date"
                  aria-label="Custom reminder date"
                  value={newFollowUpCustomDate}
                  onChange={(e) => setNewFollowUpCustomDate(e.target.value)}
                  className={cn(
                    "h-6 flex-1 min-w-[118px] rounded-sm border bg-background px-1.5 font-mono text-[11px] text-foreground focus:border-ring focus:outline-none",
                    newFollowUpCustomDate
                      ? "border-primary/45"
                      : "border-border/70"
                  )}
                />
              </div>
              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setAddingFollowUp(false);
                    setNewFollowUpCustomDate("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="xs"
                  disabled={!newFollowUp.trim()}
                >
                  Save
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">
              No follow-up scheduled.
            </p>
          )}
        </section>

        {/* Structured Interview Rounds CRUD + Deep Prep Brief */}
        <InterviewEventsSection
          opportunityId={card.id}
          events={card.interviewEvents}
          onEventsChange={(nextEvents) =>
            onUpdateCard(card.id, (prev) => ({
              ...prev,
              interviewEvents: nextEvents,
            }))
          }
          onAnnounce={onAnnounce}
        />

        {/* Match Breakdown */}
        {(card.strengths.length > 0 || card.gaps.length > 0) && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <SparkleIcon className="size-3.5 text-primary" />
                <span>Match breakdown</span>
              </h3>
              <div className="flex items-center gap-2 text-[11px]">
                <Link
                  href={bagchaseHref.resumes({ tab: "tailor", role: card.id })}
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                >
                  <File02 className="size-3" strokeWidth={1.7} />
                  Tailor CV
                </Link>
                <Link
                  href={bagchaseHref.coverLetters({ job: card.id })}
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                >
                  <Edit03 className="size-3" strokeWidth={1.7} />
                  Letter
                </Link>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-card/50 p-3 text-xs">
              {card.strengths.map((s) => (
                <div key={s} className="flex items-start gap-2 text-foreground/90">
                  <CheckCircle
                    className="mt-0.5 size-3.5 shrink-0 text-primary"
                    strokeWidth={1.7}
                  />
                  <span>{s}</span>
                </div>
              ))}
              {card.gaps.map((g) => (
                <div key={g} className="flex items-start gap-2 text-muted-foreground">
                  <AlertCircle
                    className="mt-0.5 size-3.5 shrink-0 text-amber-400"
                    strokeWidth={1.7}
                  />
                  <span>{g}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Contacts & Decision Makers CRUD */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Share07 className="size-3.5" strokeWidth={1.7} />
              <span>Decision Makers &amp; Contacts ({card.contacts.length})</span>
            </h3>
            <div className="flex items-center gap-2">
              <Popover
                open={contactPickerOpen}
                onOpenChange={(open) => {
                  setContactPickerOpen(open);
                  if (open) {
                    setCreatingContactMode(false);
                    void loadAvailableContacts("");
                  }
                }}
              >
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                    />
                  }
                >
                  <UserPlus01 className="size-3" strokeWidth={1.8} />
                  <span>Attach</span>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 space-y-2.5 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      {creatingContactMode ? "New Contact" : "Attach Contact"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreatingContactMode(!creatingContactMode)}
                      className="cursor-pointer text-[11px] text-primary hover:underline"
                    >
                      {creatingContactMode ? "Search existing" : "+ Create new"}
                    </button>
                  </div>

                  <Select
                    value={newContactPersona}
                    onValueChange={(v) => {
                      if (v) setNewContactPersona(v as ContactPersona);
                    }}
                  >
                    <SelectTrigger size="sm" className="h-7 w-full text-xs">
                      <SelectValue>
                        {CONTACT_PERSONA_OPTIONS.find(
                          (p) => p.value === newContactPersona
                        )?.label ?? newContactPersona}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {CONTACT_PERSONA_OPTIONS.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {contactPickerError && (
                    <p className="rounded border border-destructive/30 bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
                      {contactPickerError}
                    </p>
                  )}

                  {creatingContactMode ? (
                    <form
                      onSubmit={handleCreateAndLinkContact}
                      className="space-y-2"
                    >
                      <input
                        type="text"
                        required
                        value={newContactName}
                        onChange={(e) => setNewContactName(e.target.value)}
                        placeholder="Full name"
                        className="h-7 w-full rounded-sm border border-input bg-background px-2 text-xs focus:border-ring focus:outline-none"
                      />
                      <input
                        type="text"
                        value={newContactTitle}
                        onChange={(e) => setNewContactTitle(e.target.value)}
                        placeholder="Title (e.g. Chief of Staff)"
                        className="h-7 w-full rounded-sm border border-input bg-background px-2 text-xs focus:border-ring focus:outline-none"
                      />
                      <input
                        type="email"
                        value={newContactEmail}
                        onChange={(e) => setNewContactEmail(e.target.value)}
                        placeholder="Email (optional)"
                        className="h-7 w-full rounded-sm border border-input bg-background px-2 text-xs focus:border-ring focus:outline-none"
                      />
                      <Button
                        type="submit"
                        size="xs"
                        className="w-full"
                        disabled={!newContactName.trim() || creatingContact}
                      >
                        {creatingContact ? "Creating..." : "Create & attach"}
                      </Button>
                    </form>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={contactSearch}
                        onChange={(e) => {
                          setContactSearch(e.target.value);
                          void loadAvailableContacts(e.target.value);
                        }}
                        placeholder="Search your contacts..."
                        className="h-7 w-full rounded-sm border border-input bg-background px-2 text-xs focus:border-ring focus:outline-none"
                      />
                      <div className="max-h-44 space-y-1 overflow-y-auto">
                        {(() => {
                          const unlinkedContacts = availableContacts.filter(
                            (c) => !card.contacts.some((lc) => lc.id === c.id)
                          );
                          if (loadingContacts) {
                            return (
                              <p className="py-2 text-center text-[11px] text-muted-foreground">
                                Searching...
                              </p>
                            );
                          }
                          if (unlinkedContacts.length === 0) {
                            return (
                              <p className="py-2 text-center text-[11px] text-muted-foreground">
                                {availableContacts.length > 0
                                  ? "All matching contacts are already linked."
                                  : "No matching contacts."}
                              </p>
                            );
                          }
                          return unlinkedContacts.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => void handleLinkExistingContact(c.id)}
                              className="flex w-full cursor-pointer flex-col rounded-sm border border-transparent px-2 py-1.5 text-left text-xs hover:border-border hover:bg-accent/60"
                            >
                              <span className="truncate font-medium text-foreground">
                                {c.name}
                              </span>
                              <span className="truncate text-[10px] text-muted-foreground">
                                {c.title}
                                {c.company ? ` · ${c.company}` : ""}
                              </span>
                            </button>
                          ));
                        })()}
                      </div>
                    </>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {card.contacts.length === 0 ? (
            <div className="flex items-center justify-between rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
              <span>No decision-makers attached yet.</span>
              <button
                type="button"
                disabled={enriching}
                onClick={handleEnrichDecisionMakers}
                className="cursor-pointer font-medium text-primary hover:underline disabled:opacity-50"
              >
                {enriching ? "Enriching..." : "Enrich"}
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {card.contacts.map((contact) => (
                <div
                  key={contact.id}
                  className="flex items-start justify-between gap-2 rounded-md border border-border/80 bg-card/40 px-2.5 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={bagchaseHref.network({
                          company: card.company,
                          contact: contact.id,
                        })}
                        className="truncate font-medium text-foreground hover:text-primary"
                      >
                        {contact.name}
                      </Link>
                      {contact.connectionTier &&
                        contact.connectionTier !== "cold" && (
                          <ConnectionTierBadge
                            tier={contact.connectionTier}
                            compact
                          />
                        )}
                      <HunterStatusBadge
                        status={contact.emailVerificationStatus}
                        confidence={contact.hunterConfidence}
                      />
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {contact.role}
                      {contact.email ? ` · ${contact.email}` : ""}
                    </p>
                    {contact.affinityReasons &&
                      contact.affinityReasons.length > 0 && (
                        <p className="text-[10px] text-violet-500 dark:text-violet-300">
                          {contact.affinityReasons
                            .map((r) => r.label)
                            .join(" · ")}
                        </p>
                      )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {contact.linkedinUrl && (
                      <a
                        href={contact.linkedinUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${contact.name} LinkedIn`}
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <LinkExternal01 className="size-3" strokeWidth={1.7} />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleUnlinkContact(contact.id)}
                      aria-label={`Remove ${contact.name}`}
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <XClose className="size-3" strokeWidth={1.7} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Linked Gmail Threads CRUD */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Mail01 className="size-3.5" strokeWidth={1.7} />
              <span>Linked Gmail Threads ({card.linkedThreads.length})</span>
            </h3>
            <Popover
              open={threadPickerOpen}
              onOpenChange={(open) => {
                setThreadPickerOpen(open);
                if (open) void loadAvailableThreads("");
              }}
            >
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    className="cursor-pointer text-[11px] font-medium text-primary hover:underline"
                  />
                }
              >
                + Link thread
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 space-y-2 p-3">
                <input
                  type="text"
                  value={threadSearch}
                  onChange={(e) => {
                    setThreadSearch(e.target.value);
                    void loadAvailableThreads(e.target.value);
                  }}
                  placeholder="Search Gmail threads..."
                  className="h-7 w-full rounded-sm border border-input bg-background px-2 text-xs focus:border-ring focus:outline-none"
                />
                {threadPickerError && (
                  <p className="rounded border border-destructive/30 bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
                    {threadPickerError}
                  </p>
                )}
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {(() => {
                    const unlinkedThreads = availableThreads.filter(
                      (t) => !card.linkedThreads.some((lt) => lt.id === t.id)
                    );
                    if (loadingThreads) {
                      return (
                        <p className="py-2 text-center text-[11px] text-muted-foreground">
                          Loading threads...
                        </p>
                      );
                    }
                    if (unlinkedThreads.length === 0) {
                      return (
                        <p className="py-2 text-center text-[11px] text-muted-foreground">
                          {availableThreads.length > 0
                            ? "All matching threads are already linked."
                            : "No synced Gmail threads found."}
                        </p>
                      );
                    }
                    return unlinkedThreads.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void handleLinkThread(t.id)}
                        className="flex w-full cursor-pointer flex-col rounded-sm border border-transparent px-2 py-1.5 text-left text-xs hover:border-border hover:bg-accent/60"
                      >
                        <span className="truncate font-medium text-foreground">
                          {t.subject}
                        </span>
                        <span className="truncate text-[10px] text-muted-foreground">
                          {t.fromName} · {t.lastMessageLabel}
                        </span>
                      </button>
                    ));
                  })()}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {card.linkedThreads.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No Gmail threads linked yet.
            </p>
          ) : (
            <div className="space-y-1.5">
              {card.linkedThreads.map((thread) => (
                <div
                  key={thread.id}
                  className="rounded-lg border border-border bg-card/60 p-2.5"
                >
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <Link
                      href={bagchaseHref.inbox({ thread: thread.id })}
                      className="min-w-0 flex-1 font-medium text-foreground hover:text-primary"
                    >
                      <span className="block truncate">{thread.subject}</span>
                      <span className="text-[10px] font-normal text-muted-foreground">
                        {thread.fromName} · {thread.lastMessageLabel}
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => void handleUnlinkThread(thread.id)}
                      aria-label={`Unlink ${thread.subject}`}
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <XClose className="size-3" strokeWidth={1.7} />
                    </button>
                  </div>
                  {thread.snippet && (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                      {thread.snippet}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Action Checklist (Subtasks Full CRUD) */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Checklist
            </h3>
            {card.subtasks.length > 0 && (
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {card.subtasks.filter((s) => s.done).length}/
                {card.subtasks.length}
              </span>
            )}
          </div>

          <div className="space-y-1">
            {card.subtasks.map((st) => (
              <div
                key={st.id}
                className="group/st flex items-start gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-accent/50"
              >
                <input
                  type="checkbox"
                  checked={st.done}
                  onChange={() => void handleToggleSubtask(st)}
                  aria-label={`Toggle ${st.title}`}
                  className="mt-0.5 size-3.5 cursor-pointer rounded border-border accent-emerald-500"
                />
                {editingSubtaskId === st.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={subtaskTitleDraft}
                    onChange={(e) => setSubtaskTitleDraft(e.target.value)}
                    onBlur={() => void handleSaveSubtaskTitle(st.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSaveSubtaskTitle(st.id);
                      } else if (e.key === "Escape") {
                        e.stopPropagation();
                        setEditingSubtaskId(null);
                      }
                    }}
                    className="h-5 flex-1 rounded-xs border border-ring bg-background px-1.5 text-xs text-foreground focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSubtaskId(st.id);
                      setSubtaskTitleDraft(st.title);
                    }}
                    className={cn(
                      "flex-1 cursor-pointer text-left leading-snug",
                      st.done
                        ? "text-muted-foreground line-through"
                        : "text-foreground"
                    )}
                    title="Click to edit subtask"
                  >
                    {st.title}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleDeleteSubtask(st.id)}
                  aria-label={`Delete ${st.title}`}
                  className="cursor-pointer rounded p-0.5 text-muted-foreground opacity-0 transition-opacity group-hover/st:opacity-100 hover:text-destructive focus-visible:opacity-100"
                >
                  <Trash01 className="size-3" strokeWidth={1.7} />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddSubtask} className="flex gap-1.5 pt-0.5">
            <input
              type="text"
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              placeholder="Add next step..."
              aria-label="Add checklist item"
              className="h-7 flex-1 rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={!newSubtask.trim()}
            >
              <Plus className="size-3.5" strokeWidth={1.8} />
              Add
            </Button>
          </form>
        </section>

        {/* Activity & Notes Full CRUD */}
        <section className="space-y-2.5 pb-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Activity &amp; Notes
          </h3>

          <form onSubmit={handleAddNote} className="flex gap-1.5">
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Log interview notes, comp details, feedback..."
              aria-label="Add a note"
              className="h-8 flex-1 rounded-md border border-input bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
            />
            <Button
              type="submit"
              size="icon"
              disabled={!newNote.trim()}
              aria-label="Post note"
            >
              <Send01 className="size-3.5" strokeWidth={1.7} />
            </Button>
          </form>

          <div className="space-y-2.5 pt-1">
            {card.activity.map((item) => {
              const isEditableNote = Boolean(item.editable && item.kind === "note");
              return (
                <div
                  key={item.id}
                  className="group/note flex items-start gap-2.5 border-l-2 border-border pl-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {item.actor}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isEditableNote && editingNoteId !== item.id && (
                          <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/note:opacity-100">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(item.id);
                                setNoteMessageDraft(item.message);
                              }}
                              aria-label="Edit note"
                              className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
                            >
                              <Edit03 className="size-3" strokeWidth={1.7} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteNote(item.id)}
                              aria-label="Delete note"
                              className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-destructive"
                            >
                              <Trash01 className="size-3" strokeWidth={1.7} />
                            </button>
                          </div>
                        )}
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          {item.timestamp}
                        </span>
                      </div>
                    </div>

                    {editingNoteId === item.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveNoteEdit(item.id);
                        }}
                        className="mt-1 space-y-1.5"
                      >
                        <textarea
                          rows={2}
                          autoFocus
                          value={noteMessageDraft}
                          onChange={(e) => setNoteMessageDraft(e.target.value)}
                          className="w-full rounded-sm border border-ring bg-background p-1.5 text-xs text-foreground focus:outline-none"
                        />
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => setEditingNoteId(null)}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" size="xs">
                            Save
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <p className="mt-0.5 leading-relaxed text-muted-foreground">
                        {item.message}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </motion.div>
    </>
  );
}

export function OpportunityDetailPanel({
  card,
  tracks,
  resumeVariants,
  onClose,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
  onReplaceCard,
  onUpdateCard,
  onDeleteCard,
  onAnnounce,
  reducedMotion,
}: {
  card: PipelineCard | null;
  tracks: SearchTrack[];
  resumeVariants: ResumeVariantOption[];
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onReplaceCard: (nextCard: PipelineCard) => void;
  onUpdateCard: (cardId: string, updater: (prev: PipelineCard) => PipelineCard) => void;
  onDeleteCard: (cardId: string) => Promise<void>;
  onAnnounce: (msg: string) => void;
  reducedMotion: boolean;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const cardId = card?.id ?? null;

  useEffect(() => {
    if (cardId && panelRef.current) {
      panelRef.current.focus();
    }
  }, [cardId]);

  return (
    <AnimatePresence>
      {card && (
        <motion.aside
          ref={panelRef}
          key="opportunity-detail-panel"
          role="region"
          aria-label={`${card.company} ${card.role} details`}
          tabIndex={-1}
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, x: 24 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
          exit={
            reducedMotion
              ? { opacity: 0 }
              : {
                  opacity: 0,
                  x: 18,
                  transition: { duration: 0.14, ease: "easeIn" },
                }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: "spring", stiffness: 420, damping: 36 }
          }
          onKeyDown={(e) => {
            const tag = (e.target as HTMLElement)?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
              if (e.key === "Escape") {
                (e.target as HTMLElement).blur();
              }
              return;
            }
            if (e.key === "j" || e.key === "J") {
              e.preventDefault();
              if (hasNext) onNext();
            } else if (e.key === "k" || e.key === "K") {
              e.preventDefault();
              if (hasPrev) onPrev();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[440px] flex-col border-l border-border/80 bg-popover/98 shadow-[-12px_0_32px_-16px_rgba(0,0,0,0.45)] backdrop-blur-md outline-none"
        >
          <OpportunityDetailContent
            key={card.id}
            card={card}
            tracks={tracks}
            resumeVariants={resumeVariants}
            onClose={onClose}
            onPrev={onPrev}
            onNext={onNext}
            hasPrev={hasPrev}
            hasNext={hasNext}
            onReplaceCard={onReplaceCard}
            onUpdateCard={onUpdateCard}
            onDeleteCard={onDeleteCard}
            onAnnounce={onAnnounce}
            reducedMotion={reducedMotion}
          />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
