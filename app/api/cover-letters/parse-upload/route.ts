import { NextResponse } from "next/server";
import { uploadAndParseCoverLetterDocument } from "@/lib/cover-letters/server";
import { ResumeParseError } from "@/lib/resumes/parser";
import { requireAuthedSupabase } from "@/lib/resumes/server";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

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
  const targetRaw = formData.get("target");
  const target: "template" | "sample" =
    targetRaw === "sample" ? "sample" : "template";

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Missing `file` upload in form data." },
      { status: 400 }
    );
  }

  try {
    const result = await uploadAndParseCoverLetterDocument({
      supabase,
      userId: user.id,
      file,
      target,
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
          err instanceof Error
            ? err.message
            : "Failed to parse uploaded document",
      },
      { status: 500 }
    );
  }
}
