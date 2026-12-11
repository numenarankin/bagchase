import { NextResponse } from "next/server";
import {
  parseResumeTextStructured,
  ResumeParseError,
  uploadAndParseResumeFile,
} from "@/lib/resumes/parser";
import { requireAuthedSupabase } from "@/lib/resumes/server";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const contentType = request.headers.get("content-type") ?? "";

  // Allow pasted-text fallback (e.g., when user had a scanned PDF)
  if (contentType.includes("application/json")) {
    let body: { rawText?: string; fileName?: string; archetype?: string };
    try {
      body = (await request.json()) as {
        rawText?: string;
        fileName?: string;
        archetype?: string;
      };
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const rawText = (body.rawText ?? "").trim();
    if (rawText.length < 30) {
      return NextResponse.json(
        { error: "Paste at least 30 characters of resume text to parse." },
        { status: 400 }
      );
    }

    const parsed = await parseResumeTextStructured({
      rawText,
      fileName: body.fileName || "pasted-resume.txt",
      userId: user.id,
      archetypeHint: body.archetype,
    });

    return NextResponse.json({
      storagePath: null,
      fileName: body.fileName || "pasted-resume.txt",
      mimeType: "text/plain",
      rawText,
      parsed,
      aiUsed: parsed.aiUsed,
      warnings: parsed.warnings,
    });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data with a `file` field." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  const variantIdRaw = formData.get("variantId");
  const archetypeRaw = formData.get("archetype");

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Missing `file` upload in form data." },
      { status: 400 }
    );
  }

  try {
    const result = await uploadAndParseResumeFile({
      supabase,
      userId: user.id,
      file,
      variantId: typeof variantIdRaw === "string" ? variantIdRaw : undefined,
      archetypeHint:
        typeof archetypeRaw === "string" ? archetypeRaw : undefined,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ResumeParseError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to parse resume file",
      },
      { status: 500 }
    );
  }
}
