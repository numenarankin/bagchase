"use client";

import { useCallback, useRef, useState } from "react";
import { OrionConversationList } from "@/components/ai/orion-conversation-list";
import {
  OrionChat,
  type OrionActionProposal,
  type OrionChatMessage,
  type OrionContextItem,
  type OrionConversation,
  type ProposalStatus,
} from "@/components/ai/orion-chat";
import {
  CANDIDATE_PROFILE,
  CANONICAL_OPPORTUNITIES,
  CANONICAL_RESUME_VARIANTS,
  bagchaseHref,
  type CanonicalOpportunityRef,
} from "@/lib/bagchase/canonical";

const NEW_CHAT_TITLE = "New chat";
const DEFAULT_FIRST_NAME = CANDIDATE_PROFILE.name.split(" ")[0];

function deriveTitle(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return NEW_CHAT_TITLE;
  return trimmed.length > 56 ? `${trimmed.slice(0, 56)}…` : trimmed;
}

function makeDraft(id: string, now = 0): OrionConversation {
  return {
    id,
    title: NEW_CHAT_TITLE,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

function findOpportunity(company: string): CanonicalOpportunityRef | undefined {
  return CANONICAL_OPPORTUNITIES.find(
    (o) => o.company.toLowerCase() === company.toLowerCase()
  );
}

function buildOrionReply(
  text: string,
  contextItems: OrionContextItem[],
  nextId: (prefix: string) => string
): { text: string; proposal?: OrionActionProposal } {
  const q = text.toLowerCase();

  const attachedOpp = contextItems
    .filter((c) => c.kind === "opportunity")
    .map((c) => CANONICAL_OPPORTUNITIES.find((o) => o.id === c.id))
    .find((o): o is CanonicalOpportunityRef => Boolean(o));

  const attachedResume = contextItems
    .filter((c) => c.kind === "resume")
    .map((c) => CANONICAL_RESUME_VARIANTS.find((v) => v.id === c.id))
    .find((v) => Boolean(v));

  const stripe = findOpportunity("Stripe");
  const anthropic = findOpportunity("Anthropic");
  const ramp = findOpportunity("Ramp");
  const cursor = findOpportunity("Cursor");

  const contextPrefix =
    contextItems.length > 0
      ? `Using attached context (${contextItems.map((c) => c.shortLabel).join(", ")}):\n\n`
      : "";

  // 1. Triage overnight high-match jobs
  if (
    q.includes("triage") ||
    q.includes("overnight") ||
    q.includes("high-match") ||
    q.includes("memory rule")
  ) {
    const topMatches = [...CANONICAL_OPPORTUNITIES]
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 5);
    return {
      text:
        contextPrefix +
        [
          `Scored overnight roles against your $${Math.round(CANDIDATE_PROFILE.compFloor / 1000)}k floor (${CANDIDATE_PROFILE.preferredWorkMode}):`,
          ...topMatches.map(
            (o) =>
              `• ${o.company} (${o.code}) — ${o.role} · ${o.matchScore}% match · ${o.compRange} · ${o.stage}`
          ),
          "",
          "All 5 clear your comp floor. Cursor and Vercel are highest-leverage Outreach targets to promote next.",
        ].join("\n"),
      proposal: {
        id: nextId("prop"),
        kind: "memory",
        label: "Add memory rule: Prioritize Remote/Hybrid ≥ $220k",
        detail:
          "Auto-rank roles ≥ $220k with Remote/Hybrid flexibility at the top of nightly triage and deprioritize on-site-only listings.",
        status: "pending",
        deepLinkLabel: "Open in Jobs",
        deepLinkHref: bagchaseHref.jobs(),
      },
    };
  }

  // 2. Stripe offer negotiation / reply
  if (
    q.includes("stripe") ||
    q.includes("negotiation") ||
    q.includes("offer") ||
    attachedOpp?.id === "opp-stripe"
  ) {
    return {
      text:
        contextPrefix +
        [
          `Stripe (${stripe?.code}) — ${stripe?.role} · Offer (${stripe?.compRange})`,
          `Recruiter: ${stripe?.primaryContact} (${stripe?.primaryEmail})`,
          "",
          "Draft negotiation reply:",
          `"Hi Lauren — thank you again for the offer and the conversations with the Billing UI team. I'm wrapping one final Staff loop on Friday and would love until Tuesday to share a decision. Given the Staff scope and competing ranges, I'd be ready to sign at $270k base with standard Staff equity."`,
        ].join("\n"),
      proposal: {
        id: nextId("prop"),
        kind: "inbox",
        label: "Queue reply draft to Lauren Cho (Stripe)",
        detail:
          "Save negotiation reply to thread thr-stripe requesting a Tuesday decision window and $270k base anchor.",
        status: "pending",
        deepLinkLabel: "Open in Inbox",
        deepLinkHref: bagchaseHref.inbox({
          thread: stripe?.threadId,
          opportunity: stripe?.id,
        }),
      },
    };
  }

  // 3. Anthropic final loop prep / resume tailoring
  if (
    q.includes("anthropic") ||
    q.includes("final loop") ||
    q.includes("prep") ||
    q.includes("tailor") ||
    attachedOpp?.id === "opp-anthropic"
  ) {
    const resumeName =
      attachedResume?.name ?? CANDIDATE_PROFILE.defaultResumeVariant;
    return {
      text:
        contextPrefix +
        [
          `Anthropic (${anthropic?.code}) — ${anthropic?.role} · ${anthropic?.compRange} (${anthropic?.matchScore}% match)`,
          `Coordinator: ${anthropic?.primaryContact} (${anthropic?.primaryEmail})`,
          "",
          "Friday final loop prep plan:",
          "1. Product systems architecture — walk through streaming state consistency, optimistic UI recovery, and latency budgets.",
          "2. Agent UX critique — bring concrete examples of human-in-the-loop approval flows and eval instrumentation.",
          `3. Resume alignment — tighten 3 bullets in ${resumeName} so Anthropic's product-systems signals sit above the fold.`,
        ].join("\n"),
      proposal: {
        id: nextId("prop"),
        kind: "resume",
        label: "Save 3 tailored tweaks for Anthropic",
        detail:
          "Apply 3 bullet refinements (streaming UX latency, eval harnesses, multi-agent state) to role-anthropic-product.",
        status: "pending",
        deepLinkLabel: "Open in Resumes",
        deepLinkHref: bagchaseHref.resumes({
          tab: "tailor",
          role: anthropic?.resumeRoleId,
        }),
      },
    };
  }

  // 4. Cursor warm LinkedIn intros
  if (
    q.includes("cursor") ||
    q.includes("warm") ||
    q.includes("linkedin") ||
    q.includes("intro") ||
    attachedOpp?.id === "opp-cursor"
  ) {
    return {
      text:
        contextPrefix +
        [
          `Cursor (${cursor?.code}) — ${cursor?.role} · ${cursor?.compRange} (${cursor?.matchScore}% match)`,
          `Primary contact: ${cursor?.primaryContact} (${cursor?.primaryEmail})`,
          "",
          "Warm path strategy:",
          "• Lead with your Agent UX + low-latency editor architecture work.",
          "• Attach AI Product Engineer (v2.4) instead of the general Systems variant.",
          "• Keep the intro ask to 3 sentences so your bridge can forward it verbatim.",
        ].join("\n"),
      proposal: {
        id: nextId("prop"),
        kind: "network",
        label: "Queue warm intro draft for Samir Patel (Cursor)",
        detail:
          "Prepare a forwardable 3-sentence intro note referencing Agent UX scope with AI Product Engineer v2.4 attached.",
        status: "pending",
        deepLinkLabel: "Open in Network",
        deepLinkHref: bagchaseHref.network({ company: "Cursor" }),
      },
    };
  }

  // 5. Ramp / pipeline stage sync / stalled cards
  if (
    q.includes("ramp") ||
    q.includes("pipeline") ||
    q.includes("stalled") ||
    q.includes("move") ||
    attachedOpp?.id === "opp-ramp"
  ) {
    return {
      text:
        contextPrefix +
        [
          `Pipeline audit for ${CANDIDATE_PROFILE.name}:`,
          `• ${ramp?.company} (${ramp?.code}) — ${ramp?.role} · ${ramp?.compRange} · ${ramp?.matchScore}% match. Snoozed thread with ${ramp?.primaryContact} is ready for follow-up.`,
          `• Stripe (${stripe?.code}) remains your active Offer anchor (${stripe?.compRange}).`,
          `• Anthropic (${anthropic?.code}) and Linear (BC-103) are your highest-fit active loops.`,
        ].join("\n"),
      proposal: {
        id: nextId("prop"),
        kind: "pipeline",
        label: "Move Ramp → Interviewing",
        detail:
          "Sync BC-105 with Claire Bennett's latest thread, clear the snooze flag, and set a 2-day follow-up reminder.",
        status: "pending",
        deepLinkLabel: "Open in Pipeline",
        deepLinkHref: bagchaseHref.pipeline("opp-ramp"),
      },
    };
  }

  // 6. Any other attached or mentioned canonical opportunity
  const mentionedOpp =
    attachedOpp ??
    CANONICAL_OPPORTUNITIES.find((o) =>
      q.includes(o.company.toLowerCase())
    );

  if (mentionedOpp) {
    const deepLinkHref = mentionedOpp.threadId
      ? bagchaseHref.inbox({
          thread: mentionedOpp.threadId,
          opportunity: mentionedOpp.id,
        })
      : bagchaseHref.pipeline(mentionedOpp.id);
    const deepLinkLabel = mentionedOpp.threadId
      ? "Open in Inbox"
      : "Open in Pipeline";

    return {
      text:
        contextPrefix +
        [
          `${mentionedOpp.company} (${mentionedOpp.code}) · ${mentionedOpp.stage}`,
          `${mentionedOpp.role} · ${mentionedOpp.compRange} · ${mentionedOpp.matchScore}% match`,
          `Primary contact: ${mentionedOpp.primaryContact} (${mentionedOpp.primaryEmail}).`,
          "",
          attachedResume
            ? `Recommended angle: pair ${attachedResume.name} (${attachedResume.version}) with a concise follow-up referencing your systems & product track record.`
            : `Recommended next step: send a brief status check-in to ${mentionedOpp.primaryContact} and keep your pipeline card up to date.`,
        ].join("\n"),
      proposal: {
        id: nextId("prop"),
        kind: mentionedOpp.threadId ? "inbox" : "pipeline",
        label: mentionedOpp.threadId
          ? `Queue follow-up draft to ${mentionedOpp.primaryContact} (${mentionedOpp.company})`
          : `Update ${mentionedOpp.company} stage & set 2-day reminder`,
        detail: `Ground action in ${mentionedOpp.code} (${mentionedOpp.role} · ${mentionedOpp.compRange}) before executing.`,
        status: "pending",
        deepLinkLabel,
        deepLinkHref,
      },
    };
  }

  // 7. General BagChase-aware fallback with actionable proposal
  return {
    text:
      contextPrefix +
      [
        `Active BagChase summary for ${CANDIDATE_PROFILE.name}:`,
        `• Offer (1): Stripe — ${stripe?.role} (${stripe?.compRange})`,
        "• Interviewing (4): Anthropic (96%), Linear (95%), Modal (93%), Ramp (90%)",
        "• Outreach / Applied (3): Cursor (92%), Vercel (91%), Figma (87%)",
        "",
        "Ramp's thread with Claire Bennett is the closest card to stalling. Want me to sync its stage and queue a follow-up?",
      ].join("\n"),
    proposal: {
      id: nextId("prop"),
      kind: "pipeline",
      label: "Move Ramp → Interviewing",
      detail:
        "Confirm BC-105 in Interviewing, clear Claire Bennett's snoozed thread, and log a 2-day follow-up reminder.",
      status: "pending",
      deepLinkLabel: "Open in Pipeline",
      deepLinkHref: bagchaseHref.pipeline("opp-ramp"),
    },
  };
}

export function OrionWorkspace({
  firstName = DEFAULT_FIRST_NAME,
}: {
  firstName?: string;
}) {
  const seqRef = useRef(1);
  const nextId = useCallback(
    (prefix: string) => `${prefix}-${seqRef.current++}`,
    []
  );

  const [conversations, setConversations] = useState<OrionConversation[]>(() => [
    makeDraft("draft-0", 0),
  ]);
  const [activeId, setActiveId] = useState<string>("draft-0");

  const active = conversations.find((c) => c.id === activeId) ?? null;

  const handleSelect = useCallback((id: string) => {
    setActiveId(id);
  }, []);

  const handleCreate = useCallback(() => {
    const draft = makeDraft(nextId("draft"), Date.now());
    setConversations((prev) => {
      const existingEmpty = prev.find((c) => c.messages.length === 0);
      if (existingEmpty) {
        setActiveId(existingEmpty.id);
        return prev;
      }
      setActiveId(draft.id);
      return [draft, ...prev];
    });
  }, [nextId]);

  const handleDelete = useCallback(
    (id: string) => {
      setConversations((prev) => {
        const remaining = prev.filter((c) => c.id !== id);
        if (activeId === id) {
          const existingEmpty = remaining.find((c) => c.messages.length === 0);
          if (existingEmpty) {
            setActiveId(existingEmpty.id);
            return remaining;
          }
          const draft = makeDraft(nextId("draft"), Date.now());
          setActiveId(draft.id);
          return [draft, ...remaining];
        }
        return remaining;
      });
    },
    [activeId, nextId]
  );

  const handleSendMessage = useCallback(
    (
      text: string,
      attachmentNames: string[],
      contextItems: OrionContextItem[]
    ) => {
      const now = Date.now();
      const userMsg: OrionChatMessage = {
        id: nextId("msg"),
        role: "user",
        text,
        attachments: attachmentNames.map((name) => ({ name })),
        contextItems: contextItems.length > 0 ? contextItems : undefined,
        createdAt: now,
      };
      const reply = buildOrionReply(text, contextItems, nextId);
      const replyMsg: OrionChatMessage = {
        id: nextId("msg"),
        role: "assistant",
        text: reply.text,
        proposal: reply.proposal,
        createdAt: now + 1,
      };

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== activeId) return c;
          const fallbackTitle =
            text ||
            contextItems[0]?.shortLabel ||
            attachmentNames[0] ||
            NEW_CHAT_TITLE;
          const nextTitle =
            c.title === NEW_CHAT_TITLE ? deriveTitle(fallbackTitle) : c.title;
          return {
            ...c,
            title: nextTitle,
            messages: [...c.messages, userMsg, replyMsg],
            updatedAt: now,
          };
        })
      );
    },
    [activeId, nextId]
  );

  const handleResolveProposal = useCallback(
    (messageId: string, status: ProposalStatus) => {
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== activeId) return c;
          return {
            ...c,
            messages: c.messages.map((m) =>
              m.id === messageId && m.proposal
                ? { ...m, proposal: { ...m.proposal, status } }
                : m
            ),
          };
        })
      );
    },
    [activeId]
  );

  const handlePrint = useCallback(() => {
    if (typeof window !== "undefined") window.print();
  }, []);

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-background">
      <OrionConversationList
        conversations={conversations}
        activeId={activeId}
        onSelect={handleSelect}
        onCreate={handleCreate}
        onDelete={handleDelete}
        onPrint={handlePrint}
        canPrint={(active?.messages.length ?? 0) > 0}
      />
      <div className="relative flex min-w-0 flex-1">
        {active && (
          <OrionChat
            key={active.id}
            conversation={active}
            onSendMessage={handleSendMessage}
            onResolveProposal={handleResolveProposal}
            firstName={firstName}
          />
        )}
      </div>
    </div>
  );
}
