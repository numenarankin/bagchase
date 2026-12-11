import { NextResponse } from "next/server";
import { z } from "zod";
import { generateOutboundDraftBundle } from "@/lib/outbound/draft-generator";
import {
  assertRecipientsNotHunterBlocked,
  ensureDefaultSequence,
  HunterBlockedEmailError,
} from "@/lib/outbound/sequences";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const EnrollSchema = z.object({
  contactId: z.string().uuid(),
  recipientContactId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().nullable().optional(),
  sequenceId: z.string().uuid().optional(),
  hint: z.string().max(400).optional(),
});

/**
 * POST /api/outbound/enroll
 *
 * Enrolls a contact (+ optional opportunity) into a multi-touch outreach sequence,
 * pre-drafting Touch 1–3 + Companion LinkedIn DM into the Split-Pane Outbound Queue
 * (`status = 'draft_ready'`) so the user reviews & clicks Send (never auto-sends cold emails).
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

  let parsed: z.infer<typeof EnrollSchema>;
  try {
    parsed = EnrollSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid enrollment payload."
            : "Invalid enrollment payload.",
      },
      { status: 400 }
    );
  }

  const recipientId = parsed.recipientContactId ?? parsed.contactId;
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, email, email_verification_status")
    .eq("id", recipientId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!contact) {
    return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  }

  if (contact.email) {
    try {
      await assertRecipientsNotHunterBlocked(supabase, user.id, [contact.email]);
    } catch (err) {
      if (err instanceof HunterBlockedEmailError) {
        return NextResponse.json(
          { error: err.message, code: "hunter_invalid_blocked" },
          { status: 422 }
        );
      }
      throw err;
    }
  }

  // Prevent duplicate active/draft_ready enrollment for same contact + opportunity
  let dupQuery = supabase
    .from("sequence_enrollments")
    .select("id, status")
    .eq("user_id", user.id)
    .eq("contact_id", recipientId)
    .in("status", ["draft_ready", "active"]);

  if (parsed.opportunityId) {
    dupQuery = dupQuery.eq("opportunity_id", parsed.opportunityId);
  }
  const { data: existingEnr } = await dupQuery.limit(1).maybeSingle();
  if (existingEnr) {
    const { data: existingDraft } = await supabase
      .from("outreach_messages")
      .select("id")
      .eq("enrollment_id", existingEnr.id)
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle();

    return NextResponse.json({
      ok: true,
      alreadyEnrolled: true,
      enrollmentId: existingEnr.id,
      outreachMessageId: existingDraft?.id ?? null,
    });
  }

  const sequenceId =
    parsed.sequenceId ?? (await ensureDefaultSequence(supabase, user.id)).id;

  const bundle = await generateOutboundDraftBundle({
    supabase,
    userId: user.id,
    opportunityId: parsed.opportunityId ?? null,
    targetContactId: parsed.contactId,
    recipientContactId: recipientId,
    hint: parsed.hint,
  });

  const { data: enrollment, error: enrErr } = await supabase
    .from("sequence_enrollments")
    .insert({
      user_id: user.id,
      sequence_id: sequenceId,
      opportunity_id: parsed.opportunityId ?? null,
      contact_id: recipientId,
      current_step: 0,
      status: "draft_ready",
    })
    .select("id")
    .single();

  if (enrErr || !enrollment) {
    return NextResponse.json(
      { error: enrErr?.message ?? "Failed to enroll contact." },
      { status: 500 }
    );
  }

  const { data: outreach, error: outErr } = await supabase
    .from("outreach_messages")
    .insert({
      user_id: user.id,
      target_contact_id: parsed.contactId,
      recipient_contact_id: recipientId,
      opportunity_id: parsed.opportunityId ?? null,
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
      { error: outErr?.message ?? "Failed to create draft outreach message." },
      { status: 500 }
    );
  }

  await supabase
    .from("contacts")
    .update({ outreach_status: "Draft Ready" })
    .eq("id", parsed.contactId)
    .eq("user_id", user.id);

  return NextResponse.json(
    {
      ok: true,
      enrollmentId: enrollment.id,
      outreachMessageId: outreach.id,
      status: "draft_ready",
    },
    { status: 201 }
  );
}
