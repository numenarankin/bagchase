"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUp, XClose } from "@untitledui/icons";
import { ArrowRight, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { useAiDrawer } from "@/components/ai/ai-drawer-context";
import {
  CANDIDATE_PROFILE,
  CANONICAL_OPPORTUNITIES,
  CANONICAL_RESUME_VARIANTS,
  bagchaseHref,
  type CanonicalOpportunityRef,
} from "@/lib/bagchase/canonical";

interface DrawerDeepLink {
  label: string;
  href: string;
}

interface DrawerMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  deepLink?: DrawerDeepLink;
  createdAt: number;
}

interface RouteContextConfig {
  label: string;
  summary: string;
  prompts: readonly [string, string, string];
}

function getRouteContext(pathname: string): RouteContextConfig {
  if (pathname === "/") {
    return {
      label: "Dashboard",
      summary:
        "1 active offer, 4 interview loops, and 8/10 weekly applications logged.",
      prompts: [
        "Summarize today's priorities",
        "Triage overnight jobs",
        "Check weekly quota pace",
      ],
    };
  }
  if (pathname.startsWith("/pipeline")) {
    return {
      label: "Pipeline",
      summary:
        "Tracking 8 canonical roles across Applied, Outreach, Interviewing, and Offer.",
      prompts: [
        "Find stalled cards",
        "Draft overdue follow-ups",
        "Compare Stripe vs Anthropic",
      ],
    };
  }
  if (pathname.startsWith("/inbox")) {
    return {
      label: "Inbox",
      summary:
        "6 active recruiter threads synced to alex.rivera@gmail.com.",
      prompts: [
        "Draft reply to Stripe offer",
        "Find threads awaiting reply",
        "Summarize Anthropic loop",
      ],
    };
  }
  if (pathname.startsWith("/resumes")) {
    return {
      label: "Resumes",
      summary: `${CANONICAL_RESUME_VARIANTS.length} canonical variants ready · Default: ${CANDIDATE_PROFILE.defaultResumeVariant}.`,
      prompts: [
        "Suggest tweaks for Anthropic",
        "Audit Staff Systems gaps",
        "Compare resume variants",
      ],
    };
  }
  if (pathname.startsWith("/jobs")) {
    return {
      label: "Jobs",
      summary: `Scoring roles against $${Math.round(CANDIDATE_PROFILE.compFloor / 1000)}k floor · ${CANDIDATE_PROFILE.preferredWorkMode}.`,
      prompts: [
        "Rank top overnight matches",
        "Check Cursor & Vercel fit",
        "Filter roles ≥ $230k",
      ],
    };
  }
  if (pathname.startsWith("/network")) {
    return {
      label: "Network",
      summary:
        "Warm bridges mapped for Stripe, Anthropic, Linear, Cursor, and Vercel.",
      prompts: [
        "Find warm intros at Cursor",
        "Draft check-in to Derek Sato",
        "List bridges for Vercel",
      ],
    };
  }
  if (pathname.startsWith("/goals")) {
    return {
      label: "Goals",
      summary:
        "Weekly application quota at 8/10 with 93% follow-up adherence.",
      prompts: [
        "Check weekly quota pace",
        "Identify biggest goal gap",
        "Suggest next 2 actions",
      ],
    };
  }
  if (pathname.startsWith("/cover-letters")) {
    return {
      label: "Cover Letters",
      summary:
        "Voice mirroring calibrated to direct, systems-oriented engineering prose.",
      prompts: [
        "Draft note for Anthropic",
        "Match my voice for Stripe",
        "Tighten Vercel intro hook",
      ],
    };
  }
  if (pathname.startsWith("/settings")) {
    return {
      label: "Settings",
      summary:
        "Gmail, LinkedIn warm-path discovery, and human-in-the-loop guardrails active.",
      prompts: [
        "Review autonomy rules",
        "Check Gmail & LinkedIn sync",
        "Audit comp floor filter",
      ],
    };
  }
  if (pathname.startsWith("/orion")) {
    return {
      label: "Orion",
      summary:
        "Quick sidekick synced with your full BagChase workspace.",
      prompts: [
        "Summarize today's priorities",
        "Compare Stripe vs Anthropic",
        "Find warm intros at Cursor",
      ],
    };
  }
  return {
    label: "Workspace",
    summary:
      "Grounded in your active BagChase pipeline, inbox, and resume variants.",
    prompts: [
      "Summarize today's priorities",
      "Find stalled cards",
      "Compare Stripe vs Anthropic",
    ],
  };
}

