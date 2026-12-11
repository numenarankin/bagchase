"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy01,
  Mail01,
  RefreshCw02,
  Route,
  Send01,
  Stars02,
} from "@untitledui/icons";
import { LinkedInDmDrafter } from "@/components/linkedin/linkedin-dm-drafter";
import { ConnectionTierBadge } from "@/components/network/connection-tier-badge";
import { EmailVerificationBadge } from "@/components/network/email-verification-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { sanitizeLinkedInUrl } from "@/lib/linkedin/types";
import {
  VOICE_PROFILES,
  type NetworkContact,
  type OutreachMode,
  type OutreachStatus,
  type VoiceProfile,
} from "@/lib/network/data";
import { cn } from "@/lib/utils";

interface OutreachDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: NetworkContact | null;
  bridge: NetworkContact | null;
  mode: OutreachMode;
  onOutreachSaved: (contactId: string, nextStatus: OutreachStatus) => void;
}

interface OutreachFormBodyProps {
  contact: NetworkContact;
  bridge: NetworkContact | null;
  initialMode: OutreachMode;
  onOutreachSaved: (contactId: string, nextStatus: OutreachStatus) => void;
  onClose: () => void;
}

interface DraftApiResponse {
  ok?: boolean;
  aiGenerated?: boolean;
  mode?: OutreachMode;
  recipient?: {
    id: string;
    name: string;
    subtitle: string;
    email: string | null;
    emailVerificationStatus: NetworkContact["emailVerificationStatus"];
    hunterConfidence: number | null;
  };
  draft?: {
    subject: string;
    body: string;
    companionLinkedinDm: string;
    hookUsed: string;
  };
  error?: string;
}

