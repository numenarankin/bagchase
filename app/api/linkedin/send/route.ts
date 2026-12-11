import { NextResponse } from "next/server";
import { z } from "zod";
import { EnvNotConfiguredError } from "@/lib/env";
import { resolveLinkedInOutreachMode } from "@/lib/linkedin/drafter";
import {
  analyzeAndLearnFromLinkedInEdit,
  computeEditDistanceRatio,
} from "@/lib/linkedin/style-diff";
import {
  LINKEDIN_CONNECTION_NOTE_HARD_LIMIT,
  LINKEDIN_MESSAGE_KIND_CONFIG,
  sanitizeLinkedInUrl,
  type LinkedInMessageKind,
} from "@/lib/linkedin/types";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const sendLinkedInSchema = z.object({
  contactId: z.string().uuid("contactId must be a valid UUID"),
  opportunityId: z.string().uuid().optional().nullable(),
  bridgeContactId: z.string().uuid().optional().nullable(),
  messageId: z.string().uuid().optional().nullable(),
  messageKind: z
    .enum(["connection_note", "dm", "warm_intro_ask"])
    .default("dm"),
  originalAiBody: z.string().max(4000).optional().default(""),
  finalBody: z
    .string()
    .trim()
    .min(1, "LinkedIn message cannot be empty.")
    .max(4000, "LinkedIn message is too long."),
});

interface ContactSummaryRow {
  id: string;
  name: string;
  company: string;
  connection_tier: string;
  outreach_status: string;
  opportunity_id: string | null;
  linkedin_url: string | null;
  linkedin_handle: string | null;
  preferred_bridge_id: string | null;
}

