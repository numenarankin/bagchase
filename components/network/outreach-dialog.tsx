"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Copy01,
  Mail01,
  Route,
  Send01,
  Stars02,
} from "@untitledui/icons";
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
import { bagchaseHref } from "@/lib/bagchase/canonical";
import {
  buildOutreachDraft,
  findCanonicalOpportunity,
  VOICE_PROFILES,
  type NetworkContact,
  type OutreachMode,
  type VoiceProfile,
} from "@/lib/network/data";
import { cn } from "@/lib/utils";

interface OutreachDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: NetworkContact | null;
  bridge: NetworkContact | null;
  mode: OutreachMode;
  onMarkSent: (contactId: string) => void;
}

interface OutreachFormBodyProps {
  contact: NetworkContact;
  bridge: NetworkContact | null;
  initialMode: OutreachMode;
  onMarkSent: (contactId: string) => void;
  onClose: () => void;
}

function OutreachFormBody({
  contact,
  bridge,
  initialMode,
  onMarkSent,
  onClose,
}: OutreachFormBodyProps) {
  const [voice, setVoice] = useState<VoiceProfile>("Crisp Operator");
  const initialDraft = buildOutreachDraft(
    contact,
    bridge,
    initialMode,
    "Crisp Operator"
  );
  const [subject, setSubject] = useState(initialDraft.subject);
  const [body, setBody] = useState(initialDraft.body);
  const [copied, setCopied] = useState(false);

  const handleVoiceChange = (nextVoice: VoiceProfile) => {
    setVoice(nextVoice);
    const regenerated = buildOutreachDraft(
      contact,
      bridge,
      initialMode,
      nextVoice
    );
    setSubject(regenerated.subject);
    setBody(regenerated.body);
    setCopied(false);
  };

  const handleCopy = async () => {
    const payload = `Subject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      // Fallback for restricted clipboard contexts
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleMarkSent = () => {
    onMarkSent(contact.id);
    onClose();
  };

  const isCheckIn = contact.degree === 1 && initialMode === "warm-intro";
  const isWarmIntro = contact.degree === 2 && initialMode === "warm-intro";
  const dialogTitle = isCheckIn
    ? "Check-In Message"
    : isWarmIntro
      ? "Draft Warm Intro Request"
      : "Request Direct Referral";
  const dialogDescription = isCheckIn
    ? "Light touchpoint drafted from your shared history. Copy to send via Unipile / LinkedIn or open directly in Inbox."
    : "Pre-filled from your relationship graph and shared work history. Copy to send via Unipile / LinkedIn or open directly in Inbox.";

  const canonicalOpp = findCanonicalOpportunity(contact.targetCompany);
  const inboxHref = bagchaseHref.inbox({
    composeTo: initialDraft.recipientEmail,
    role: canonicalOpp?.id,
  });

  return (
    <>
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <DialogTitle className="text-base font-semibold tracking-tight">
            {dialogTitle}
          </DialogTitle>
          <Badge
            variant="outline"
            className="rounded-sm border-primary/30 bg-primary/10 px-1.5 py-0 font-mono text-[10px] text-primary"
          >
            {initialDraft.channel}
          </Badge>
        </div>
        <DialogDescription className="text-xs leading-relaxed">
          {dialogDescription}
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
                <span className="font-medium text-foreground">{bridge.name}</span>
              </>
            )}
            <ArrowRight className="size-3 text-primary" strokeWidth={1.8} />
            <span className="font-semibold text-primary">{contact.name}</span>
          </div>
          <span className="font-mono text-[10.5px] text-muted-foreground">
            {contact.targetCompany} · {contact.targetRole}
          </span>
        </div>

        {/* Recipient & Prose Style Mirroring Controls */}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-muted-foreground">
              Sending to
            </p>
            <p className="truncate text-xs font-semibold text-foreground">
              {initialDraft.recipientName}{" "}
              <span className="font-normal text-muted-foreground">
                — {initialDraft.recipientSubtitle}
              </span>
            </p>
          </div>

          <div className="flex flex-col items-end gap-1">
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
              Mirror voice
            </span>
            <div className="flex items-center gap-0.5 rounded-md border bg-muted/40 p-0.5">
              {VOICE_PROFILES.map((profile) => (
                <button
                  key={profile}
                  type="button"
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

        {/* Subject */}
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-muted-foreground">
            Subject / Opener
          </span>
          <Input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="h-8 text-xs"
          />
        </label>

        {/* Message Body */}
        <label className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground">
              Message
            </span>
            <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
              {body.length} chars
            </span>
          </div>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={8}
            className="min-h-40 resize-none text-xs leading-relaxed"
          />
        </label>
      </div>

      <DialogFooter className="sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopy}
            className="cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="size-3.5 text-primary" strokeWidth={1.8} />
                Copied
              </>
            ) : (
              <>
                <Copy01 className="size-3.5" strokeWidth={1.6} />
                Copy
              </>
            )}
          </Button>
          <Link
            href={inboxHref}
            onClick={onClose}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <Mail01 className="size-3.5 text-primary" strokeWidth={1.6} />
            Open in Inbox
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <DialogClose render={<Button type="button" variant="ghost" size="sm" />}>
            Cancel
          </DialogClose>
          <Button
            type="button"
            size="sm"
            onClick={handleMarkSent}
            className="cursor-pointer"
          >
            <Send01 className="size-3.5" strokeWidth={1.7} />
            Mark Outreach Sent
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}

export function OutreachDialog({
  open,
  onOpenChange,
  contact,
  bridge,
  mode,
  onMarkSent,
}: OutreachDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {contact ? (
          <OutreachFormBody
            key={`${contact.id}-${bridge?.id ?? "direct"}-${mode}`}
            contact={contact}
            bridge={bridge}
            initialMode={mode}
            onMarkSent={onMarkSent}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
