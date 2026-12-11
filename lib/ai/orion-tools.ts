import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { tool } from "ai";
import Exa from "exa-js";
import { z } from "zod";
import type {
  OrionActionProposal,
  OrionDeepLink,
  ProposalKind,
  ProposalStatus,
} from "@/components/ai/orion-types";
import { getEnv, isExaConfigured } from "@/lib/env";
import { assertSafeExternalUrl } from "@/lib/security/encryption";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { recordExternalApiUsage } from "@/lib/usage/ledger";

export const TOOL_ACTIVITY_LABELS: Record<string, string> = {
  get_pipeline_opportunities: "Reading pipeline opportunities…",
  get_inbox_threads: "Checking Gmail inbox threads…",
  get_outbound_queue: "Inspecting outbound draft queue…",
  get_resume_variant: "Loading resume variant…",
  get_candidate_context: "Loading Dream Job & memory context…",
  get_goals_progress: "Checking weekly & monthly goals…",
  search_company_web: "Researching company via Exa…",
  propose_action: "Preparing action proposal…",
  suggest_deep_link: "Linking workspace view…",
};

export interface AutonomySettings {
  moveCards?: "ask" | "auto";
  draftReplies?: "ask" | "auto";
  prepareOutboundQueue?: "ask" | "auto";
  tailorResumes?: "ask" | "auto";
  logMemory?: "ask" | "auto";
  learnStyleFromEdits?: "ask" | "auto";
}

export interface ProposalDbRow {
  id: string;
  user_id: string;
  conversation_id: string;
  message_id: string;
  kind: ProposalKind;
  action_type: string;
  label: string;
  detail: string;
  action_payload: Record<string, unknown>;
  status: ProposalStatus;
  auto_executed: boolean;
  undo_snapshot: Record<string, unknown> | null;
  execution_result: Record<string, unknown> | null;
  deep_link_label: string | null;
  deep_link_href: string | null;
  resolved_at: string | null;
  created_at: string;
}

const VALID_STAGES = [
  "Saved",
  "Applied",
  "Outreach",
  "Interviewing",
  "Offer",
  "Closed",
  "Lost",
] as const;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export function sanitizeInternalHref(href: string | null | undefined): string | null {
  if (!href || typeof href !== "string") return null;
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  return trimmed.slice(0, 500);
}

/**
 * Strips PostgREST `.or()` structural delimiters (`,`, `(`, `)`, `*`)
 * and escapes LIKE wildcards (`%`, `_`), matching `app/api/search/route.ts`.
 */