function touchpointLabelForKind(kind: LinkedInMessageKind): string {
  switch (kind) {
    case "connection_note":
      return "LinkedIn connection note sent";
    case "warm_intro_ask":
      return "LinkedIn warm intro requested";
    case "dm":
    default:
      return "LinkedIn DM sent";
  }
}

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

  const parsed = sendLinkedInSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const {
    contactId,
    opportunityId,
    bridgeContactId,
    messageId,
    messageKind,
    originalAiBody,
    finalBody,
  } = parsed.data;

  if (
    messageKind === "connection_note" &&
    finalBody.length > LINKEDIN_CONNECTION_NOTE_HARD_LIMIT
  ) {
    return NextResponse.json(
      {
        error: `LinkedIn connection notes must be ${LINKEDIN_CONNECTION_NOTE_HARD_LIMIT} characters or fewer (currently ${finalBody.length}).`,
      },
      { status: 400 }
    );
  }

  try {
    // 1. Verify target contact belongs to the authenticated user
    const { data: contactData, error: contactError } = await supabase
      .from("contacts")
      .select(
        "id, name, company, connection_tier, outreach_status, opportunity_id, linkedin_url, linkedin_handle, preferred_bridge_id"
      )
      .eq("id", contactId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (contactError) {
      return NextResponse.json(
        { error: `Failed to load contact: ${contactError.message}` },
        { status: 500 }
      );
    }
    if (!contactData) {
      return NextResponse.json(
        { error: "Contact not found" },
        { status: 404 }
      );
    }
    const contact = contactData as ContactSummaryRow;

    // Resolve optional bridge contact for warm_intro_ask
    const resolvedBridgeId =
      messageKind === "warm_intro_ask"
        ? bridgeContactId ?? contact.preferred_bridge_id ?? null
        : null;

    let bridgeContact: ContactSummaryRow | null = null;
    if (resolvedBridgeId && resolvedBridgeId !== contact.id) {
      const { data: bridgeData } = await supabase
        .from("contacts")
        .select(
          "id, name, company, connection_tier, outreach_status, opportunity_id, linkedin_url, linkedin_handle, preferred_bridge_id"
        )
        .eq("id", resolvedBridgeId)
        .eq("user_id", user.id)
        .maybeSingle();
      bridgeContact = (bridgeData ?? null) as ContactSummaryRow | null;
    }

    const recipientContact = bridgeContact ?? contact;
    const effectiveOpportunityId = opportunityId ?? contact.opportunity_id ?? null;

    // 2. Preserve original_ai_body from existing draft row if not provided by caller
    let effectiveOriginalBody = originalAiBody.trim();
    let existingMessageId: string | null = null;

    if (messageId) {
      const { data: existingMsg } = await supabase
        .from("outreach_messages")
        .select("id, original_ai_body")
        .eq("id", messageId)
        .eq("user_id", user.id)
        .eq("channel", "linkedin_dm")
        .maybeSingle();

      if (existingMsg?.id) {
        existingMessageId = existingMsg.id as string;
        if (!effectiveOriginalBody && typeof existingMsg.original_ai_body === "string") {
          effectiveOriginalBody = existingMsg.original_ai_body.trim();
        }
      }
    }

    const editDistanceRatio = computeEditDistanceRatio(
      effectiveOriginalBody,
      finalBody
    );
    const nowIso = new Date().toISOString();
    const outreachMode = resolveLinkedInOutreachMode(
      messageKind,
      contact.connection_tier
    );
    const kindConfig = LINKEDIN_MESSAGE_KIND_CONFIG[messageKind];
    const voiceProfile = `linkedin:${messageKind}`;

    // 3. Persist outreach_messages row as sent
    let savedMessageId: string;
    if (existingMessageId) {
      const { data: updatedMsg, error: updateErr } = await supabase
        .from("outreach_messages")
        .update({
          recipient_contact_id: recipientContact.id,
          opportunity_id: effectiveOpportunityId,
          mode: outreachMode,
          voice_profile: voiceProfile,
          original_ai_subject: kindConfig.shortLabel,
          original_ai_body: effectiveOriginalBody || finalBody,
          final_subject: kindConfig.shortLabel,
          final_body: finalBody,
          edit_distance_ratio: editDistanceRatio,
          status: "sent",
          sent_at: nowIso,
          linkedin_dm_copied_at: nowIso,
          linkedin_dm_sent_at: nowIso,
        })
        .eq("id", existingMessageId)
        .eq("user_id", user.id)
        .select("id")
        .single();

      if (updateErr || !updatedMsg) {
        return NextResponse.json(
          {
            error:
              updateErr?.message ?? "Failed to update LinkedIn outreach message",
          },
          { status: 500 }
        );
      }
      savedMessageId = updatedMsg.id as string;
    } else {
      const { data: insertedMsg, error: insertErr } = await supabase
        .from("outreach_messages")
        .insert({
          user_id: user.id,
          target_contact_id: contact.id,
          recipient_contact_id: recipientContact.id,
          opportunity_id: effectiveOpportunityId,
          mode: outreachMode,
          voice_profile: voiceProfile,
          channel: "linkedin_dm",
          original_ai_subject: kindConfig.shortLabel,
          original_ai_body: effectiveOriginalBody || finalBody,
          final_subject: kindConfig.shortLabel,
          final_body: finalBody,
          edit_distance_ratio: editDistanceRatio,
          status: "sent",
          sent_at: nowIso,
          linkedin_dm_copied_at: nowIso,
          linkedin_dm_sent_at: nowIso,
        })
        .select("id")
        .single();

      if (insertErr || !insertedMsg) {
        return NextResponse.json(
          {
            error:
              insertErr?.message ?? "Failed to save LinkedIn outreach message",
          },
          { status: 500 }
        );
      }
      savedMessageId = insertedMsg.id as string;
    }

    // 4. Update contact outreach_status + last_touchpoint_at
    let nextOutreachStatus = contact.outreach_status;
    if (messageKind === "warm_intro_ask") {
      if (contact.outreach_status !== "Replied") {
        nextOutreachStatus = "Intro Requested";
      }
    } else if (
      contact.outreach_status === "Not Contacted" ||
      contact.outreach_status === "Draft Ready"
    ) {
      nextOutreachStatus = "Sequenced";
    }

    const touchpointLabel = touchpointLabelForKind(messageKind);

    await supabase
      .from("contacts")
      .update({
        outreach_status: nextOutreachStatus,
        last_touchpoint_at: nowIso,
        last_touchpoint_label: touchpointLabel,
      })
      .eq("id", contact.id)
      .eq("user_id", user.id);

    if (bridgeContact && bridgeContact.id !== contact.id) {
      await supabase
        .from("contacts")
        .update({
          last_touchpoint_at: nowIso,
          last_touchpoint_label: `Warm intro asked for ${contact.name}`,
        })
        .eq("id", bridgeContact.id)
        .eq("user_id", user.id);
    }

    // 5. Log opportunity_activities(kind='linkedin') if linked to an opportunity
    if (effectiveOpportunityId) {
      const { data: ownedOpp } = await supabase
        .from("opportunities")
        .select("id")
        .eq("id", effectiveOpportunityId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (ownedOpp?.id) {
        const activityMessage =
          messageKind === "warm_intro_ask" && bridgeContact
            ? `Asked ${bridgeContact.name} on LinkedIn for a warm intro to ${contact.name}`
            : messageKind === "connection_note"
              ? `Sent LinkedIn connection note to ${contact.name} (${finalBody.length} chars)`
              : `Sent LinkedIn DM to ${contact.name}`;

        await supabase.from("opportunity_activities").insert({
          user_id: user.id,
          opportunity_id: effectiveOpportunityId,
          kind: "linkedin",
          actor: "user",
          message: activityMessage,
          metadata: {
            messageId: savedMessageId,
            contactId: contact.id,
            recipientContactId: recipientContact.id,
            messageKind,
            editDistanceRatio,
            charCount: finalBody.length,
            preview: finalBody.slice(0, 180),
          },
        });

        await supabase
          .from("opportunities")
          .update({ last_activity_at: nowIso })
          .eq("id", effectiveOpportunityId)
          .eq("user_id", user.id);
      }
    }

    // 6. Embed sent message + run edit-to-learn style diff analysis
    const learnResult = await analyzeAndLearnFromLinkedInEdit({
      userId: user.id,
      messageId: savedMessageId,
      messageKind,
      originalBody: effectiveOriginalBody,
      finalBody,
      supabase,
    });

    // 7. Return validated https:// LinkedIn URL
    const linkedinUrl = sanitizeLinkedInUrl(
      recipientContact.linkedin_url,
      recipientContact.linkedin_handle
    );

    return NextResponse.json(
      {
        messageId: savedMessageId,
        editDistanceRatio,
        learnedRules: learnResult.learnedRules,
        linkedinUrl,
        outreachStatus: nextOutreachStatus,
        styleDiffAnalyzed: learnResult.analyzed,
        embedded: learnResult.embedded,
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof EnvNotConfiguredError) {
      return NextResponse.json(
        { error: error.message, setupRequired: true },
        { status: 503 }
      );
    }
    const message =
      error instanceof Error
        ? error.message
        : "Failed to log LinkedIn message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
