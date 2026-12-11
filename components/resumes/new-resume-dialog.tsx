"use client";

import * as React from "react";
import { FileCheck02, UploadCloud02, XClose } from "@untitledui/icons";
import { Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SUGGESTED_ARCHETYPES } from "@/lib/resumes/data";
import type {
  CandidateProfileSummary,
  ResumeArchetype,
  ResumeEducation,
  ResumeExperience,
  ResumeVariant,
} from "@/lib/resumes/types";

type ParseStage = "idle" | "uploading" | "extracting" | "structuring" | "done" | "error";

interface NewResumeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (variant: ResumeVariant) => void;
  profile: CandidateProfileSummary;
  existingArchetypes?: string[];
  configured?: boolean;
  authenticated?: boolean;
}

export function NewResumeDialog({
  open,
  onOpenChange,
  onCreate,
  profile,
  existingArchetypes = [],
  configured = true,
  authenticated = true,
}: NewResumeDialogProps) {
  const defaultContactLine = [
    profile.location,
    profile.replyToEmail,
    profile.linkedinUrl,
  ]
    .filter(Boolean)
    .join(" · ");

  const [name, setName] = React.useState("");
  const [version, setVersion] = React.useState("v1.0");
  const [archetype, setArchetype] = React.useState<ResumeArchetype>(
    "C-Suite Executive Assistant"
  );
  const [candidateName, setCandidateName] = React.useState(profile.fullName);
  const [contactLine, setContactLine] = React.useState(defaultContactLine);
  const [headline, setHeadline] = React.useState(profile.headline || "");
  const [summary, setSummary] = React.useState("");
  const [skillsText, setSkillsText] = React.useState("");
  const [experience, setExperience] = React.useState<ResumeExperience[]>([
    {
      id: "exp-1",
      company: "",
      role: "",
      period: "",
      location: profile.location || "Remote (US)",
      bullets: [],
    },
  ]);
  const [education, setEducation] = React.useState<ResumeEducation[]>([]);

  const [parseStage, setParseStage] = React.useState<ParseStage>("idle");
  const [uploadedFileName, setUploadedFileName] = React.useState<string | null>(
    null
  );
  const [sourceStoragePath, setSourceStoragePath] = React.useState<string | null>(
    null
  );
  const [sourceMimeType, setSourceMimeType] = React.useState<string | null>(
    null
  );
  const [rawText, setRawText] = React.useState<string | null>(null);
  const [warnings, setWarnings] = React.useState<string[]>([]);
  const [showPasteFallback, setShowPasteFallback] = React.useState(false);
  const [pastedText, setPastedText] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const archetypePresets = React.useMemo(
    () =>
      Array.from(
        new Set([...SUGGESTED_ARCHETYPES, ...existingArchetypes].filter(Boolean))
      ),
    [existingArchetypes]
  );

  function resetForm() {
    setName("");
    setVersion("v1.0");
    setArchetype("C-Suite Executive Assistant");
    setCandidateName(profile.fullName);
    setContactLine(defaultContactLine);
    setHeadline(profile.headline || "");
    setSummary("");
    setSkillsText("");
    setExperience([
      {
        id: "exp-1",
        company: "",
        role: "",
        period: "",
        location: profile.location || "Remote (US)",
        bullets: [],
      },
    ]);
    setEducation([]);
    setParseStage("idle");
    setUploadedFileName(null);
    setSourceStoragePath(null);
    setSourceMimeType(null);
    setRawText(null);
    setWarnings([]);
    setShowPasteFallback(false);
    setPastedText("");
    setError(null);
  }

  function hydrateParsedPayload(data: {
    storagePath?: string | null;
    fileName?: string;
    mimeType?: string;
    rawText?: string;
    warnings?: string[];
    parsed: {
      name: string;
      archetype: string;
      candidateName: string;
      headline: string;
      contactLine: string;
      summary: string;
      skills: string[];
      experience: ResumeExperience[];
      education: ResumeEducation[];
    };
  }) {
    const p = data.parsed;
    if (p.name) setName(p.name);
    if (p.archetype) setArchetype(p.archetype);
    if (p.candidateName) setCandidateName(p.candidateName);
    if (p.headline) setHeadline(p.headline);
    if (p.contactLine) setContactLine(p.contactLine);
    if (p.summary) setSummary(p.summary);
    if (p.skills.length > 0) setSkillsText(p.skills.join(", "));
    if (p.experience.length > 0) setExperience(p.experience);
    if (p.education.length > 0) setEducation(p.education);
    setSourceStoragePath(data.storagePath ?? null);
    setSourceMimeType(data.mimeType ?? null);
    setRawText(data.rawText ?? null);
    setWarnings(data.warnings ?? []);
    setParseStage("done");
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setError(null);
    setWarnings([]);
    setShowPasteFallback(false);

    if (file.size > 10 * 1024 * 1024) {
      setError("File exceeds the 10 MB maximum upload limit.");
      return;
    }

    setUploadedFileName(file.name);

    if (!configured || !authenticated) {
      // Offline preview fallback for .md/.txt only
      if (/\.(md|markdown|txt)$/i.test(file.name)) {
        const text = await file.text();
        setRawText(text);
        if (!name.trim()) {
          setName(file.name.replace(/\.(md|markdown|txt)$/i, ""));
        }
        setSummary(text.slice(0, 500));
        setParseStage("done");
      } else {
        setError(
          "Configure Supabase + sign in to run server-side PDF/DOCX extraction."
        );
      }
      return;
    }

    setParseStage("uploading");
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (archetype.trim()) formData.append("archetype", archetype.trim());

      const stageTimer = setTimeout(() => setParseStage("extracting"), 400);
      const aiTimer = setTimeout(() => setParseStage("structuring"), 1200);

      const res = await fetch("/api/resumes/parse", {
        method: "POST",
        body: formData,
      });

      clearTimeout(stageTimer);
      clearTimeout(aiTimer);

      const json = (await res.json()) as {
        error?: string;
        code?: string;
        storagePath?: string | null;
        fileName?: string;
        mimeType?: string;
        rawText?: string;
        warnings?: string[];
        parsed?: {
          name: string;
          archetype: string;
          candidateName: string;
          headline: string;
          contactLine: string;
          summary: string;
          skills: string[];
          experience: ResumeExperience[];
          education: ResumeEducation[];
        };
      };

      if (!res.ok || !json.parsed) {
        setParseStage("error");
        if (json.code === "SCANNED_PDF") {
          setShowPasteFallback(true);
        }
        setError(json.error || "Failed to parse uploaded resume file.");
        return;
      }

      hydrateParsedPayload({
        storagePath: json.storagePath,
        fileName: json.fileName,
        mimeType: json.mimeType,
        rawText: json.rawText,
        warnings: json.warnings,
        parsed: json.parsed,
      });
    } catch (err) {
      setParseStage("error");
      setError(
        err instanceof Error ? err.message : "Upload and parse failed."
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleParsePastedText() {
    if (pastedText.trim().length < 30) {
      setError("Paste at least 30 characters of resume text.");
      return;
    }
    setError(null);
    if (!configured || !authenticated) {
      setRawText(pastedText.trim());
      if (!name.trim()) setName("Pasted Resume");
      setSummary(pastedText.trim().slice(0, 500));
      setParseStage("done");
      setShowPasteFallback(false);
      return;
    }
    setParseStage("structuring");
    try {
      const res = await fetch("/api/resumes/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: pastedText,
          fileName: uploadedFileName || "pasted-resume.txt",
          archetype,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        storagePath?: string | null;
        fileName?: string;
        mimeType?: string;
        rawText?: string;
        warnings?: string[];
        parsed?: {
          name: string;
          archetype: string;
          candidateName: string;
          headline: string;
          contactLine: string;
          summary: string;
          skills: string[];
          experience: ResumeExperience[];
          education: ResumeEducation[];
        };
      };
      if (!res.ok || !json.parsed) {
        throw new Error(json.error || "Failed to parse pasted resume text.");
      }
      hydrateParsedPayload({
        storagePath: json.storagePath,
        fileName: json.fileName,
        mimeType: json.mimeType,
        rawText: json.rawText,
        warnings: json.warnings,
        parsed: json.parsed,
      });
      setShowPasteFallback(false);
    } catch (err) {
      setParseStage("error");
      setError(err instanceof Error ? err.message : "Failed to parse text.");
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Enter a variant name (e.g. C-Suite Executive Assistant).");
      return;
    }

    const parsedSkills = skillsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const cleanedExperience = experience
      .map((exp) => ({
        ...exp,
        company: exp.company.trim(),
        role: exp.role.trim(),
        period: exp.period.trim(),
        location: exp.location.trim(),
        bullets: exp.bullets.map((b) => b.trim()).filter(Boolean),
      }))
      .filter((exp) => exp.company || exp.role || exp.bullets.length > 0);

    const cleanedEducation = education
      .map((edu) => ({
        ...edu,
        school: edu.school.trim(),
        degree: edu.degree.trim(),
        year: edu.year.trim(),
      }))
      .filter((edu) => edu.school);

    const highlights = cleanedExperience
      .flatMap((e) => e.bullets)
      .slice(0, 3);

    const payload = {
      name: cleanName,
      version: version.trim() || "v1.0",
      archetype: archetype.trim() || "C-Suite Executive Assistant",
      candidateName: candidateName.trim() || profile.fullName || "Candidate",
      headline: headline.trim() || `${cleanName} · ${archetype.trim()}`,
      contactLine: contactLine.trim() || defaultContactLine,
      summary: summary.trim(),
      skills: parsedSkills,
      highlights,
      experience: cleanedExperience,
      education: cleanedEducation,
      sourceStoragePath,
      sourceFileName: uploadedFileName,
      sourceMimeType,
      rawText,
    };

    if (!configured || !authenticated) {
      onCreate({
        id: `preview-${Date.now()}`,
        ...payload,
        updatedAt: "Just now",
      });
      resetForm();
      onOpenChange(false);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/resumes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        variant?: ResumeVariant;
        error?: string;
      };
      if (!res.ok || !json.variant) {
        throw new Error(json.error || "Failed to save resume variant.");
      }
      onCreate(json.variant);
      resetForm();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save resume.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setError(null);
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">
            Upload or create resume variant
          </DialogTitle>
          <DialogDescription className="text-xs">
            Upload a real .pdf, .docx, .md, or .txt resume (max 10 MB) for server-side extraction &amp; AI structuring, or author a variant directly.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Upload dropzone + 3-stage progress stepper */}
          <div className="rounded-lg border border-dashed border-border bg-muted/30 p-3.5 transition-colors hover:border-primary/40">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.md,.markdown,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-md border border-border bg-card text-primary">
                  {parseStage === "uploading" ||
                  parseStage === "extracting" ||
                  parseStage === "structuring" ? (
                    <Loader2Icon className="size-4 animate-spin" />
                  ) : uploadedFileName && parseStage === "done" ? (
                    <FileCheck02 className="size-4" strokeWidth={1.7} />
                  ) : (
                    <UploadCloud02 className="size-4" strokeWidth={1.7} />
                  )}
                </div>
                <div>
                  <p className="text-xs font-medium text-foreground">
                    {parseStage === "uploading"
                      ? "1/3 Uploading securely to resume-uploads…"
                      : parseStage === "extracting"
                        ? "2/3 Extracting text from PDF/DOCX…"
                        : parseStage === "structuring"
                          ? "3/3 Structuring experience & skills with AI…"
                          : uploadedFileName
                            ? `Parsed ${uploadedFileName}${sourceStoragePath ? " · Original stored" : ""}`
                            : "Upload .pdf, .docx, .md, or .txt (max 10 MB)"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Real server-side extraction via unpdf / mammoth + OpenRouter structured parsing.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {uploadedFileName && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setUploadedFileName(null);
                      setSourceStoragePath(null);
                      setParseStage("idle");
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                  >
                    <XClose className="size-3" strokeWidth={1.7} />
                    Clear
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={
                    parseStage === "uploading" ||
                    parseStage === "extracting" ||
                    parseStage === "structuring"
                  }
                  onClick={() => setShowPasteFallback((v) => !v)}
                >
                  {showPasteFallback ? "Hide paste" : "Paste text"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    parseStage === "uploading" ||
                    parseStage === "extracting" ||
                    parseStage === "structuring"
                  }
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose file
                </Button>
              </div>
            </div>

            {warnings.length > 0 && (
              <div className="mt-2.5 rounded-md bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                {warnings.join(" ")}
              </div>
            )}

            {showPasteFallback && (
              <div className="mt-3 space-y-2 border-t border-border pt-3">
                <p className="text-[11px] font-medium text-foreground">
                  Paste resume text to parse with AI:
                </p>
                <Textarea
                  rows={4}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Paste your full resume text here to extract roles, bullets, skills, and education automatically…"
                />
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={parseStage === "structuring"}
                  onClick={handleParsePastedText}
                >
                  {parseStage === "structuring" && (
                    <Loader2Icon className="mr-1.5 size-3 animate-spin" />
                  )}
                  Structure pasted text
                </Button>
              </div>
            )}
          </div>

          {/* Core Identity & Freeform EA Archetype */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-muted-foreground">
                Variant Name
              </span>
              <Input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. C-Suite Executive Assistant"
                required
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Version Tag
              </span>
              <Input
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="v1.0"
                className="font-mono"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Archetype (pick a preset or type custom)
              </span>
              <Input
                list="bagchase-archetype-presets"
                value={archetype}
                onChange={(e) => setArchetype(e.target.value)}
                placeholder="C-Suite Executive Assistant"
                maxLength={60}
              />
              <datalist id="bagchase-archetype-presets">
                {archetypePresets.map((preset) => (
                  <option key={preset} value={preset} />
                ))}
              </datalist>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Resume Headline
              </span>
              <Input
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Senior Executive Assistant · C-Suite & Remote Operations"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Candidate Name
              </span>
              <Input
                value={candidateName}
                onChange={(e) => setCandidateName(e.target.value)}
                placeholder="Your full name"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Contact Line
              </span>
              <Input
                value={contactLine}
                onChange={(e) => setContactLine(e.target.value)}
                placeholder="Dallas, TX · email@domain.com · linkedin.com/in/..."
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Executive Summary
            </span>
            <Textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={3}
              placeholder="2–3 crisp sentences framing your executive partnership scope, remote fluency, and measurable outcomes..."
            />
          </label>

          <label className="block space-y-1.5">
            <span className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Core Skills &amp; Tools (comma-separated)</span>
              <span className="font-mono text-[11px] tabular-nums">
                {skillsText
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean).length}{" "}
                skills
              </span>
            </span>
            <Input
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="Executive Calendar Management, Board Prep, Travel Logistics, Google Workspace, Notion, Slack"
            />
          </label>

          {/* Multi-Experience Review */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Experience ({experience.length})
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  setExperience((prev) => [
                    ...prev,
                    {
                      id: `exp-${Date.now()}`,
                      company: "",
                      role: "",
                      period: "",
                      location: "",
                      bullets: [],
                    },
                  ])
                }
              >
                <PlusIcon className="mr-1 size-3" />
                Add role
              </Button>
            </div>

            {experience.map((exp, idx) => (
              <div
                key={exp.id}
                className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Role #{idx + 1}
                  </span>
                  {experience.length > 1 && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() =>
                        setExperience((prev) =>
                          prev.filter((item) => item.id !== exp.id)
                        )
                      }
                    >
                      <Trash2Icon className="size-3.5 text-muted-foreground" />
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    value={exp.company}
                    onChange={(e) =>
                      setExperience((prev) =>
                        prev.map((item) =>
                          item.id === exp.id
                            ? { ...item, company: e.target.value }
                            : item
                        )
                      )
                    }
                    placeholder="Company"
                  />
                  <Input
                    value={exp.role}
                    onChange={(e) =>
                      setExperience((prev) =>
                        prev.map((item) =>
                          item.id === exp.id
                            ? { ...item, role: e.target.value }
                            : item
                        )
                      )
                    }
                    placeholder="Role Title (e.g. Executive Assistant to CEO)"
                  />
                  <Input
                    value={exp.period}
                    onChange={(e) =>
                      setExperience((prev) =>
                        prev.map((item) =>
                          item.id === exp.id
                            ? { ...item, period: e.target.value }
                            : item
                        )
                      )
                    }
                    placeholder="2022 – Present"
                  />
                  <Input
                    value={exp.location}
                    onChange={(e) =>
                      setExperience((prev) =>
                        prev.map((item) =>
                          item.id === exp.id
                            ? { ...item, location: e.target.value }
                            : item
                        )
                      )
                    }
                    placeholder="Remote (US)"
                  />
                </div>
                <Textarea
                  rows={3}
                  value={exp.bullets.join("\n")}
                  onChange={(e) =>
                    setExperience((prev) =>
                      prev.map((item) =>
                        item.id === exp.id
                          ? {
                              ...item,
                              bullets: e.target.value
                                .split(/\r?\n/)
                                .map((b) => b.replace(/^[-*•]\s*/, "")),
                            }
                          : item
                      )
                    )
                  }
                  placeholder="Key impact bullets (one per line)…"
                />
              </div>
            ))}
          </div>

          {/* Education Review */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Education ({education.length})
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  setEducation((prev) => [
                    ...prev,
                    {
                      id: `edu-${Date.now()}`,
                      school: "",
                      degree: "",
                      year: "",
                    },
                  ])
                }
              >
                <PlusIcon className="mr-1 size-3" />
                Add education
              </Button>
            </div>
            {education.map((edu, idx) => (
              <div
                key={edu.id ?? idx}
                className="grid grid-cols-1 gap-2 sm:grid-cols-6 items-center"
              >
                <Input
                  className="sm:col-span-2"
                  value={edu.school}
                  onChange={(e) =>
                    setEducation((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, school: e.target.value } : item
                      )
                    )
                  }
                  placeholder="University / School"
                />
                <Input
                  className="sm:col-span-3"
                  value={edu.degree}
                  onChange={(e) =>
                    setEducation((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, degree: e.target.value } : item
                      )
                    )
                  }
                  placeholder="Degree"
                />
                <div className="flex items-center gap-1">
                  <Input
                    value={edu.year}
                    onChange={(e) =>
                      setEducation((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, year: e.target.value } : item
                        )
                      )
                    }
                    placeholder="Year"
                  />
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    onClick={() =>
                      setEducation((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2Icon className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {error && (
            <p className="text-xs font-medium text-destructive">{error}</p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />}
              Save variant
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