function sanitizePostgrestSearchTerm(raw: string): string {
  return raw
    .trim()
    .slice(0, 100)
    .replace(/[(),*]/g, " ")
    .replace(/\\/g, "")
    .replace(/[%_]/g, "\\$&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Verifies an optional `opportunityId` belongs to `userId` before persisting FK references.
 * Returns the owned UUID or `null` if missing/unowned.
 */
async function resolveOwnedOpportunityId(
  supabase: SupabaseClient,
  userId: string,
  opportunityId: string | null | undefined
): Promise<string | null> {
  if (!opportunityId || !isUuid(opportunityId)) return null;
  const { data: opp } = await supabase
    .from("opportunities")
    .select("id")
    .eq("id", opportunityId)
    .eq("user_id", userId)
    .maybeSingle();
  return opp ? (opp.id as string) : null;
}

export function mapProposalRowToDto(row: ProposalDbRow): OrionActionProposal {
  const execResult = row.execution_result ?? {};
  const executionSummary =
    typeof execResult.summary === "string" ? execResult.summary : null;
  const errorMessage =
    typeof execResult.error === "string" ? execResult.error : null;

  return {
    id: row.id,
    kind: row.kind,
    actionType: row.action_type,
    label: row.label,
    detail: row.detail,
    status: row.status,
    autoExecuted: row.auto_executed,
    executionSummary,
    errorMessage,
    deepLinkLabel: row.deep_link_label,
    deepLinkHref: sanitizeInternalHref(row.deep_link_href),
    resolvedAt: row.resolved_at,
  };
}

/**
 * Evaluates user's `autonomy_settings` for a proposal domain.
 * Hard safety cap: `inbox` and `network` proposals NEVER send external emails;
 * even when `"auto"`, they only save/queue drafts (`draft_ready` / `draft_body`).
 */
export function resolveAutonomyMode(
  kind: ProposalKind,
  autonomy?: AutonomySettings | null
): "ask" | "auto" {
  if (!autonomy) return "ask";
  switch (kind) {
    case "pipeline":
      return autonomy.moveCards === "auto" ? "auto" : "ask";
    case "inbox":
      return autonomy.draftReplies === "auto" ? "auto" : "ask";
    case "resume":
      return autonomy.tailorResumes === "auto" ? "auto" : "ask";
    case "memory":
      return autonomy.logMemory === "auto" ? "auto" : "ask";
    case "network":
      return autonomy.draftReplies === "auto" ? "auto" : "ask";
    default:
      return "ask";
  }
}

// -----------------------------------------------------------------------------
// Proposal Payload Schemas (5 Domains)
// -----------------------------------------------------------------------------

const pipelineMovePayloadSchema = z.object({
  opportunityId: z.string().uuid(),
  targetStage: z.enum(VALID_STAGES),
  reason: z.string().max(400).optional(),
  followUpDueAt: z.string().datetime().optional(),
  followUpLabel: z.string().max(160).optional(),
});

const pipelineFollowUpPayloadSchema = z.object({
  opportunityId: z.string().uuid(),
  followUpDueAt: z.string().datetime(),
  followUpLabel: z.string().min(1).max(160),
});

const pipelineTaskPayloadSchema = z.object({
  title: z.string().min(1).max(200),
  company: z.string().max(120).optional(),
  category: z
    .enum(["Follow-up", "Outreach", "Application", "Prep", "Custom"])
    .optional(),
  dueAt: z.string().datetime().optional(),
  opportunityId: z.string().uuid().optional(),
  targetHref: z.string().max(300).optional(),
});

const inboxDraftPayloadSchema = z.object({
  threadId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  subject: z.string().max(240).optional(),
  draftBody: z.string().min(1).max(10000),
  recipientEmail: z.string().email().optional(),
  recipientName: z.string().max(160).optional(),
  companionLinkedinDm: z.string().max(2000).optional(),
});

const inboxReminderPayloadSchema = z.object({
  threadId: z.string().uuid(),
  remindAt: z.string().datetime().optional(),
  snoozedUntil: z.string().datetime().nullable().optional(),
});

const resumeSuggestionItemSchema = z.object({
  sectionLabel: z.string().min(1).max(120),
  title: z.string().min(1).max(200),
  rationale: z.string().min(1).max(600),
  groundedIn: z.string().max(300).optional(),
  beforeText: z.string().max(2000).default(""),
  afterText: z.string().min(1).max(2000),
  scoreLift: z.number().int().min(1).max(15).optional(),
});

const resumeTailoringPayloadSchema = z.object({
  variantId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  discoveredJobId: z.string().uuid().optional(),
  suggestions: z.array(resumeSuggestionItemSchema).min(1).max(8),
});

const memoryAddRulePayloadSchema = z.object({
  category: z.enum(["job_matching", "outbound_voice"]).default("job_matching"),
  sentiment: z.enum(["positive", "negative"]).default("positive"),
  summary: z.string().min(3).max(400),
  sourceLabel: z.string().max(80).optional(),
  structuredRule: z.record(z.string(), z.unknown()).optional(),
});

const memoryDeactivateRulePayloadSchema = z.object({
  ruleId: z.string().uuid(),
});

const networkDraftPayloadSchema = z.object({
  contactId: z.string().uuid().optional(),
  contactName: z.string().max(160).optional(),
  contactEmail: z.string().email().optional(),
  company: z.string().max(160).optional(),
  opportunityId: z.string().uuid().optional(),
  channel: z.enum(["gmail", "linkedin_dm", "manual"]).default("gmail"),
  mode: z
    .enum(["direct", "warm-intro", "referral", "shared-affinity", "follow-up"])
    .default("direct"),
  subject: z.string().max(240).default(""),
  body: z.string().min(1).max(8000),
  companionLinkedinDm: z.string().max(2000).optional(),
});

export interface ProposalExecutionOutput {
  undoSnapshot: Record<string, unknown>;
  executionResult: Record<string, unknown>;
  deepLinkLabel?: string;
  deepLinkHref?: string;
}

// -----------------------------------------------------------------------------
// 5-Domain Proposal Execution Handlers (Human-in-the-Loop + Undo)
// -----------------------------------------------------------------------------

export async function executeProposalAction(
  supabase: SupabaseClient,
  userId: string,
  proposal: Pick<ProposalDbRow, "kind" | "action_type" | "action_payload" | "label">
): Promise<ProposalExecutionOutput> {
  const payload = proposal.action_payload ?? {};

  // 1. PIPELINE DOMAIN
  if (proposal.kind === "pipeline") {
    if (
      proposal.action_type === "pipeline.move_stage" ||
      proposal.action_type === "move_stage"
    ) {
      const parsed = pipelineMovePayloadSchema.parse(payload);
      const { data: opp, error: fetchErr } = await supabase
        .from("opportunities")
        .select(
          "id, company, role, stage, stage_changed_at, follow_up_due_at, follow_up_label, follow_up_state"
        )
        .eq("id", parsed.opportunityId)
        .eq("user_id", userId)
        .maybeSingle();

      if (fetchErr || !opp) {
        throw new Error("Opportunity not found or not accessible.");
      }

      const nowIso = new Date().toISOString();
      const updatePatch: Record<string, unknown> = {
        stage: parsed.targetStage,
        stage_changed_at: nowIso,
        last_activity_at: nowIso,
      };
      if (parsed.followUpDueAt) {
        updatePatch.follow_up_due_at = parsed.followUpDueAt;
        updatePatch.follow_up_state = "scheduled";
      }
      if (parsed.followUpLabel) {
        updatePatch.follow_up_label = parsed.followUpLabel;
      }

      const { error: updateErr } = await supabase
        .from("opportunities")
        .update(updatePatch)
        .eq("id", opp.id)
        .eq("user_id", userId);
      if (updateErr) {
        throw new Error(`Failed to move opportunity stage: ${updateErr.message}`);
      }

      const { data: transition } = await supabase
        .from("stage_transitions")
        .insert({
          user_id: userId,
          opportunity_id: opp.id,
          from_stage: opp.stage,
          to_stage: parsed.targetStage,
          actor: "orion",
        })
        .select("id")
        .single();

      const activityMessage = parsed.reason
        ? `Moved ${opp.stage} → ${parsed.targetStage} via Orion: ${parsed.reason}`
        : `Moved ${opp.stage} → ${parsed.targetStage} via Orion`;

      const { data: activity } = await supabase
        .from("opportunity_activities")
        .insert({
          user_id: userId,
          opportunity_id: opp.id,
          kind: "stage",
          actor: "Orion",
          message: activityMessage,
          metadata: {
            fromStage: opp.stage,
            toStage: parsed.targetStage,
          },
        })
        .select("id")
        .single();

      return {
        undoSnapshot: {
          domain: "pipeline",
          actionType: "pipeline.move_stage",
          opportunityId: opp.id,
          prevStage: opp.stage,
          prevStageChangedAt: opp.stage_changed_at,
          prevFollowUpDueAt: opp.follow_up_due_at,
          prevFollowUpLabel: opp.follow_up_label,
          prevFollowUpState: opp.follow_up_state,
          transitionId: transition?.id ?? null,
          activityId: activity?.id ?? null,
        },
        executionResult: {
          summary: `Moved ${opp.company} (${opp.role}) from ${opp.stage} → ${parsed.targetStage}.`,
          opportunityId: opp.id,
        },
        deepLinkLabel: `Open ${opp.company} in Pipeline`,
        deepLinkHref: `/pipeline?card=${opp.id}`,
      };
    }

    if (proposal.action_type === "pipeline.set_followup") {
      const parsed = pipelineFollowUpPayloadSchema.parse(payload);
      const { data: opp, error: fetchErr } = await supabase
        .from("opportunities")
        .select("id, company, follow_up_due_at, follow_up_label, follow_up_state")
        .eq("id", parsed.opportunityId)
        .eq("user_id", userId)
        .maybeSingle();

      if (fetchErr || !opp) {
        throw new Error("Opportunity not found.");
      }

      const { error: updateErr } = await supabase
        .from("opportunities")
        .update({
          follow_up_due_at: parsed.followUpDueAt,
          follow_up_label: parsed.followUpLabel,
          follow_up_state: "scheduled",
          last_activity_at: new Date().toISOString(),
        })
        .eq("id", opp.id)
        .eq("user_id", userId);
      if (updateErr) {
        throw new Error(`Failed to set follow-up: ${updateErr.message}`);
      }

      const { data: activity } = await supabase
        .from("opportunity_activities")
        .insert({
          user_id: userId,
          opportunity_id: opp.id,
          kind: "agent",
          actor: "Orion",
          message: `Scheduled follow-up: ${parsed.followUpLabel}`,
        })
        .select("id")
        .single();

      return {
        undoSnapshot: {
          domain: "pipeline",
          actionType: "pipeline.set_followup",
          opportunityId: opp.id,
          prevFollowUpDueAt: opp.follow_up_due_at,
          prevFollowUpLabel: opp.follow_up_label,
          prevFollowUpState: opp.follow_up_state,
          activityId: activity?.id ?? null,
        },
        executionResult: {
          summary: `Scheduled follow-up for ${opp.company}: ${parsed.followUpLabel}.`,
          opportunityId: opp.id,
        },
        deepLinkLabel: `Open ${opp.company} in Pipeline`,
        deepLinkHref: `/pipeline?card=${opp.id}`,
      };
    }

    if (proposal.action_type === "pipeline.create_task") {
      const parsed = pipelineTaskPayloadSchema.parse(payload);
      const validOpportunityId = await resolveOwnedOpportunityId(
        supabase,
        userId,
        parsed.opportunityId
      );
      const { data: created, error: insertErr } = await supabase
        .from("tasks")
        .insert({
          user_id: userId,
          title: parsed.title,
          company: parsed.company ?? null,
          category: parsed.category ?? "Follow-up",
          source_tag: "Orion",
          origin: "orion",
          due_at: parsed.dueAt ?? null,
          opportunity_id: validOpportunityId,
          target_href:
            sanitizeInternalHref(parsed.targetHref) ??
            (validOpportunityId
              ? `/pipeline?card=${validOpportunityId}`
              : "/pipeline"),
        })
        .select("id")
        .single();

      if (insertErr || !created) {
        throw new Error(`Failed to create task: ${insertErr?.message ?? "unknown"}`);
      }

      return {
        undoSnapshot: {
          domain: "pipeline",
          actionType: "pipeline.create_task",
          taskId: created.id,
        },
        executionResult: {
          summary: `Created task "${parsed.title}".`,
          taskId: created.id,
        },
        deepLinkLabel: "Open Pipeline",
        deepLinkHref: validOpportunityId
          ? `/pipeline?card=${validOpportunityId}`
          : "/pipeline",
      };
    }

    throw new Error(`Unsupported pipeline action type: ${proposal.action_type}`);
  }

  // 2. INBOX DOMAIN (DRAFTS ONLY — NEVER AUTO-SEND EXTERNAL GMAIL!)
  if (proposal.kind === "inbox") {
    if (proposal.action_type === "inbox.set_reminder") {
      const parsed = inboxReminderPayloadSchema.parse(payload);
      const { data: thread, error: fetchErr } = await supabase
        .from("email_threads")
        .select("id, subject, follow_up_remind_at, snoozed_until")
        .eq("id", parsed.threadId)
        .eq("user_id", userId)
        .maybeSingle();

      if (fetchErr || !thread) {
        throw new Error("Email thread not found.");
      }

      const patch: Record<string, unknown> = {};
      if (parsed.remindAt !== undefined) patch.follow_up_remind_at = parsed.remindAt;
      if (parsed.snoozedUntil !== undefined) patch.snoozed_until = parsed.snoozedUntil;

      const { error: updateErr } = await supabase
        .from("email_threads")
        .update(patch)
        .eq("id", thread.id)
        .eq("user_id", userId);
      if (updateErr) {
        throw new Error(`Failed to update thread reminder: ${updateErr.message}`);
      }

      return {
        undoSnapshot: {
          domain: "inbox",
          actionType: "inbox.set_reminder",
          threadId: thread.id,
          prevRemindAt: thread.follow_up_remind_at,
          prevSnoozedUntil: thread.snoozed_until,
        },
        executionResult: {
          summary: `Updated reminder settings for "${thread.subject}".`,
          threadId: thread.id,
        },
        deepLinkLabel: "Open in Inbox",
        deepLinkHref: `/inbox?thread=${thread.id}`,
      };
    }

    // Default inbox action: save draft (never sends!)
    const parsed = inboxDraftPayloadSchema.parse(payload);
    let updatedThreadId: string | null = null;
    let createdThreadId: string | null = null;
    let prevThreadState: {
      draft_body: string | null;
      suggested_draft: string | null;
      is_draft: boolean;
    } | null = null;
    let resolvedContactId = parsed.contactId ?? null;
    let resolvedOpportunityId = parsed.opportunityId ?? null;
    let resolvedSubject = parsed.subject?.trim() || "Follow-up";

    if (parsed.threadId) {
      const { data: thread, error: fetchErr } = await supabase
        .from("email_threads")
        .select(
          "id, subject, contact_id, opportunity_id, draft_body, suggested_draft, is_draft"
        )
        .eq("id", parsed.threadId)
        .eq("user_id", userId)
        .maybeSingle();

      if (fetchErr || !thread) {
        throw new Error("Referenced email thread not found.");
      }

      prevThreadState = {
        draft_body: thread.draft_body,
        suggested_draft: thread.suggested_draft,
        is_draft: Boolean(thread.is_draft),
      };
      updatedThreadId = thread.id;
      resolvedContactId = resolvedContactId ?? thread.contact_id;
      resolvedOpportunityId = resolvedOpportunityId ?? thread.opportunity_id;
      if (!parsed.subject) {
        resolvedSubject = thread.subject.startsWith("Re:")
          ? thread.subject
          : `Re: ${thread.subject}`;
      }

      const { error: updateErr } = await supabase
        .from("email_threads")
        .update({
          draft_body: parsed.draftBody,
          suggested_draft: parsed.draftBody,
        })
        .eq("id", thread.id)
        .eq("user_id", userId);
      if (updateErr) {
        throw new Error(`Failed to save thread draft: ${updateErr.message}`);
      }
    }

    // Verify opportunity ownership before inserting outreach_messages or email_threads
    resolvedOpportunityId = await resolveOwnedOpportunityId(
      supabase,
      userId,
      resolvedOpportunityId
    );

    // Also persist to outreach_messages (status = 'draft_ready') if a contact is linked
    let createdOutreachMessageId: string | null = null;
    if (resolvedContactId) {
      const { data: contact } = await supabase
        .from("contacts")
        .select("id")
        .eq("id", resolvedContactId)
        .eq("user_id", userId)
        .maybeSingle();

      if (contact) {
        const { data: outreachRow, error: outreachErr } = await supabase
          .from("outreach_messages")
          .insert({
            user_id: userId,
            target_contact_id: contact.id,
            recipient_contact_id: contact.id,
            opportunity_id: resolvedOpportunityId,
            email_thread_id: updatedThreadId,
            mode: "follow-up",
            channel: "gmail",
            original_ai_subject: resolvedSubject,
            original_ai_body: parsed.draftBody,
            final_subject: resolvedSubject,
            final_body: parsed.draftBody,
            companion_linkedin_dm: parsed.companionLinkedinDm ?? null,
            status: "draft_ready",
          })
          .select("id")
          .single();

        if (!outreachErr && outreachRow) {
          createdOutreachMessageId = outreachRow.id;
        }
      }
    }

    // If neither thread nor contact was linked, save as a standalone draft thread
    if (!updatedThreadId && !createdOutreachMessageId) {
      const { data: draftThread, error: createErr } = await supabase
        .from("email_threads")
        .insert({
          user_id: userId,
          opportunity_id: resolvedOpportunityId,
          subject: resolvedSubject,
          snippet: parsed.draftBody.slice(0, 160),
          from_name: parsed.recipientName ?? "",
          from_email: parsed.recipientEmail ?? "",
          to_emails: parsed.recipientEmail ? [parsed.recipientEmail] : [],
          is_draft: true,
          draft_body: parsed.draftBody,
          suggested_draft: parsed.draftBody,
        })
        .select("id")
        .single();

      if (createErr || !draftThread) {
        throw new Error(`Failed to create draft thread: ${createErr?.message ?? "unknown"}`);
      }
      createdThreadId = draftThread.id;
    }

    const targetThreadId = updatedThreadId ?? createdThreadId;

    return {
      undoSnapshot: {
        domain: "inbox",
        actionType: "inbox.save_draft",
        updatedThreadId,
        prevThreadState,
        createdThreadId,
        createdOutreachMessageId,
      },
      executionResult: {
        summary:
          "Saved email draft for your review (not sent — external sends always require your explicit click).",
        threadId: targetThreadId,
        outreachMessageId: createdOutreachMessageId,
      },
      deepLinkLabel: targetThreadId ? "Review Draft in Inbox" : "Open Outbound Queue",
      deepLinkHref: targetThreadId
        ? `/inbox?thread=${targetThreadId}`
        : "/inbox?view=outbound-queue",
    };
  }

  // 3. RESUME DOMAIN
  if (proposal.kind === "resume") {
    const parsed = resumeTailoringPayloadSchema.parse(payload);

    // Resolve resume variant (owned)
    let variantId = parsed.variantId ?? null;
    let baseContentHash = "";
    if (variantId) {
      const { data: v } = await supabase
        .from("resume_variants")
        .select("id, content_hash")
        .eq("id", variantId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!v) throw new Error("Resume variant not found.");
      baseContentHash = v.content_hash ?? "";
    } else {
      const { data: defaultVariant } = await supabase
        .from("resume_variants")
        .select("id, content_hash")
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!defaultVariant) {
        throw new Error(
          "No resume variant exists yet. Upload or create a resume in /resumes first."
        );
      }
      variantId = defaultVariant.id;
      baseContentHash = defaultVariant.content_hash ?? "";
    }

    // Resolve opportunity or discovered job (table CHECK requires one to be non-null)
    let opportunityId = parsed.opportunityId ?? null;
    let discoveredJobId = parsed.discoveredJobId ?? null;

    if (opportunityId) {
      const { data: opp } = await supabase
        .from("opportunities")
        .select("id")
        .eq("id", opportunityId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!opp) opportunityId = null;
    }

    if (discoveredJobId) {
      const { data: job } = await supabase
        .from("discovered_jobs")
        .select("id")
        .eq("id", discoveredJobId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!job) discoveredJobId = null;
    }

    if (!opportunityId && !discoveredJobId) {
      const { data: latestOpp } = await supabase
        .from("opportunities")
        .select("id")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      opportunityId = latestOpp?.id ?? null;
    }

    if (!opportunityId && !discoveredJobId) {
      const { data: latestJob } = await supabase
        .from("discovered_jobs")
        .select("id")
        .eq("user_id", userId)
        .order("priority_score", { ascending: false })
        .limit(1)
        .maybeSingle();
      discoveredJobId = latestJob?.id ?? null;
    }

    if (!opportunityId && !discoveredJobId) {
      throw new Error(
        "Link an opportunity or discovered job before saving resume tailoring suggestions."
      );
    }

    const rowsToInsert = parsed.suggestions.map((s) => ({
      user_id: userId,
      base_variant_id: variantId!,
      base_content_hash: baseContentHash,
      opportunity_id: opportunityId,
      discovered_job_id: discoveredJobId,
      section_label: s.sectionLabel,
      title: s.title,
      rationale: s.rationale,
      grounded_in: s.groundedIn ?? "Orion grounding",
      score_lift: s.scoreLift ?? 2,
      before_text: s.beforeText ?? "",
      after_text: s.afterText,
      status: "pending",
    }));

    const { data: inserted, error: insertErr } = await supabase
      .from("resume_tailoring_suggestions")
      .insert(rowsToInsert)
      .select("id");

    if (insertErr || !inserted) {
      throw new Error(
        `Failed to save resume suggestions: ${insertErr?.message ?? "unknown"}`
      );
    }

    const suggestionIds = inserted.map((r) => r.id as string);
    return {
      undoSnapshot: {
        domain: "resume",
        actionType: "resume.save_tailoring_suggestions",
        suggestionIds,
      },
      executionResult: {
        summary: `Saved ${suggestionIds.length} grounded tailoring suggestion${suggestionIds.length === 1 ? "" : "s"} in Resumes.`,
        suggestionIds,
        variantId,
      },
      deepLinkLabel: "Review in Resumes",
      deepLinkHref: opportunityId
        ? `/resumes?tab=tailor&opportunity=${opportunityId}`
        : "/resumes?tab=tailor",
    };
  }

  // 4. MEMORY DOMAIN
  if (proposal.kind === "memory") {
    if (proposal.action_type === "memory.deactivate_rule") {
      const parsed = memoryDeactivateRulePayloadSchema.parse(payload);
      const { data: existing, error: fetchErr } = await supabase
        .from("agent_memory_rules")
        .select("id, summary, active")
        .eq("id", parsed.ruleId)
        .eq("user_id", userId)
        .maybeSingle();
      if (fetchErr || !existing) {
        throw new Error("Memory rule not found.");
      }

      const { error: updateErr } = await supabase
        .from("agent_memory_rules")
        .update({ active: false })
        .eq("id", existing.id)
        .eq("user_id", userId);
      if (updateErr) {
        throw new Error(`Failed to deactivate rule: ${updateErr.message}`);
      }

      return {
        undoSnapshot: {
          domain: "memory",
          actionType: "memory.deactivate_rule",
          ruleId: existing.id,
          prevActive: existing.active,
        },
        executionResult: {
          summary: `Deactivated memory rule: "${existing.summary}".`,
          ruleId: existing.id,
        },
        deepLinkLabel: "Open Memory in Config",
        deepLinkHref: "/config",
      };
    }

    const parsed = memoryAddRulePayloadSchema.parse(payload);
    const { data: created, error: insertErr } = await supabase
      .from("agent_memory_rules")
      .insert({
        user_id: userId,
        category: parsed.category,
        sentiment: parsed.sentiment,
        summary: parsed.summary,
        source_label: parsed.sourceLabel ?? "Orion",
        origin: "orion",
        structured_rule: parsed.structuredRule ?? null,
        evidence_count: 1,
        active: true,
      })
      .select("id")
      .single();

    if (insertErr || !created) {
      throw new Error(
        `Failed to save memory rule: ${insertErr?.message ?? "unknown"}`
      );
    }

    return {
      undoSnapshot: {
        domain: "memory",
        actionType: "memory.add_rule",
        ruleId: created.id,
      },
      executionResult: {
        summary: `Saved ${parsed.category === "outbound_voice" ? "outbound voice" : "job matching"} rule: "${parsed.summary}".`,
        ruleId: created.id,
      },
      deepLinkLabel: "View Rules in Config",
      deepLinkHref: "/config",
    };
  }

  // 5. NETWORK DOMAIN (DRAFTS ONLY — NEVER AUTO-SEND!)
  if (proposal.kind === "network") {
    const parsed = networkDraftPayloadSchema.parse(payload);

    // Verify opportunity ownership BEFORE inserting into contacts or outreach_messages
    const validOppId = await resolveOwnedOpportunityId(
      supabase,
      userId,
      parsed.opportunityId
    );

    let contactId = parsed.contactId ?? null;
    let prevOutreachStatus: string | null = null;
    let createdContactId: string | null = null;

    if (contactId) {
      const { data: existing } = await supabase
        .from("contacts")
        .select("id, outreach_status")
        .eq("id", contactId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!existing) {
        contactId = null;
      } else {
        prevOutreachStatus = existing.outreach_status;
      }
    }

    if (!contactId && parsed.contactEmail) {
      const { data: byEmail } = await supabase
        .from("contacts")
        .select("id, outreach_status")
        .eq("user_id", userId)
        .ilike("email", parsed.contactEmail)
        .limit(1)
        .maybeSingle();
      if (byEmail) {
        contactId = byEmail.id;
        prevOutreachStatus = byEmail.outreach_status;
      }
    }

    if (!contactId && parsed.contactName) {
      const { data: byName } = await supabase
        .from("contacts")
        .select("id, outreach_status")
        .eq("user_id", userId)
        .ilike("name", parsed.contactName)
        .limit(1)
        .maybeSingle();
      if (byName) {
        contactId = byName.id;
        prevOutreachStatus = byName.outreach_status;
      }
    }

    if (!contactId) {
      const name = parsed.contactName?.trim() || "Target Contact";
      const initials = name
        .split(/\s+/)
        .map((w) => w[0] ?? "")
        .join("")
        .toUpperCase()
        .slice(0, 2);

      const { data: newContact, error: createContactErr } = await supabase
        .from("contacts")
        .insert({
          user_id: userId,
          name,
          initials,
          company: parsed.company ?? "",
          email: parsed.contactEmail ?? null,
          opportunity_id: validOppId,
          outreach_status: "Draft Ready",
          source: "manual",
        })
        .select("id")
        .single();

      if (createContactErr || !newContact) {
        throw new Error(
          `Failed to create contact for draft: ${createContactErr?.message ?? "unknown"}`
        );
      }
      contactId = newContact.id;
      createdContactId = newContact.id;
    }

    const { data: outreachMsg, error: msgErr } = await supabase
      .from("outreach_messages")
      .insert({
        user_id: userId,
        target_contact_id: contactId,
        recipient_contact_id: contactId,
        opportunity_id: validOppId,
        mode: parsed.mode,
        channel: parsed.channel,
        original_ai_subject: parsed.subject,
        original_ai_body: parsed.body,
        final_subject: parsed.subject,
        final_body: parsed.body,
        companion_linkedin_dm:
          parsed.companionLinkedinDm ??
          (parsed.channel === "linkedin_dm" ? parsed.body : null),
        status: "draft_ready",
      })
      .select("id")
      .single();

    if (msgErr || !outreachMsg) {
      if (createdContactId) {
        await supabase
          .from("contacts")
          .delete()
          .eq("id", createdContactId)
          .eq("user_id", userId);
      }
      throw new Error(
        `Failed to create outbound draft: ${msgErr?.message ?? "unknown"}`
      );
    }

    if (!createdContactId && prevOutreachStatus === "Not Contacted") {
      await supabase
        .from("contacts")
        .update({ outreach_status: "Draft Ready" })
        .eq("id", contactId)
        .eq("user_id", userId);
    }

    return {
      undoSnapshot: {
        domain: "network",
        actionType: "network.queue_outbound_draft",
        outreachMessageId: outreachMsg.id,
        contactId,
        prevOutreachStatus,
        createdContactId,
      },
      executionResult: {
        summary:
          "Queued outbound draft in Split-Pane Outbound Queue (draft_ready — not sent).",
        outreachMessageId: outreachMsg.id,
        contactId,
      },
      deepLinkLabel: "Review in Outbound Queue",
      deepLinkHref: "/inbox?view=outbound-queue",
    };
  }

  throw new Error(`Unsupported proposal domain: ${proposal.kind}`);
}

// -----------------------------------------------------------------------------
// 5-Domain Undo Rollback Handler
// -----------------------------------------------------------------------------

export async function undoProposalAction(
  supabase: SupabaseClient,
  userId: string,
  proposal: Pick<ProposalDbRow, "kind" | "action_type" | "undo_snapshot">
): Promise<{ summary: string }> {
  const snap = proposal.undo_snapshot;
  if (!snap || typeof snap !== "object") {
    return { summary: "Reverted proposal state." };
  }

  const actionType = String(snap.actionType ?? proposal.action_type);

  // 1. PIPELINE UNDO
  if (proposal.kind === "pipeline") {
    if (actionType === "pipeline.move_stage" && isUuid(snap.opportunityId)) {
      await supabase
        .from("opportunities")
        .update({
          stage: snap.prevStage,
          stage_changed_at: snap.prevStageChangedAt,
          follow_up_due_at: snap.prevFollowUpDueAt ?? null,
          follow_up_label: snap.prevFollowUpLabel ?? null,
          follow_up_state: snap.prevFollowUpState ?? null,
        })
        .eq("id", snap.opportunityId)
        .eq("user_id", userId);

      if (isUuid(snap.transitionId)) {
        await supabase
          .from("stage_transitions")
          .delete()
          .eq("id", snap.transitionId)
          .eq("user_id", userId);
      }
      if (isUuid(snap.activityId)) {
        await supabase
          .from("opportunity_activities")
          .delete()
          .eq("id", snap.activityId)
          .eq("user_id", userId);
      }
      return { summary: `Restored opportunity back to ${String(snap.prevStage)}.` };
    }

    if (actionType === "pipeline.set_followup" && isUuid(snap.opportunityId)) {
      await supabase
        .from("opportunities")
        .update({
          follow_up_due_at: snap.prevFollowUpDueAt ?? null,
          follow_up_label: snap.prevFollowUpLabel ?? null,
          follow_up_state: snap.prevFollowUpState ?? null,
        })
        .eq("id", snap.opportunityId)
        .eq("user_id", userId);

      if (isUuid(snap.activityId)) {
        await supabase
          .from("opportunity_activities")
          .delete()
          .eq("id", snap.activityId)
          .eq("user_id", userId);
      }
      return { summary: "Restored previous follow-up schedule." };
    }

    if (actionType === "pipeline.create_task" && isUuid(snap.taskId)) {
      await supabase
        .from("tasks")
        .delete()
        .eq("id", snap.taskId)
        .eq("user_id", userId);
      return { summary: "Removed created task." };
    }
  }

  // 2. INBOX UNDO
  if (proposal.kind === "inbox") {
    if (actionType === "inbox.set_reminder" && isUuid(snap.threadId)) {
      await supabase
        .from("email_threads")
        .update({
          follow_up_remind_at: snap.prevRemindAt ?? null,
          snoozed_until: snap.prevSnoozedUntil ?? null,
        })
        .eq("id", snap.threadId)
        .eq("user_id", userId);
      return { summary: "Restored prior thread reminder & snooze settings." };
    }

    if (isUuid(snap.updatedThreadId) && snap.prevThreadState) {
      const prev = snap.prevThreadState as Record<string, unknown>;
      await supabase
        .from("email_threads")
        .update({
          draft_body: prev.draft_body ?? null,
          suggested_draft: prev.suggested_draft ?? null,
          is_draft: Boolean(prev.is_draft),
        })
        .eq("id", snap.updatedThreadId)
        .eq("user_id", userId);
    }

    if (isUuid(snap.createdThreadId)) {
      await supabase
        .from("email_threads")
        .delete()
        .eq("id", snap.createdThreadId)
        .eq("user_id", userId);
    }

    if (isUuid(snap.createdOutreachMessageId)) {
      await supabase
        .from("outreach_messages")
        .delete()
        .eq("id", snap.createdOutreachMessageId)
        .eq("user_id", userId);
    }

    return { summary: "Cleared saved email draft." };
  }

  // 3. RESUME UNDO
  if (proposal.kind === "resume") {
    const ids = Array.isArray(snap.suggestionIds)
      ? snap.suggestionIds.filter((id): id is string => isUuid(id))
      : [];
    if (ids.length > 0) {
      await supabase
        .from("resume_tailoring_suggestions")
        .delete()
        .in("id", ids)
        .eq("user_id", userId);
    }
    return { summary: "Removed saved resume tailoring suggestions." };
  }

  // 4. MEMORY UNDO
  if (proposal.kind === "memory") {
    if (actionType === "memory.deactivate_rule" && isUuid(snap.ruleId)) {
      await supabase
        .from("agent_memory_rules")
        .update({ active: snap.prevActive !== false })
        .eq("id", snap.ruleId)
        .eq("user_id", userId);
      return { summary: "Re-activated memory rule." };
    }

    if (isUuid(snap.ruleId)) {
      await supabase
        .from("agent_memory_rules")
        .delete()
        .eq("id", snap.ruleId)
        .eq("user_id", userId);
      return { summary: "Removed saved memory rule." };
    }
  }

  // 5. NETWORK UNDO
  if (proposal.kind === "network") {
    if (isUuid(snap.outreachMessageId)) {
      await supabase
        .from("outreach_messages")
        .delete()
        .eq("id", snap.outreachMessageId)
        .eq("user_id", userId);
    }
    if (isUuid(snap.createdContactId)) {
      await supabase
        .from("contacts")
        .delete()
        .eq("id", snap.createdContactId)
        .eq("user_id", userId);
    } else if (isUuid(snap.contactId) && typeof snap.prevOutreachStatus === "string") {
      await supabase
        .from("contacts")
        .update({ outreach_status: snap.prevOutreachStatus })
        .eq("id", snap.contactId)
        .eq("user_id", userId);
    }
    return { summary: "Removed queued outbound draft." };
  }

  return { summary: "Reverted proposal." };
}

// -----------------------------------------------------------------------------
// Company Domain Normalization & SSRF-Safe Exa Research Helper
// -----------------------------------------------------------------------------

function normalizeSafeDomain(
  companyName: string,
  companyDomain?: string
): { domain: string; safeUrl?: string } {
  if (companyDomain && companyDomain.trim()) {
    const raw = companyDomain.trim();
    const candidateUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = assertSafeExternalUrl(candidateUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    return { domain: host, safeUrl: parsed.toString() };
  }

  const slug = companyName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 48);
  return { domain: slug ? `${slug}.com` : "unknown-company.invalid" };
}

// -----------------------------------------------------------------------------
// Read-Only Inline Tools + `propose_action` + `suggest_deep_link`
// -----------------------------------------------------------------------------

export interface CreateOrionToolsOptions {
  supabase: SupabaseClient;
  userId: string;
  conversationId: string;
  messageId: string;
  autonomySettings: AutonomySettings | null;
  onProposalCreated?: (proposal: OrionActionProposal) => void;
  onDeepLink?: (link: OrionDeepLink) => void;
}

export function createOrionTools(opts: CreateOrionToolsOptions) {
  const {
    supabase,
    userId,
    conversationId,
    messageId,
    autonomySettings,
    onProposalCreated,
    onDeepLink,
  } = opts;

  return {
    get_pipeline_opportunities: tool({
      description:
        "List the user's active pipeline opportunities (optionally filtered by stage or search query) with Fit, Conversion, Priority scores, connection tier, compensation, EA flags, and follow-up state.",
      inputSchema: z.object({
        stage: z.enum(VALID_STAGES).optional(),
        search: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(30).default(15),
      }),
      execute: async ({ stage, search, limit }) => {
        let query = supabase
          .from("opportunities")
          .select(
            "id, code, company, company_domain, role, stage, location, remote_status, remote_verification, employment_type, healthcare_status, employer_kind, salary_min_usd, salary_max_usd, target_comp_usd, fit_score, conversion_score, priority_score, best_connection_tier, connection_summary, strengths, gaps, responded, follow_up_label, follow_up_due_at, follow_up_state, last_activity_at"
          )
          .eq("user_id", userId)
          .order("priority_score", { ascending: false })
          .order("updated_at", { ascending: false })
          .limit(limit);

        if (stage) query = query.eq("stage", stage);
        if (search?.trim()) {
          const clean = sanitizePostgrestSearchTerm(search);
          if (clean) {
            const term = `%${clean}%`;
            query = query.or(`company.ilike.${term},role.ilike.${term}`);
          }
        }

        const { data, error } = await query;
        if (error) return { error: error.message, opportunities: [] };
        return {
          count: data?.length ?? 0,
          opportunities: data ?? [],
        };
      },
    }),

    get_inbox_threads: tool({
      description:
        "Inspect the user's synced Gmail inbox threads (filterable by needsReply or search query) to check recruiter/executive replies, snoozed threads, or existing drafts.",
      inputSchema: z.object({
        needsReply: z.boolean().optional(),
        search: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(20).default(10),
      }),
      execute: async ({ needsReply, search, limit }) => {
        let query = supabase
          .from("email_threads")
          .select(
            "id, subject, snippet, from_name, from_email, unread, needs_reply, snoozed_until, follow_up_remind_at, is_draft, draft_body, ai_category, opportunity_id, contact_id, last_message_at"
          )
          .eq("user_id", userId)
          .eq("trashed", false)
          .order("last_message_at", { ascending: false })
          .limit(limit);

        if (needsReply !== undefined) query = query.eq("needs_reply", needsReply);
        if (search?.trim()) {
          const clean = sanitizePostgrestSearchTerm(search);
          if (clean) {
            const term = `%${clean}%`;
            query = query.or(
              `subject.ilike.${term},from_name.ilike.${term},from_email.ilike.${term},snippet.ilike.${term}`
            );
          }
        }

        const { data, error } = await query;
        if (error) return { error: error.message, threads: [] };
        return {
          count: data?.length ?? 0,
          threads: data ?? [],
        };
      },
    }),

    get_outbound_queue: tool({
      description:
        "Read the user's Split-Pane Outbound Queue (`outreach_messages`) including draft_ready emails, companion LinkedIn DMs, and linked target contacts & opportunities.",
      inputSchema: z.object({
        status: z
          .enum(["draft_ready", "queued", "sent", "replied", "bounced", "skipped"])
          .default("draft_ready"),
        limit: z.number().int().min(1).max(20).default(10),
      }),
      execute: async ({ status, limit }) => {
        const { data: messages, error } = await supabase
          .from("outreach_messages")
          .select(
            "id, target_contact_id, opportunity_id, mode, channel, original_ai_subject, final_subject, final_body, original_ai_body, companion_linkedin_dm, status, created_at, sent_at"
          )
          .eq("user_id", userId)
          .eq("status", status)
          .order("created_at", { ascending: false })
          .limit(limit);

        if (error) return { error: error.message, items: [] };
        const rows = messages ?? [];
        const contactIds = [
          ...new Set(rows.map((r) => r.target_contact_id).filter(Boolean)),
        ];
        const oppIds = [
          ...new Set(rows.map((r) => r.opportunity_id).filter(Boolean)),
        ];

        const [contactsRes, oppsRes] = await Promise.all([
          contactIds.length > 0
            ? supabase
                .from("contacts")
                .select(
                  "id, name, title, company, email, email_verification_status, connection_tier, affinity_reasons"
                )
                .eq("user_id", userId)
                .in("id", contactIds)
            : Promise.resolve({ data: [] }),
          oppIds.length > 0
            ? supabase
                .from("opportunities")
                .select("id, company, role, fit_score, conversion_score, priority_score")
                .eq("user_id", userId)
                .in("id", oppIds)
            : Promise.resolve({ data: [] }),
        ]);

        const contactMap = new Map(
          (contactsRes.data ?? []).map((c) => [c.id as string, c])
        );
        const oppMap = new Map(
          (oppsRes.data ?? []).map((o) => [o.id as string, o])
        );

        return {
          count: rows.length,
          items: rows.map((r) => ({
            id: r.id,
            status: r.status,
            mode: r.mode,
            channel: r.channel,
            subject: r.final_subject || r.original_ai_subject,
            bodyPreview: (r.final_body || r.original_ai_body || "").slice(0, 400),
            hasCompanionLinkedinDm: Boolean(r.companion_linkedin_dm),
            contact: contactMap.get(r.target_contact_id as string) ?? null,
            opportunity: r.opportunity_id
              ? (oppMap.get(r.opportunity_id as string) ?? null)
              : null,
          })),
        };
      },
    }),

    get_resume_variant: tool({
      description:
        "Load a specific resume variant (or the user's default resume variant and list of variants) with structured summary, skills, highlights, experience, and education.",
      inputSchema: z.object({
        variantId: z.string().uuid().optional(),
      }),
      execute: async ({ variantId }) => {
        if (variantId) {
          const { data, error } = await supabase
            .from("resume_variants")
            .select(
              "id, name, short_name, version, archetype, candidate_name, headline, summary, skills, highlights, experience, education, is_default, updated_at"
            )
            .eq("user_id", userId)
            .eq("id", variantId)
            .maybeSingle();
          if (error) return { error: error.message };
          return { variant: data };
        }

        const { data, error } = await supabase
          .from("resume_variants")
          .select(
            "id, name, short_name, version, archetype, headline, summary, skills, highlights, experience, is_default, updated_at"
          )
          .eq("user_id", userId)
          .order("is_default", { ascending: false })
          .order("updated_at", { ascending: false })
          .limit(5);

        if (error) return { error: error.message, variants: [] };
        return {
          count: data?.length ?? 0,
          variants: data ?? [],
        };
      },
    }),

    get_candidate_context: tool({
      description:
        "Load the candidate's profile, background affiliations (schools, past employers, cities), Dream Job prompt & rubric, active context notes, and learned agent memory rules.",
      inputSchema: z.object({
        includeInactiveRules: z.boolean().default(false),
      }),
      execute: async ({ includeInactiveRules }) => {
        const [profileRes, configRes, notesRes, rulesRes] = await Promise.all([
          supabase
            .from("profiles")
            .select(
              "full_name, headline, location, timezone, affiliations, application_profile"
            )
            .eq("id", userId)
            .maybeSingle(),
          supabase
            .from("search_configs")
            .select(
              "dream_job_prompt, dream_job_rubric, target_titles, work_modes, preferred_locations, requires_healthcare, employment_types, exclude_agencies, comp_floor_usd, comp_target_usd, prose_tone, avoid_phrases, elevator_pitch, autonomy_settings"
            )
            .eq("user_id", userId)
            .maybeSingle(),
          supabase
            .from("candidate_context_notes")
            .select("id, category, title, detail, tags, impact_weight, severity")
            .eq("user_id", userId)
            .eq("active", true)
            .order("impact_weight", { ascending: false })
            .limit(25),
          (() => {
            let q = supabase
              .from("agent_memory_rules")
              .select(
                "id, category, sentiment, summary, source_label, origin, evidence_count, active"
              )
              .eq("user_id", userId)
              .order("evidence_count", { ascending: false })
              .limit(30);
            if (!includeInactiveRules) q = q.eq("active", true);
            return q;
          })(),
        ]);

        return {
          profile: profileRes.data ?? null,
          searchConfig: configRes.data ?? null,
          contextNotes: notesRes.data ?? [],
          memoryRules: rulesRes.data ?? [],
        };
      },
    }),

    get_goals_progress: tool({
      description:
        "Retrieve the user's active weekly and monthly search goals, period metrics, open tasks, and recent activity rollups.",
      inputSchema: z.object({
        cadence: z.enum(["weekly", "monthly", "all"]).default("all"),
      }),
      execute: async ({ cadence }) => {
        let goalsQuery = supabase
          .from("goals")
          .select(
            "id, cadence, label, metric_key, tracking_mode, target_value, manual_actual, unit"
          )
          .eq("user_id", userId)
          .eq("active", true)
          .order("sort_order", { ascending: true });

        if (cadence !== "all") {
          goalsQuery = goalsQuery.eq("cadence", cadence);
        }

        const now = new Date();
        const weekStart = new Date(now);
        const day = weekStart.getUTCDay();
        const diffToMonday = day === 0 ? 6 : day - 1;
        weekStart.setUTCDate(weekStart.getUTCDate() - diffToMonday);
        weekStart.setUTCHours(0, 0, 0, 0);

        const [goalsRes, metricsRes, tasksRes, discoveredRes] = await Promise.all([
          goalsQuery,
          supabase.rpc("get_goal_period_metrics", {
            p_user_id: userId,
            p_start: weekStart.toISOString(),
            p_end: now.toISOString(),
          }),
          supabase
            .from("tasks")
            .select("id, title, company, category, due_at, target_href")
            .eq("user_id", userId)
            .is("completed_at", null)
            .order("due_at", { ascending: true, nullsFirst: false })
            .limit(10),
          supabase
            .from("discovered_jobs")
            .select("id, title, company, fit_score, conversion_score, priority_score, best_connection_tier, remote_verification, healthcare_status")
            .eq("user_id", userId)
            .eq("status", "inbox")
            .eq("is_expired", false)
            .order("priority_score", { ascending: false })
            .limit(8),
        ]);

        return {
          goals: goalsRes.data ?? [],
          weeklyPeriodMetrics: metricsRes.error ? null : metricsRes.data,
          openTasks: tasksRes.data ?? [],
          topInboxJobs: discoveredRes.data ?? [],
        };
      },
    }),

    search_company_web: tool({
      description:
        "Research a target company's recent news, executive team, funding/growth signals, and outreach hooks using Exa with a 7-day `company_profiles` cache.",
      inputSchema: z.object({
        companyName: z.string().min(1).max(160),
        companyDomain: z.string().max(200).optional(),
        focusQuery: z.string().max(240).optional(),
        fresh: z.boolean().default(false),
      }),
      execute: async ({ companyName, companyDomain, focusQuery, fresh }) => {
        let domain: string;
        try {
          domain = normalizeSafeDomain(companyName, companyDomain).domain;
        } catch (err) {
          return {
            error:
              err instanceof Error
                ? err.message
                : "Blocked unsafe domain or URL.",
          };
        }

        // 1. Check 7-day company_profiles cache
        if (!fresh) {
          const sevenDaysAgoIso = new Date(
            Date.now() - 7 * 24 * 60 * 60 * 1000
          ).toISOString();

          const { data: cached } = await supabase
            .from("company_profiles")
            .select(
              "company_domain, company_name, company_stage, summary, recent_signals, outreach_hooks, refreshed_at"
            )
            .eq("company_domain", domain)
            .gte("refreshed_at", sevenDaysAgoIso)
            .maybeSingle();

          if (cached) {
            return {
              source: "cache",
              companyDomain: cached.company_domain,
              companyName: cached.company_name,
              companyStage: cached.company_stage,
              summary: cached.summary,
              recentSignals: cached.recent_signals,
              outreachHooks: cached.outreach_hooks,
              refreshedAt: cached.refreshed_at,
            };
          }
        }

        // 2. Live Exa research
        if (!isExaConfigured()) {
          return {
            source: "unconfigured",
            companyName,
            companyDomain: domain,
            note: "Exa web research is not configured yet (EXA_API_KEY is missing). Answer using workspace CRM data only.",
          };
        }

        const apiKey = getEnv().exaApiKey;
        if (!apiKey) {
          return {
            source: "unconfigured",
            companyName,
            companyDomain: domain,
            note: "EXA_API_KEY is missing.",
          };
        }

        try {
          const exa = new Exa(apiKey);
          const query = focusQuery?.trim()
            ? `${companyName} ${focusQuery.trim()}`
            : `${companyName} executive leadership CEO Chief of Staff recent funding news`;

          const searchRes = await exa.searchAndContents(query, {
            numResults: 5,
            text: { maxCharacters: 1200 },
          });

          void recordExternalApiUsage({
            userId,
            provider: "exa",
            endpoint: "orion.search_company_web",
            requestUnits: 1,
            estimatedCostUsd: 0.005,
            metadata: { companyName, domain },
          });

          const safeResults = (searchRes.results ?? [])
            .filter((r) => {
              try {
                assertSafeExternalUrl(r.url);
                return true;
              } catch {
                return false;
              }
            })
            .map((r) => ({
              title: r.title ?? companyName,
              url: r.url,
              publishedDate: r.publishedDate ?? null,
              excerpt: (r.text ?? "").slice(0, 600),
            }));

          const recentSignals = safeResults.slice(0, 4).map((r) => ({
            title: r.title,
            url: r.url,
            date: r.publishedDate,
          }));
          const outreachHooks = safeResults
            .slice(0, 3)
            .map((r) => `${r.title}${r.publishedDate ? ` (${r.publishedDate.slice(0, 10)})` : ""}`);
          const summary =
            safeResults
              .map((r) => r.excerpt)
              .filter(Boolean)
              .join("\n\n")
              .slice(0, 1500) || `No public signals found for ${companyName}.`;

          // Persist to shared company_profiles cache via service_role when available
          const admin = tryCreateAdminSupabaseClient();
          if (admin && domain !== "unknown-company.invalid") {
            await admin.from("company_profiles").upsert(
              {
                company_domain: domain,
                company_name: companyName,
                summary,
                recent_signals: recentSignals,
                outreach_hooks: outreachHooks,
                exa_raw: { results: safeResults },
                refreshed_at: new Date().toISOString(),
              },
              { onConflict: "company_domain" }
            );
          }

          return {
            source: "exa",
            companyDomain: domain,
            companyName,
            summary,
            recentSignals,
            outreachHooks,
            citations: safeResults.map((r) => ({
              title: r.title,
              url: r.url,
              publishedDate: r.publishedDate,
            })),
          };
        } catch (err) {
          return {
            source: "error",
            companyName,
            companyDomain: domain,
            error:
              err instanceof Error
                ? `Exa search failed: ${err.message}`
                : "Exa search failed.",
          };
        }
      },
    }),

    propose_action: tool({
      description:
        "Propose a structured CRM mutation across one of the 5 domains (pipeline, inbox, resume, memory, network). Respects user autonomy_settings and always records an undo_snapshot. NEVER sends external Gmail emails — inbox and network actions only save/queue drafts for explicit user review.",
      inputSchema: z.object({
        kind: z.enum(["pipeline", "inbox", "resume", "memory", "network"]),
        actionType: z
          .string()
          .describe(
            "One of: pipeline.move_stage, pipeline.set_followup, pipeline.create_task, inbox.save_draft, inbox.set_reminder, resume.save_tailoring_suggestions, memory.add_rule, memory.deactivate_rule, network.queue_outbound_draft"
          ),
        label: z
          .string()
          .min(3)
          .max(160)
          .describe("Short action title shown on the proposal card"),
        detail: z
          .string()
          .min(3)
          .max(500)
          .describe("Clear 1-2 sentence explanation of what will change"),
        actionPayload: z
          .record(z.string(), z.unknown())
          .describe("Structured payload matching the chosen actionType"),
        deepLinkLabel: z.string().max(80).optional(),
        deepLinkHref: z.string().max(300).optional(),
      }),
      execute: async ({
        kind,
        actionType,
        label,
        detail,
        actionPayload,
        deepLinkLabel,
        deepLinkHref,
      }) => {
        const autonomyMode = resolveAutonomyMode(kind, autonomySettings);

        const safeHref = sanitizeInternalHref(deepLinkHref);
        const { data: inserted, error: insertErr } = await supabase
          .from("ai_action_proposals")
          .insert({
            user_id: userId,
            conversation_id: conversationId,
            message_id: messageId,
            kind,
            action_type: actionType,
            label,
            detail,
            action_payload: actionPayload,
            status: "pending",
            auto_executed: false,
            deep_link_label: deepLinkLabel ?? null,
            deep_link_href: safeHref,
          })
          .select("*")
          .single();

        if (insertErr || !inserted) {
          return {
            ok: false,
            error: insertErr?.message ?? "Failed to persist proposal.",
          };
        }

        let finalRow = inserted as ProposalDbRow;

        // If user's autonomy setting for this domain is "auto", execute immediately with undo_snapshot
        // Note: inbox & network executors NEVER send external emails; they only save drafts.
        if (autonomyMode === "auto") {
          try {
            const exec = await executeProposalAction(supabase, userId, finalRow);
            const { data: updated } = await supabase
              .from("ai_action_proposals")
              .update({
                status: "auto_applied",
                auto_executed: true,
                undo_snapshot: exec.undoSnapshot,
                execution_result: exec.executionResult,
                deep_link_label:
                  exec.deepLinkLabel ?? finalRow.deep_link_label ?? null,
                deep_link_href:
                  sanitizeInternalHref(exec.deepLinkHref) ??
                  finalRow.deep_link_href ??
                  null,
                resolved_at: new Date().toISOString(),
              })
              .eq("id", finalRow.id)
              .eq("user_id", userId)
              .select("*")
              .single();

            if (updated) {
              finalRow = updated as ProposalDbRow;
            }
          } catch (execErr) {
            // Fall back cleanly to pending so user can inspect or retry
            const errMsg =
              execErr instanceof Error ? execErr.message : "Auto-execution failed";
            const { data: fallbackRow } = await supabase
              .from("ai_action_proposals")
              .update({
                status: "pending",
                auto_executed: false,
                execution_result: { error: errMsg },
              })
              .eq("id", finalRow.id)
              .eq("user_id", userId)
              .select("*")
              .single();
            if (fallbackRow) finalRow = fallbackRow as ProposalDbRow;
          }
        }

        const dto = mapProposalRowToDto(finalRow);
        onProposalCreated?.(dto);

        return {
          ok: true,
          proposalId: dto.id,
          status: dto.status,
          autoExecuted: dto.autoExecuted,
          summary:
            dto.status === "auto_applied"
              ? dto.executionSummary ?? "Auto-applied (reversible via Undo)."
              : "Created pending proposal awaiting user approval.",
        };
      },
    }),

    suggest_deep_link: tool({
      description:
        "Attach a single clickable BagChase deep link button (e.g., '/pipeline?card=...', '/inbox?thread=...', '/jobs', '/resumes', '/config') to help the user jump straight to the relevant view.",
      inputSchema: z.object({
        label: z.string().min(2).max(80),
        href: z.string().min(1).max(300),
      }),
      execute: async ({ label, href }) => {
        const safeHref = sanitizeInternalHref(href);
        if (!safeHref) {
          return { ok: false, error: "Deep link must be a relative BagChase path." };
        }
        onDeepLink?.({ label, href: safeHref });
        return { ok: true, label, href: safeHref };
      },
    }),
  };
}
