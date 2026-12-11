"use client";

import { useRef, useState } from "react";
import {
  CheckCircle,
  ChevronDown,
  ChevronUp,
  UploadCloud01,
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

interface LinkedInCsvDropzoneProps {
  onImported: (summary: CsvImportSummary) => void;
  lastImportedAt?: string | null;
  existingCount?: number;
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
  const [summary, setSummary] = useState<CsvImportSummary | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);

  async function handleFile(file: File) {
    setError(null);
    if (!file.name.toLowerCase().endsWith(".csv") && !file.type.includes("csv")) {
      setError("Please select your LinkedIn Connections.csv export (.csv file).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("File exceeds 10 MB limit.");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/network/import-csv", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as Partial<CsvImportSummary> & {
        error?: string;
      };

      if (!res.ok) {
        setError(json.error ?? "Failed to import Connections.csv.");
        return;
      }

      const result: CsvImportSummary = {
        parsedCount: json.parsedCount ?? 0,
        importedCount: json.importedCount ?? 0,
        updatedCount: json.updatedCount ?? 0,
        skippedRows: json.skippedRows ?? 0,
        uniqueCompanies: json.uniqueCompanies ?? 0,
        matchedOpportunities: json.matchedOpportunities ?? 0,
        lastImportedAt: json.lastImportedAt ?? new Date().toISOString(),
      };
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
          if (file) void handleFile(file);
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
              ? "Parsing & merging LinkedIn connections…"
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
            if (file) void handleFile(file);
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
          {uploading ? "Importing…" : "Choose Connections.csv"}
        </Button>

        {existingCount > 0 && !summary && (
          <p className="font-mono text-[10px] text-muted-foreground">
            {existingCount.toLocaleString()} contacts imported
            {lastImportedAt
              ? ` · Last import ${new Date(lastImportedAt).toLocaleDateString()}`
              : ""}
          </p>
        )}
      </div>

      {summary && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
          <CheckCircle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.8} />
          <span>
            Parsed <strong>{summary.parsedCount.toLocaleString()}</strong> contacts ·{" "}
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
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive">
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
