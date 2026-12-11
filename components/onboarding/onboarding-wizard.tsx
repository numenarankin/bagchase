"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  GraduationCap,
  Loader2,
  LogOut,
  Mail,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { TieLogo } from "@/components/brand/tie-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { signOutAction } from "@/app/auth/actions";
import { TIMEZONE_OPTIONS } from "@/lib/config/data";
import {
  parseLinkedInConnectionsCsv,
  type ParsedLinkedInContact,
} from "@/components/onboarding/csv-parser";
import {
  buildDeterministicRubric,
  type ApplicationProfile,
  type CandidateAffiliations,
  type DreamJobRubric,
  type OnboardingInitialState,
  type OnboardingResumeSummary,
} from "@/components/onboarding/types";

const STEPS = [
  { id: 1, title: "Dream Job", icon: Sparkles },
  { id: 2, title: "Master Resume", icon: FileText },
  { id: 3, title: "Affiliations", icon: GraduationCap },
  { id: 4, title: "App Profile", icon: UserCheck },
  { id: 5, title: "Connections", icon: Users },
  { id: 6, title: "Gmail & Launch", icon: Mail },
] as const;

const WORK_MODE_OPTIONS = ["Remote", "Hybrid", "On-site"] as const;

const GMAIL_SCOPES = [
  {
    value: "read-only" as const,
    label: "Read-only sync",
    description:
      "Detects recruiter replies, extracts 1st-degree contacts, and auto-stops sequences when someone writes back.",
  },
  {
    value: "draft-creation" as const,
    label: "Draft creation (Recommended)",
    description:
      "Everything in Read-only plus saves tailored drafts directly in Gmail for your review before sending.",
  },
  {
    value: "full-send" as const,
    label: "Full send + sequences",
    description:
      "Enables 1-click Send from the Split-Pane Outbound Queue with staggered business-hour follow-ups and daily cap.",
  },
];

export interface OnboardingWizardProps {
  initialState: OnboardingInitialState;
  gmailCallbackStatus?: "connected" | "error" | null;
  gmailCallbackReason?: string | null;
}

function formatHourlyEstimate(annualUsd: number): string {
  if (!Number.isFinite(annualUsd) || annualUsd <= 0) return "$0/hr";
  const hourly = annualUsd / 2080;
  return `~$${hourly.toFixed(2)}/hr`;
}

function normalizeOptionalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function subscribeNoop() {
  return () => {};
}

