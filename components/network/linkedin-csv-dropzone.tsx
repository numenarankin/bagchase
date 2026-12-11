"use client";

import { useRef, useState } from "react";
import {
  CheckCircle,
  ChevronDown,
  ChevronUp,
  RefreshCw02,
  UploadCloud01,
  XClose,
} from "@untitledui/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface CsvImportSummary {
  parsedCount: number;
  importedCount: number;
  updatedCount: number;
  skippedRows: number;
  uniqueCompanies: number;
  matchedOpportunities: number;
  lastImportedAt: string;
}

interface CsvPreviewInfo {
  file: File;
  rowCount: number;
  uniqueCompanies: number;
  samples: Array<{ name: string; title: string; company: string }>;
}

interface LinkedInCsvDropzoneProps {
  onImported: (summary: CsvImportSummary) => void;
  lastImportedAt?: string | null;
  existingCount?: number;
}

function parseCsvRowCells(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function previewLinkedInCsv(text: string): {
  rowCount: number;
  uniqueCompanies: number;
  samples: Array<{ name: string; title: string; company: string }>;
  error?: string;
} {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // LinkedIn prepends 3 Notes lines before the header row ("First Name,Last Name,...")
  const headerIdx = lines.findIndex((line) => {
    const lower = line.toLowerCase();
    return (
      (lower.includes("first name") && lower.includes("last name")) ||
      (lower.includes("name") && lower.includes("company"))
    );
  });

  if (headerIdx < 0) {
    return {
      rowCount: 0,
      uniqueCompanies: 0,
      samples: [],
      error:
        'Could not find LinkedIn CSV header columns ("First Name", "Last Name", "Company"). Make sure you selected Connections.csv.',
    };
  }

  const headers = parseCsvRowCells(lines[headerIdx]).map((h) =>
    h.toLowerCase().trim()
  );
  const firstIdx = headers.findIndex((h) => h.includes("first"));
  const lastIdx = headers.findIndex((h) => h.includes("last"));
  const nameIdx = headers.findIndex((h) => h === "name" || h === "full name");
  const companyIdx = headers.findIndex((h) => h.includes("company"));
  const positionIdx = headers.findIndex(
    (h) => h.includes("position") || h.includes("title")
  );

  let rowCount = 0;
  const companies = new Set<string>();
  const samples: Array<{ name: string; title: string; company: string }> = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cells = parseCsvRowCells(lines[i]);
    const fullName =
      nameIdx >= 0
        ? (cells[nameIdx] ?? "").trim()
        : `${cells[firstIdx] ?? ""} ${cells[lastIdx] ?? ""}`.trim();
    if (!fullName) continue;
    rowCount += 1;
    const company = companyIdx >= 0 ? (cells[companyIdx] ?? "").trim() : "";
    const title = positionIdx >= 0 ? (cells[positionIdx] ?? "").trim() : "";
    if (company) companies.add(company.toLowerCase());
    if (samples.length < 3) {
      samples.push({ name: fullName, title, company });
    }
  }

  if (rowCount === 0) {
    return {
      rowCount: 0,
      uniqueCompanies: 0,
      samples: [],
      error: "No contact rows were found in this CSV file.",
    };
  }

  return { rowCount, uniqueCompanies: companies.size, samples };
}

