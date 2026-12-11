import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 30;
const MAX_DELETES_PER_BUCKET = 200;
const REF_PAGE_SIZE = 1000;

const SAFE_USER_SCOPED_STORAGE_PATH_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/.+$/i;

function isSafeStorageRemovalPath(path: string): boolean {
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("..") ||
    /[\x00-\x1f\x7f]/.test(path)
  ) {
    return false;
  }
  if (!SAFE_USER_SCOPED_STORAGE_PATH_RE.test(path)) {
    return false;
  }
  const segments = path.split("/");
  return (
    segments.length >= 2 &&
    segments.every((seg) => seg.length > 0 && seg !== "." && seg !== "..")
  );
}

interface StorageObjectEntry {
  path: string;
  createdAtMs: number;
}

/**
 * Recursively lists files in a Supabase Storage bucket up to depth 3
 * (covers `{userId}/...` and `{userId}/tmp/...` folder layouts safely).
 */
async function listBucketFiles(
  admin: SupabaseClient,
  bucket: string,
  prefix = "",
  depth = 0
): Promise<StorageObjectEntry[]> {
  if (depth > 3) return [];

  const { data, error } = await admin.storage.from(bucket).list(prefix, {
    limit: 200,
    sortBy: { column: "created_at", order: "asc" },
  });

  if (error) {
    throw new Error(
      `Failed to list bucket "${bucket}" at prefix "${prefix}": ${error.message}`
    );
  }
  if (!data) return [];

  const results: StorageObjectEntry[] = [];
  for (const item of data) {
    const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
    // Supabase Storage folders have `id === null`
    if (!item.id) {
      const nested = await listBucketFiles(admin, bucket, fullPath, depth + 1);
      results.push(...nested);
    } else {
      const ts = item.created_at || item.updated_at;
      const createdAtMs = ts ? new Date(ts).getTime() : Date.now();
      results.push({
        path: fullPath,
        createdAtMs: Number.isNaN(createdAtMs) ? Date.now() : createdAtMs,
      });
    }
  }

  return results;
}

async function fetchAllReferenceRows<T>(
  tableLabel: string,
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await fetchPage(offset, offset + REF_PAGE_SIZE - 1);
    if (error) {
      throw new Error(
        `Reference query failed for ${tableLabel} at offset ${offset}: ${error.message}`
      );
    }
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < REF_PAGE_SIZE) {
      break;
    }
    offset += REF_PAGE_SIZE;
  }

  return all;
}

