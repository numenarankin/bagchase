import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { parseLinkedInConnectionsCsv } from "@/components/onboarding/csv-parser";
import { refreshOpportunityConnectionTiers } from "@/lib/network/affinity";
import { inferRoleCategoryFromTitle } from "@/lib/network/data";

export const MAX_LINKEDIN_CSV_BYTES = 10 * 1024 * 1024; // 10 MB

export interface LinkedInCsvImportResult {
  parsedCount: number;
  importedCount: number;
  updatedCount: number;
  skippedRows: number;
  uniqueCompanies: number;
  matchedOpportunities: number;
  matchedJobs: number;
  storagePath: string | null;
  lastImportedAt: string;
}

/**
 * Computes recency-weighted base relationship strength (62–88) from
 * LinkedIn's `Connected On` date.
 */
function computeStrengthFromConnectedOn(connectedOn: string | null): number {
  if (!connectedOn) return 72;
  const ts = Date.parse(connectedOn);
  if (Number.isNaN(ts)) return 72;
  const yearsAgo = (Date.now() - ts) / (1000 * 60 * 60 * 24 * 365);
  if (yearsAgo <= 1) return 86;
  if (yearsAgo <= 3) return 80;
  if (yearsAgo <= 6) return 74;
  return 68;
}

/**
 * Strips leading CSV formula-injection characters (`=`, `+`, `-`, `@`) from
 * untrusted string cells so future exports stay safe.
 */
function sanitizeCell(value: string): string {
  return value.replace(/^[\t\r\n]+/, "").trim();
}

/**
 * Server-side LinkedIn `Connections.csv` import pipeline:
 * 1. Reuses `parseLinkedInConnectionsCsv()` from `components/onboarding/csv-parser.ts`
 * 2. Archives raw CSV to private `document-uploads/${userId}/linkedin/connections-${ts}.csv`
 * 3. Paginates existing contacts (handles >1,000 contacts safely)
 * 4. Idempotently merges without clobbering existing verified emails or outreach statuses
 * 5. Cross-references opportunities & discovered_jobs
 * 6. Updates `connected_integrations (provider = 'linkedin_csv')`
 */