function getClientTimezoneSnapshot(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

function getServerTimezoneSnapshot(): string | null {
  return null;
}

export function OnboardingWizard({
  initialState,
  gmailCallbackStatus,
  gmailCallbackReason,
}: OnboardingWizardProps) {
  const router = useRouter();
  const [step, setStep] = React.useState<number>(
    Math.min(Math.max(initialState.initialStep, 1), 6)
  );
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(
    gmailCallbackStatus === "error"
      ? gmailCallbackReason || "Gmail connection was not completed. You can retry or skip for now."
      : null
  );
  const [notice, setNotice] = React.useState<string | null>(
    gmailCallbackStatus === "connected"
      ? "Gmail connected! Review your daily cap below and enter BagChase."
      : null
  );

  const canPersist = initialState.supabaseConfigured && initialState.authenticated;

  // ── Step 1 State: Dream Job Prompt & Rubric ───────────────────────────────
  const [dreamJobPrompt, setDreamJobPrompt] = React.useState(
    initialState.dreamJob.prompt
  );
  const [workModes, setWorkModes] = React.useState<string[]>(
    initialState.dreamJob.workModes
  );
  const [requiresHealthcare, setRequiresHealthcare] = React.useState(
    initialState.dreamJob.requiresHealthcare
  );
  const [excludeAgencies, setExcludeAgencies] = React.useState(
    initialState.dreamJob.excludeAgencies
  );
  const [w2FullTimeOnly, setW2FullTimeOnly] = React.useState(
    initialState.dreamJob.employmentTypes.includes("w2_full_time")
  );
  const [compFloorInput, setCompFloorInput] = React.useState<string>(
    String(initialState.dreamJob.compFloorUsd)
  );
  const compFloorUsd = Math.max(0, Number.parseInt(compFloorInput, 10) || 0);
  const [rubric, setRubric] = React.useState<DreamJobRubric>(
    initialState.dreamJob.rubric
  );
  const [rubricMeta, setRubricMeta] = React.useState<{
    aiUsed: boolean;
    embedded: boolean;
  } | null>(null);
  const [newChipValue, setNewChipValue] = React.useState<
    Record<keyof DreamJobRubric, string>
  >({
    mustHaves: "",
    idealTraits: "",
    redFlags: "",
    searchQueries: "",
  });

  // ── Step 2 State: Master Resume ───────────────────────────────────────────
  const [resumeTab, setResumeTab] = React.useState<"upload" | "paste">("upload");
  const [resumeName, setResumeName] = React.useState(
    initialState.resume?.name || "Master EA Resume"
  );
  const [resumeFile, setResumeFile] = React.useState<File | null>(null);
  const [resumeDragOver, setResumeDragOver] = React.useState(false);
  const [resumePasteText, setResumePasteText] = React.useState("");
  const [savedResume, setSavedResume] =
    React.useState<OnboardingResumeSummary | null>(initialState.resume);
  const [suggestedAffiliations, setSuggestedAffiliations] =
    React.useState<CandidateAffiliations | null>(null);
  const resumeInputRef = React.useRef<HTMLInputElement | null>(null);

  // ── Step 3 State: Background & Affiliations ───────────────────────────────
  const [affiliations, setAffiliations] = React.useState<CandidateAffiliations>(
    initialState.profile.affiliations
  );
  const [schoolName, setSchoolName] = React.useState("");
  const [schoolAliases, setSchoolAliases] = React.useState("");
  const [schoolYears, setSchoolYears] = React.useState("");
  const [employerName, setEmployerName] = React.useState("");
  const [employerRole, setEmployerRole] = React.useState("");
  const [employerYears, setEmployerYears] = React.useState("");
  const [cityInput, setCityInput] = React.useState("");
  const [communityInput, setCommunityInput] = React.useState("");

  // ── Step 4 State: Application Profile ─────────────────────────────────────
  const [fullName, setFullName] = React.useState(initialState.profile.fullName);
  const [replyToEmail, setReplyToEmail] = React.useState(
    initialState.profile.replyToEmail
  );
  const [headline, setHeadline] = React.useState(
    initialState.profile.headline || "Executive Assistant"
  );
  const detectedTimezone = React.useSyncExternalStore(
    subscribeNoop,
    getClientTimezoneSnapshot,
    getServerTimezoneSnapshot
  );
  const [timezoneOverride, setTimezoneOverride] = React.useState<string | null>(
    null
  );
  const timezone =
    timezoneOverride ??
    (initialState.profile.timezone === "America/Chicago" && detectedTimezone
      ? detectedTimezone
      : initialState.profile.timezone || "America/Chicago");
  const timezoneOptions = React.useMemo(() => {
    if (!timezone || TIMEZONE_OPTIONS.includes(timezone)) {
      return TIMEZONE_OPTIONS;
    }
    return [timezone, ...TIMEZONE_OPTIONS];
  }, [timezone]);
  const [appProfile, setAppProfile] = React.useState<ApplicationProfile>(
    initialState.profile.applicationProfile
  );

  // ── Step 5 State: LinkedIn Connections.csv ────────────────────────────────
  const [showCsvGuide, setShowCsvGuide] = React.useState(true);
  const [csvFile, setCsvFile] = React.useState<File | null>(null);
  const [csvDragOver, setCsvDragOver] = React.useState(false);
  const csvInputRef = React.useRef<HTMLInputElement | null>(null);
  const [csvPreview, setCsvPreview] = React.useState<{
    count: number;
    companies: number;
    sampleContacts: ParsedLinkedInContact[];
  } | null>(null);
  const [csvImported, setCsvImported] = React.useState<{
    importedCount: number;
    updatedCount?: number;
    uniqueCompanies?: number;
    lastImportedAt: string | null;
  }>({
    importedCount: initialState.connections.importedCount,
    lastImportedAt: initialState.connections.lastImportedAt,
  });

  // ── Step 6 State: Gmail via Composio ──────────────────────────────────────
  const [gmailScope, setGmailScope] = React.useState<
    "read-only" | "draft-creation" | "full-send"
  >(initialState.gmail.permissionScope);
  const [dailySendLimit, setDailySendLimit] = React.useState<number>(
    initialState.gmail.dailySendLimit
  );
  const [gmailError, setGmailError] = React.useState<string | null>(
    gmailCallbackStatus === "error"
      ? gmailCallbackReason ||
          "Gmail connection was not completed. You can retry or skip for now."
      : null
  );
  const gmailConnected =
    initialState.gmail.status === "connected" ||
    gmailCallbackStatus === "connected";

  function goToStep(nextStep: number, preserveNotice?: string | null) {
    setError(null);
    setGmailError(null);
    setNotice(preserveNotice ?? null);
    const clamped = Math.min(Math.max(nextStep, 1), 6);
    setStep(clamped);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("step", String(clamped));
      window.history.replaceState({}, "", url.toString());
    }
  }

  // ── Step 1 Handlers ───────────────────────────────────────────────────────
  function toggleWorkMode(mode: string) {
    setWorkModes((prev) => {
      if (prev.includes(mode)) {
        return prev.length > 1 ? prev.filter((m) => m !== mode) : prev;
      }
      return [...prev, mode];
    });
  }

  function addRubricChip(key: keyof DreamJobRubric) {
    const val = newChipValue[key].trim();
    if (!val) return;
    setRubric((prev) => ({
      ...prev,
      [key]: prev[key].includes(val) ? prev[key] : [...prev[key], val],
    }));
    setNewChipValue((prev) => ({ ...prev, [key]: "" }));
  }

  function removeRubricChip(key: keyof DreamJobRubric, value: string) {
    setRubric((prev) => ({
      ...prev,
      [key]: prev[key].filter((item) => item !== value),
    }));
  }

  async function saveDreamJob(opts: { advance: boolean; useOverride?: boolean }) {
    setError(null);
    setNotice(null);

    if (dreamJobPrompt.trim().length < 10) {
      setError(
        "Please describe your dream role in at least a sentence (10+ characters)."
      );
      return;
    }

    const employmentTypes = w2FullTimeOnly
      ? ["w2_full_time"]
      : ["w2_full_time", "w2_part_time", "contract_1099"];

    if (!canPersist) {
      const det = buildDeterministicRubric({
        dreamJobPrompt,
        workModes,
        requiresHealthcare,
        employmentTypes,
        excludeAgencies,
        compFloorUsd,
      });
      if (!opts.useOverride) {
        setRubric(det.rubric);
        setRubricMeta({ aiUsed: false, embedded: false });
      }
      if (opts.advance) goToStep(2);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "dream_job",
          dreamJobPrompt: dreamJobPrompt.trim(),
          workModes,
          requiresHealthcare,
          employmentTypes,
          excludeAgencies,
          compFloorUsd,
          ...(opts.useOverride ? { rubricOverride: rubric } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        rubric?: DreamJobRubric;
        aiUsed?: boolean;
        aiWarning?: string | null;
        embedded?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || `Failed to save Dream Job criteria (HTTP ${res.status}).`);
        return;
      }
      if (data.rubric) setRubric(data.rubric);
      setRubricMeta({
        aiUsed: Boolean(data.aiUsed),
        embedded: Boolean(data.embedded),
      });
      if (opts.advance) {
        goToStep(2, data.aiWarning ?? null);
      } else {
        setNotice(
          data.aiWarning ||
            (data.aiUsed
              ? "Dream Job rubric distilled with OpenRouter and embedded into pgvector."
              : "Dream Job rubric generated using deterministic EA rules and saved.")
        );
      }
    } catch {
      setError("Network error while saving Dream Job criteria. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // ── Step 2 Handlers ───────────────────────────────────────────────────────
  async function handleSaveResume() {
    setError(null);
    setNotice(null);

    if (resumeTab === "upload" && !resumeFile) {
      if (savedResume) {
        goToStep(3);
        return;
      }
      setError(
        "Choose a .pdf, .docx, .md, or .txt resume file, or switch to Paste text."
      );
      return;
    }

    if (resumeTab === "paste" && resumePasteText.trim().length < 40) {
      if (savedResume && !resumePasteText.trim()) {
        goToStep(3);
        return;
      }
      setError(
        "Paste at least a short resume (40+ characters) or skip for now."
      );
      return;
    }

    if (!canPersist) {
      setSavedResume({
        id: "preview-resume",
        name: resumeName || "Master EA Resume",
        version: "v1.0",
        headline: "Executive Assistant",
        experienceCount: 2,
        skillCount: 6,
        sourceFileName: resumeFile?.name ?? "pasted-resume.txt",
        hasRawText: true,
        experience: [
          {
            company: "Northstar Ventures",
            role: "Senior Executive Assistant",
            years: "2022–Present",
          },
          {
            company: "Southern Methodist University",
            role: "Executive Coordinator",
            years: "2019–2022",
          },
        ],
        skills: [
          "Executive Calendaring",
          "Board Prep",
          "Travel Logistics",
          "Google Workspace",
          "Notion",
          "Slack",
        ],
      });
      goToStep(3);
      return;
    }

    setBusy(true);
    try {
      let res: Response;
      if (resumeTab === "upload" && resumeFile) {
        const fd = new FormData();
        fd.append("step", "resume");
        fd.append("name", resumeName || "Master EA Resume");
        fd.append("file", resumeFile);
        res = await fetch("/api/onboarding", { method: "POST", body: fd });
      } else {
        res = await fetch("/api/onboarding", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            step: "resume",
            name: resumeName || "Master EA Resume",
            rawText: resumePasteText,
          }),
        });
      }

      const data = (await res.json().catch(() => ({}))) as {
        variant?: OnboardingResumeSummary;
        suggestedAffiliations?: CandidateAffiliations;
        candidateName?: string | null;
        aiWarning?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setError(
          data.error || `Failed to parse and save resume (HTTP ${res.status}).`
        );
        return;
      }

      if (data.variant) {
        setSavedResume(data.variant);
        if (!headline.trim() && data.variant.headline) {
          setHeadline(data.variant.headline);
        }
      }
      if (!fullName.trim() && data.candidateName) {
        setFullName(data.candidateName);
      }

      let step3Notice: string | null = data.aiWarning ?? null;
      if (data.suggestedAffiliations) {
        const sug = data.suggestedAffiliations;
        const hasSug =
          sug.schools.length > 0 ||
          sug.pastEmployers.length > 0 ||
          sug.cities.length > 0 ||
          sug.communities.length > 0;
        const isCurrentEmpty =
          affiliations.schools.length === 0 &&
          affiliations.pastEmployers.length === 0 &&
          affiliations.cities.length === 0 &&
          affiliations.communities.length === 0;

        if (hasSug && isCurrentEmpty) {
          setAffiliations(sug);
          setSuggestedAffiliations(null);
          const parts: string[] = [];
          if (sug.pastEmployers.length > 0) {
            parts.push(
              `${sug.pastEmployers.length} past employer${sug.pastEmployers.length === 1 ? "" : "s"}`
            );
          }
          if (sug.schools.length > 0) {
            parts.push(
              `${sug.schools.length} school${sug.schools.length === 1 ? "" : "s"}`
            );
          }
          step3Notice =
            parts.length > 0
              ? `Pre-filled ${parts.join(" and ")} from your resume. Review, add, or remove rows below.`
              : "Pre-filled background details from your resume. Review below.";
        } else if (hasSug) {
          setSuggestedAffiliations(sug);
        }
      }

      setResumeFile(null);
      if (resumeInputRef.current) resumeInputRef.current.value = "";
      goToStep(3, step3Notice);
    } catch {
      setError("Network error while uploading resume. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // ── Step 3 Handlers ───────────────────────────────────────────────────────
  function addSchool() {
    const trimmed = schoolName.trim();
    if (!trimmed) return;
    const aliases = schoolAliases
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    setAffiliations((prev) => ({
      ...prev,
      schools: [
        ...prev.schools,
        { name: trimmed, aliases, years: schoolYears.trim() },
      ],
    }));
    setSchoolName("");
    setSchoolAliases("");
    setSchoolYears("");
  }

  function addEmployer() {
    const trimmed = employerName.trim();
    if (!trimmed) return;
    setAffiliations((prev) => ({
      ...prev,
      pastEmployers: [
        ...prev.pastEmployers,
        {
          name: trimmed,
          aliases: [],
          role: employerRole.trim(),
          years: employerYears.trim(),
        },
      ],
    }));
    setEmployerName("");
    setEmployerRole("");
    setEmployerYears("");
  }

  function addSimpleTag(field: "cities" | "communities", raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setAffiliations((prev) => ({
      ...prev,
      [field]: prev[field].some(
        (existing) => existing.toLowerCase() === trimmed.toLowerCase()
      )
        ? prev[field]
        : [...prev[field], trimmed],
    }));
    if (field === "cities") setCityInput("");
    else setCommunityInput("");
  }

  function acceptSuggestedAffiliations() {
    if (!suggestedAffiliations) return;
    setAffiliations((prev) => {
      const existingSchoolNames = new Set(
        prev.schools.map((s) => s.name.toLowerCase())
      );
      const existingEmployerNames = new Set(
        prev.pastEmployers.map((e) => e.name.toLowerCase())
      );
      return {
        schools: [
          ...prev.schools,
          ...suggestedAffiliations.schools.filter(
            (s) => !existingSchoolNames.has(s.name.toLowerCase())
          ),
        ],
        pastEmployers: [
          ...prev.pastEmployers,
          ...suggestedAffiliations.pastEmployers.filter(
            (e) => !existingEmployerNames.has(e.name.toLowerCase())
          ),
        ],
        cities: Array.from(
          new Set([...prev.cities, ...suggestedAffiliations.cities])
        ),
        communities: Array.from(
          new Set([...prev.communities, ...suggestedAffiliations.communities])
        ),
      };
    });
    setSuggestedAffiliations(null);
  }

  async function handleSaveAffiliations() {
    setError(null);

    // Auto-commit any typed (unsaved) inline draft row so user input is never lost
    const mergedAffiliations: CandidateAffiliations = {
      schools: [...affiliations.schools],
      pastEmployers: [...affiliations.pastEmployers],
      cities: [...affiliations.cities],
      communities: [...affiliations.communities],
    };

    if (schoolName.trim()) {
      mergedAffiliations.schools.push({
        name: schoolName.trim(),
        aliases: schoolAliases
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        years: schoolYears.trim(),
      });
      setSchoolName("");
      setSchoolAliases("");
      setSchoolYears("");
    }
    if (employerName.trim()) {
      mergedAffiliations.pastEmployers.push({
        name: employerName.trim(),
        aliases: [],
        role: employerRole.trim(),
        years: employerYears.trim(),
      });
      setEmployerName("");
      setEmployerRole("");
      setEmployerYears("");
    }
    if (
      cityInput.trim() &&
      !mergedAffiliations.cities.some(
        (c) => c.toLowerCase() === cityInput.trim().toLowerCase()
      )
    ) {
      mergedAffiliations.cities.push(cityInput.trim());
      setCityInput("");
    }
    if (
      communityInput.trim() &&
      !mergedAffiliations.communities.some(
        (c) => c.toLowerCase() === communityInput.trim().toLowerCase()
      )
    ) {
      mergedAffiliations.communities.push(communityInput.trim());
      setCommunityInput("");
    }

    setAffiliations(mergedAffiliations);

    if (!canPersist) {
      goToStep(4);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "affiliations",
          affiliations: mergedAffiliations,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(
          data.error || `Failed to save affiliations (HTTP ${res.status}).`
        );
        return;
      }
      goToStep(4);
    } catch {
      setError("Network error while saving affiliations. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // ── Step 4 Handlers ───────────────────────────────────────────────────────
  async function handleSaveApplicationProfile() {
    setError(null);
    if (!fullName.trim()) {
      setError("Please enter your full name.");
      return;
    }
    if (!replyToEmail.trim() || !replyToEmail.includes("@")) {
      setError("Please enter a valid reply-to email address.");
      return;
    }

    const normalizedProfile: ApplicationProfile = {
      ...appProfile,
      linkedinUrl: normalizeOptionalUrl(appProfile.linkedinUrl),
      portfolioUrl: normalizeOptionalUrl(appProfile.portfolioUrl),
    };
    setAppProfile(normalizedProfile);

    if (!canPersist) {
      goToStep(5);
      return;
    }

    setBusy(true);
    try {
      const location = [normalizedProfile.city, normalizedProfile.state]
        .filter(Boolean)
        .join(", ");
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "application_profile",
          fullName: fullName.trim(),
          replyToEmail: replyToEmail.trim(),
          headline: headline.trim(),
          location,
          timezone,
          applicationProfile: normalizedProfile,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(
          data.error ||
            `Failed to save application profile (HTTP ${res.status}).`
        );
        return;
      }
      goToStep(5);
    } catch {
      setError("Network error while saving application profile. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // ── Step 5 Handlers ───────────────────────────────────────────────────────
  async function handleCsvFileSelected(file: File | null) {
    setCsvFile(file);
    setCsvPreview(null);
    setError(null);
    setNotice(null);
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseLinkedInConnectionsCsv(text);
      if (parsed.contacts.length === 0) {
        setError(
          "No contacts detected in that file. Make sure you selected LinkedIn's Connections.csv export with First Name and Last Name columns."
        );
        setCsvFile(null);
        if (csvInputRef.current) csvInputRef.current.value = "";
        return;
      }
      setCsvPreview({
        count: parsed.contacts.length,
        companies: parsed.uniqueCompanies,
        sampleContacts: parsed.contacts.slice(0, 5),
      });
    } catch {
      setError("Could not read the selected CSV file.");
      setCsvFile(null);
    }
  }

  async function handleImportConnections() {
    setError(null);
    setNotice(null);

    if (!csvFile) {
      goToStep(6);
      return;
    }

    if (!canPersist) {
      setCsvImported({
        importedCount: csvPreview?.count ?? 0,
        uniqueCompanies: csvPreview?.companies ?? 0,
        lastImportedAt: new Date().toISOString(),
      });
      setCsvFile(null);
      setCsvPreview(null);
      if (csvInputRef.current) csvInputRef.current.value = "";
      goToStep(6);
      return;
    }

    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("step", "connections");
      fd.append("file", csvFile);
      const res = await fetch("/api/onboarding", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        importedCount?: number;
        updatedCount?: number;
        totalProcessed?: number;
        uniqueCompanies?: number;
        lastImportedAt?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(
          data.error || `Failed to import Connections.csv (HTTP ${res.status}).`
        );
        return;
      }
      setCsvImported({
        importedCount: data.totalProcessed ?? data.importedCount ?? 0,
        updatedCount: data.updatedCount ?? 0,
        uniqueCompanies: data.uniqueCompanies ?? 0,
        lastImportedAt: data.lastImportedAt ?? new Date().toISOString(),
      });
      setNotice(
        `Imported ${data.importedCount ?? 0} new contacts (${data.updatedCount ?? 0} updated) across ${data.uniqueCompanies ?? 0} companies.`
      );
      setCsvFile(null);
      setCsvPreview(null);
      if (csvInputRef.current) csvInputRef.current.value = "";
    } catch {
      setError("Network error while importing Connections.csv. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // ── Step 6 Handlers ───────────────────────────────────────────────────────
  async function handleConnectGmail() {
    setError(null);
    setGmailError(null);
    setNotice(null);

    if (!initialState.composioConfigured) {
      const msg =
        "Composio Gmail is not configured yet. Add COMPOSIO_API_KEY and COMPOSIO_GMAIL_AUTH_CONFIG_ID in .env.local, or click Skip & Enter BagChase to connect later in Settings.";
      setError(msg);
      setGmailError(msg);
      return;
    }

    setBusy(true);
    try {
      if (canPersist) {
        const prefRes = await fetch("/api/onboarding", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            step: "gmail_preferences",
            permissionScope: gmailScope,
            dailySendLimit,
          }),
        });
        if (!prefRes.ok) {
          const prefData = (await prefRes.json().catch(() => ({}))) as {
            error?: string;
          };
          const msg =
            prefData.error ||
            `Could not save Gmail preferences before connecting (HTTP ${prefRes.status}).`;
          setError(msg);
          setGmailError(msg);
          return;
        }
      }

      const res = await fetch("/api/integrations/gmail/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permissionScope: gmailScope,
          dailySendLimit,
          returnTo: "/onboarding?step=6",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        redirectUrl?: string;
        authUrl?: string;
        error?: string;
      };
      const targetUrl = data.redirectUrl || data.authUrl;
      if (res.ok && targetUrl) {
        window.location.assign(targetUrl);
        return;
      }
      const errMsg =
        data.error ||
        `Unable to start Composio Gmail connection (HTTP ${res.status}). Verify COMPOSIO_API_KEY and COMPOSIO_GMAIL_AUTH_CONFIG_ID, or skip and connect later in Settings.`;
      setError(errMsg);
      setGmailError(errMsg);
    } catch {
      const errMsg =
        "Could not reach /api/integrations/gmail/connect. Check your network connection or skip for now and connect later in Settings.";
      setError(errMsg);
      setGmailError(errMsg);
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteOnboarding() {
    setError(null);
    setGmailError(null);
    if (!canPersist) {
      router.push("/");
      return;
    }

    setBusy(true);
    try {
      const prefRes = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "gmail_preferences",
          permissionScope: gmailScope,
          dailySendLimit,
        }),
      });
      if (!prefRes.ok) {
        const prefData = (await prefRes.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(
          prefData.error ||
            `Could not save Gmail preferences (HTTP ${prefRes.status}).`
        );
        return;
      }

      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "complete" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        redirectTo?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(
          data.error || `Could not finalize onboarding (HTTP ${res.status}).`
        );
        return;
      }
      router.push(data.redirectTo || "/");
      router.refresh();
    } catch {
      setError("Network error while completing onboarding. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const hasRubricChips =
    rubric.mustHaves.length > 0 ||
    rubric.idealTraits.length > 0 ||
    rubric.redFlags.length > 0 ||
    rubric.searchQueries.length > 0;

  const hasSuggestedAffiliations =
    suggestedAffiliations !== null &&
    (suggestedAffiliations.schools.length > 0 ||
      suggestedAffiliations.pastEmployers.length > 0 ||
      suggestedAffiliations.cities.length > 0 ||
      suggestedAffiliations.communities.length > 0);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Top Progress Header */}
      <header className="sticky top-0 z-40 border-b border-border/80 bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="inline-flex items-center gap-2">
              <TieLogo className="size-4 text-primary" strokeWidth={1.9} />
              <span className="text-sm font-semibold tracking-tight">
                BagChase
              </span>
            </Link>
            <span className="text-border">/</span>
            <span className="font-mono text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
              Step {step} of 6
            </span>
          </div>

          <div className="flex items-center gap-2">
            {initialState.onboardingCompletedAt && (
              <Button variant="ghost" size="sm" render={<Link href="/" />}>
                Back to workspace
              </Button>
            )}
            {canPersist ? (
              <form action={signOutAction}>
                <Button variant="ghost" size="sm" type="submit">
                  <LogOut className="size-3.5" />
                  Sign out
                </Button>
              </form>
            ) : (
              <Button variant="ghost" size="sm" render={<Link href="/auth" />}>
                Sign in
              </Button>
            )}
          </div>
        </div>

        {/* Hairline progress bar */}
        <div className="h-0.5 w-full bg-muted">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${(step / 6) * 100}%` }}
          />
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 md:px-6 md:py-10">
        {/* Stepper Pills */}
        <nav
          aria-label="Onboarding progress"
          className="mb-8 grid grid-cols-3 gap-2 sm:grid-cols-6"
        >
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = s.id === step;
            const done = s.id < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => goToStep(s.id)}
                className={[
                  "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                  active
                    ? "border-primary bg-primary/10 font-medium text-foreground"
                    : done
                      ? "border-border/80 bg-card text-foreground/85 hover:bg-muted/60"
                      : "border-border/50 bg-transparent text-muted-foreground hover:bg-muted/40",
                ].join(" ")}
              >
                <span
                  className={[
                    "flex size-5 shrink-0 items-center justify-center rounded-md font-mono text-[10px]",
                    active
                      ? "bg-primary text-primary-foreground"
                      : done
                        ? "bg-emerald-500/20 text-emerald-500"
                        : "bg-muted text-muted-foreground",
                  ].join(" ")}
                >
                  {done ? <Check className="size-3" /> : <Icon className="size-3" />}
                </span>
                <span className="truncate">{s.title}</span>
              </button>
            );
          })}
        </nav>

        {/* Preview / Setup Notice when Supabase env vars or session aren't present */}
        {!canPersist && (
          <div className="mb-6 flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-400" />
            <div className="space-y-1">
              <p className="font-medium text-foreground">
                {!initialState.supabaseConfigured
                  ? "Local preview mode — Supabase keys not configured"
                  : "Sign in required to persist onboarding"}
              </p>
              <p className="text-muted-foreground">
                {!initialState.supabaseConfigured
                  ? "You can explore all 6 onboarding steps now. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local to save to your database."
                  : "Sign in at /auth so your Dream Job prompt, resume, affiliations, and connections save to your account."}
              </p>
            </div>
          </div>
        )}

        {/* Inline Feedback Alerts */}
        {error && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-xs text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mb-6 flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-600 dark:text-emerald-300"
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* ================================================================= */}
        {/* STEP 1: MY DREAM JOB PROMPT                                       */}
        {/* ================================================================= */}
        {step === 1 && (
          <section className="space-y-6 rounded-xl border border-border/80 bg-card p-6">
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                Step 01 · ICP Anchor
              </p>
              <h1 className="text-xl font-semibold tracking-tight">
                Describe your Dream Job
              </h1>
              <p className="text-sm text-muted-foreground">
                Write in plain English what your ideal next role looks like.
                BagChase distills this into transparent scoring rules and search
                queries so every discovered job is scored against what actually
                matters to you.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="dream-job-prompt"
                className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
              >
                My Dream Job Prompt
              </label>
              <Textarea
                id="dream-job-prompt"
                rows={4}
                value={dreamJobPrompt}
                onChange={(e) => setDreamJobPrompt(e.target.value)}
                placeholder="Describe your ideal remote Executive Assistant role, executive level, comp floor, benefits, and dealbreakers..."
                className="text-sm leading-relaxed"
              />
            </div>

            {/* EA Hard Gates */}
            <div className="grid gap-4 rounded-lg border border-border/70 bg-muted/20 p-4 sm:grid-cols-2">
              <div className="space-y-2">
                <span className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Work Modes
                </span>
                <div className="flex flex-wrap gap-2">
                  {WORK_MODE_OPTIONS.map((mode) => {
                    const selected = workModes.includes(mode);
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => toggleWorkMode(mode)}
                        className={[
                          "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        ].join(" ")}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="comp-floor"
                    className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
                  >
                    Annual Comp Floor (USD)
                  </label>
                  <span className="font-mono text-[11px] text-primary">
                    {formatHourlyEstimate(compFloorUsd)}
                  </span>
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs text-muted-foreground">
                    $
                  </span>
                  <Input
                    id="comp-floor"
                    type="number"
                    min={0}
                    max={1000000}
                    step={5000}
                    value={compFloorInput}
                    onChange={(e) => setCompFloorInput(e.target.value)}
                    onBlur={() => setCompFloorInput(String(compFloorUsd))}
                    className="pl-7 font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-background px-3 py-2.5">
                <div>
                  <p className="text-xs font-medium">
                    Requires healthcare benefits
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Flags W-2 roles with verified medical/dental coverage
                  </p>
                </div>
                <Switch
                  checked={requiresHealthcare}
                  onCheckedChange={setRequiresHealthcare}
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-background px-3 py-2.5">
                <div>
                  <p className="text-xs font-medium">
                    Direct hire only (no VA mills)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Filters out VA agencies &amp; staffing intermediaries
                  </p>
                </div>
                <Switch
                  checked={excludeAgencies}
                  onCheckedChange={setExcludeAgencies}
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-background px-3 py-2.5 sm:col-span-2">
                <div>
                  <p className="text-xs font-medium">Full-time W-2 only</p>
                  <p className="text-[11px] text-muted-foreground">
                    Excludes 1099-only and fractional contractor postings
                  </p>
                </div>
                <Switch
                  checked={w2FullTimeOnly}
                  onCheckedChange={setW2FullTimeOnly}
                />
              </div>
            </div>

            {/* Distilled Rubric Chips */}
            <div className="space-y-4 rounded-lg border border-border/70 bg-background/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-semibold tracking-tight">
                    Distilled Search Rubric
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    {initialState.openrouterConfigured
                      ? "Powered by OpenRouter fast distillation + pgvector semantic embedding."
                      : "OpenRouter key not set — uses clean deterministic EA rubric extraction."}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    saveDreamJob({ advance: false, useOverride: false })
                  }
                >
                  {busy ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )}
                  {hasRubricChips ? "Re-distill Rubric" : "Distill Rubric"}
                </Button>
              </div>

              {rubricMeta && (
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {rubricMeta.aiUsed ? "OpenRouter Distilled" : "Deterministic Rubric"}
                  </Badge>
                  {rubricMeta.embedded && (
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      pgvector 1536-dim Embedded
                    </Badge>
                  )}
                </div>
              )}

              {hasRubricChips && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {(
                    [
                      ["mustHaves", "Must-Haves", "bg-emerald-500"],
                      ["idealTraits", "Ideal Traits", "bg-sky-500"],
                      ["redFlags", "Red Flags", "bg-rose-500"],
                      ["searchQueries", "Search Queries", "bg-violet-500"],
                    ] as const
                  ).map(([key, label, dotColor]) => (
                    <div
                      key={key}
                      className="flex flex-col justify-between gap-3 rounded-lg border border-border/70 bg-card/80 p-3.5"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`size-1.5 rounded-full ${dotColor}`}
                            />
                            <span className="font-mono text-[10px] font-medium tracking-widest text-muted-foreground uppercase">
                              {label}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {rubric[key].length}
                          </span>
                        </div>

                        {rubric[key].length === 0 ? (
                          <p className="rounded-md border border-dashed border-border/60 px-2.5 py-2 text-xs text-muted-foreground">
                            No {label.toLowerCase()} yet.
                          </p>
                        ) : (
                          <ul className="divide-y divide-border/50 rounded-md border border-border/60 bg-background/70">
                            {rubric[key].map((item) => (
                              <li
                                key={item}
                                className="flex items-start justify-between gap-2 px-2.5 py-1.5 text-xs leading-snug"
                              >
                                <span
                                  className={
                                    key === "searchQueries"
                                      ? "font-mono text-[11px] text-foreground"
                                      : "text-foreground"
                                  }
                                >
                                  {item}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeRubricChip(key, item)}
                                  aria-label={`Remove ${item}`}
                                  className="mt-0.5 shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                                >
                                  <X className="size-3" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="flex gap-1.5">
                        <Input
                          value={newChipValue[key]}
                          onChange={(e) =>
                            setNewChipValue((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addRubricChip(key);
                            }
                          }}
                          placeholder={`Add ${label.toLowerCase()}...`}
                          className="h-8 text-xs"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          disabled={!newChipValue[key].trim()}
                          aria-label={`Add ${label}`}
                          onClick={() => addRubricChip(key)}
                        >
                          <Plus className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                size="lg"
                disabled={busy}
                onClick={() =>
                  saveDreamJob({
                    advance: true,
                    useOverride: hasRubricChips,
                  })
                }
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Sparkles className="size-4" />
                )}
                {hasRubricChips ? "Save & Continue" : "Distill & Continue"}
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* STEP 2: MASTER RESUME                                             */}
        {/* ================================================================= */}
        {step === 2 && (
          <section className="space-y-6 rounded-xl border border-border/80 bg-card p-6">
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                Step 02 · Master Resume
              </p>
              <h1 className="text-xl font-semibold tracking-tight">
                Upload or paste your base resume
              </h1>
              <p className="text-sm text-muted-foreground">
                Stored securely in your private{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
                  resume-uploads
                </code>{" "}
                vault. BagChase extracts your core skills, highlights, and
                schools/past employers to pre-populate your affinity graph.
              </p>
            </div>

            {savedResume && (
              <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-4">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                    <div>
                      <p className="font-medium text-foreground">
                        {savedResume.name} ({savedResume.version})
                      </p>
                      <p className="text-muted-foreground">
                        {savedResume.headline || "Executive Assistant"} ·{" "}
                        {savedResume.experienceCount} role
                        {savedResume.experienceCount === 1 ? "" : "s"} ·{" "}
                        {savedResume.skillCount} skill
                        {savedResume.skillCount === 1 ? "" : "s"} extracted
                      </p>
                    </div>
                  </div>
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    Default
                  </Badge>
                </div>

                {savedResume.experience && savedResume.experience.length > 0 && (
                  <div className="overflow-hidden rounded-md border border-border/70 bg-background">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/40 hover:bg-muted/40">
                          <TableHead className="h-8 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                            Company
                          </TableHead>
                          <TableHead className="h-8 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                            Role
                          </TableHead>
                          <TableHead className="h-8 px-3 text-right font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                            Period
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {savedResume.experience.map((exp, idx) => (
                          <TableRow key={`${exp.company}-${exp.role}-${idx}`}>
                            <TableCell className="px-3 py-2 text-xs font-medium whitespace-normal text-foreground">
                              {exp.company || "—"}
                            </TableCell>
                            <TableCell className="px-3 py-2 text-xs whitespace-normal text-muted-foreground">
                              {exp.role || "—"}
                            </TableCell>
                            <TableCell className="px-3 py-2 text-right font-mono text-[11px] text-muted-foreground">
                              {exp.years || "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {savedResume.skills && savedResume.skills.length > 0 && (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    <span className="font-mono text-[10px] tracking-wider uppercase text-foreground/80">
                      Key skills:{" "}
                    </span>
                    {savedResume.skills.join(" · ")}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="resume-name"
                className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
              >
                Variant label
              </label>
              <Input
                id="resume-name"
                value={resumeName}
                onChange={(e) => setResumeName(e.target.value)}
                placeholder="Master EA Resume"
              />
            </div>

            <Tabs
              value={resumeTab}
              onValueChange={(v) => setResumeTab(v as "upload" | "paste")}
            >
              <TabsList className="grid w-full max-w-xs grid-cols-2">
                <TabsTrigger value="upload">Upload file</TabsTrigger>
                <TabsTrigger value="paste">Paste text</TabsTrigger>
              </TabsList>

              <TabsContent value="upload" className="pt-3">
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setResumeDragOver(true);
                  }}
                  onDragLeave={() => setResumeDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setResumeDragOver(false);
                    const dropped = e.dataTransfer.files?.[0] ?? null;
                    if (dropped) {
                      setResumeFile(dropped);
                      setError(null);
                    }
                  }}
                  className={[
                    "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center transition-colors",
                    resumeDragOver
                      ? "border-primary bg-primary/5"
                      : "border-border bg-muted/20 hover:border-primary/60 hover:bg-muted/40",
                  ].join(" ")}
                >
                  <Upload className="size-6 text-muted-foreground" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium">
                      {resumeFile
                        ? resumeFile.name
                        : "Drop your resume here or click to browse"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Supports .pdf, .docx, .md, or .txt (up to 10 MB)
                    </p>
                  </div>
                  <input
                    ref={resumeInputRef}
                    type="file"
                    accept=".pdf,.docx,.md,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
                    className="hidden"
                    onChange={(e) => {
                      setResumeFile(e.target.files?.[0] ?? null);
                      setError(null);
                    }}
                  />
                </label>
                {resumeFile && (
                  <div className="mt-2 flex items-center justify-between rounded-md border border-border/70 bg-muted/30 px-3 py-1.5 text-xs">
                    <span className="truncate font-mono text-[11px] text-foreground">
                      {resumeFile.name} ({Math.max(1, Math.round(resumeFile.size / 1024))} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setResumeFile(null);
                        if (resumeInputRef.current) {
                          resumeInputRef.current.value = "";
                        }
                      }}
                      aria-label="Clear selected resume file"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="paste" className="pt-3">
                <Textarea
                  rows={10}
                  value={resumePasteText}
                  onChange={(e) => setResumePasteText(e.target.value)}
                  placeholder="Paste your full resume text here..."
                  className="font-mono text-xs leading-relaxed"
                />
              </TabsContent>
            </Tabs>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => goToStep(1)}
              >
                <ArrowLeft className="size-4" />
                Back
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => goToStep(3)}
                >
                  Skip for now
                </Button>
                <Button
                  type="button"
                  size="lg"
                  disabled={busy}
                  onClick={handleSaveResume}
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <FileText className="size-4" />
                  )}
                  {savedResume && !resumeFile && !resumePasteText.trim()
                    ? "Continue"
                    : "Save Resume & Continue"}
                  <ArrowRight className="size-4" />
                </Button>
              </div>
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* STEP 3: BACKGROUND & AFFILIATIONS                                 */}
        {/* ================================================================= */}
        {step === 3 && (
          <section className="space-y-6 rounded-xl border border-border/80 bg-card p-6">
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                Step 03 · Shared Affinity Graph
              </p>
              <h1 className="text-xl font-semibold tracking-tight">
                Background &amp; Affiliations
              </h1>
              <p className="text-sm text-muted-foreground">
                Add schools (like Southern Methodist University / SMU), past
                employers, cities, and communities. BagChase cross-references
                these against hiring managers and executives to surface{" "}
                <strong className="font-medium text-foreground">
                  Tier-3 Shared Affinity
                </strong>{" "}
                openers (&ldquo;Fellow SMU Mustang…&rdquo;).
              </p>
            </div>

            {hasSuggestedAffiliations && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3.5 text-xs">
                <div>
                  <p className="font-medium text-foreground">
                    Found affiliations in your uploaded resume
                  </p>
                  <p className="text-muted-foreground">
                    {suggestedAffiliations?.schools.length ?? 0} schools,{" "}
                    {suggestedAffiliations?.pastEmployers.length ?? 0} past
                    employers
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={acceptSuggestedAffiliations}
                  >
                    Accept suggestions
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSuggestedAffiliations(null)}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            )}

            {/* Past Employers Table */}
            <div className="space-y-3 rounded-lg border border-border/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="size-4 text-primary" />
                  <h2 className="text-sm font-medium">Past Employers</h2>
                </div>
                <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                  {affiliations.pastEmployers.length}{" "}
                  {affiliations.pastEmployers.length === 1 ? "role" : "roles"}
                </span>
              </div>

              <div className="overflow-hidden rounded-md border border-border/70 bg-background">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-9 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        Company / Organization
                      </TableHead>
                      <TableHead className="h-9 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        Role / Title
                      </TableHead>
                      <TableHead className="h-9 w-32 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        Years
                      </TableHead>
                      <TableHead className="h-9 w-20 px-3 text-right font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        Action
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {affiliations.pastEmployers.length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={4}
                          className="px-3 py-4 text-center text-xs text-muted-foreground"
                        >
                          No past employers added yet. Add your recent jobs below to unlock colleague &amp; alumni warm paths.
                        </TableCell>
                      </TableRow>
                    ) : (
                      affiliations.pastEmployers.map((emp, idx) => (
                        <TableRow key={`${emp.name}-${emp.role ?? ""}-${idx}`}>
                          <TableCell className="px-3 py-2.5 text-xs font-medium whitespace-normal text-foreground">
                            {emp.name}
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-xs whitespace-normal text-muted-foreground">
                            {emp.role || "—"}
                          </TableCell>
                          <TableCell className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                            {emp.years || "—"}
                          </TableCell>
                          <TableCell className="px-3 py-2 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() =>
                                setAffiliations((prev) => ({
                                  ...prev,
                                  pastEmployers: prev.pastEmployers.filter(
                                    (_, i) => i !== idx
                                  ),
                                }))
                              }
                              aria-label={`Remove ${emp.name}`}
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}

                    {/* Inline Add Row */}
                    <TableRow className="bg-muted/20 hover:bg-muted/20">
                      <TableCell className="p-2">
                        <Input
                          className="h-8 text-xs"
                          placeholder="Company or org (e.g. SMU, Bain)"
                          aria-label="Past employer company or organization"
                          value={employerName}
                          onChange={(e) => setEmployerName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addEmployer();
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell className="p-2">
                        <Input
                          className="h-8 text-xs"
                          placeholder="Role / Title (e.g. Executive Assistant)"
                          aria-label="Past employer role or title"
                          value={employerRole}
                          onChange={(e) => setEmployerRole(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addEmployer();
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell className="p-2">
                        <Input
                          className="h-8 font-mono text-xs"
                          placeholder="2021–2025"
                          aria-label="Past employer years"
                          value={employerYears}
                          onChange={(e) => setEmployerYears(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addEmployer();
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell className="p-2 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!employerName.trim()}
                          onClick={addEmployer}
                          className="h-8 px-2.5 text-xs"
                        >
                          <Plus className="size-3.5" />
                          Add
                        </Button>
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </div>

            {/* Schools & Alumni Table */}
            <div className="space-y-3 rounded-lg border border-border/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GraduationCap className="size-4 text-primary" />
                  <h2 className="text-sm font-medium">Schools &amp; Alumni</h2>
                </div>
                <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                  {affiliations.schools.length}{" "}
                  {affiliations.schools.length === 1 ? "school" : "schools"}
                </span>
              </div>

              <div className="overflow-hidden rounded-md border border-border/70 bg-background">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-9 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        School
                      </TableHead>
                      <TableHead className="h-9 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        Aliases
                      </TableHead>
                      <TableHead className="h-9 w-32 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        Years
                      </TableHead>
                      <TableHead className="h-9 w-20 px-3 text-right font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                        Action
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {affiliations.schools.length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell
                          colSpan={4}
                          className="px-3 py-4 text-center text-xs text-muted-foreground"
                        >
                          No schools added yet. Add your university and common aliases (e.g. SMU, SMU Cox) below.
                        </TableCell>
                      </TableRow>
                    ) : (
                      affiliations.schools.map((school, idx) => (
                        <TableRow key={`${school.name}-${idx}`}>
                          <TableCell className="px-3 py-2.5 text-xs font-medium whitespace-normal text-foreground">
                            {school.name}
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-xs whitespace-normal text-muted-foreground">
                            {school.aliases.length > 0
                              ? school.aliases.join(", ")
                              : "—"}
                          </TableCell>
                          <TableCell className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                            {school.years || "—"}
                          </TableCell>
                          <TableCell className="px-3 py-2 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() =>
                                setAffiliations((prev) => ({
                                  ...prev,
                                  schools: prev.schools.filter(
                                    (_, i) => i !== idx
                                  ),
                                }))
                              }
                              aria-label={`Remove ${school.name}`}
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}

                    {/* Inline Add Row */}
                    <TableRow className="bg-muted/20 hover:bg-muted/20">
                      <TableCell className="p-2">
                        <Input
                          className="h-8 text-xs"
                          placeholder="Southern Methodist University"
                          aria-label="School name"
                          value={schoolName}
                          onChange={(e) => setSchoolName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addSchool();
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell className="p-2">
                        <Input
                          className="h-8 text-xs"
                          placeholder="SMU, SMU Cox"
                          aria-label="School aliases"
                          value={schoolAliases}
                          onChange={(e) => setSchoolAliases(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addSchool();
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell className="p-2">
                        <Input
                          className="h-8 font-mono text-xs"
                          placeholder="2016–2020"
                          aria-label="School years"
                          value={schoolYears}
                          onChange={(e) => setSchoolYears(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addSchool();
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell className="p-2 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!schoolName.trim()}
                          onClick={addSchool}
                          className="h-8 px-2.5 text-xs"
                        >
                          <Plus className="size-3.5" />
                          Add
                        </Button>
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </div>

            {/* Cities & Communities */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2.5 rounded-lg border border-border/70 p-4">
                <span className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Cities &amp; Regions
                </span>
                {affiliations.cities.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {affiliations.cities.map((c) => (
                      <Badge key={c} variant="secondary" className="gap-1">
                        {c}
                        <button
                          type="button"
                          aria-label={`Remove ${c}`}
                          onClick={() =>
                            setAffiliations((prev) => ({
                              ...prev,
                              cities: prev.cities.filter((item) => item !== c),
                            }))
                          }
                        >
                          <X className="size-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <Input
                    placeholder="Dallas, TX"
                    value={cityInput}
                    onChange={(e) => setCityInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSimpleTag("cities", cityInput);
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!cityInput.trim()}
                    onClick={() => addSimpleTag("cities", cityInput)}
                  >
                    Add
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5 rounded-lg border border-border/70 p-4">
                <span className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Communities &amp; Organizations
                </span>
                {affiliations.communities.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {affiliations.communities.map((c) => (
                      <Badge key={c} variant="secondary" className="gap-1">
                        {c}
                        <button
                          type="button"
                          aria-label={`Remove ${c}`}
                          onClick={() =>
                            setAffiliations((prev) => ({
                              ...prev,
                              communities: prev.communities.filter(
                                (item) => item !== c
                              ),
                            }))
                          }
                        >
                          <X className="size-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <Input
                    placeholder="EA Network, Junior League..."
                    value={communityInput}
                    onChange={(e) => setCommunityInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSimpleTag("communities", communityInput);
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!communityInput.trim()}
                    onClick={() => addSimpleTag("communities", communityInput)}
                  >
                    Add
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => goToStep(2)}
              >
                <ArrowLeft className="size-4" />
                Back
              </Button>
              <Button
                type="button"
                size="lg"
                disabled={busy}
                onClick={handleSaveAffiliations}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Briefcase className="size-4" />
                )}
                Save &amp; Continue
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* STEP 4: APPLICATION PROFILE                                       */}
        {/* ================================================================= */}
        {step === 4 && (
          <section className="space-y-6 rounded-xl border border-border/80 bg-card p-6">
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                Step 04 · Portal Automation Assist
              </p>
              <h1 className="text-xl font-semibold tracking-tight">
                Application Profile
              </h1>
              <p className="text-sm text-muted-foreground">
                Powers the 1-click{" "}
                <strong className="font-medium text-foreground">
                  AI Browser Application Prompt Generator
                </strong>{" "}
                so Workday, Greenhouse, and Lever portals are filled accurately
                and stop right before Submit.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Full Name
                </label>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jordan Taylor"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Reply-to Email
                </label>
                <Input
                  type="email"
                  value={replyToEmail}
                  onChange={(e) => setReplyToEmail(e.target.value)}
                  placeholder="you@gmail.com"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Headline
                </label>
                <Input
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Senior Executive Assistant"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Phone Number
                </label>
                <Input
                  type="tel"
                  value={appProfile.phone}
                  onChange={(e) =>
                    setAppProfile((p) => ({ ...p, phone: e.target.value }))
                  }
                  placeholder="(214) 555-0148"
                />
              </div>

              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div className="space-y-1.5">
                  <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                    City
                  </label>
                  <Input
                    value={appProfile.city}
                    onChange={(e) =>
                      setAppProfile((p) => ({ ...p, city: e.target.value }))
                    }
                    placeholder="Dallas"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                    State
                  </label>
                  <Input
                    value={appProfile.state}
                    onChange={(e) =>
                      setAppProfile((p) => ({ ...p, state: e.target.value }))
                    }
                    placeholder="TX"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                    ZIP
                  </label>
                  <Input
                    value={appProfile.zip}
                    onChange={(e) =>
                      setAppProfile((p) => ({ ...p, zip: e.target.value }))
                    }
                    placeholder="75205"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  LinkedIn URL
                </label>
                <Input
                  value={appProfile.linkedinUrl}
                  onChange={(e) =>
                    setAppProfile((p) => ({
                      ...p,
                      linkedinUrl: e.target.value,
                    }))
                  }
                  placeholder="https://www.linkedin.com/in/your-handle"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Timezone
                </label>
                <Select
                  value={timezone}
                  onValueChange={(val) => {
                    if (val) setTimezoneOverride(val);
                  }}
                >
                  <SelectTrigger aria-label="Timezone" className="w-full font-mono text-xs">
                    <SelectValue>{timezone}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {timezoneOptions.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Notice Period
                </label>
                <Input
                  value={appProfile.noticePeriod}
                  onChange={(e) =>
                    setAppProfile((p) => ({
                      ...p,
                      noticePeriod: e.target.value,
                    }))
                  }
                  placeholder="2 weeks"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  Portfolio / Website (Optional)
                </label>
                <Input
                  value={appProfile.portfolioUrl}
                  onChange={(e) =>
                    setAppProfile((p) => ({
                      ...p,
                      portfolioUrl: e.target.value,
                    }))
                  }
                  placeholder="https://..."
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border border-border/70 bg-muted/20 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium">
                    Authorized to work in the US
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Standard US portal screening question
                  </p>
                </div>
                <Switch
                  checked={appProfile.workAuthorizedUs}
                  onCheckedChange={(checked) =>
                    setAppProfile((p) => ({ ...p, workAuthorizedUs: checked }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border border-border/70 bg-muted/20 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium">
                    Requires visa sponsorship
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Now or in the future
                  </p>
                </div>
                <Switch
                  checked={appProfile.requiresSponsorship}
                  onCheckedChange={(checked) =>
                    setAppProfile((p) => ({
                      ...p,
                      requiresSponsorship: checked,
                    }))
                  }
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => goToStep(3)}
              >
                <ArrowLeft className="size-4" />
                Back
              </Button>
              <Button
                type="button"
                size="lg"
                disabled={busy}
                onClick={handleSaveApplicationProfile}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <UserCheck className="size-4" />
                )}
                Save &amp; Continue
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* STEP 5: LINKEDIN CONNECTIONS.CSV IMPORT                           */}
        {/* ================================================================= */}
        {step === 5 && (
          <section className="space-y-6 rounded-xl border border-border/80 bg-card p-6">
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                Step 05 · Zero-Ban-Risk Network Graph
              </p>
              <h1 className="text-xl font-semibold tracking-tight">
                Import LinkedIn Connections.csv
              </h1>
              <p className="text-sm text-muted-foreground">
                Upload your official LinkedIn data export to seed 1st-degree
                contacts across target companies—with zero risk to your LinkedIn
                account. BagChase automatically skips LinkedIn&apos;s 3-line
                Notes preamble.
              </p>
            </div>

            {csvImported.importedCount > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  <div>
                    <p className="font-medium text-foreground">
                      {csvImported.importedCount.toLocaleString("en-US")}{" "}
                      1st-degree contacts ready
                    </p>
                    <p className="text-muted-foreground">
                      {csvImported.uniqueCompanies
                        ? `Spanning ${csvImported.uniqueCompanies} companies`
                        : "Ready for Tier-1 and Tier-2 warm path matching"}
                    </p>
                  </div>
                </div>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  Tier 1 Seeded
                </Badge>
              </div>
            )}

            {/* Collapsible 3-step export guide */}
            <div className="rounded-lg border border-border/70 bg-muted/20">
              <button
                type="button"
                onClick={() => setShowCsvGuide((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium"
              >
                <span>How to export Connections.csv from LinkedIn (60 sec)</span>
                {showCsvGuide ? (
                  <ChevronUp className="size-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="size-4 text-muted-foreground" />
                )}
              </button>
              {showCsvGuide && (
                <ol className="space-y-1.5 border-t border-border/60 px-4 py-3 text-xs text-muted-foreground">
                  <li>
                    1. Open LinkedIn &rarr;{" "}
                    <strong className="text-foreground">
                      Settings &amp; Privacy
                    </strong>{" "}
                    &rarr;{" "}
                    <strong className="text-foreground">Data Privacy</strong>.
                  </li>
                  <li>
                    2. Click{" "}
                    <strong className="text-foreground">
                      Get a copy of your data
                    </strong>{" "}
                    &rarr; check only{" "}
                    <strong className="text-foreground">Connections</strong>{" "}
                    &rarr; Request archive.
                  </li>
                  <li>
                    3. Download the ZIP LinkedIn emails you and drop{" "}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                      Connections.csv
                    </code>{" "}
                    below.
                  </li>
                </ol>
              )}
            </div>

            <label
              onDragOver={(e) => {
                e.preventDefault();
                setCsvDragOver(true);
              }}
              onDragLeave={() => setCsvDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setCsvDragOver(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                if (dropped) {
                  void handleCsvFileSelected(dropped);
                }
              }}
              className={[
                "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center transition-colors",
                csvDragOver
                  ? "border-primary bg-primary/5"
                  : "border-border bg-muted/20 hover:border-primary/60 hover:bg-muted/40",
              ].join(" ")}
            >
              <Upload className="size-6 text-muted-foreground" />
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  {csvFile ? csvFile.name : "Drop Connections.csv here or click to browse"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {csvPreview
                    ? `Detected ${csvPreview.count.toLocaleString("en-US")} contacts across ${csvPreview.companies.toLocaleString("en-US")} companies`
                    : "CSV up to 15 MB · Re-uploading is idempotent (no duplicates)"}
                </p>
              </div>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) =>
                  void handleCsvFileSelected(e.target.files?.[0] ?? null)
                }
              />
            </label>

            {csvPreview && csvPreview.sampleContacts.length > 0 && (
              <div className="space-y-2.5 rounded-lg border border-border/70 bg-muted/10 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-foreground">
                      Detected Contacts Preview
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Showing first {csvPreview.sampleContacts.length} of{" "}
                      {csvPreview.count.toLocaleString("en-US")} contacts across{" "}
                      {csvPreview.companies.toLocaleString("en-US")} companies
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCsvFile(null);
                      setCsvPreview(null);
                      if (csvInputRef.current) csvInputRef.current.value = "";
                    }}
                    className="h-7 text-xs text-muted-foreground hover:text-destructive"
                  >
                    <X className="size-3.5" />
                    Clear file
                  </Button>
                </div>

                <div className="overflow-hidden rounded-md border border-border/70 bg-background">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableHead className="h-8 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                          Name
                        </TableHead>
                        <TableHead className="h-8 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                          Company
                        </TableHead>
                        <TableHead className="h-8 px-3 font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                          Title
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {csvPreview.sampleContacts.map((contact, idx) => (
                        <TableRow
                          key={`${contact.name}-${contact.company}-${idx}`}
                        >
                          <TableCell className="px-3 py-2 text-xs font-medium whitespace-normal text-foreground">
                            {contact.name}
                          </TableCell>
                          <TableCell className="px-3 py-2 text-xs whitespace-normal text-muted-foreground">
                            {contact.company || "—"}
                          </TableCell>
                          <TableCell className="px-3 py-2 text-xs whitespace-normal text-muted-foreground">
                            {contact.title || "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => goToStep(4)}
              >
                <ArrowLeft className="size-4" />
                Back
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => goToStep(6)}
                >
                  Skip — upload later in Settings
                </Button>
                {csvFile ? (
                  <Button
                    type="button"
                    size="lg"
                    disabled={busy}
                    onClick={handleImportConnections}
                  >
                    {busy ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Users className="size-4" />
                    )}
                    Import {csvPreview?.count ?? ""} Contacts
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="lg"
                    onClick={() => goToStep(6)}
                  >
                    Continue
                    <ArrowRight className="size-4" />
                  </Button>
                )}
              </div>
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* STEP 6: CONNECT GMAIL VIA COMPOSIO & LAUNCH                       */}
        {/* ================================================================= */}
        {step === 6 && (
          <section className="space-y-6 rounded-xl border border-border/80 bg-card p-6">
            <div className="space-y-1.5">
              <p className="font-mono text-[10px] tracking-[0.2em] text-primary uppercase">
                Step 06 · Managed Gmail Sync
              </p>
              <h1 className="text-xl font-semibold tracking-tight">
                Connect Gmail via Composio &amp; Launch
              </h1>
              <p className="text-sm text-muted-foreground">
                Connect your Gmail through Composio&apos;s Google-verified OAuth
                so BagChase can detect recruiter replies, auto-stop follow-up
                sequences, and help you send 1-click drafts. All Gmail-grounded
                AI prompts enforce Zero Data Retention.
              </p>
            </div>

            {gmailConnected ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  <div>
                    <p className="font-medium text-foreground">
                      Gmail connected
                      {initialState.gmail.externalEmail
                        ? ` (${initialState.gmail.externalEmail})`
                        : ""}
                    </p>
                    <p className="text-muted-foreground">
                      Auto-stop on reply and daily send cap guardrails are active.
                    </p>
                  </div>
                </div>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  Connected
                </Badge>
              </div>
            ) : (
              !initialState.composioConfigured && (
                <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-400" />
                  <p>
                    <strong className="text-foreground">
                      Composio key not configured yet.
                    </strong>{" "}
                    Add{" "}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                      COMPOSIO_API_KEY
                    </code>{" "}
                    to <code className="font-mono text-[11px]">.env.local</code>{" "}
                    to enable 1-click Gmail OAuth. You can still launch
                    BagChase now and connect Gmail later in Settings.
                  </p>
                </div>
              )
            )}

            {/* Permission Scope Cards */}
            <div className="space-y-2.5">
              <span className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                Permission Scope
              </span>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {GMAIL_SCOPES.map((option) => {
                  const selected = gmailScope === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setGmailScope(option.value)}
                      className={[
                        "flex flex-col items-start gap-1.5 rounded-lg border p-3.5 text-left transition-colors",
                        selected
                          ? "border-primary bg-primary/10"
                          : "border-border/70 bg-background hover:bg-muted/40",
                      ].join(" ")}
                    >
                      <span className="text-xs font-semibold text-foreground">
                        {option.label}
                      </span>
                      <span className="text-[11px] leading-relaxed text-muted-foreground">
                        {option.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Daily Send Cap Stepper */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border/70 bg-muted/20 p-4">
              <div className="space-y-0.5">
                <p className="text-xs font-medium">
                  Daily Outbound Send Cap (Deliverability Guardrail)
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Protects your personal Gmail sender reputation (recommended:
                  15–25/day).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setDailySendLimit((v) => Math.max(1, v - 5))
                  }
                >
                  -5
                </Button>
                <span className="w-20 text-center font-mono text-sm font-semibold">
                  {dailySendLimit} / day
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setDailySendLimit((v) => Math.min(50, v + 5))
                  }
                >
                  +5
                </Button>
              </div>
            </div>

            {gmailError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-1">
                  <p className="font-medium">Gmail connection failed</p>
                  <p className="leading-relaxed opacity-90">{gmailError}</p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => goToStep(5)}
              >
                <ArrowLeft className="size-4" />
                Back
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                {!gmailConnected && (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={busy}
                    onClick={handleConnectGmail}
                  >
                    {busy ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Mail className="size-4" />
                    )}
                    Connect Gmail
                  </Button>
                )}
                <Button
                  type="button"
                  size="lg"
                  disabled={busy}
                  onClick={handleCompleteOnboarding}
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Sparkles className="size-4" />
                  )}
                  {gmailConnected ? "Enter BagChase" : "Skip & Enter BagChase"}
                  <ArrowRight className="size-4" />
                </Button>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