async function collectReferencedPaths(admin: SupabaseClient): Promise<Set<string>> {
  const referenced = new Set<string>();

  const [
    resumeRows,
    letterRows,
    templateRows,
    sampleRows,
    aiAttachRows,
    emailAttachRows,
    scheduledEmailRows,
  ] = await Promise.all([
    fetchAllReferenceRows<{
      id: string;
      source_storage_path: string | null;
      latest_export_pdf_path: string | null;
      latest_export_docx_path: string | null;
    }>("resume_variants", (from, to) =>
      admin
        .from("resume_variants")
        .select(
          "id, source_storage_path, latest_export_pdf_path, latest_export_docx_path"
        )
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllReferenceRows<{
      id: string;
      latest_export_pdf_path: string | null;
      latest_export_docx_path: string | null;
    }>("cover_letters", (from, to) =>
      admin
        .from("cover_letters")
        .select("id, latest_export_pdf_path, latest_export_docx_path")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllReferenceRows<{
      id: string;
      source_storage_path: string | null;
    }>("cover_letter_templates", (from, to) =>
      admin
        .from("cover_letter_templates")
        .select("id, source_storage_path")
        .not("source_storage_path", "is", null)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllReferenceRows<{
      id: string;
      source_storage_path: string | null;
    }>("writing_samples", (from, to) =>
      admin
        .from("writing_samples")
        .select("id, source_storage_path")
        .not("source_storage_path", "is", null)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllReferenceRows<{
      id: string;
      storage_path: string | null;
    }>("ai_attachments", (from, to) =>
      admin
        .from("ai_attachments")
        .select("id, storage_path")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllReferenceRows<{
      id: string;
      storage_path: string | null;
    }>("email_attachments", (from, to) =>
      admin
        .from("email_attachments")
        .select("id, storage_path")
        .not("storage_path", "is", null)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllReferenceRows<{
      id: string;
      attachment_storage_paths: unknown;
    }>("scheduled_emails", (from, to) =>
      admin
        .from("scheduled_emails")
        .select("id, attachment_storage_paths")
        .in("status", ["pending", "processing", "sending"])
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);

  const addIfNonEmpty = (p: unknown) => {
    if (typeof p === "string" && p.trim().length > 0) {
      referenced.add(p.trim().replace(/^\/+/, ""));
    }
  };

  for (const row of resumeRows) {
    addIfNonEmpty(row.source_storage_path);
    addIfNonEmpty(row.latest_export_pdf_path);
    addIfNonEmpty(row.latest_export_docx_path);
  }
  for (const row of letterRows) {
    addIfNonEmpty(row.latest_export_pdf_path);
    addIfNonEmpty(row.latest_export_docx_path);
  }
  for (const row of templateRows) {
    addIfNonEmpty(row.source_storage_path);
  }
  for (const row of sampleRows) {
    addIfNonEmpty(row.source_storage_path);
  }
  for (const row of aiAttachRows) {
    addIfNonEmpty(row.storage_path);
  }
  for (const row of emailAttachRows) {
    addIfNonEmpty(row.storage_path);
  }
  for (const row of scheduledEmailRows) {
    if (Array.isArray(row.attachment_storage_paths)) {
      for (const entry of row.attachment_storage_paths) {
        if (typeof entry === "string") {
          addIfNonEmpty(entry);
        } else if (entry && typeof entry === "object") {
          addIfNonEmpty((entry as Record<string, unknown>).path);
        }
      }
    }
  }

  return referenced;
}

async function runCleanupStorageCron(req: Request) {
  const auth = verifyCronRequest(req);
  if (!auth.ok) {
    return cronAuthErrorResponse(auth);
  }

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Supabase admin client is not configured (SUPABASE_SERVICE_ROLE_KEY missing).",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  const url = new URL(req.url);
  const dryRun = url.searchParams.get("dryRun") === "1";
  const now = new Date();
  const cutoffMs = now.getTime() - RETENTION_DAYS * DAY_MS;

  // Fail closed: if ANY reference query fails, abort immediately and delete NOTHING.
  let referencedPaths: Set<string>;
  try {
    referencedPaths = await collectReferencedPaths(admin);
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to collect referenced storage paths; aborting cleanup.",
        ranAt: now.toISOString(),
        dryRun,
        totalDeleted: 0,
      },
      { status: 500 }
    );
  }

  const buckets = ["exports", "document-uploads", "resume-uploads"] as const;
  const summary: Record<
    string,
    { scanned: number; eligible: number; deleted: number; error?: string }
  > = {};

  let totalDeleted = 0;

  for (const bucket of buckets) {
    try {
      const files = await listBucketFiles(admin, bucket);

      const toDelete = files
        .filter((file) => {
          const normalized = file.path.replace(/^\/+/, "");
          if (!isSafeStorageRemovalPath(file.path)) return false;
          if (referencedPaths.has(normalized)) return false;

          // Always purge stale unreferenced exports > 30d old
          if (bucket === "exports") {
            return file.createdAtMs < cutoffMs;
          }

          // For upload buckets: purge orphaned temp paths > 24h old OR unreferenced files > 30d old
          const isTempPath =
            normalized.includes("/tmp/") ||
            normalized.includes("/temp/") ||
            normalized.startsWith("tmp/");
          if (isTempPath) {
            return file.createdAtMs < now.getTime() - DAY_MS;
          }
          return file.createdAtMs < cutoffMs;
        })
        .slice(0, MAX_DELETES_PER_BUCKET)
        .map((f) => f.path);

      let deletedCount = 0;
      if (!dryRun && toDelete.length > 0) {
        // Delete in chunks of 50 after re-validating every path before removal
        for (let i = 0; i < toDelete.length; i += 50) {
          const chunk = toDelete
            .slice(i, i + 50)
            .filter(isSafeStorageRemovalPath);
          if (chunk.length === 0) continue;
          const { error: removeErr } = await admin.storage
            .from(bucket)
            .remove(chunk);
          if (!removeErr) {
            deletedCount += chunk.length;
          }
        }
      }

      totalDeleted += deletedCount;
      summary[bucket] = {
        scanned: files.length,
        eligible: toDelete.length,
        deleted: deletedCount,
      };
    } catch (err) {
      summary[bucket] = {
        scanned: 0,
        eligible: 0,
        deleted: 0,
        error: err instanceof Error ? err.message : "Storage scan failed",
      };
    }
  }

  return NextResponse.json({
    ok: true,
    ranAt: now.toISOString(),
    dryRun,
    retentionDays: RETENTION_DAYS,
    totalDeleted,
    buckets: summary,
  });
}

export async function GET(req: Request) {
  return runCleanupStorageCron(req);
}

export async function POST(req: Request) {
  return runCleanupStorageCron(req);
}
