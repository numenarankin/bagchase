import { NextResponse } from "next/server";
import {
  extractAndStoreOrionAttachment,
  OrionAttachmentError,
} from "@/lib/ai/orion-server";
import { isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", code: "ENV_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable.", code: "ENV_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data upload." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  const conversationIdRaw = formData.get("conversationId");
  const conversationId =
    typeof conversationIdRaw === "string" && conversationIdRaw.trim()
      ? conversationIdRaw.trim()
      : null;

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Missing file field in form data." },
      { status: 400 }
    );
  }

  try {
    const attachment = await extractAndStoreOrionAttachment({
      supabase,
      userId: user.id,
      file,
      conversationId,
    });
    return NextResponse.json({ attachment }, { status: 201 });
  } catch (err) {
    if (err instanceof OrionAttachmentError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to process uploaded attachment.",
      },
      { status: 500 }
    );
  }
}
