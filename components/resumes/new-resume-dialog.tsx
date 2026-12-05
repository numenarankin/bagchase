"use client";

import * as React from "react";
import { FileCheck02, UploadCloud02, XClose } from "@untitledui/icons";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CANDIDATE_PROFILE } from "@/lib/bagchase/canonical";
import { ARCHETYPE_OPTIONS } from "@/lib/resumes/data";
import type { ResumeArchetype, ResumeVariant } from "@/lib/resumes/types";

let nextCustomVariantSeq = 1;

interface NewResumeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (variant: ResumeVariant) => void;
}

export function NewResumeDialog({
  open,
  onOpenChange,
  onCreate,
}: NewResumeDialogProps) {
  const [name, setName] = React.useState("");
  const [version, setVersion] = React.useState("v1.0");
  const [archetype, setArchetype] =
    React.useState<ResumeArchetype>("Full-Stack & 0→1");
  const [headline, setHeadline] = React.useState("");
  const [summary, setSummary] = React.useState("");
  const [skillsText, setSkillsText] = React.useState(
    "TypeScript, React, Next.js, Node.js, PostgreSQL"
  );
  const [company, setCompany] = React.useState("RelayDB");
  const [roleTitle, setRoleTitle] = React.useState("Staff Software Engineer");
  const [bulletsText, setBulletsText] = React.useState("");
  const [uploadedFileName, setUploadedFileName] = React.useState<string | null>(
    null
  );
  const [error, setError] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  function resetForm() {
    setName("");
    setVersion("v1.0");
    setArchetype("Full-Stack & 0→1");
    setHeadline("");
    setSummary("");
    setSkillsText("TypeScript, React, Next.js, Node.js, PostgreSQL");
    setCompany("RelayDB");
    setRoleTitle("Staff Software Engineer");
    setBulletsText("");
    setUploadedFileName(null);
    setError(null);
  }

  function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploadedFileName(file.name);
    const derivedName = file.name
      .replace(/\.(pdf|docx|md|markdown|txt)$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());

    if (!name.trim()) {
      setName(derivedName);
    }

    const isRichDoc = /\.(pdf|docx)$/i.test(file.name);
    if (isRichDoc) {
      if (!headline.trim()) {
        setHeadline(`${derivedName} · ${archetype}`);
      }
      if (!summary.trim()) {
        setSummary(
          `Structured draft imported from ${file.name}. Review and refine your core scope, technical depth, and quantified outcomes below.`
        );
      }
      if (!bulletsText.trim()) {
        setBulletsText(
          [
            `Imported experience highlights from ${file.name} — replace with quantified metrics and systems scope`,
            "Architected high-reliability customer-facing workflows with measurable latency and conversion improvements",
            "Led cross-functional roadmap execution from technical specification through production launch",
          ].join("\n")
        );
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      if (!content.trim()) return;

      const lines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      const bulletLines = lines
        .filter((line) => /^[-*•]\s+/.test(line))
        .map((line) => line.replace(/^[-*•]\s+/, ""));

      const proseLines = lines.filter(
        (line) => !/^#/.test(line) && !/^[-*•]\s+/.test(line)
      );

      if (proseLines.length > 0 && !summary.trim()) {
        setSummary(proseLines.slice(0, 3).join(" "));
      }
      if (bulletLines.length > 0 && !bulletsText.trim()) {
        setBulletsText(bulletLines.slice(0, 5).join("\n"));
      }
    };
    reader.readAsText(file);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanSummary = summary.trim();

    if (!cleanName) {
      setError("Enter a variant name (e.g. Principal Platform Engineer).");
      return;
    }

    const parsedSkills = skillsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedBullets = bulletsText
      .split(/\r?\n/)
      .map((b) => b.replace(/^[-*•]\s*/, "").trim())
      .filter(Boolean);

    const finalBullets =
      parsedBullets.length > 0
        ? parsedBullets
        : [
            "Led architecture and delivery of core product workflows with measurable latency and reliability improvements.",
            "Partnered with product, design, and customers to ship high-leverage roadmap milestones end-to-end.",
          ];

    const finalSummary =
      cleanSummary ||
      `${cleanName} focused on ${archetype} delivery, high-reliability architecture, and measurable customer outcomes.`;

    const seq = nextCustomVariantSeq++;
    const newVariant: ResumeVariant = {
      id: `var-custom-${seq}`,
      name: cleanName,
      version: version.trim() || "v1.0",
      archetype,
      updatedAt: "Just now",
      candidateName: CANDIDATE_PROFILE.name,
      headline: headline.trim() || `${cleanName} · ${archetype}`,
      contactLine: `${CANDIDATE_PROFILE.location} · ${CANDIDATE_PROFILE.email} · github.com/arivera-eng`,
      summary: finalSummary,
      skills:
        parsedSkills.length > 0
          ? parsedSkills
          : ["TypeScript", "System Design", "Product Engineering"],
      highlights: finalBullets.slice(0, 3),
      experience: [
        {
          id: `exp-custom-${seq}`,
          company: company.trim() || "RelayDB",
          role: roleTitle.trim() || cleanName,
          period: "2023 – Present",
          location: CANDIDATE_PROFILE.location,
          bullets: finalBullets,
        },
      ],
      education: [
        {
          school: "University of Washington",
          degree: "B.S. Computer Science",
          year: "2017",
        },
      ],
    };

    onCreate(newVariant);
    resetForm();
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setError(null);
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">
            New resume variant
          </DialogTitle>
          <DialogDescription className="text-xs">
            Import a PDF, DOCX, Markdown, or text resume, or author a targeted
            base variant.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Upload dropzone */}
          <div className="rounded-lg border border-dashed border-border bg-muted/30 p-3.5 transition-colors hover:border-primary/40">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.md,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-md border border-border bg-card text-primary">
                  {uploadedFileName ? (
                    <FileCheck02 className="size-4" strokeWidth={1.7} />
                  ) : (
                    <UploadCloud02 className="size-4" strokeWidth={1.7} />
                  )}
                </div>
                <div>
                  <p className="text-xs font-medium text-foreground">
                    {uploadedFileName
                      ? `Imported ${uploadedFileName}`
                      : "Import from .pdf, .docx, .md, or .txt"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Parses .md/.txt text directly or populates an editable draft
                    for .pdf/.docx.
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
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                  >
                    <XClose className="size-3" strokeWidth={1.7} />
                    Clear
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose file
                </Button>
              </div>
            </div>
          </div>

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
                placeholder="e.g. Principal Infrastructure Engineer"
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
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">
                Target Archetype
              </span>
              <Select
                value={archetype}
                onValueChange={(value) => {
                  if (value) setArchetype(value as ResumeArchetype);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{archetype}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {ARCHETYPE_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Resume Headline
              </span>
              <Input
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Staff Engineer · Distributed Storage & APIs"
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
              placeholder="2–3 crisp sentences framing your scope, domain depth, and measurable impact..."
            />
          </label>

          <label className="block space-y-1.5">
            <span className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Core skills (comma-separated)</span>
              <span className="font-mono text-[11px] tabular-nums">
                {
                  skillsText
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean).length
                }{" "}
                skills
              </span>
            </span>
            <Input
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="TypeScript, Go, PostgreSQL, Distributed Systems"
            />
          </label>

          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Lead Experience Company
                </span>
                <Input
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="RelayDB"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Role Title
                </span>
                <Input
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="Staff Software Engineer"
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Key Impact Bullets (one per line)
              </span>
              <Textarea
                value={bulletsText}
                onChange={(e) => setBulletsText(e.target.value)}
                rows={3}
                placeholder="Architected event pipeline handling 14M daily events at 99.995% availability&#10;Cut p99 API latency 64% across multi-region clusters"
              />
            </label>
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
            <Button type="submit">Save variant</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
