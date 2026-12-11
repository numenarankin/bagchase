import { NextResponse } from "next/server";
import { z } from "zod";
import {
  loadGmailHealthForUser,
  loadOutboundQueueForUser,
  loadQuickAttachmentsForUser,
} from "@/lib/gmail/queries";
import { generateOutboundDraftBundle } from "@/lib/outbound/draft-generator";
import { ensureDefaultSequence } from "@/lib/outbound/sequences";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const PrepareQueueItemSchema = z.object({
  opportunityId: z.string().uuid().nullable().optional(),
  targetContactId: z.string().uuid(),
  recipientContactId: z.string().uuid().optional(),
  hint: z.string().max(400).optional(),
});

/**
 * GET /api/outbound/queue
 *
 * Returns all `draft_ready` outbound drafts hydrated with the full left-pane Dossier
 * (Fit × Conversion, EA verification pills, 4-tier Connection/Affinity, Exa hooks,
 * Hunter verification badge, Companion LinkedIn DM, and Touch 2–3 previews).
 */
export async function GET() {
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

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", user.id)
    .maybeSingle();

  const quickAttachments = await loadQuickAttachmentsForUser(supabase, user.id);
  const [queue, gmail] = await Promise.all([
    loadOutboundQueueForUser(supabase, user.id, quickAttachments),
    loadGmailHealthForUser(supabase, user.id, profile?.timezone),
  ]);

  return NextResponse.json({
    queue,
    gmail,
    quickAttachments,
  });
}

/**
 * POST /api/outbound/queue
 *
 * Prepares a new `draft_ready` outbound item on demand for `(opportunityId, targetContactId)`
 * and returns the newly hydrated item.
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

  let parsed: z.infer<typeof PrepareQueueItemSchema>;
  try {
    parsed = PrepareQueueItemSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid payload."
            : "Invalid payload.",
      },
      { status: 400 }
    );
  }

  try {
    let verifiedOpportunityId: string | null = null;
    if (parsed.opportunityId) {
      const { data: opp } = await supabase
        .from("opportunities")
        .select("id")
        .eq("id", parsed.opportunityId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!opp) {
        return NextResponse.json(
          { error: "Opportunity not found." },
          { status: 404 }
        );
      }
      verifiedOpportunityId = opp.id;
    }

    const seq = await ensureDefaultSequence(supabase, user.id);
    const bundle = await generateOutboundDraftBundle({
      supabase,
      userId: user.id,
      opportunityId: verifiedOpportunityId,
      targetContactId: parsed.targetContactId,
      recipientContactId: parsed.recipientContactId ?? parsed.targetContactId,
      hint: parsed.hint,
    });

    const { data: enrollment, error: enrErr } = await supabase
      .from("sequence_enrollments")
      .insert({
        user_id: user.id,
        sequence_id: seq.id,
        opportunity_id: verifiedOpportunityId,
        contact_id: parsed.recipientContactId ?? parsed.targetContactId,
        current_step: 0,
        status: "draft_ready",
      })
      .select("id")
      .single();

    if (enrErr || !enrollment) {
      return NextResponse.json(
        { error: enrErr?.message ?? "Failed to create enrollment." },
        { status: 500 }
      );
    }

    const { data: outreach, error: outErr } = await supabase
      .from("outreach_messages")
      .insert({
        user_id: user.id,
        target_contact_id: parsed.targetContactId,
        recipient_contact_id: parsed.recipientContactId ?? parsed.targetContactId,
        opportunity_id: verifiedOpportunityId,
        enrollment_id: enrollment.id,
        step_index: 0,
        mode: bundle.mode,
        channel: "gmail",
        original_ai_subject: bundle.subject,
        original_ai_body: bundle.body,
        companion_linkedin_dm: bundle.companionLinkedinDm,
        followup_drafts: bundle.followupDrafts,
        status: "draft_ready",
      })
      .select("id")
      .single();

    if (outErr || !outreach) {
      return NextResponse.json(
        { error: outErr?.message ?? "Failed to save draft." },
        { status: 500 }
      );
    }

    await supabase
      .from("contacts")
      .update({ outreach_status: "Draft Ready" })
      .eq("id", parsed.targetContactId)
      .eq("user_id", user.id);

    const quickAttachments = await loadQuickAttachmentsForUser(supabase, user.id);
    const queue = await loadOutboundQueueForUser(supabase, user.id, quickAttachments);
    const item = queue.find((q) => q.id === outreach.id) ?? null;

    return NextResponse.json({ ok: true, id: outreach.id, item }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to prepare outbound draft." },
      { status: 500 }
    );
  }
}
