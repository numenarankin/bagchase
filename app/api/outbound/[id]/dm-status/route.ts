import { NextResponse } from "next/server";
import { z } from "zod";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const DmStatusSchema = z.object({
  copied: z.boolean().optional(),
  sent: z.boolean().optional(),
});

/**
 * PATCH /api/outbound/[id]/dm-status
 *
 * Records when the user copies or marks sent the Companion LinkedIn DM.
 */
export async function PATCH(
  req: Request,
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

  let parsed: z.infer<typeof DmStatusSchema>;
  try {
    parsed = DmStatusSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  const { data: outreach } = await supabase
    .from("outreach_messages")
    .select("id, opportunity_id, target_contact_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!outreach) {
    return NextResponse.json({ error: "Outbound draft not found." }, { status: 404 });
  }

  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {};
  if (parsed.copied === true) updates.linkedin_dm_copied_at = nowIso;
  if (parsed.sent === true) updates.linkedin_dm_sent_at = nowIso;
  if (parsed.sent === false) updates.linkedin_dm_sent_at = null;

  if (Object.keys(updates).length > 0) {
    await supabase
      .from("outreach_messages")
      .update(updates)
      .eq("id", id)
      .eq("user_id", user.id);
  }

  if (parsed.sent === true && outreach.opportunity_id) {
    await supabase.from("opportunity_activities").insert({
      user_id: user.id,
      opportunity_id: outreach.opportunity_id,
      kind: "linkedin",
      actor: "You",
      message: "Sent companion LinkedIn DM alongside email outreach.",
      metadata: { outreachMessageId: id, contactId: outreach.target_contact_id },
    });
  }

  return NextResponse.json({
    ok: true,
    id,
    linkedinDmCopiedAt: updates.linkedin_dm_copied_at ?? undefined,
    linkedinDmSentAt: updates.linkedin_dm_sent_at ?? undefined,
  });
}
