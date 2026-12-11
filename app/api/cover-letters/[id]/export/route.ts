import { NextResponse } from "next/server";
import {
  buildCoverLetterDocxBuffer,
  buildCoverLetterExportFilename,
  buildCoverLetterMarkdown,
  buildCoverLetterPrintableHtml,
} from "@/lib/cover-letters/exporter";
import { mapCoverLetterRow } from "@/lib/cover-letters/server";
import { requireAuthedSupabase } from "@/lib/resumes/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

async function handleExport(
  id: string,
  format: string,
  autoPrint: boolean
): Promise<NextResponse> {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const normalized = format.toLowerCase().trim();
  if (!["docx", "md", "pdf", "html"].includes(normalized)) {
    return NextResponse.json(
      { error: "Unsupported format. Use docx, md, or pdf." },
      { status: 400 }
    );
  }

  const [letterRes, profileRes] = await Promise.all([
    supabase
      .from("cover_letters")
      .select("*")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("full_name, reply_to_email, location")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  if (letterRes.error) {
    return NextResponse.json(
      { error: letterRes.error.message },
      { status: 500 }
    );
  }
  if (!letterRes.data) {
    return NextResponse.json(
      { error: "Cover letter not found" },
      { status: 404 }
    );
  }

  const draft = mapCoverLetterRow(letterRes.data as Record<string, unknown>);
  const profile = profileRes.data as {
    full_name?: string;
    reply_to_email?: string;
    location?: string;
  } | null;

  const candidateName = profile?.full_name?.trim() || "";
  const contactLine = [profile?.location, profile?.reply_to_email]
    .filter(Boolean)
    .join(" · ");

  if (normalized === "docx") {
    const buffer = await buildCoverLetterDocxBuffer({
      draft,
      candidateName,
      contactLine,
    });
    const filename = buildCoverLetterExportFilename(draft, "docx");
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  }

  if (normalized === "md") {
    const md = buildCoverLetterMarkdown(draft, candidateName);
    const filename = buildCoverLetterExportFilename(draft, "md");
    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  }

  const html = buildCoverLetterPrintableHtml({
    draft,
    candidateName,
    contactLine,
    autoPrint,
  });
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(request: Request, { params }: RouteParams) {
  const { id } = await params;
  const url = new URL(request.url);
  const format = url.searchParams.get("format") || "docx";
  const autoPrint = url.searchParams.get("print") === "1";
  return handleExport(id, format, autoPrint);
}

export async function POST(request: Request, { params }: RouteParams) {
  const { id } = await params;
  let format = "docx";
  let autoPrint = false;
  try {
    const body = (await request.json()) as {
      format?: string;
      autoPrint?: boolean;
    };
    if (body.format) format = body.format;
    if (body.autoPrint) autoPrint = Boolean(body.autoPrint);
  } catch {
    // default
  }
  return handleExport(id, format, autoPrint);
}
