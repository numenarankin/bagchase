import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireNetworkUser } from "@/lib/network/auth-helper";

const outreachSaveSchema = z.object({
  contactId: z.string().uuid("Invalid contact ID."),
  recipientContactId: z.string().uuid().optional().nullable(),
  opportunityId: z.string().uuid().optional().nullable(),
  action: z.enum(["queue_outbound", "log_linkedin_dm"]),
  mode: z
    .enum(["direct", "warm-intro", "referral", "shared-affinity", "follow-up"])
    .default("direct"),
  voiceProfile: z.string().trim().max(80).optional().default("Warm & Direct"),
  subject: z.string().trim().min(1, "Subject is required.").max(200),
  body: z.string().trim().min(1, "Message body is required.").max(5000),
  originalAiSubject: z.string().trim().max(200).optional(),
  originalAiBody: z.string().trim().max(5000).optional(),
  companionLinkedinDm: z.string().trim().max(1200).optional().nullable(),
});

/**
 * POST /api/network/outreach
 * - `action: "queue_outbound"`: Saves a `draft_ready` outreach message + sequence
 *   enrollment for the Split-Pane Outbound Queue (`/inbox?folder=outbound&contact=<id>`).
 *   Enforces Hunter `invalid` / `bounced` email block and NEVER auto-sends.
 * - `action: "log_linkedin_dm"`: Logs a manual LinkedIn touchpoint in `outreach_messages`,
 *   updates `contacts.outreach_status`, and records an `opportunity_activities` entry.
 */