export function LinkedInCsvDropzone({
  onImported,
  lastImportedAt,
  existingCount = 0,
}: LinkedInCsvDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CsvPreviewInfo | null>(null);
  const [summary, setSummary] = useState<CsvImportSummary | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);

  async function handleSelectFile(file: File) {
    setError(null);
    setSummary(null);
    if (!file.name.toLowerCase().endsWith(".csv") && !file.type.includes("csv")) {
      setError("Please select your LinkedIn Connections.csv export (.csv file).");
      return;
    }
    if (file.size === 0) {
      setError("Selected CSV file is empty.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("File exceeds 10 MB limit.");
      return;
    }

    try {
      const text = await file.text();
      const parsed = previewLinkedInCsv(text);
      if (parsed.error) {
        setPreview(null);
        setError(parsed.error);
        return;
      }
      setPreview({
        file,
        rowCount: parsed.rowCount,
        uniqueCompanies: parsed.uniqueCompanies,
        samples: parsed.samples,
      });
    } catch {
      setError("Could not read CSV file in browser.");
    }
  }

  async function handleConfirmImport() {
    if (!preview || uploading) return;
    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", preview.file);

      const res = await fetch("/api/network/import-csv", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as Partial<CsvImportSummary> & {
        error?: string;
      };

      if (!res.ok) {
        setError(
          json.error ?? `Failed to import Connections.csv (HTTP ${res.status}).`
        );
        return;
      }

      const result: CsvImportSummary = {
        parsedCount: json.parsedCount ?? preview.rowCount,
        importedCount: json.importedCount ?? 0,
        updatedCount: json.updatedCount ?? 0,
        skippedRows: json.skippedRows ?? 0,
        uniqueCompanies: json.uniqueCompanies ?? preview.uniqueCompanies,
        matchedOpportunities: json.matchedOpportunities ?? 0,
        lastImportedAt: json.lastImportedAt ?? new Date().toISOString(),
      };
      setPreview(null);
      setSummary(result);
      onImported(result);
    } catch {
      setError("Network error uploading Connections.csv.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-2.5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleSelectFile(file);
        }}
        className={cn(
          "flex flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 py-4 text-center transition-colors",
          dragging
            ? "border-primary bg-primary/10"
            : "border-border/80 bg-background/60 hover:border-primary/50"
        )}
      >
        <UploadCloud01
          className="size-5 text-primary"
          strokeWidth={1.6}
        />
        <div className="space-y-0.5">
          <p className="text-xs font-medium text-foreground">
            {uploading
              ? "Importing & cross-referencing LinkedIn connections…"
              : "Drop LinkedIn Connections.csv here"}
          </p>
          <p className="text-[11px] text-muted-foreground">
            Automatically strips LinkedIn&apos;s 3-line preamble · Idempotent merge · Up to 10 MB
          </p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleSelectFile(file);
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="h-7 cursor-pointer px-2.5 text-xs"
        >
          {uploading ? "Importing…" : preview ? "Choose Different CSV" : "Choose Connections.csv"}
        </Button>

        {existingCount > 0 && !summary && !preview && (
          <p className="font-mono text-[10px] text-muted-foreground">
            {existingCount.toLocaleString()} contacts currently synced
            {lastImportedAt
              ? ` · Last import ${new Date(lastImportedAt).toLocaleDateString()}`
              : ""}
          </p>
        )}
      </div>

      {/* Pre-Import Preview & Count Confirmation Card */}
      {preview && (
        <div className="space-y-2.5 rounded-md border border-primary/35 bg-primary/[0.06] p-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">
                Ready to import {preview.file.name}
              </p>
              <p className="font-mono text-[10.5px] text-muted-foreground">
                {preview.rowCount.toLocaleString()} contact
                {preview.rowCount === 1 ? "" : "s"} detected ·{" "}
                {preview.uniqueCompanies.toLocaleString()} companies ·{" "}
                {(preview.file.size / 1024).toFixed(1)} KB
              </p>
            </div>
            <button
              type="button"
              disabled={uploading}
              onClick={() => setPreview(null)}
              aria-label="Cancel CSV selection"
              className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <XClose className="size-3.5" strokeWidth={1.8} />
            </button>
          </div>

          {preview.samples.length > 0 && (
            <div className="space-y-1 rounded border border-border/60 bg-background/80 px-2.5 py-1.5 text-[11px]">
              <p className="font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
                Preview (first {preview.samples.length})
              </p>
              {preview.samples.map((s, idx) => (
                <p key={idx} className="truncate text-foreground/90">
                  <strong className="font-medium">{s.name}</strong>
                  {s.title ? ` · ${s.title}` : ""}
                  {s.company ? ` @ ${s.company}` : ""}
                </p>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={uploading}
              onClick={() => setPreview(null)}
              className="h-7 cursor-pointer text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={uploading}
              onClick={() => void handleConfirmImport()}
              className="h-7 cursor-pointer gap-1.5 px-3 text-xs"
            >
              {uploading ? (
                <RefreshCw02 className="size-3 animate-spin" strokeWidth={1.8} />
              ) : (
                <UploadCloud01 className="size-3" strokeWidth={1.8} />
              )}
              {uploading
                ? "Importing…"
                : `Import ${preview.rowCount.toLocaleString()} Contact${preview.rowCount === 1 ? "" : "s"}`}
            </Button>
          </div>
        </div>
      )}

      {summary && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
          <CheckCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />
          <span>
            Imported <strong>{summary.parsedCount.toLocaleString()}</strong> contacts ·{" "}
            <strong>{summary.importedCount.toLocaleString()}</strong> added ·{" "}
            <strong>{summary.updatedCount.toLocaleString()}</strong> merged ·{" "}
            <strong>{summary.uniqueCompanies.toLocaleString()}</strong> companies
            {summary.matchedOpportunities > 0
              ? ` · ${summary.matchedOpportunities} active pipeline match${summary.matchedOpportunities === 1 ? "" : "es"}`
              : ""}
          </span>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive"
        >
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={() => setShowInstructions((v) => !v)}
        className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
      >
        {showInstructions ? (
          <ChevronUp className="size-3" strokeWidth={1.8} />
        ) : (
          <ChevronDown className="size-3" strokeWidth={1.8} />
        )}
        <span>How to export Connections.csv from LinkedIn (3 steps)</span>
      </button>

      {showInstructions && (
        <ol className="list-decimal space-y-1 rounded-md border bg-muted/30 py-2 pr-3 pl-7 text-[11px] text-muted-foreground">
          <li>
            Open LinkedIn → <strong>Settings &amp; Privacy</strong> →{" "}
            <strong>Data Privacy</strong>.
          </li>
          <li>
            Click <strong>Get a copy of your data</strong> → select{" "}
            <strong>Connections</strong> → request archive (arrives by email in ~5–10 min).
          </li>
          <li>
            Unzip the download and drop <code>Connections.csv</code> above — zero scraping or account ban risk.
          </li>
        </ol>
      )}
    </div>
  );
}
