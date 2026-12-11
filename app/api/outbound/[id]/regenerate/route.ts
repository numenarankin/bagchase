import { NextResponse } from "next/server";
import { z } from "zod";
import { generateOutboundDraftBundle } from "@/lib/outbound/draft-generator";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const RegenerateSchema = z.object({
  hint: z.string().max(400).optional(),
});

/**
 * POST /api/outbound/[id]/regenerate
 *
 * Re-generates Touch 1, Touch 2–3 follow-ups, and Companion LinkedIn DM using
 * OpenRouter `balanced` (`zdr: true`), conditioned on learned `outbound_voice` rules,
 * top-3 `pgvector` sent emails, Exa hooks, shared affinities, and optional user `hint`.
 */
export async function POST(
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

  let parsed: z.infer<typeof RegenerateSchema> = {};
  try {
    const raw = await req.json().catch(() => ({}));
    parsed = RegenerateSchema.parse(raw);
  } catch {
    parsed = {};
  }

  const { data: outreach } = await supabase
    .from("outreach_messages")
    .select("id, opportunity_id, target_contact_id, recipient_contact_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!outreach) {
    return NextResponse.json(
      { error: "Outbound draft not found." },
      { status: 404 }
    );
  }

  try {
    const bundle = await generateOutboundDraftBundle({
      supabase,
      userId: user.id,
      opportunityId: outreach.opportunity_id,
      targetContactId: outreach.target_contact_id,
      recipientContactId: outreach.recipient_contact_id,
      hint: parsed.hint,
    });

    const { error: updateErr } = await supabase
      .from("outreach_messages")
      .update({
        original_ai_subject: bundle.subject,
        original_ai_body: bundle.body,
        final_subject: null,
        final_body: null,
        followup_drafts: bundle.followupDrafts,
        companion_linkedin_dm: bundle.companionLinkedinDm,
        mode: bundle.mode,
      })
      .eq("id", id)
      .eq("user_id", user.id);

    if (updateErr) {
      return NextResponse.json(
        { error: `Failed to save regenerated draft: ${updateErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      id,
      subject: bundle.subject,
      body: bundle.body,
      followupDrafts: bundle.followupDrafts,
      companionLinkedinDm: bundle.companionLinkedinDm,
      usedFewShotCount: bundle.usedFewShotCount,
      usedVoiceRuleCount: bundle.usedVoiceRuleCount,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to regenerate draft.",
      },
      { status: 500 }
    );
  }
}