export async function POST(request: NextRequest) {
  const auth = await requireNetworkUser();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = outreachSaveSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid outreach payload." },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const recipientId = input.recipientContactId || input.contactId;

  const [targetRes, recipientRes] = await Promise.all([
    auth.supabase
      .from("contacts")
      .select("id, name, company, opportunity_id, email, email_verification_status")
      .eq("id", input.contactId)
      .eq("user_id", auth.user.id)
      .maybeSingle(),
    recipientId === input.contactId
      ? Promise.resolve({ data: null })
      : auth.supabase
          .from("contacts")
          .select("id, name, company, email, email_verification_status")
          .eq("id", recipientId)
          .eq("user_id", auth.user.id)
          .maybeSingle(),
  ]);

  if (!targetRes.data) {
    return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  }

  const recipient = recipientRes.data ?? targetRes.data;
  const resolvedOpportunityId =
    input.opportunityId ?? targetRes.data.opportunity_id ?? null;

  // Hard deliverability safety guardrail: block queuing email to invalid/bounced address
  if (
    input.action === "queue_outbound" &&
    (recipient.email_verification_status === "invalid" ||
      recipient.email_verification_status === "bounced")
  ) {
    return NextResponse.json(
      {
        error: `Outbound email blocked: ${recipient.email ?? recipient.name} is marked "${recipient.email_verification_status}" by Hunter.io. Find a valid email or log a manual LinkedIn DM instead.`,
        code: "INVALID_EMAIL_BLOCKED",
      },
      { status: 422 }
    );
  }

  const nowIso = new Date().toISOString();

  if (input.action === "queue_outbound") {
    // Locate user's default sequence
    const { data: defaultSeq } = await auth.supabase
      .from("outreach_sequences")
      .select("id")
      .eq("user_id", auth.user.id)
      .eq("is_default", true)
      .limit(1)
      .maybeSingle();

    // Create draft_ready enrollment (never auto-sends without explicit review/send in Outbound Queue)
    const { data: enrollment } = await auth.supabase
      .from("sequence_enrollments")
      .insert({
        user_id: auth.user.id,
        sequence_id: defaultSeq?.id ?? null,
        opportunity_id: resolvedOpportunityId,
        contact_id: recipient.id,
        current_step: 0,
        status: "draft_ready",
      })
      .select("id")
      .single();

    const { data: message, error: msgErr } = await auth.supabase
      .from("outreach_messages")
      .insert({
        user_id: auth.user.id,
        target_contact_id: targetRes.data.id,
        recipient_contact_id: recipient.id,
        opportunity_id: resolvedOpportunityId,
        enrollment_id: enrollment?.id ?? null,
        step_index: 0,
        mode: input.mode,
        voice_profile: input.voiceProfile,
        channel: "gmail",
        original_ai_subject: input.originalAiSubject ?? input.subject,
        original_ai_body: input.originalAiBody ?? input.body,
        final_subject: input.subject,
        final_body: input.body,
        companion_linkedin_dm: input.companionLinkedinDm ?? null,
        status: "draft_ready",
      })
      .select("id")
      .single();

    if (msgErr || !message) {
      return NextResponse.json(
        { error: msgErr?.message ?? "Failed to save outbound draft." },
        { status: 500 }
      );
    }

    await auth.supabase
      .from("contacts")
      .update({
        outreach_status: "Draft Ready",
        last_touchpoint_at: nowIso,
        last_touchpoint_label: "Queued in Outbound",
      })
      .eq("id", targetRes.data.id)
      .eq("user_id", auth.user.id);

    if (resolvedOpportunityId) {
      await auth.supabase.from("opportunity_activities").insert({
        user_id: auth.user.id,
        opportunity_id: resolvedOpportunityId,
        kind: "sequence",
        actor: "User",
        message: `Queued outbound draft to ${recipient.name} (${input.mode}) for review in Outbound Queue.`,
        metadata: {
          outreachMessageId: message.id,
          contactId: targetRes.data.id,
          recipientContactId: recipient.id,
        },
      });
    }

    return NextResponse.json(
      {
        ok: true,
        outreachMessageId: message.id,
        enrollmentId: enrollment?.id ?? null,
        outreachStatus: "Draft Ready",
        outboundQueueHref: `/inbox?folder=outbound&contact=${encodeURIComponent(targetRes.data.id)}&outbound=${encodeURIComponent(message.id)}`,
      },
      { status: 201 }
    );
  }

  // Action: log_linkedin_dm (manual LinkedIn touchpoint logged explicitly by user)
  const dmText = input.companionLinkedinDm?.trim() || input.body;
  const { data: dmMessage, error: dmErr } = await auth.supabase
    .from("outreach_messages")
    .insert({
      user_id: auth.user.id,
      target_contact_id: targetRes.data.id,
      recipient_contact_id: recipient.id,
      opportunity_id: resolvedOpportunityId,
      step_index: 0,
      mode: input.mode,
      voice_profile: input.voiceProfile,
      channel: "linkedin_dm",
      original_ai_subject: input.originalAiSubject ?? input.subject,
      original_ai_body: input.originalAiBody ?? dmText,
      final_subject: input.subject,
      final_body: dmText,
      companion_linkedin_dm: dmText,
      linkedin_dm_copied_at: nowIso,
      linkedin_dm_sent_at: nowIso,
      status: "sent",
      sent_at: nowIso,
    })
    .select("id")
    .single();

  if (dmErr || !dmMessage) {
    return NextResponse.json(
      { error: dmErr?.message ?? "Failed to log LinkedIn touchpoint." },
      { status: 500 }
    );
  }

  await auth.supabase
    .from("contacts")
    .update({
      outreach_status: "Intro Requested",
      last_touchpoint_at: nowIso,
      last_touchpoint_label: "LinkedIn DM logged",
    })
    .eq("id", targetRes.data.id)
    .eq("user_id", auth.user.id);

  if (resolvedOpportunityId) {
    await auth.supabase.from("opportunity_activities").insert({
      user_id: auth.user.id,
      opportunity_id: resolvedOpportunityId,
      kind: "linkedin",
      actor: "User",
      message: `Logged LinkedIn outreach to ${recipient.name}.`,
      metadata: {
        outreachMessageId: dmMessage.id,
        contactId: targetRes.data.id,
      },
    });
  }

  return NextResponse.json(
    {
      ok: true,
      outreachMessageId: dmMessage.id,
      outreachStatus: "Intro Requested",
    },
    { status: 201 }
  );
}
