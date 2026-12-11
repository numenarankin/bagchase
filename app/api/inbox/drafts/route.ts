import { NextResponse } from "next/server";
import { z } from "zod";
import { isComposioConfigured } from "@/lib/env";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import { buildRawMimeMessage, isValidEmailAddress } from "@/lib/gmail/mime";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const SaveDraftSchema = z.object({
  id: z.string().uuid().optional(),
  opportunityId: z.string().uuid().nullable().optional(),
  to: z.array(z.string()).default([]),
  cc: z.array(z.string()).default([]),
  bcc: z.array(z.string()).default([]),
  subject: z.string().max(240).default("(no subject)"),
  body: z.string().max(20000).default(""),
  labels: z.array(z.string()).max(20).optional(),
});

async function saveOrUpdateDraft(req: Request) {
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

  let parsed: z.infer<typeof SaveDraftSchema>;
  try {
    parsed = SaveDraftSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid draft payload."
            : "Invalid draft payload.",
      },
      { status: 400 }
    );
  }

  const validTo = parsed.to.filter(isValidEmailAddress);
  const primaryTo = validTo[0] ?? "";
  const nowIso = new Date().toISOString();

  // Optional Gmail Draft mirror when connected with draft-creation or full-send
  let gmailDraftId: string | null = null;
  let existingDraftId: string | null = null;

  if (parsed.id) {
    const { data: existing } = await supabase
      .from("email_threads")
      .select("gmail_draft_id")
      .eq("id", parsed.id)
      .eq("user_id", user.id)
      .maybeSingle();
    existingDraftId = existing?.gmail_draft_id ?? null;
  }

  if (isComposioConfigured() && validTo.length > 0) {
    const { data: integration } = await supabase
      .from("connected_integrations")
      .select("status, external_account_id, external_email, permission_scope")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle();

    if (
      integration?.status === "connected" &&
      integration.external_account_id &&
      (integration.permission_scope === "draft-creation" ||
        integration.permission_scope === "full-send")
    ) {
      try {
        const mime = buildRawMimeMessage({
          from: integration.external_email ?? undefined,
          to: validTo,
          cc: parsed.cc.filter(isValidEmailAddress),
          bcc: parsed.bcc.filter(isValidEmailAddress),
          subject: parsed.subject,
          bodyText: parsed.body,
        });
        const provider = getGmailProvider();
        const account = {
          userId: user.id,
          connectedAccountId: integration.external_account_id,
        };
        const res = existingDraftId
          ? await provider.updateDraft({
              account,
              draftId: existingDraftId,
              rawBase64Url: mime.rawBase64Url,
            })
          : await provider.createDraft({
              account,
              rawBase64Url: mime.rawBase64Url,
            });
        gmailDraftId = res.gmailDraftId;
      } catch {
        // Local Supabase draft still succeeds even if Gmail mirror fails
      }
    }
  }

  const payload = {
    user_id: user.id,
    opportunity_id: parsed.opportunityId ?? null,
    gmail_draft_id: gmailDraftId ?? existingDraftId,
    subject: parsed.subject || "(no subject)",
    snippet: parsed.body.replace(/\s+/g, " ").slice(0, 140) || "Draft",
    from_name: primaryTo ? primaryTo.split("@")[0] || primaryTo : "Draft",
    from_email: primaryTo,
    to_emails: validTo,
    cc_emails: parsed.cc.filter(isValidEmailAddress),
    bcc_emails: parsed.bcc.filter(isValidEmailAddress),
    unread: false,
    archived: false,
    trashed: false,
    is_draft: true,
    draft_body: parsed.body,
    labels: parsed.labels ?? ["Follow-up"],
    last_message_at: nowIso,
  };

  if (parsed.id) {
    const { data, error } = await supabase
      .from("email_threads")
      .update(payload)
      .eq("id", parsed.id)
      .eq("user_id", user.id)
      .select("id, gmail_draft_id")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to update draft." },
        { status: 500 }
      );
    }
    return NextResponse.json({ ok: true, id: data.id, gmailDraftId: data.gmail_draft_id });
  }

  const { data, error } = await supabase
    .from("email_threads")
    .insert(payload)
    .select("id, gmail_draft_id")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to save draft." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { ok: true, id: data.id, gmailDraftId: data.gmail_draft_id },
    { status: 201 }
  );
}

export async function POST(req: Request) {
  return saveOrUpdateDraft(req);
}

export async function PATCH(req: Request) {
  return saveOrUpdateDraft(req);
}

export async function DELETE(req: Request) {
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

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Draft id is required." }, { status: 400 });
  }

  const { data: existing } = await supabase
    .from("email_threads")
    .select("id, gmail_draft_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("is_draft", true)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 });
  }

  if (existing.gmail_draft_id && isComposioConfigured()) {
    const { data: integration } = await supabase
      .from("connected_integrations")
      .select("status, external_account_id")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle();

    if (integration?.status === "connected" && integration.external_account_id) {
      await getGmailProvider()
        .deleteDraft(
          { userId: user.id, connectedAccountId: integration.external_account_id },
          existing.gmail_draft_id
        )
        .catch(() => undefined);
    }
  }

  await supabase
    .from("email_threads")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  return NextResponse.json({ ok: true, id });
}
