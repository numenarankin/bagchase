import { NextResponse } from "next/server";
import { cronAuthErrorResponse, verifyCronRequest } from "@/lib/cron/auth";
import { generateOutboundDraftBundle } from "@/lib/outbound/draft-generator";
import { ensureDefaultSequence } from "@/lib/outbound/sequences";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

const MAX_DRAFTS_PER_USER_PER_RUN = 5;

async function handlePrepareOutboundCron(req: Request) {
  const auth = verifyCronRequest(req);
  if (!auth.ok) return cronAuthErrorResponse(auth);

  const admin = tryCreateAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Supabase admin is not configured yet.", setupRequired: true },
      { status: 503 }
    );
  }

  const nowIso = new Date().toISOString();

  // Select users whose autonomy allows automatic outbound queue preparation
  const { data: configs, error: cfgErr } = await admin
    .from("search_configs")
    .select("user_id, autonomy_settings")
    .limit(50);

  if (cfgErr) {
    return NextResponse.json({ error: cfgErr.message }, { status: 500 });
  }

  let preparedCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];

  for (const cfg of configs ?? []) {
    const autonomy = (cfg.autonomy_settings as Record<string, unknown> | null) ?? {};
    if (autonomy.prepareOutboundQueue === "off") continue;

    const userId = cfg.user_id;

    // Fetch existing enrollments to avoid duplicate drafts per opportunity
    const [{ data: existingEnr }, { data: candidateOpps }] = await Promise.all([
      admin
        .from("sequence_enrollments")
        .select("opportunity_id, contact_id")
        .eq("user_id", userId)
        .in("status", ["draft_ready", "active", "replied", "completed"]),
      admin
        .from("opportunities")
        .select("id, company, company_domain, role, primary_contact_id, priority_score")
        .eq("user_id", userId)
        .in("stage", ["Saved", "Applied", "Outreach"])
        .order("priority_score", { ascending: false })
        .limit(20),
    ]);

    const enrolledOppIds = new Set(
      (existingEnr ?? []).map((e) => e.opportunity_id).filter(Boolean)
    );

    const eligibleOpps = (candidateOpps ?? [])
      .filter((o) => !enrolledOppIds.has(o.id))
      .slice(0, MAX_DRAFTS_PER_USER_PER_RUN);

    if (eligibleOpps.length === 0) continue;

    const seq = await ensureDefaultSequence(admin, userId);

    for (const opp of eligibleOpps) {
      try {
        // Resolve best deliverable contact for this opportunity
        let targetContactId: string | null = opp.primary_contact_id ?? null;
        let recipientContactId: string | null = null;

        if (!targetContactId) {
          const { data: linked } = await admin
            .from("opportunity_contacts")
            .select("contact_id, is_primary")
            .eq("opportunity_id", opp.id)
            .eq("user_id", userId)
            .order("is_primary", { ascending: false })
            .limit(1)
            .maybeSingle();
          targetContactId = linked?.contact_id ?? null;
        }

        if (!targetContactId && opp.company_domain) {
          const { data: domainContact } = await admin
            .from("contacts")
            .select("id")
            .eq("user_id", userId)
            .eq("company_domain", opp.company_domain.toLowerCase())
            .not("email_verification_status", "in", '("invalid","bounced")')
            .order("affinity_score", { ascending: false })
            .order("strength", { ascending: false })
            .limit(1)
            .maybeSingle();
          targetContactId = domainContact?.id ?? null;
        }

        if (!targetContactId) {
          skippedCount += 1;
          continue;
        }

        const { data: contact } = await admin
          .from("contacts")
          .select("id, email, email_verification_status, preferred_bridge_id")
          .eq("id", targetContactId)
          .eq("user_id", userId)
          .maybeSingle();

        if (
          !contact ||
          contact.email_verification_status === "invalid" ||
          contact.email_verification_status === "bounced"
        ) {
          skippedCount += 1;
          continue;
        }

        recipientContactId = contact.preferred_bridge_id ?? contact.id;

        const bundle = await generateOutboundDraftBundle({
          supabase: admin,
          userId,
          opportunityId: opp.id,
          targetContactId: contact.id,
          recipientContactId,
        });

        const { data: enrollment, error: enrErr } = await admin
          .from("sequence_enrollments")
          .insert({
            user_id: userId,
            sequence_id: seq.id,
            opportunity_id: opp.id,
            contact_id: recipientContactId,
            current_step: 0,
            status: "draft_ready",
          })
          .select("id")
          .single();

        if (enrErr || !enrollment) {
          errors.push(`Enrollment failed for ${opp.id}: ${enrErr?.message}`);
          continue;
        }

        await admin.from("outreach_messages").insert({
          user_id: userId,
          target_contact_id: contact.id,
          recipient_contact_id: recipientContactId,
          opportunity_id: opp.id,
          enrollment_id: enrollment.id,
          step_index: 0,
          mode: bundle.mode,
          channel: "gmail",
          original_ai_subject: bundle.subject,
          original_ai_body: bundle.body,
          companion_linkedin_dm: bundle.companionLinkedinDm,
          followup_drafts: bundle.followupDrafts,
          status: "draft_ready",
        });

        await admin
          .from("contacts")
          .update({ outreach_status: "Draft Ready" })
          .eq("id", contact.id)
          .eq("user_id", userId);

        preparedCount += 1;
      } catch (err) {
        errors.push(
          `Prepare failed for opp ${opp.id}: ${err instanceof Error ? err.message : "unknown"}`
        );
      }
    }
  }

  return NextResponse.json({
    ok: true,
    preparedCount,
    skippedCount,
    errors: errors.slice(0, 10),
    executedAt: nowIso,
  });
}

export async function GET(req: Request) {
  return handlePrepareOutboundCron(req);
}

export async function POST(req: Request) {
  return handlePrepareOutboundCron(req);
}
