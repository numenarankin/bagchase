import { NextResponse } from "next/server";
import {
  buildResumeDocxBuffer,
  buildResumeExportFilename,
  buildResumeMarkdown,
  buildResumePrintableHtml,
} from "@/lib/resumes/exporter";
import { mapResumeVariantRow, requireAuthedSupabase } from "@/lib/resumes/server";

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

  const normalizedFormat = format.toLowerCase().trim();
  if (!["docx", "md", "pdf", "html"].includes(normalizedFormat)) {
    return NextResponse.json(
      { error: "Unsupported format. Use docx, md, or pdf." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("resume_variants")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Resume variant not found" }, { status: 404 });
  }

  const variant = mapResumeVariantRow(data as Record<string, unknown>);

  if (normalizedFormat === "docx") {
    const buffer = await buildResumeDocxBuffer(variant);
    const filename = buildResumeExportFilename(variant, "docx");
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

  if (normalizedFormat === "md") {
    const markdown = buildResumeMarkdown(variant);
    const filename = buildResumeExportFilename(variant, "md");
    return new NextResponse(markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  }

  // Printable ATS HTML ready for Save-as-PDF
  const html = buildResumePrintableHtml(variant, autoPrint);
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
    // default to docx
  }
  return handleExport(id, format, autoPrint);
}
