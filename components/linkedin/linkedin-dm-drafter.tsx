"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  computeEditDistanceRatio,
  countWords,
  LINKEDIN_CONNECTION_NOTE_HARD_LIMIT,
  LINKEDIN_MESSAGE_KIND_CONFIG,
  sanitizeLinkedInUrl,
  shouldAnalyzeStyleDiff,
  type LearnedVoiceRule,
  type LinkedInDraftResponse,
  type LinkedInMessageKind,
  type LinkedInSendResponse,
} from "@/lib/linkedin/types";
import { cn } from "@/lib/utils";

export interface LinkedInDmDrafterProps {
  contactId: string;
  contactName?: string;
  contactTitle?: string;
  contactCompany?: string;
  linkedinUrl?: string | null;
  opportunityId?: string | null;
  bridgeContactId?: string | null;
  bridgeContactName?: string | null;
  defaultKind?: LinkedInMessageKind;
  initialDraft?: string | null;
  initialMessageId?: string | null;
  /** Automatically fetch a draft on mount when no `initialDraft` is provided. */
  autoDraft?: boolean;
  /** Compact density for tight sidebars or split-pane drawers. */
  compact?: boolean;
  className?: string;
  onSent?: (result: LinkedInSendResponse) => void;
}

interface ModeDraftState {
  messageId: string | null;
  originalAiBody: string;
  finalBody: string;
  appliedVoiceRulesCount: number;
  similarExamplesCount: number;
  usedFallback: boolean;
  hasFetched: boolean;
}

const MODE_ORDER: LinkedInMessageKind[] = [
  "connection_note",
  "dm",
  "warm_intro_ask",
];

function createEmptyModeState(): ModeDraftState {
  return {
    messageId: null,
    originalAiBody: "",
    finalBody: "",
    appliedVoiceRulesCount: 0,
    similarExamplesCount: 0,
    usedFallback: false,
    hasFetched: false,
  };
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy fallback.
    }
  }

  if (typeof document !== "undefined") {
    try {
      const el = document.createElement("textarea");
      el.value = text;
      el.setAttribute("readonly", "");
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(el);
      return ok;
    } catch {
      return false;
    }
  }

  return false;
}

export function LinkedInDmDrafter(props: LinkedInDmDrafterProps) {
  return <LinkedInDmDrafterInner key={props.contactId} {...props} />;
}

