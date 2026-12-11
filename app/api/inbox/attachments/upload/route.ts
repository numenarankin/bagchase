import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { inferAttachmentKind } from "@/lib/gmail/mime";
import { formatBytes } from "@/lib/gmail/time";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * POST /api/inbox/attachments/upload
 *
 * Accepts multipart file upload (<= 10 MB) and persists to the private
 * `document-uploads` Supabase Storage bucket under `${userId}/attachments/...`.
 */
export async function POST(req: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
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
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data upload." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing file field." }, { status: 400 });
  }

  if (file.size <= 0) {
    return NextResponse.json({ error: "File is empty." }, { status: 400 });
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return NextResponse.json(
      { error: "Attachment exceeds the 10 MB limit." },
      { status: 413 }
    );
  }

  const safeName = file.name.replace(/[^\w.\-() ]+/g, "_").slice(0, 120) || "attachment";
  const storagePath = `${user.id}/attachments/${crypto.randomUUID()}-${safeName}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  const mimeType = file.type || "application/octet-stream";

  const { error: uploadErr } = await supabase.storage
    .from("document-uploads")
    .upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json(
      { error: `Upload failed: ${uploadErr.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      id: `upload-${crypto.randomUUID()}`,
      bucket: "document-uploads",
      path: storagePath,
      filename: file.name,
      mimeType,
      sizeBytes: file.size,
      size: formatBytes(file.size),
      kind: inferAttachmentKind(file.name, mimeType),
    },
    { status: 201 }
  );
}
