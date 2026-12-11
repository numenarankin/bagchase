import { NextResponse } from "next/server";
import { z } from "zod";
import { EnvNotConfiguredError } from "@/lib/env";
import {
  ContactNotFoundError,
  draftLinkedInMessage,
} from "@/lib/linkedin/drafter";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const draftLinkedInSchema = z.object({
  contactId: z.string().uuid("contactId must be a valid UUID"),
  opportunityId: z.string().uuid().optional().nullable(),
  bridgeContactId: z.string().uuid().optional().nullable(),
  messageKind: z
    .enum(["connection_note", "dm", "warm_intro_ask"])
    .default("dm"),
  messageId: z.string().uuid().optional().nullable(),
  customInstructions: z.string().trim().max(400).optional(),
});

export async function POST(request: Request) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = draftLinkedInSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const result = await draftLinkedInMessage({
      supabase,
      userId: user.id,
      contactId: parsed.data.contactId,
      opportunityId: parsed.data.opportunityId ?? null,
      bridgeContactId: parsed.data.bridgeContactId ?? null,
      messageKind: parsed.data.messageKind,
      messageId: parsed.data.messageId ?? null,
      customInstructions: parsed.data.customInstructions,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof ContactNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof EnvNotConfiguredError) {
      return NextResponse.json(
        { error: error.message, setupRequired: true },
        { status: 503 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Failed to draft LinkedIn message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