function OutreachFormBody({
  contact,
  bridge,
  initialMode,
  onOutreachSaved,
  onClose,
}: OutreachFormBodyProps) {
  const router = useRouter();
  const [voice, setVoice] = useState<VoiceProfile>("Warm & Direct");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [originalAiSubject, setOriginalAiSubject] = useState("");
  const [originalAiBody, setOriginalAiBody] = useState("");
  const [companionDm, setCompanionDm] = useState("");
  const [hookUsed, setHookUsed] = useState("");
  const [aiGenerated, setAiGenerated] = useState(false);
  const [recipient, setRecipient] = useState<DraftApiResponse["recipient"]>({
    id: initialMode === "warm-intro" && bridge ? bridge.id : contact.id,
    name: initialMode === "warm-intro" && bridge ? bridge.name : contact.name,
    subtitle:
      initialMode === "warm-intro" && bridge
        ? `${bridge.title} · Intro to ${contact.name}`
        : `${contact.title} · ${contact.company}`,
    email: initialMode === "warm-intro" && bridge ? bridge.email : contact.email,
    emailVerificationStatus:
      initialMode === "warm-intro" && bridge
        ? bridge.emailVerificationStatus
        : contact.emailVerificationStatus,
    hunterConfidence:
      initialMode === "warm-intro" && bridge
        ? bridge.hunterConfidence
        : contact.hunterConfidence,
  });

  const [channelTab, setChannelTab] = useState<"email" | "linkedin">("email");
  const [loadingDraft, setLoadingDraft] = useState(true);
  const [submitting, setSubmitting] = useState<"queue" | "dm" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedDm, setCopiedDm] = useState(false);
  const [showCompanionDm, setShowCompanionDm] = useState(true);

  async function fetchDraft(nextVoice: VoiceProfile) {
    setLoadingDraft(true);
    setError(null);
    try {
      const res = await fetch("/api/network/outreach/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: contact.id,
          bridgeId: bridge?.id ?? undefined,
          opportunityId: contact.opportunityId ?? undefined,
          mode: initialMode,
          voiceProfile: nextVoice,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as DraftApiResponse;
      if (!res.ok || !json.draft) {
        setError(
          json.error ?? `Could not generate outreach draft (HTTP ${res.status}).`
        );
        return;
      }

      setSubject(json.draft.subject);
      setBody(json.draft.body);
      setOriginalAiSubject(json.draft.subject);
      setOriginalAiBody(json.draft.body);
      setCompanionDm(json.draft.companionLinkedinDm);
      setHookUsed(json.draft.hookUsed);
      setAiGenerated(Boolean(json.aiGenerated));
      if (json.recipient) setRecipient(json.recipient);
    } catch {
      setError("Network error generating draft.");
    } finally {
      setLoadingDraft(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const res = await fetch("/api/network/outreach/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contactId: contact.id,
            bridgeId: bridge?.id ?? undefined,
            opportunityId: contact.opportunityId ?? undefined,
            mode: initialMode,
            voiceProfile: "Warm & Direct",
          }),
        });
        const json = (await res.json().catch(() => ({}))) as DraftApiResponse;
        if (controller.signal.aborted) return;
        if (!res.ok || !json.draft) {
          setError(
            json.error ??
              `Could not generate outreach draft (HTTP ${res.status}).`
          );
          return;
        }

        setSubject(json.draft.subject);
        setBody(json.draft.body);
        setOriginalAiSubject(json.draft.subject);
        setOriginalAiBody(json.draft.body);
        setCompanionDm(json.draft.companionLinkedinDm);
        setHookUsed(json.draft.hookUsed);
        setAiGenerated(Boolean(json.aiGenerated));
        if (json.recipient) setRecipient(json.recipient);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("Network error generating draft.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingDraft(false);
        }
      }
    })();

    return () => controller.abort();
  }, [contact.id, contact.opportunityId, bridge?.id, initialMode]);

  const handleVoiceChange = (nextVoice: VoiceProfile) => {
    setVoice(nextVoice);
    void fetchDraft(nextVoice);
  };

  const isEmailBlocked =
    recipient?.emailVerificationStatus === "invalid" ||
    recipient?.emailVerificationStatus === "bounced";

  async function handleQueueOutbound() {
    if (!subject.trim() || !body.trim() || submitting) return;
    setSubmitting("queue");
    setError(null);
    try {
      const res = await fetch("/api/network/outreach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: contact.id,
          recipientContactId: recipient?.id ?? contact.id,
          opportunityId: contact.opportunityId ?? undefined,
          action: "queue_outbound",
          mode: initialMode,
          voiceProfile: voice,
          subject: subject.trim(),
          body: body.trim(),
          originalAiSubject: originalAiSubject || subject.trim(),
          originalAiBody: originalAiBody || body.trim(),
          companionLinkedinDm: companionDm.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        outboundQueueHref?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(
          json.error ?? `Failed to queue outreach draft (HTTP ${res.status}).`
        );
        return;
      }

      onOutreachSaved(contact.id, "Draft Ready");
      onClose();
      router.push(
        json.outboundQueueHref ??
          `/inbox?folder=outbound&contact=${encodeURIComponent(contact.id)}`
      );
    } catch {
      setError("Network error queuing outreach draft.");
    } finally {
      setSubmitting(null);
    }
  }

  async function handleCopyAndLogLinkedInDm() {
    const dmPayload = companionDm.trim() || body.trim();
    if (!dmPayload || submitting) return;

    try {
      await navigator.clipboard.writeText(dmPayload);
      setCopiedDm(true);
    } catch {
      // Clipboard blocked
    }

    setSubmitting("dm");
    setError(null);
    try {
      const res = await fetch("/api/network/outreach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: contact.id,
          recipientContactId: recipient?.id ?? contact.id,
          opportunityId: contact.opportunityId ?? undefined,
          action: "log_linkedin_dm",
          mode: initialMode,
          voiceProfile: voice,
          subject: subject.trim() || `LinkedIn outreach to ${contact.name}`,
          body: dmPayload,
          originalAiSubject,
          originalAiBody,
          companionLinkedinDm: dmPayload,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(
          json.error ?? `Failed to log LinkedIn touchpoint (HTTP ${res.status}).`
        );
        return;
      }
      onOutreachSaved(contact.id, "Intro Requested");
      onClose();
    } catch {
      setError("Network error logging LinkedIn touchpoint.");
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <>
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <DialogTitle className="text-base font-semibold tracking-tight">
            Voice-Mirrored Outreach Draft
          </DialogTitle>
          <ConnectionTierBadge
            tier={contact.connectionTier}
            affinityReasons={contact.affinityReasons}
            compact
          />
          {aiGenerated && (
            <Badge
              variant="outline"
              className="rounded-sm border-primary/30 bg-primary/10 px-1.5 py-0 font-mono text-[10px] text-primary"
            >
              OpenRouter ZDR
            </Badge>
          )}
        </div>
        <DialogDescription className="text-xs leading-relaxed">
          Grounded in your 4-tier affinity angle, Exa company signals, and
          learned outbound voice. Save to the Split-Pane Outbound Queue for
          review &amp; 1-click Gmail send.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-3.5 py-1">
        {/* Path Ribbon */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/25 bg-primary/[0.06] px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <Route className="size-3.5 text-primary" strokeWidth={1.7} />
            <span className="font-mono font-semibold text-foreground">You</span>
            {bridge && (
              <>
                <ArrowRight className="size-3 text-primary" strokeWidth={1.8} />
                <span className="font-medium text-foreground">
                  {bridge.name}
                </span>
              </>
            )}
            {!bridge &&
              contact.connectionTier === "shared_affinity" &&
              contact.affinityReasons[0] && (
                <>
                  <ArrowRight
                    className="size-3 text-amber-500"
                    strokeWidth={1.8}
                  />
                  <span className="font-mono text-[11px] text-amber-700 dark:text-amber-300">
                    {contact.affinityReasons[0].label}
                  </span>
                </>
              )}
            <ArrowRight className="size-3 text-primary" strokeWidth={1.8} />
            <span className="font-semibold text-primary">{contact.name}</span>
          </div>
          {hookUsed && (
            <span className="max-w-56 truncate font-mono text-[10px] text-muted-foreground">
              Hook: {hookUsed}
            </span>
          )}
        </div>

        {/* Channel Tab Switcher: Email Draft vs. LinkedIn Message (Edit-to-Learn) */}
        <div
          role="tablist"
          aria-label="Outreach channel"
          className="grid grid-cols-2 gap-1 rounded-md border border-border/70 bg-muted/40 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={channelTab === "email"}
            onClick={() => setChannelTab("email")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-xs font-medium transition-colors",
              channelTab === "email"
                ? "bg-background text-foreground shadow-xs ring-1 ring-border/70"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Mail01 className="size-3.5" strokeWidth={1.7} />
            Email Draft
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channelTab === "linkedin"}
            onClick={() => setChannelTab("linkedin")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-xs font-medium transition-colors",
              channelTab === "linkedin"
                ? "bg-background text-foreground shadow-xs ring-1 ring-border/70"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Stars02 className="size-3.5 text-primary" strokeWidth={1.7} />
            LinkedIn Message (Edit-to-Learn)
          </button>
        </div>

        {channelTab === "linkedin" ? (
          <LinkedInDmDrafter
            contactId={contact.id}
            contactName={contact.name}
            contactTitle={contact.title}
            contactCompany={contact.company || contact.targetCompany}
            linkedinUrl={sanitizeLinkedInUrl(
              contact.linkedinUrl,
              contact.linkedinHandle
            )}
            opportunityId={contact.opportunityId ?? null}
            bridgeContactId={bridge?.id ?? null}
            bridgeContactName={bridge?.name ?? null}
            defaultKind={
              initialMode === "warm-intro" && bridge
                ? "warm_intro_ask"
                : "connection_note"
            }
            initialDraft={companionDm.trim() ? companionDm : null}
            autoDraft={!companionDm.trim()}
            compact
            onSent={() => onOutreachSaved(contact.id, "Intro Requested")}
          />
        ) : (
          <>
            {/* Recipient & Voice Selector */}
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Recipient
                  </p>
                  {recipient && (
                    <EmailVerificationBadge
                      status={recipient.emailVerificationStatus}
                      confidence={recipient.hunterConfidence}
                      compact
                    />
                  )}
                </div>
                <p className="truncate text-xs font-semibold text-foreground">
                  {recipient?.name}{" "}
                  <span className="font-mono font-normal text-muted-foreground">
                    {recipient?.email ? `(${recipient.email})` : "(No email yet)"}
                  </span>
                </p>
              </div>

              <div className="flex flex-col items-end gap-1">
                <span className="font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase">
                  Voice profile
                </span>
                <div className="flex items-center gap-0.5 rounded-md border bg-muted/40 p-0.5">
                  {VOICE_PROFILES.map((profile) => (
                    <button
                      key={profile}
                      type="button"
                      disabled={loadingDraft}
                      onClick={() => handleVoiceChange(profile)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-sm px-2 py-1 text-[11px] font-medium transition-colors",
                        voice === profile
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {voice === profile && (
                        <Stars02 className="size-3 text-primary" strokeWidth={1.7} />
                      )}
                      {profile}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {isEmailBlocked && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                <span>
                  Hunter marked this email as{" "}
                  <strong>{recipient?.emailVerificationStatus}</strong>. Email
                  queuing is blocked — switch to LinkedIn Message or find an
                  alternate email first.
                </span>
                <button
                  type="button"
                  onClick={() => setChannelTab("linkedin")}
                  className="shrink-0 cursor-pointer font-medium underline underline-offset-2"
                >
                  Open LinkedIn Drafter
                </button>
              </div>
            )}

            {/* Email Subject */}
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Email Subject
                </span>
                <button
                  type="button"
                  disabled={loadingDraft}
                  onClick={() => void fetchDraft(voice)}
                  className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] text-muted-foreground hover:text-foreground"
                >
                  <RefreshCw02
                    className={cn("size-3", loadingDraft && "animate-spin")}
                    strokeWidth={1.7}
                  />
                  {loadingDraft ? "Drafting…" : "Regenerate"}
                </button>
              </div>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                disabled={loadingDraft}
                placeholder="Generating subject…"
                className="h-8 text-xs"
              />
            </label>

            {/* Email Body */}
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Email Body (Plain text)
                </span>
                <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  {body.trim() ? body.trim().split(/\s+/).length : 0} words
                </span>
              </div>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={loadingDraft}
                rows={7}
                placeholder="Generating voice-mirrored outreach draft…"
                className="min-h-36 resize-none text-xs leading-relaxed"
              />
            </label>

            {/* Collapsible Companion LinkedIn DM */}
            <div className="rounded-md border border-border/70 bg-muted/20 p-2.5">
              <button
                type="button"
                onClick={() => setShowCompanionDm((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between text-[11px] font-medium text-foreground"
              >
                <span>Companion LinkedIn DM (manual tandem touchpoint)</span>
                {showCompanionDm ? (
                  <ChevronUp className="size-3.5 text-muted-foreground" />
                ) : (
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                )}
              </button>

              {showCompanionDm && (
                <div className="mt-2 space-y-1.5">
                  <Textarea
                    value={companionDm}
                    onChange={(e) => setCompanionDm(e.target.value)}
                    disabled={loadingDraft}
                    rows={3}
                    className="min-h-16 resize-none text-xs leading-relaxed"
                  />
                  <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      {companionDm.length} / 300 chars
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(companionDm);
                          setCopiedDm(true);
                          window.setTimeout(() => setCopiedDm(false), 1500);
                        } catch {
                          // ignore
                        }
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 text-primary hover:underline"
                    >
                      {copiedDm ? (
                        <>
                          <Check className="size-3" strokeWidth={2} />
                          Copied DM
                        </>
                      ) : (
                        <>
                          <Copy01 className="size-3" strokeWidth={1.6} />
                          Copy DM
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
              >
                <span>{error}</span>
                {!body.trim() && !loadingDraft && (
                  <button
                    type="button"
                    onClick={() => void fetchDraft(voice)}
                    className="shrink-0 cursor-pointer font-medium underline underline-offset-2"
                  >
                    Retry draft
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {channelTab === "email" ? (
        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingDraft || submitting !== null}
            onClick={() => void handleCopyAndLogLinkedInDm()}
            className="cursor-pointer gap-1.5 text-xs"
          >
            <Copy01 className="size-3.5" strokeWidth={1.6} />
            {submitting === "dm" ? "Logging…" : "Copy DM & Log LinkedIn"}
          </Button>

          <div className="flex items-center gap-2">
            <DialogClose
              render={<Button type="button" variant="ghost" size="sm" />}
            >
              Cancel
            </DialogClose>
            <Button
              type="button"
              size="sm"
              disabled={
                loadingDraft ||
                submitting !== null ||
                isEmailBlocked ||
                !subject.trim() ||
                !body.trim()
              }
              onClick={() => void handleQueueOutbound()}
              className="cursor-pointer gap-1.5 text-xs"
            >
              {submitting === "queue" ? (
                <RefreshCw02 className="size-3.5 animate-spin" strokeWidth={1.7} />
              ) : (
                <Mail01 className="size-3.5" strokeWidth={1.7} />
              )}
              <span>
                {submitting === "queue"
                  ? "Queuing…"
                  : "Open in Outbound Queue"}
              </span>
              <Send01 className="size-3 opacity-80" strokeWidth={1.7} />
            </Button>
          </div>
        </DialogFooter>
      ) : (
        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setChannelTab("email")}
            className="cursor-pointer gap-1.5 text-xs"
          >
            <Mail01 className="size-3.5" strokeWidth={1.6} />
            Back to Email Draft
          </Button>
          <DialogClose
            render={<Button type="button" variant="outline" size="sm" />}
          >
            Done
          </DialogClose>
        </DialogFooter>
      )}
    </>
  );
}

export function OutreachDialog({
  open,
  onOpenChange,
  contact,
  bridge,
  mode,
  onOutreachSaved,
}: OutreachDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {contact ? (
          <OutreachFormBody
            key={`${contact.id}-${bridge?.id ?? "direct"}-${mode}`}
            contact={contact}
            bridge={bridge}
            initialMode={mode}
            onOutreachSaved={onOutreachSaved}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
