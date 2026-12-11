import { NextResponse } from "next/server";
import { isComposioConfigured } from "@/lib/env";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import { sanitizeHeaderValue } from "@/lib/gmail/mime";
import { validateUserStorageAttachmentRef } from "@/lib/outbound/sequences";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

/**
 * GET /api/inbox/attachments/[id]
 *
 * Ownership-checked attachment download:
 * - If stored in Supabase Storage (`storage_bucket` + `storage_path`), streams bytes safely
 * - If inbound Gmail attachment (`gmail_attachment_id`), fetches via Composio Gmail proxy
 * Always sends `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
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

  const { data: att } = await supabase
    .from("email_attachments")
    .select(
      "id, message_id, gmail_attachment_id, storage_bucket, storage_path, filename, mime_type"
    )
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!att) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }

  const safeFilename =
    sanitizeHeaderValue(att.filename).replace(/["\\/]/g, "_") || "attachment";
  const mimeType =
    sanitizeHeaderValue(att.mime_type || "application/octet-stream") ||
    "application/octet-stream";

  // 1. Supabase Storage backed attachment
  if (att.storage_bucket && att.storage_path) {
    if (
      !validateUserStorageAttachmentRef(
        { bucket: att.storage_bucket, path: att.storage_path },
        user.id
      )
    ) {
      return NextResponse.json(
        { error: "Forbidden attachment storage reference." },
        { status: 403 }
      );
    }

    const { data, error } = await supabase.storage
      .from(att.storage_bucket)
      .download(att.storage_path);
    if (error || !data) {
      return NextResponse.json(
        { error: "Could not download attachment from storage." },
        { status: 404 }
      );
    }
    const bytes = await data.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=60",
      },
    });
  }

  // 2. Gmail API attachment via Composio
  if (att.gmail_attachment_id) {
    if (!isComposioConfigured()) {
      return NextResponse.json(
        { error: "Composio Gmail is not configured.", setupRequired: true },
        { status: 503 }
      );
    }

    const [{ data: msg }, { data: integration }] = await Promise.all([
      supabase
        .from("email_messages")
        .select("gmail_message_id")
        .eq("id", att.message_id)
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("connected_integrations")
        .select("status, external_account_id")
        .eq("user_id", user.id)
        .eq("provider", "gmail")
        .maybeSingle(),
    ]);

    if (
      !msg?.gmail_message_id ||
      !integration?.external_account_id ||
      integration.status !== "connected"
    ) {
      return NextResponse.json(
        { error: "Gmail must be connected to fetch this attachment." },
        { status: 400 }
      );
    }

    try {
      const provider = getGmailProvider();
      const result = await provider.getAttachment({
        account: {
          userId: user.id,
          connectedAccountId: integration.external_account_id,
        },
        gmailMessageId: msg.gmail_message_id,
        gmailAttachmentId: att.gmail_attachment_id,
      });

      return new NextResponse(new Uint8Array(result.data), {
        status: 200,
        headers: {
          "Content-Type": mimeType,
          "Content-Disposition": `attachment; filename="${safeFilename}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=60",
        },
      });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Failed to fetch Gmail attachment.",
        },
        { status: 502 }
      );
    }
  }

  return NextResponse.json(
    { error: "Attachment payload unavailable." },
    { status: 404 }
  );
}
