import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireNetworkUser } from "@/lib/network/auth-helper";
import {
  importLinkedInConnectionsCsv,
  MAX_LINKEDIN_CSV_BYTES,
} from "@/lib/network/csv-import";

const jsonCsvSchema = z.object({
  csvText: z.string().min(10, "CSV content is too short.").max(MAX_LINKEDIN_CSV_BYTES),
});

/**
 * POST /api/network/import-csv
 * Imports LinkedIn's official `Connections.csv` (multipart/form-data file or JSON csvText),
 * archives to private `document-uploads`, idempotently merges 1st-degree contacts,
 * cross-references opportunities, and updates `connected_integrations`.
 */
export async function POST(request: NextRequest) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const csvText = formData.get("csvText");

      if (file instanceof File) {
        if (file.size === 0) {
          return NextResponse.json(
            { error: "Uploaded CSV file is empty." },
            { status: 400 }
          );
        }
        if (file.size > MAX_LINKEDIN_CSV_BYTES) {
          return NextResponse.json(
            { error: "Connections.csv exceeds the 10 MB limit." },
            { status: 400 }
          );
        }
        const nameLower = file.name.toLowerCase();
        if (
          !nameLower.endsWith(".csv") &&
          !file.type.includes("csv") &&
          !file.type.includes("text/plain")
        ) {
          return NextResponse.json(
            { error: "Please upload a .csv file exported from LinkedIn." },
            { status: 400 }
          );
        }

        const result = await importLinkedInConnectionsCsv(
          auth.supabase,
          auth.user.id,
          { file }
        );
        return NextResponse.json({ ok: true, ...result });
      }

      if (typeof csvText === "string" && csvText.trim()) {
        const result = await importLinkedInConnectionsCsv(
          auth.supabase,
          auth.user.id,
          { csvText }
        );
        return NextResponse.json({ ok: true, ...result });
      }

      return NextResponse.json(
        { error: "Please attach a LinkedIn Connections.csv file." },
        { status: 400 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Expected multipart/form-data or JSON body." },
        { status: 400 }
      );
    }

    const parsed = jsonCsvSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid CSV payload." },
        { status: 400 }
      );
    }

    const result = await importLinkedInConnectionsCsv(
      auth.supabase,
      auth.user.id,
      { csvText: parsed.data.csvText }
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to import LinkedIn Connections.csv.",
      },
      { status: 400 }
    );
  }
}