function findOpp(company: string): CanonicalOpportunityRef | undefined {
  return CANONICAL_OPPORTUNITIES.find(
    (o) => o.company.toLowerCase() === company.toLowerCase()
  );
}

function buildSidekickReply(
  prompt: string,
  pathname: string
): { text: string; deepLink?: DrawerDeepLink } {
  const q = prompt.toLowerCase();
  const stripe = findOpp("Stripe");
  const anthropic = findOpp("Anthropic");
  const ramp = findOpp("Ramp");
  const cursor = findOpp("Cursor");
  const vercel = findOpp("Vercel");
  const figma = findOpp("Figma");

  if (q.includes("compare") && q.includes("stripe") && q.includes("anthropic")) {
    return {
      text: [
        `Stripe (${stripe?.code}) · Offer · ${stripe?.compRange} · ${stripe?.matchScore}% match`,
        `Role: ${stripe?.role}. Strongest near-term leverage with ${stripe?.primaryContact}.`,
        "",
        `Anthropic (${anthropic?.code}) · Interviewing · ${anthropic?.compRange} · ${anthropic?.matchScore}% match`,
        `Role: ${anthropic?.role}. Higher ceiling (+$10k) and top fit score; final loop Friday with ${anthropic?.primaryContact}.`,
        "",
        "Recommendation: Ask Lauren Cho for a 5-day buffer so Anthropic's loop finishes before you countersign.",
      ].join("\n"),
      deepLink: {
        label: "Inspect Anthropic in Pipeline",
        href: bagchaseHref.pipeline("opp-anthropic"),
      },
    };
  }

  if (q.includes("stalled")) {
    return {
      text: [
        "2 cards need attention:",
        `• ${ramp?.company} (${ramp?.code} · ${ramp?.stage}) — Thread with ${ramp?.primaryContact} is snoozed; follow up before it cools.`,
        `• ${figma?.company} (${figma?.code} · ${figma?.stage}) — Applied with no recruiter touchpoint yet; send a warm nudge to ${figma?.primaryContact}.`,
      ].join("\n"),
      deepLink: {
        label: "Open Ramp in Pipeline",
        href: bagchaseHref.pipeline("opp-ramp"),
      },
    };
  }

  if (q.includes("overdue") || q.includes("awaiting reply") || q.includes("follow-up")) {
    return {
      text: [
        "3 threads awaiting your reply:",
        `1. Stripe — ${stripe?.primaryContact} (${stripe?.compRange} offer terms)`,
        `2. Anthropic — ${anthropic?.primaryContact} (Friday final loop logistics)`,
        `3. Ramp — ${ramp?.primaryContact} (snoozed interview follow-up)`,
        "",
        "Priority: reply to Lauren Cho first, then clear Ramp's snoozed thread.",
      ].join("\n"),
      deepLink: {
        label: "Open Ramp thread in Inbox",
        href: bagchaseHref.inbox({
          thread: ramp?.threadId,
          opportunity: ramp?.id,
        }),
      },
    };
  }

  if (q.includes("stripe") && (q.includes("offer") || q.includes("reply") || q.includes("draft"))) {
    return {
      text: [
        `Draft angle for ${stripe?.primaryContact} (${stripe?.primaryEmail}):`,
        `"Hi Lauren — excited about the Billing UI scope and team. I'm finishing one final Staff loop Friday and would love until Tuesday to confirm. Based on scope and market benchmarks, I'm targeting $270k base with standard Staff equity."`,
      ].join("\n"),
      deepLink: {
        label: "Open Stripe thread in Inbox",
        href: bagchaseHref.inbox({
          thread: stripe?.threadId,
          opportunity: stripe?.id,
        }),
      },
    };
  }

  if (q.includes("anthropic") && (q.includes("tweak") || q.includes("resume"))) {
    return {
      text: [
        "3 high-impact tweaks for Anthropic (Staff Product Engineer · 96% match):",
        "• Quantify streaming UI latency & multi-turn state architecture in your top role.",
        "• Surface eval harness / human-in-the-loop review workflows.",
        "• Trim legacy infra bullets so Staff Systems v3.2 stays single-page.",
      ].join("\n"),
      deepLink: {
        label: "Tailor for Anthropic",
        href: bagchaseHref.resumes({
          tab: "tailor",
          role: anthropic?.resumeRoleId,
        }),
      },
    };
  }

  if (q.includes("anthropic") && (q.includes("loop") || q.includes("derek") || q.includes("check-in"))) {
    return {
      text: [
        `Anthropic (${anthropic?.code}) · ${anthropic?.role} · ${anthropic?.compRange}`,
        `Recruiter: ${anthropic?.primaryContact} (${anthropic?.primaryEmail}).`,
        "Friday loop covers product systems architecture, live UI decomposition, and cross-functional calibration. Confirm panel focus areas with Derek today.",
      ].join("\n"),
      deepLink: {
        label: "Open Anthropic thread",
        href: bagchaseHref.inbox({
          thread: anthropic?.threadId,
          opportunity: anthropic?.id,
        }),
      },
    };
  }

  if (q.includes("cursor")) {
    return {
      text: [
        `Cursor (${cursor?.code}) · ${cursor?.role} · ${cursor?.compRange} · ${cursor?.matchScore}% match`,
        `Primary contact: ${cursor?.primaryContact} (${cursor?.primaryEmail}).`,
        "Best path: pair AI Product Engineer v2.4 with a short Agent UX note referencing your streaming editor experience.",
      ].join("\n"),
      deepLink: {
        label: "Explore Cursor in Network",
        href: bagchaseHref.network({ company: "Cursor" }),
      },
    };
  }

  if (q.includes("vercel")) {
    return {
      text: [
        `Vercel (${vercel?.code}) · ${vercel?.role} · ${vercel?.compRange} · ${vercel?.matchScore}% match`,
        `Contact: ${vercel?.primaryContact} (${vercel?.primaryEmail}).`,
        "Draft thread is queued in Inbox. Keep the hook to 2 sentences focused on DX latency and component ergonomics.",
      ].join("\n"),
      deepLink: {
        label: "Open Vercel draft",
        href: bagchaseHref.inbox({
          thread: vercel?.threadId,
          opportunity: vercel?.id,
        }),
      },
    };
  }

  if (q.includes("quota") || q.includes("pace") || q.includes("goal")) {
    return {
      text: [
        "Weekly pace snapshot:",
        "• Applications: 8 / 10 (on track — 2 remaining)",
        "• Follow-up adherence: 93%",
        `• Comp floor: $${Math.round(CANDIDATE_PROFILE.compFloor / 1000)}k · ${CANDIDATE_PROFILE.preferredWorkMode}`,
        "",
        "Fastest win: convert Cursor (BC-106) and Vercel (BC-109) from Outreach to active loops.",
      ].join("\n"),
      deepLink: {
        label: "Open Goals ledger",
        href: bagchaseHref.goals(),
      },
    };
  }

  if (q.includes("triage") || q.includes("overnight") || q.includes("rank") || q.includes("230k")) {
    const topRoles = [...CANONICAL_OPPORTUNITIES]
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 4);
    return {
      text: [
        `Top matches above your $${Math.round(CANDIDATE_PROFILE.compFloor / 1000)}k floor:`,
        ...topRoles.map(
          (o) => `• ${o.company} — ${o.role} (${o.matchScore}% · ${o.compRange})`
        ),
      ].join("\n"),
      deepLink: {
        label: "Review in Jobs",
        href: bagchaseHref.jobs(),
      },
    };
  }

  if (q.includes("resume") || q.includes("variant") || q.includes("gap")) {
    return {
      text: [
        "Active resume variants:",
        ...CANONICAL_RESUME_VARIANTS.map(
          (v) => `• ${v.name} (${v.version})${v.isDefault ? " · Default" : ""}`
        ),
        "",
        "Use AI Product v2.4 for Anthropic & Cursor; keep Staff Systems v3.2 for Stripe & Linear.",
      ].join("\n"),
      deepLink: {
        label: "Open Resumes",
        href: bagchaseHref.resumes({ tab: "variants" }),
      },
    };
  }

  if (q.includes("voice") || q.includes("cover letter") || q.includes("note for anthropic")) {
    return {
      text: [
        "Voice profile: concise, concrete metrics, zero buzzwords.",
        `Ready to load tailored drafts for Anthropic (${anthropic?.coverLetterJobId}) or Stripe (${stripe?.coverLetterJobId}).`,
      ].join("\n"),
      deepLink: {
        label: "Open Cover Letters",
        href: bagchaseHref.coverLetters({
          job: q.includes("stripe")
            ? stripe?.coverLetterJobId
            : anthropic?.coverLetterJobId,
        }),
      },
    };
  }

  if (q.includes("autonomy") || q.includes("gmail") || q.includes("sync") || q.includes("comp floor")) {
    return {
      text: [
        `Profile: ${CANDIDATE_PROFILE.name} · $${Math.round(CANDIDATE_PROFILE.compFloor / 1000)}k floor · ${CANDIDATE_PROFILE.preferredWorkMode}.`,
        "Recommended guardrails: Ask before acting on Gmail replies & Kanban stage moves; Auto-run overnight job scoring.",
      ].join("\n"),
      deepLink: {
        label: "Open Autonomy settings",
        href: bagchaseHref.settings("autonomy"),
      },
    };
  }

  if (q.includes("priorities") || q.includes("next 2 actions")) {
    return {
      text: [
        "Today's top 3 priorities:",
        `1. Negotiate Stripe offer (${stripe?.compRange}) with ${stripe?.primaryContact}.`,
        `2. Prep Friday's Anthropic final loop (${anthropic?.matchScore}% match, ${anthropic?.primaryContact}).`,
        `3. Unblock snoozed Ramp thread (${ramp?.primaryContact}) to keep 93% adherence.`,
      ].join("\n"),
      deepLink: {
        label: "Open Pipeline",
        href: bagchaseHref.pipeline(),
      },
    };
  }

  // Match any canonical company mentioned in free-form input
  const mentioned = CANONICAL_OPPORTUNITIES.find((o) =>
    q.includes(o.company.toLowerCase())
  );
  if (mentioned) {
    return {
      text: [
        `${mentioned.company} (${mentioned.code}) · ${mentioned.stage}`,
        `${mentioned.role} · ${mentioned.compRange} · ${mentioned.matchScore}% match.`,
        `Primary contact: ${mentioned.primaryContact} (${mentioned.primaryEmail}).`,
      ].join("\n"),
      deepLink: {
        label: `Inspect ${mentioned.company} in Pipeline`,
        href: bagchaseHref.pipeline(mentioned.id),
      },
    };
  }

  // Fallback grounded in active route
  const ctx = getRouteContext(pathname);
  return {
    text: [
      `Checked ${ctx.label} context for ${CANDIDATE_PROFILE.name}:`,
      `You have ${CANONICAL_OPPORTUNITIES.length} active roles (1 Offer at Stripe, 4 Interviewing led by Anthropic at 96% match). Ask me to compare offers, draft a reply, or find stalled cards.`,
    ].join("\n"),
    deepLink: {
      label: "Open full Orion workspace",
      href: "/orion",
    },
  };
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function OrionSidekickPanel({ onClose }: { onClose: () => void }) {
  const pathname = usePathname() || "/";
  const prefersReducedMotion = useReducedMotion();
  const routeContext = getRouteContext(pathname);

  const [messages, setMessages] = useState<DrawerMessage[]>([]);
  const [input, setInput] = useState("");
  const seqRef = useRef(1);
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const submitPrompt = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;
      const now = Date.now();
      const reply = buildSidekickReply(text, pathname);

      const userMsg: DrawerMessage = {
        id: `sidekick-${seqRef.current++}`,
        role: "user",
        text,
        createdAt: now,
      };
      const assistantMsg: DrawerMessage = {
        id: `sidekick-${seqRef.current++}`,
        role: "assistant",
        text: reply.text,
        deepLink: reply.deepLink,
        createdAt: now + 1,
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setInput("");
    },
    [pathname]
  );

  const canSend = input.trim().length > 0;
  const offerCount = CANONICAL_OPPORTUNITIES.filter(
    (o) => o.stage === "Offer"
  ).length;
  const interviewingCount = CANONICAL_OPPORTUNITIES.filter(
    (o) => o.stage === "Interviewing"
  ).length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <SparkleIcon className="size-3.5 shrink-0 text-primary" />
          <span className="text-[13px] font-medium tracking-tight text-foreground">
            Orion
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/orion"
            onClick={onClose}
            className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground transition-colors hover:text-primary"
          >
            Open full Orion
            <span aria-hidden>→</span>
          </Link>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Close Orion"
            onClick={onClose}
            className="size-7 text-muted-foreground hover:text-foreground"
          >
            <XClose className="size-3.5" strokeWidth={1.7} />
          </Button>
        </div>
      </header>

      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-card/40 px-3.5 py-2">
        <span className="inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.07] px-2 py-0.5 font-mono text-[10px] tracking-wide text-foreground">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden />
          Context · {routeContext.label}
        </span>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <RotateCcw className="size-2.5" />
            Reset
          </button>
        )}
      </div>

      <div
        ref={scrollerRef}
        className="quiet-scrollbar min-h-0 flex-1 overflow-y-auto px-3.5 py-4"
      >
        {messages.length === 0 ? (
          <div className="flex flex-col gap-5">
            <div className="space-y-1.5">
              <p className="text-[13px] leading-relaxed text-foreground">
                Sidekick synced to{" "}
                <span className="font-medium">{routeContext.label}</span>.
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {routeContext.summary}
              </p>
            </div>

            <div className="space-y-2">
              <div className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                Quick actions
              </div>
              <div className="flex flex-col gap-1.5">
                {routeContext.prompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => submitPrompt(prompt)}
                    className="group flex items-center justify-between gap-2 rounded-sm border border-border/75 bg-card/50 px-3 py-2.5 text-left text-[12.5px] text-foreground transition-colors hover:border-primary/40 hover:bg-accent/50"
                  >
                    <span className="leading-snug">{prompt}</span>
                    <ArrowRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-border/60 pt-3 font-mono text-[10px] tabular-nums text-muted-foreground/80">
              <span>{CANONICAL_OPPORTUNITIES.length} active roles</span>
              <span>
                {offerCount} offer · {interviewingCount} interviewing
              </span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={cn(
                  "flex flex-col gap-1.5",
                  m.role === "user" ? "items-end" : "items-start"
                )}
              >
                {m.role === "user" ? (
                  <div className="max-w-[88%] rounded-sm border border-border/70 bg-muted/70 px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground">
                    {m.text}
                  </div>
                ) : (
                  <motion.div
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.18, ease: "easeOut" }
                    }
                    className="flex w-full flex-col items-start gap-2.5"
                  >
                    <div className="w-full text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground">
                      {m.text}
                    </div>
                    {m.deepLink && (
                      <Link
                        href={m.deepLink.href}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.06] px-2.5 py-1 font-mono text-[11px] text-primary transition-colors hover:border-primary/45 hover:bg-primary/12"
                      >
                        {m.deepLink.label}
                        <span aria-hidden>→</span>
                      </Link>
                    )}
                  </motion.div>
                )}

                <time
                  dateTime={new Date(m.createdAt).toISOString()}
                  className="px-0.5 font-mono text-[10px] tabular-nums text-muted-foreground/60"
                >
                  {formatTime(m.createdAt)}
                </time>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border/70 bg-background p-3">
        <div className="flex items-end gap-2 rounded-sm border border-border bg-card px-2.5 py-2 transition-colors focus-within:border-primary/50">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submitPrompt(input);
              }
            }}
            rows={1}
            placeholder={`Ask Orion about ${routeContext.label.toLowerCase()}…`}
            className="max-h-28 min-h-[1.5rem] flex-1 resize-none bg-transparent py-0.5 text-[13px] leading-snug text-foreground outline-none placeholder:text-muted-foreground/75"
          />
          <Button
            type="button"
            size="icon-sm"
            disabled={!canSend}
            aria-label="Send message"
            onClick={() => submitPrompt(input)}
            className="size-7 shrink-0 rounded-sm"
          >
            <ArrowUp className="size-3.5" strokeWidth={2} />
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Global Orion chat drawer. Rendered as a flex sibling of the main content in
 * the app shell, so opening it animates its width and horizontally compresses
 * the page rather than overlaying it. Pinned to the viewport while the page
 * scrolls, and resizable by dragging its left edge.
 */
export function AiDrawer() {
  const { open, setOpen, width, setWidth } = useAiDrawer();
  const [resizing, setResizing] = useState(false);

  useEffect(() => {
    if (!resizing) return;

    function onMove(event: PointerEvent) {
      setWidth(window.innerWidth - event.clientX);
    }
    function onUp() {
      setResizing(false);
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [resizing, setWidth]);

  return (
    <aside
      aria-hidden={!open}
      aria-label="Orion assistant"
      style={{ width: open ? width : 0 }}
      className={cn(
        "sticky top-0 h-svh shrink-0 self-start overflow-hidden",
        open && "border-l border-border",
        !resizing && "transition-[width] duration-300 ease-in-out"
      )}
    >
      {open && (
        <div
          onPointerDown={(e) => {
            e.preventDefault();
            setResizing(true);
          }}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Orion drawer"
          className={cn(
            "absolute top-0 left-0 z-10 h-full w-1.5 cursor-col-resize transition-colors hover:bg-data-accent/40",
            resizing && "bg-data-accent/60"
          )}
        />
      )}
      <div className="h-full" style={{ width }}>
        <OrionSidekickPanel onClose={() => setOpen(false)} />
      </div>
    </aside>
  );
}