function LinkedInDmDrafterInner({
  contactId,
  contactName,
  contactTitle,
  contactCompany,
  linkedinUrl,
  opportunityId = null,
  bridgeContactId = null,
  bridgeContactName,
  defaultKind = "dm",
  initialDraft = null,
  initialMessageId = null,
  autoDraft = true,
  compact = false,
  className,
  onSent,
}: LinkedInDmDrafterProps) {
  const [activeKind, setActiveKind] =
    React.useState<LinkedInMessageKind>(defaultKind);

  const [draftsByKind, setDraftsByKind] = React.useState<
    Record<LinkedInMessageKind, ModeDraftState>
  >(() => {
    const initial: Record<LinkedInMessageKind, ModeDraftState> = {
      connection_note: createEmptyModeState(),
      dm: createEmptyModeState(),
      warm_intro_ask: createEmptyModeState(),
    };
    if (initialDraft && initialDraft.trim().length > 0) {
      initial[defaultKind] = {
        messageId: initialMessageId,
        originalAiBody: initialDraft,
        finalBody: initialDraft,
        appliedVoiceRulesCount: 0,
        similarExamplesCount: 0,
        usedFallback: false,
        hasFetched: true,
      };
    }
    return initial;
  });

  const [serverLinkedinUrl, setServerLinkedinUrl] = React.useState<
    string | null
  >(null);
  const resolvedLinkedinUrl =
    serverLinkedinUrl ?? sanitizeLinkedInUrl(linkedinUrl);

  const [isDrafting, setIsDrafting] = React.useState(() =>
    Boolean(autoDraft && contactId && !(initialDraft && initialDraft.trim().length > 0))
  );
  const [isSending, setIsSending] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [copiedOnly, setCopiedOnly] = React.useState(false);
  const [loggedSuccess, setLoggedSuccess] = React.useState(false);
  const [learnedRules, setLearnedRules] = React.useState<LearnedVoiceRule[]>(
    []
  );

  const activeDraft = draftsByKind[activeKind];
  const kindConfig = LINKEDIN_MESSAGE_KIND_CONFIG[activeKind];

  const requestDraft = React.useCallback(
    async (kind: LinkedInMessageKind, existingMessageId?: string | null) => {
      if (!contactId) return;
      setIsDrafting(true);
      setErrorMessage(null);
      setLoggedSuccess(false);

      try {
        const res = await fetch("/api/linkedin/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contactId,
            opportunityId,
            bridgeContactId: kind === "warm_intro_ask" ? bridgeContactId : null,
            messageKind: kind,
            messageId: existingMessageId ?? null,
          }),
        });

        const data = (await res.json().catch(() => null)) as
          | (LinkedInDraftResponse & { error?: string })
          | null;

        if (!res.ok || !data || typeof data.draftBody !== "string") {
          setErrorMessage(
            data?.error ||
              (res.status === 503
                ? "Supabase is not configured yet — you can still edit and copy manually."
                : res.status === 401
                  ? "Sign in to generate personalized LinkedIn drafts."
                  : "Unable to generate LinkedIn draft right now.")
          );
          return;
        }

        setDraftsByKind((prev) => ({
          ...prev,
          [kind]: {
            messageId: data.messageId,
            originalAiBody: data.originalAiBody,
            finalBody: data.draftBody,
            appliedVoiceRulesCount: data.appliedVoiceRulesCount ?? 0,
            similarExamplesCount: data.similarExamplesCount ?? 0,
            usedFallback: Boolean(data.usedFallback),
            hasFetched: true,
          },
        }));

        if (data.linkedinUrl) {
          const nextSafe = sanitizeLinkedInUrl(data.linkedinUrl);
          if (nextSafe) setServerLinkedinUrl(nextSafe);
        }
      } catch {
        setErrorMessage("Network error while drafting LinkedIn message.");
      } finally {
        setIsDrafting(false);
      }
    },
    [bridgeContactId, contactId, opportunityId]
  );

  // Auto-draft initial mode on mount when requested and no initial draft exists.
  React.useEffect(() => {
    if (!autoDraft || !contactId) return;
    if (initialDraft && initialDraft.trim().length > 0) return;

    const controller = new AbortController();

    void (async () => {
      try {
        const res = await fetch("/api/linkedin/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contactId,
            opportunityId,
            bridgeContactId:
              defaultKind === "warm_intro_ask" ? bridgeContactId : null,
            messageKind: defaultKind,
            messageId: initialMessageId ?? null,
          }),
        });

        const data = (await res.json().catch(() => null)) as
          | (LinkedInDraftResponse & { error?: string })
          | null;

        if (controller.signal.aborted) return;

        if (!res.ok || !data || typeof data.draftBody !== "string") {
          setErrorMessage(
            data?.error ||
              (res.status === 503
                ? "Supabase is not configured yet — you can still edit and copy manually."
                : res.status === 401
                  ? "Sign in to generate personalized LinkedIn drafts."
                  : "Unable to generate LinkedIn draft right now.")
          );
          return;
        }

        setDraftsByKind((prev) => ({
          ...prev,
          [defaultKind]: {
            messageId: data.messageId,
            originalAiBody: data.originalAiBody,
            finalBody: data.draftBody,
            appliedVoiceRulesCount: data.appliedVoiceRulesCount ?? 0,
            similarExamplesCount: data.similarExamplesCount ?? 0,
            usedFallback: Boolean(data.usedFallback),
            hasFetched: true,
          },
        }));

        if (data.linkedinUrl) {
          const nextSafe = sanitizeLinkedInUrl(data.linkedinUrl);
          if (nextSafe) setServerLinkedinUrl(nextSafe);
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setErrorMessage("Network error while drafting LinkedIn message.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsDrafting(false);
        }
      }
    })();

    return () => controller.abort();
  }, [
    autoDraft,
    bridgeContactId,
    contactId,
    defaultKind,
    initialDraft,
    initialMessageId,
    opportunityId,
  ]);

  const handleModeChange = (nextKind: LinkedInMessageKind) => {
    setActiveKind(nextKind);
    setErrorMessage(null);
    setLoggedSuccess(false);
    const existing = draftsByKind[nextKind];
    if (!existing.hasFetched && !existing.finalBody.trim()) {
      void requestDraft(nextKind, existing.messageId);
    }
  };

  const handleBodyChange = (nextValue: string) => {
    setLoggedSuccess(false);
    setDraftsByKind((prev) => ({
      ...prev,
      [activeKind]: {
        ...prev[activeKind],
        finalBody: nextValue,
      },
    }));
  };

  const charCount = activeDraft.finalBody.length;
  const wordCount = countWords(activeDraft.finalBody);
  const isConnectionNote = activeKind === "connection_note";
  const isOverLimit =
    isConnectionNote && charCount > LINKEDIN_CONNECTION_NOTE_HARD_LIMIT;
  const isNearLimit =
    isConnectionNote &&
    charCount >= 275 &&
    charCount <= LINKEDIN_CONNECTION_NOTE_HARD_LIMIT;

  const isEdited =
    activeDraft.originalAiBody.trim().length > 0 &&
    activeDraft.finalBody.trim() !== activeDraft.originalAiBody.trim();
  const editRatio = isEdited
    ? computeEditDistanceRatio(
        activeDraft.originalAiBody,
        activeDraft.finalBody
      )
    : 0;
  const willTriggerLearning =
    isEdited &&
    shouldAnalyzeStyleDiff(activeDraft.originalAiBody, activeDraft.finalBody);

  const handleCopyOnly = async () => {
    const trimmed = activeDraft.finalBody.trim();
    if (!trimmed) return;
    const copied = await copyTextToClipboard(trimmed);
    if (copied) {
      setCopiedOnly(true);
      window.setTimeout(() => setCopiedOnly(false), 1800);
    }
  };

  const handleCopyOpenAndLog = async () => {
    const trimmed = activeDraft.finalBody.trim();
    if (!trimmed || isOverLimit || isSending) return;

    setErrorMessage(null);
    setLearnedRules([]);
    setIsSending(true);

    // 1. Copy message immediately to clipboard.
    await copyTextToClipboard(trimmed);

    // 2. Open validated https:// LinkedIn profile synchronously inside user gesture to avoid popup blockers.
    const safeUrl = sanitizeLinkedInUrl(resolvedLinkedinUrl);
    let openedWindow = false;
    if (safeUrl && typeof window !== "undefined") {
      window.open(safeUrl, "_blank", "noopener,noreferrer");
      openedWindow = true;
    }

    // 3. Persist sent message, contact touchpoint, opportunity activity, and edit-to-learn loop.
    try {
      const res = await fetch("/api/linkedin/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId,
          opportunityId,
          bridgeContactId:
            activeKind === "warm_intro_ask" ? bridgeContactId : null,
          messageId: activeDraft.messageId,
          messageKind: activeKind,
          originalAiBody: activeDraft.originalAiBody,
          finalBody: trimmed,
        }),
      });

      const data = (await res.json().catch(() => null)) as
        | (LinkedInSendResponse & { error?: string })
        | null;

      if (!res.ok || !data) {
        setErrorMessage(
          data?.error ||
            "Copied to clipboard, but failed to log touchpoint in BagChase."
        );
        return;
      }

      const nextSafeUrl = sanitizeLinkedInUrl(data.linkedinUrl);
      if (nextSafeUrl) {
        setServerLinkedinUrl(nextSafeUrl);
        if (!openedWindow && typeof window !== "undefined") {
          window.open(nextSafeUrl, "_blank", "noopener,noreferrer");
        }
      }

      setLoggedSuccess(true);
      setLearnedRules(Array.isArray(data.learnedRules) ? data.learnedRules : []);

      // Clear draft messageId so any subsequent regenerate creates a fresh draft row.
      setDraftsByKind((prev) => ({
        ...prev,
        [activeKind]: {
          ...prev[activeKind],
          messageId: null,
          originalAiBody: trimmed,
          finalBody: trimmed,
        },
      }));

      onSent?.(data);
    } catch {
      setErrorMessage("Copied to clipboard, but network error occurred while logging.");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Card
      size={compact ? "sm" : "default"}
      className={cn(
        "border-border/80 bg-card/95 shadow-none",
        className
      )}
    >
      <CardHeader className={cn("gap-2", compact ? "pb-1" : "pb-2")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm bg-[#0A66C2]/15 text-[#0A66C2] dark:bg-[#0A66C2]/25 dark:text-[#60A5FA]"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                className="size-3.5"
              >
                <path d="M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19M18.5 18.5V13.2A3.26 3.26 0 0 0 15.24 9.94C14.39 9.94 13.4 10.46 12.92 11.24V10.13H10.13V18.5H12.92V13.57C12.92 12.8 13.54 12.17 14.31 12.17A1.4 1.4 0 0 1 15.71 13.57V18.5H18.5M6.88 8.56A1.68 1.68 0 0 0 8.56 6.88C8.56 5.95 7.81 5.19 6.88 5.19A1.69 1.69 0 0 0 5.19 6.88C5.19 7.81 5.95 8.56 6.88 8.56M8.27 18.5V10.13H5.5V18.5H8.27Z" />
              </svg>
            </span>
            <div className="min-w-0">
              <CardTitle className="truncate text-sm font-semibold">
                LinkedIn Message Drafter
              </CardTitle>
              {(contactName || contactCompany) && (
                <p className="truncate text-xs text-muted-foreground">
                  {activeKind === "warm_intro_ask" && bridgeContactName
                    ? `To ${bridgeContactName} → intro to ${contactName ?? "target"}`
                    : [contactName, contactTitle, contactCompany]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {activeDraft.appliedVoiceRulesCount > 0 && (
              <Badge
                variant="secondary"
                className="h-5 rounded-sm px-1.5 font-mono text-[10px] font-normal"
                title="Active LinkedIn & outbound voice rules applied to this draft"
              >
                {activeDraft.appliedVoiceRulesCount} voice{" "}
                {activeDraft.appliedVoiceRulesCount === 1 ? "rule" : "rules"}
              </Badge>
            )}
            {activeDraft.similarExamplesCount > 0 && (
              <Badge
                variant="outline"
                className="h-5 rounded-sm px-1.5 font-mono text-[10px] font-normal text-muted-foreground"
                title="Previously sent LinkedIn messages retrieved via pgvector"
              >
                {activeDraft.similarExamplesCount} sent{" "}
                {activeDraft.similarExamplesCount === 1 ? "ref" : "refs"}
              </Badge>
            )}
          </div>
        </div>

        {/* Mode Segmented Toggle */}
        <div
          role="tablist"
          aria-label="LinkedIn message mode"
          className="grid grid-cols-3 gap-1 rounded-md border border-border/70 bg-muted/40 p-0.5"
        >
          {MODE_ORDER.map((kind) => {
            const cfg = LINKEDIN_MESSAGE_KIND_CONFIG[kind];
            const isSelected = activeKind === kind;
            return (
              <button
                key={kind}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleModeChange(kind)}
                disabled={isSending}
                className={cn(
                  "rounded-[5px] px-2 py-1 text-center text-[11px] font-medium transition-colors",
                  isSelected
                    ? "bg-background text-foreground shadow-xs ring-1 ring-border/70"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {cfg.label}
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-2.5">
        {/* Editable Draft Area */}
        <div className="relative">
          <Textarea
            value={activeDraft.finalBody}
            onChange={(e) => handleBodyChange(e.target.value)}
            aria-label={kindConfig.label}
            aria-invalid={isOverLimit}
            placeholder={
              isDrafting
                ? "Drafting personalized LinkedIn note..."
                : kindConfig.description
            }
            disabled={isDrafting || isSending}
            rows={compact ? 4 : 5}
            className={cn(
              "min-h-[104px] resize-y font-sans text-sm leading-relaxed",
              isOverLimit &&
                "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/25"
            )}
          />
          {isDrafting && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-background/60 backdrop-blur-[1px]">
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs">
                <Loader2 className="size-3.5 animate-spin text-primary" />
                Drafting {kindConfig.shortLabel}...
              </span>
            </div>
          )}
        </div>

        {/* Live Telemetry Row: Character Count + Edit-to-Learn Indicator */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {isConnectionNote ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-mono text-[11px] font-medium",
                  isOverLimit
                    ? "text-destructive"
                    : isNearLimit
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-muted-foreground"
                )}
              >
                {isOverLimit && <AlertTriangle className="size-3" />}
                {charCount} / {LINKEDIN_CONNECTION_NOTE_HARD_LIMIT} chars
                {isOverLimit
                  ? ` (over by ${charCount - LINKEDIN_CONNECTION_NOTE_HARD_LIMIT})`
                  : ""}
              </span>
            ) : (
              <span className="font-mono text-[11px] text-muted-foreground">
                {wordCount} {wordCount === 1 ? "word" : "words"} · {charCount}{" "}
                chars
              </span>
            )}

            {isEdited && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[11px] font-medium",
                  willTriggerLearning
                    ? "border-primary/35 bg-primary/10 text-primary"
                    : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                )}
                title={`Edit distance: ${Math.round(editRatio * 100)}%`}
              >
                <Sparkles className="size-3 shrink-0" />
                <span>Edited — agent will learn your style</span>
              </span>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleCopyOnly}
            disabled={!activeDraft.finalBody.trim() || isDrafting}
            className="text-muted-foreground hover:text-foreground"
            title="Copy message without logging"
          >
            {copiedOnly ? (
              <>
                <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>Copy</span>
              </>
            )}
          </Button>
        </div>

        {/* Error Notice */}
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Logged Confirmation & Learned Style Rule Pills */}
        {loggedSuccess && (
          <div className="flex flex-col gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Check className="size-3.5 shrink-0" />
                Copied &amp; logged to BagChase
              </span>
              {resolvedLinkedinUrl && (
                <a
                  href={resolvedLinkedinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline underline-offset-2 hover:opacity-80"
                >
                  Open LinkedIn
                  <ExternalLink className="size-3" />
                </a>
              )}
            </div>

            {learnedRules.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {learnedRules.map((rule) => (
                  <span
                    key={rule.id}
                    className="inline-flex items-center gap-1 rounded-sm border border-primary/30 bg-background/80 px-2 py-0.5 text-[11px] font-medium text-foreground"
                  >
                    <Sparkles className="size-3 shrink-0 text-primary" />
                    <span>
                      {rule.action === "reinforced" ? "Reinforced" : "Learned"}:{" "}
                      {rule.summary}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Action Row: Regenerate + 1-Click Primary CTA */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => requestDraft(activeKind, activeDraft.messageId)}
            disabled={isDrafting || isSending}
          >
            {isDrafting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            <span>{activeDraft.finalBody.trim() ? "Regenerate" : "Generate"}</span>
          </Button>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={handleCopyOpenAndLog}
            disabled={
              isDrafting ||
              isSending ||
              !activeDraft.finalBody.trim() ||
              isOverLimit
            }
            className="gap-1.5"
          >
            {isSending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <ExternalLink className="size-3.5" />
            )}
            <span>
              {isSending ? "Logging..." : "Copy, Open LinkedIn & Log"}
            </span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
