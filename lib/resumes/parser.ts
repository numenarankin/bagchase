import "server-only";

import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import mammoth from "mammoth";
import { extractText } from "unpdf";
import { generateStructuredJson } from "@/lib/ai/openrouter";
import { isOpenRouterConfigured } from "@/lib/env";
import { parsedResumeAiSchema } from "./schemas";
import type { ResumeEducation, ResumeExperience } from "./types";

export const MAX_RESUME_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_RESUME_EXTENSIONS = new Set([
  ".pdf",
  ".docx",
  ".md",
  ".markdown",
  ".txt",
]);

export const ALLOWED_RESUME_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/markdown",
  "text/x-markdown",
  "text/plain",
  "application/octet-stream", // Some browsers send generic MIME for .md/.docx; validated against extension
]);

export class ResumeParseError extends Error {
  public readonly code:
    | "INVALID_FILE"
    | "FILE_TOO_LARGE"
    | "UNSUPPORTED_TYPE"
    | "SCANNED_PDF"
    | "EXTRACTION_FAILED";
  public readonly statusCode: number;

  constructor(
    code: ResumeParseError["code"],
    message: string,
    statusCode = 400
  ) {
    super(message);
    this.name = "ResumeParseError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Sanitizes an uploaded filename so it can NEVER traverse directories or inject
 * invalid storage characters. Always produces a single flat filename segment.
 */
export function sanitizeUploadFilename(originalName: string): string {
  const base = originalName
    .replace(/\0/g, "")
    .replace(/\\/g, "/")
    .split("/")
    .pop() ?? "resume.txt";

  const trimmed = base.trim().replace(/^\.+/, "");
  const cleaned = trimmed
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "resume.txt";
  }

  // Keep extension intact while capping length at 120 chars
  const dotIdx = cleaned.lastIndexOf(".");
  if (dotIdx > 0) {
    const ext = cleaned.slice(dotIdx).toLowerCase();
    const stem = cleaned.slice(0, dotIdx).slice(0, 100);
    return `${stem || "resume"}${ext}`;
  }
  return cleaned.slice(0, 120);
}

/**
 * Builds a strict private Storage path `{userId}/{folderOrVariantId}/{safeName}`
 * preventing any path traversal (`..`, leading slashes, etc.).
 */
export function buildSafeStoragePath(
  userId: string,
  segmentId: string,
  originalName: string
): { storagePath: string; safeFileName: string } {
  const safeUser = userId.replace(/[^a-zA-Z0-9-]/g, "");
  const safeSegment = segmentId.replace(/[^a-zA-Z0-9-]/g, "");
  if (!safeUser || !safeSegment) {
    throw new ResumeParseError(
      "INVALID_FILE",
      "Invalid storage path identifiers.",
      400
    );
  }
  const safeFileName = sanitizeUploadFilename(originalName);
  const storagePath = `${safeUser}/${safeSegment}/${safeFileName}`;
  if (storagePath.includes("..") || storagePath.startsWith("/")) {
    throw new ResumeParseError(
      "INVALID_FILE",
      "Unsafe storage path rejected.",
      400
    );
  }
  return { storagePath, safeFileName };
}

export function getFileExtension(fileName: string): string {
  const lower = fileName.toLowerCase().trim();
  const idx = lower.lastIndexOf(".");
  return idx >= 0 ? lower.slice(idx) : "";
}

export function validateUploadedDocumentFile(file: File): {
  ext: string;
  mimeType: string;
  safeFileName: string;
} {
  if (!file || typeof file.arrayBuffer !== "function") {
    throw new ResumeParseError("INVALID_FILE", "No file provided.");
  }
  if (file.size <= 0) {
    throw new ResumeParseError("INVALID_FILE", "Uploaded file is empty.");
  }
  if (file.size > MAX_RESUME_UPLOAD_BYTES) {
    throw new ResumeParseError(
      "FILE_TOO_LARGE",
      "File exceeds the 10 MB maximum upload limit.",
      413
    );
  }

  const ext = getFileExtension(file.name);
  if (!ALLOWED_RESUME_EXTENSIONS.has(ext)) {
    throw new ResumeParseError(
      "UNSUPPORTED_TYPE",
      "Unsupported file type. Please upload a .pdf, .docx, .md, or .txt file.",
      415
    );
  }

  const rawMime = (file.type || "").toLowerCase().split(";")[0].trim();
  if (rawMime && !ALLOWED_RESUME_MIME_TYPES.has(rawMime)) {
    throw new ResumeParseError(
      "UNSUPPORTED_TYPE",
      `Unsupported MIME type "${rawMime}". Please upload a .pdf, .docx, .md, or .txt file.`,
      415
    );
  }

  const normalizedMime =
    ext === ".pdf"
      ? "application/pdf"
      : ext === ".docx"
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : ext === ".md" || ext === ".markdown"
          ? "text/markdown"
          : "text/plain";

  return {
    ext,
    mimeType: normalizedMime,
    safeFileName: sanitizeUploadFilename(file.name),
  };
}

/**
 * Extracts raw text server-side from `.pdf` (`unpdf`), `.docx` (`mammoth`),
 * or `.md`/`.txt` UTF-8 buffers.
 */
export async function extractTextFromDocumentBuffer(
  buffer: Buffer,
  ext: string
): Promise<{ text: string; pageCount?: number }> {
  if (ext === ".pdf") {
    try {
      const result = await extractText(new Uint8Array(buffer), {
        mergePages: true,
      });
      const text = (
        Array.isArray(result.text) ? result.text.join("\n\n") : result.text
      ).trim();

      if (text.replace(/\s+/g, "").length < 30) {
        throw new ResumeParseError(
          "SCANNED_PDF",
          "This PDF appears to be image-only or scanned with no extractable text. Please upload a text-based PDF/DOCX or paste your resume text directly.",
          422
        );
      }

      return { text, pageCount: result.totalPages };
    } catch (err) {
      if (err instanceof ResumeParseError) throw err;
      throw new ResumeParseError(
        "EXTRACTION_FAILED",
        `Could not read PDF content: ${err instanceof Error ? err.message : "unknown error"}`,
        422
      );
    }
  }

  if (ext === ".docx") {
    try {
      const result = await mammoth.extractRawText({ buffer });
      const text = (result.value || "").trim();
      if (text.replace(/\s+/g, "").length < 20) {
        throw new ResumeParseError(
          "EXTRACTION_FAILED",
          "No readable text was found inside this DOCX file.",
          422
        );
      }
      return { text };
    } catch (err) {
      if (err instanceof ResumeParseError) throw err;
      throw new ResumeParseError(
        "EXTRACTION_FAILED",
        `Could not read DOCX content: ${err instanceof Error ? err.message : "unknown error"}`,
        422
      );
    }
  }

  const text = buffer.toString("utf-8").trim();
  if (text.length < 10) {
    throw new ResumeParseError(
      "EXTRACTION_FAILED",
      "The uploaded text file appears to be empty.",
      422
    );
  }
  return { text };
}

export interface ParsedResumeResult {
  name: string;
  archetype: string;
  candidateName: string;
  headline: string;
  contactLine: string;
  summary: string;
  skills: string[];
  highlights: string[];
  experience: ResumeExperience[];
  education: ResumeEducation[];
  aiUsed: boolean;
  warnings: string[];
}

function heuristicParseResumeText(
  rawText: string,
  fileName: string,
  fallbackArchetype?: string
): ParsedResumeResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const derivedName = fileName
    .replace(/\.(pdf|docx|md|markdown|txt)$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

  const firstLine = lines[0]?.replace(/^#+\s*/, "") || "";
  const candidateName =
    firstLine.length > 1 && firstLine.length < 60 && !firstLine.includes("@")
      ? firstLine
      : "";

  const contactCandidate = lines
    .slice(0, 6)
    .find(
      (l) =>
        /@/.test(l) ||
        /linkedin\.com/i.test(l) ||
        /\(\d{3}\)|\d{3}-\d{3}-\d{4}/.test(l)
    );

  const bulletLines = lines
    .filter((l) => /^[-*•▪◦]\s+/.test(l))
    .map((l) => l.replace(/^[-*•▪◦]\s+/, "").trim())
    .filter((l) => l.length > 12);

  const proseLines = lines.filter(
    (l) =>
      !/^#/.test(l) &&
      !/^[-*•▪◦]\s+/.test(l) &&
      l !== firstLine &&
      l !== contactCandidate &&
      l.length > 35
  );

  const skillsLine = lines.find((l) => /^skills?[:\s]/i.test(l));
  const skills = skillsLine
    ? skillsLine
        .replace(/^skills?[:\s-]*/i, "")
        .split(/[,|·•]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 1 && s.length < 50)
    : [];

  return {
    name: derivedName || "Imported Resume",
    archetype: fallbackArchetype?.trim() || "C-Suite Executive Assistant",
    candidateName,
    headline: derivedName || "Executive Assistant",
    contactLine: contactCandidate || "",
    summary: proseLines.slice(0, 3).join(" ").slice(0, 800),
    skills: skills.slice(0, 20),
    highlights: bulletLines.slice(0, 3),
    experience:
      bulletLines.length > 0
        ? [
            {
              id: `exp-${crypto.randomUUID().slice(0, 8)}`,
              company: "Review Imported Employer",
              role: "Review Imported Title",
              period: "",
              location: "",
              bullets: bulletLines.slice(0, 8),
            },
          ]
        : [],
    education: [],
    aiUsed: false,
    warnings: [
      "OpenRouter API key is not configured yet — parsed with basic text heuristics. Review and refine fields before saving.",
    ],
  };
}

/**
 * Parses extracted resume text into structured `ResumeVariant` sections using
 * OpenRouter `fast` (with ZDR enforced), or clean heuristic fallback if unconfigured.
 */
export async function parseResumeTextStructured(params: {
  rawText: string;
  fileName: string;
  userId?: string | null;
  archetypeHint?: string;
}): Promise<ParsedResumeResult> {
  const { rawText, fileName, userId, archetypeHint } = params;

  if (!isOpenRouterConfigured()) {
    return heuristicParseResumeText(rawText, fileName, archetypeHint);
  }

  try {
    const { object } = await generateStructuredJson({
      tier: "fast",
      feature: "resume_parse",
      userId,
      zdr: true,
      maxOutputTokens: 4096,
      schema: parsedResumeAiSchema,
      schemaName: "ParsedResume",
      system: [
        "You are a precision resume parser for BagChase.",
        "Extract the candidate's resume verbatim into structured JSON.",
        "STRICT TRUTHFULNESS RULES:",
        "- NEVER invent employers, job titles, dates, schools, tools, or metrics.",
        "- Preserve exact metrics, percentages, dollar figures, and tool names from the source text.",
        "- Split every job role into its own experience object with clean bullets.",
        "- Suggest a concise, accurate archetype (e.g. 'C-Suite Executive Assistant', 'Founder / Startup EA', 'Chief of Staff & Operations', 'Board & Investor Relations', or a fitting freeform role archetype).",
      ].join("\n"),
      prompt: [
        `Source filename: ${fileName}`,
        archetypeHint ? `User archetype hint: ${archetypeHint}` : "",
        "",
        "--- RESUME RAW TEXT ---",
        rawText.slice(0, 28000),
      ]
        .filter(Boolean)
        .join("\n"),
    });

    const derivedName = fileName
      .replace(/\.(pdf|docx|md|markdown|txt)$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());

    const experience: ResumeExperience[] = object.experience.map((exp, idx) => ({
      id: `exp-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      company: exp.company.trim(),
      role: exp.role.trim(),
      period: exp.period.trim(),
      location: exp.location.trim(),
      bullets: exp.bullets.map((b) => b.trim()).filter(Boolean),
    }));

    const education: ResumeEducation[] = object.education.map((edu, idx) => ({
      id: `edu-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      school: edu.school.trim(),
      degree: edu.degree.trim(),
      year: edu.year.trim(),
      ...(edu.detail ? { detail: edu.detail.trim() } : {}),
    }));

    return {
      name: derivedName || object.suggestedArchetype || "Imported Resume",
      archetype:
        archetypeHint?.trim() ||
        object.suggestedArchetype?.trim() ||
        "C-Suite Executive Assistant",
      candidateName: object.candidateName.trim(),
      headline: object.headline.trim(),
      contactLine: object.contactLine.trim(),
      summary: object.summary.trim(),
      skills: object.skills.map((s) => s.trim()).filter(Boolean).slice(0, 40),
      highlights: object.highlights
        .map((h) => h.trim())
        .filter(Boolean)
        .slice(0, 5),
      experience,
      education,
      aiUsed: true,
      warnings: [],
    };
  } catch (err) {
    const fallback = heuristicParseResumeText(rawText, fileName, archetypeHint);
    fallback.warnings = [
      `AI structuring fell back to basic parser (${err instanceof Error ? err.message : "error"}). Please review parsed fields.`,
    ];
    return fallback;
  }
}

/**
 * Full pipeline: validate file -> upload to private `resume-uploads` bucket ->
 * extract text -> structure via OpenRouter `fast`.
 */
export async function uploadAndParseResumeFile(params: {
  supabase: SupabaseClient;
  userId: string;
  file: File;
  variantId?: string;
  archetypeHint?: string;
}) {
  const { supabase, userId, file, archetypeHint } = params;
  const { ext, mimeType, safeFileName } = validateUploadedDocumentFile(file);
  const uploadSegment = params.variantId?.trim() || crypto.randomUUID();
  const { storagePath } = buildSafeStoragePath(
    userId,
    uploadSegment,
    safeFileName
  );

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  // Extract text before uploading so scanned/corrupt files fail fast
  const { text: rawText, pageCount } = await extractTextFromDocumentBuffer(
    buffer,
    ext
  );

  let uploadedStoragePath: string | null = storagePath;
  const warnings: string[] = [];

  const { error: uploadError } = await supabase.storage
    .from("resume-uploads")
    .upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: true,
    });

  if (uploadError) {
    uploadedStoragePath = null;
    warnings.push(
      `Could not store original file in resume-uploads bucket (${uploadError.message}); parsed text was still extracted.`
    );
  }

  const parsed = await parseResumeTextStructured({
    rawText,
    fileName: safeFileName,
    userId,
    archetypeHint,
  });

  return {
    storagePath: uploadedStoragePath,
    fileName: safeFileName,
    mimeType,
    sizeBytes: file.size,
    pageCount,
    rawText,
    parsed,
    aiUsed: parsed.aiUsed,
    warnings: [...warnings, ...parsed.warnings],
  };
}