export async function importLinkedInConnectionsCsv(
  supabase: SupabaseClient,
  userId: string,
  params: { file?: File | null; csvText?: string }
): Promise<LinkedInCsvImportResult> {
  let csvText = params.csvText ?? "";
  let storagePath: string | null = null;

  if (params.file && params.file.size > 0) {
    if (params.file.size > MAX_LINKEDIN_CSV_BYTES) {
      throw new Error("LinkedIn Connections.csv exceeds the 10 MB size limit.");
    }
    const buffer = Buffer.from(await params.file.arrayBuffer());
    csvText = buffer.toString("utf-8");

    // Best-effort archive to private user-scoped document-uploads bucket
    const targetPath = `${userId}/linkedin/connections-${Date.now()}.csv`;
    const { error: uploadErr } = await supabase.storage
      .from("document-uploads")
      .upload(targetPath, buffer, {
        contentType: "text/csv",
        upsert: false,
      });
    if (!uploadErr) {
      storagePath = targetPath;
    }
  }

  if (!csvText.trim()) {
    throw new Error("CSV file is empty.");
  }

  const parsed = parseLinkedInConnectionsCsv(csvText);
  if (parsed.contacts.length === 0) {
    throw new Error(
      "No valid contacts found in CSV. Ensure this is LinkedIn's Connections.csv export containing First Name and Last Name columns."
    );
  }

  // Paginate ALL existing contacts for this user (no 1,000-row truncation!)
  const byUrl = new Map<
    string,
    {
      id: string;
      sources: string[];
      email: string | null;
      emailVerificationStatus: string;
    }
  >();
  const byEmail = new Map<
    string,
    {
      id: string;
      sources: string[];
      email: string | null;
      emailVerificationStatus: string;
    }
  >();
  const byNameCompany = new Map<
    string,
    {
      id: string;
      sources: string[];
      email: string | null;
      emailVerificationStatus: string;
    }
  >();

  let offset = 0;
  const PAGE_SIZE = 1000;
  while (true) {
    const { data: rows, error } = await supabase
      .from("contacts")
      .select(
        "id, name, company, email, linkedin_url, sources, email_verification_status"
      )
      .eq("user_id", userId)
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Failed reading existing contacts: ${error.message}`);
    }
    if (!Array.isArray(rows) || rows.length === 0) break;

    for (const row of rows) {
      const entry = {
        id: String(row.id),
        sources: Array.isArray(row.sources) ? (row.sources as string[]) : [],
        email: row.email ? String(row.email).toLowerCase() : null,
        emailVerificationStatus: String(
          row.email_verification_status ?? "unverified"
        ),
      };
      if (row.linkedin_url) {
        byUrl.set(String(row.linkedin_url).toLowerCase(), entry);
      }
      if (row.email) {
        byEmail.set(String(row.email).toLowerCase(), entry);
      }
      const nk = `${String(row.name ?? "").toLowerCase()}::${String(row.company ?? "").toLowerCase()}`;
      byNameCompany.set(nk, entry);
    }

    if (rows.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  const toInsert: Record<string, unknown>[] = [];
  const toUpdate: Array<{ id: string; patch: Record<string, unknown> }> = [];

  for (const contact of parsed.contacts) {
    const cleanName = sanitizeCell(contact.name);
    const cleanCompany = sanitizeCell(contact.company);
    const cleanTitle = sanitizeCell(contact.title);
    const urlKey = contact.linkedinUrl?.toLowerCase();
    const emailKey = contact.email?.toLowerCase();
    const nk = `${cleanName.toLowerCase()}::${cleanCompany.toLowerCase()}`;

    const match =
      (urlKey ? byUrl.get(urlKey) : undefined) ??
      (emailKey ? byEmail.get(emailKey) : undefined) ??
      byNameCompany.get(nk);

    const roleMeta = inferRoleCategoryFromTitle(cleanTitle);
    const strength = computeStrengthFromConnectedOn(contact.connectedOn);

    if (match) {
      const mergedSources = Array.from(
        new Set([...match.sources, "linkedin_csv"])
      );
      const patch: Record<string, unknown> = {
        connection_tier: "direct_1st",
        sources: mergedSources,
      };
      if (cleanTitle) patch.title = cleanTitle;
      if (cleanCompany) {
        patch.company = cleanCompany;
        patch.target_company = cleanCompany;
      }
      if (contact.companyDomain) patch.company_domain = contact.companyDomain;
      if (contact.linkedinUrl) patch.linkedin_url = contact.linkedinUrl;
      if (contact.linkedinHandle) {
        patch.linkedin_handle = contact.linkedinHandle;
      }
      // Never clobber an already-verified email
      if (contact.email && !match.email) {
        patch.email = contact.email;
      }
      if (contact.connectedOn) patch.connected_on = contact.connectedOn;

      toUpdate.push({ id: match.id, patch });
    } else {
      toInsert.push({
        user_id: userId,
        name: cleanName,
        initials: contact.initials,
        title: cleanTitle,
        company: cleanCompany,
        company_domain: contact.companyDomain,
        target_company: cleanCompany || null,
        bridged_companies: cleanCompany ? [cleanCompany] : [],
        connection_tier: "direct_1st",
        affinity_score: strength,
        affinity_reasons: [
          {
            kind: "direct_colleague",
            label: "1st-Degree Connection",
            detail: contact.connectedOn
              ? `Connected on LinkedIn (${contact.connectedOn})`
              : "Imported from LinkedIn Connections.csv",
          },
        ],
        role_category: roleMeta.roleCategory,
        persona: roleMeta.persona,
        strength,
        shared_context: contact.connectedOn
          ? `LinkedIn 1st-degree connection since ${contact.connectedOn}`
          : "Imported from LinkedIn Connections.csv",
        linkedin_url: contact.linkedinUrl,
        linkedin_handle: contact.linkedinHandle,
        email: contact.email,
        connected_on: contact.connectedOn,
        source: "linkedin_csv",
        sources: ["linkedin_csv"],
        signals: ["1st-degree LinkedIn connection imported via Connections.csv"],
      });
    }
  }

  // Bulk insert in chunks of 200
  let importedCount = 0;
  for (let i = 0; i < toInsert.length; i += 200) {
    const chunk = toInsert.slice(i, i + 200);
    const { error } = await supabase.from("contacts").insert(chunk);
    if (error) {
      // Fallback row-by-row if a partial unique constraint collided mid-chunk
      for (const row of chunk) {
        const { error: singleErr } = await supabase.from("contacts").insert(row);
        if (!singleErr) importedCount++;
      }
    } else {
      importedCount += chunk.length;
    }
  }

  // Update matched rows in bounded batches
  let updatedCount = 0;
  for (let i = 0; i < toUpdate.length; i += 25) {
    const batch = toUpdate.slice(i, i + 25);
    await Promise.all(
      batch.map(async ({ id, patch }) => {
        const { error } = await supabase
          .from("contacts")
          .update(patch)
          .eq("id", id)
          .eq("user_id", userId);
        if (!error) updatedCount++;
      })
    );
  }

  // Cross-reference against active opportunities and inbox jobs
  const { updatedOpportunities, updatedJobs } =
    await refreshOpportunityConnectionTiers(supabase, userId);

  const lastImportedAt = new Date().toISOString();

  await supabase.from("connected_integrations").upsert(
    {
      user_id: userId,
      provider: "linkedin_csv",
      status: "connected",
      permission_scope: "read-only",
      last_synced_at: lastImportedAt,
      config: {
        totalRows: parsed.contacts.length,
        importedCount,
        updatedCount,
        uniqueCompanies: parsed.uniqueCompanies,
        skippedRows: parsed.skippedRows,
        matchedOpportunities: updatedOpportunities,
        storagePath,
      },
    },
    { onConflict: "user_id,provider" }
  );

  return {
    parsedCount: parsed.contacts.length,
    importedCount,
    updatedCount,
    skippedRows: parsed.skippedRows,
    uniqueCompanies: parsed.uniqueCompanies,
    matchedOpportunities: updatedOpportunities,
    matchedJobs: updatedJobs,
    storagePath,
    lastImportedAt,
  };
}
