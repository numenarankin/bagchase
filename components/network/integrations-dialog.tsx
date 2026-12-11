"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle,
  Mail01,
  RefreshCw02,
  ShieldTick,
  Stars02,
  UploadCloud01,
} from "@untitledui/icons";
import {
  LinkedInCsvDropzone,
  type CsvImportSummary,
} from "@/components/network/linkedin-csv-dropzone";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import type {
  NetworkIntegrationHealth,
  SyncCadence,
} from "@/lib/network/types";

interface IntegrationsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  integrations: NetworkIntegrationHealth;
  onUpdated: (next: NetworkIntegrationHealth) => void;
  onCsvImported: (summary: CsvImportSummary) => void;
  onMineGmailNow: () => Promise<{ ok: boolean; message: string }>;
  isMiningGmail: boolean;
}

const CADENCE_LABELS: Record<SyncCadence, string> = {
  "15m": "Every 15 minutes",
  "1h": "Hourly (Recommended)",
  "6h": "Every 6 hours",
  manual: "Manual only",
};

export function IntegrationsDialog({
  open,
  onOpenChange,
  integrations,
  onUpdated,
  onCsvImported,
  onMineGmailNow,
  isMiningGmail,
}: IntegrationsDialogProps) {
  const [syncCadence, setSyncCadence] = useState<SyncCadence>(
    integrations.syncCadence
  );
  const [autoMineGmail, setAutoMineGmail] = useState(
    integrations.gmail.autoMineGmail
  );
  const [autoDiscoverWarmPaths, setAutoDiscoverWarmPaths] = useState(
    integrations.exa.autoDiscoverWarmPaths
  );
  const [crossReferenceAffiliations, setCrossReferenceAffiliations] = useState(
    integrations.exa.crossReferenceAffiliations
  );
  const [autoVerifyEmails, setAutoVerifyEmails] = useState(
    integrations.hunter.autoVerifyEmails
  );
  const [exaByokInput, setExaByokInput] = useState("");
  const [hunterByokInput, setHunterByokInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gmailFeedback, setGmailFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setSyncCadence(integrations.syncCadence);
      setAutoMineGmail(integrations.gmail.autoMineGmail);
      setAutoDiscoverWarmPaths(integrations.exa.autoDiscoverWarmPaths);
      setCrossReferenceAffiliations(
        integrations.exa.crossReferenceAffiliations
      );
      setAutoVerifyEmails(integrations.hunter.autoVerifyEmails);
      setExaByokInput("");
      setHunterByokInput("");
      setError(null);
      setGmailFeedback(null);
    }
    onOpenChange(nextOpen);
  };

  async function handleMineGmailClick() {
    setGmailFeedback(null);
    const result = await onMineGmailNow();
    setGmailFeedback(result);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/network", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          syncCadence,
          autoMineGmail,
          autoDiscoverWarmPaths,
          crossReferenceAffiliations,
          autoVerifyEmails,
          ...(exaByokInput.trim() ? { exaApiKey: exaByokInput.trim() } : {}),
          ...(hunterByokInput.trim()
            ? { hunterApiKey: hunterByokInput.trim() }
            : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        integrations?: NetworkIntegrationHealth;
        error?: string;
      };
      if (!res.ok) {
        setError(
          json.error ??
            `Failed to save network integrations (HTTP ${res.status}).`
        );
        return;
      }
      if (json.integrations) {
        onUpdated(json.integrations);
      }
      onOpenChange(false);
    } catch {
      setError("Network error saving configuration.");
    } finally {
      setSaving(false);
    }
  }

  const hunterModeLabel =
    integrations.hunter.mode === "direct_byok"
      ? `BYOK · ••••${integrations.hunter.keyLast4 ?? ""}`
      : integrations.hunter.mode === "direct_env"
        ? "Direct Hunter API"
        : integrations.hunter.mode === "composio"
          ? "Via Composio Hunter Toolkit"
          : "Not Configured";

  const exaSourceLabel =
    integrations.exa.source === "byok"
      ? `BYOK · ••••${integrations.exa.keyLast4 ?? ""}`
      : integrations.exa.source === "server_env"
        ? "Active (Server Key)"
        : "Not Configured";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold tracking-tight">
            Network Sources &amp; Enrichment
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Zero-ban-risk relationship graph powered by LinkedIn{" "}
            <code>Connections.csv</code>, Gmail correspondent mining, Exa
            decision-maker research, and Hunter.io email verification.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3.5 py-1">
          {/* Card 1: LinkedIn Connections.csv Upload */}
          <div className="flex flex-col gap-2.5 rounded-md border bg-muted/25 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UploadCloud01
                  className="size-4 text-primary"
                  strokeWidth={1.7}
                />
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    1. LinkedIn Connections.csv (Zero Ban Risk)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Seeds 1st-degree connections &amp; cross-references active
                    pipeline roles
                  </p>
                </div>
              </div>
              <Badge
                variant="outline"
                className={
                  integrations.linkedinCsv.status === "connected"
                    ? "border-emerald-500/35 bg-emerald-500/10 font-mono text-[10px] text-emerald-600 dark:text-emerald-400"
                    : "font-mono text-[10px] text-muted-foreground"
                }
              >
                {integrations.linkedinCsv.contactCount > 0
                  ? `${integrations.linkedinCsv.contactCount.toLocaleString()} synced`
                  : "Not imported"}
              </Badge>
            </div>

            <LinkedInCsvDropzone
              onImported={onCsvImported}
              lastImportedAt={integrations.linkedinCsv.lastImportedAt}
              existingCount={integrations.linkedinCsv.contactCount}
            />
          </div>

          {/* Card 2: Gmail Correspondent Mining */}
          <div className="flex flex-col gap-2.5 rounded-md border bg-muted/25 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail01 className="size-4 text-primary" strokeWidth={1.7} />
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    2. Gmail Contact &amp; CC-Bridge Sync
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {integrations.gmail.externalEmail
                      ? `Connected as ${integrations.gmail.externalEmail} · ${integrations.gmail.minedContactCount.toLocaleString()} correspondents mined`
                      : "Mines real human correspondents & CC intro threads from synced Gmail"}
                  </p>
                </div>
              </div>
              <Badge
                variant="outline"
                className={
                  integrations.gmail.status === "connected"
                    ? "border-emerald-500/35 bg-emerald-500/10 font-mono text-[10px] text-emerald-600 dark:text-emerald-400"
                    : "font-mono text-[10px] text-muted-foreground"
                }
              >
                {integrations.gmail.status === "connected"
                  ? "Connected"
                  : integrations.gmail.status === "reauth_required"
                    ? "Reconnect"
                    : "Disconnected"}
              </Badge>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Automatically mine Gmail correspondents &amp; CC intros into
                1st-degree graph
              </span>
              <Switch
                checked={autoMineGmail}
                onCheckedChange={setAutoMineGmail}
                aria-label="Auto-mine Gmail correspondents"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <Link
                href={bagchaseHref.settings("gmail")}
                onClick={() => onOpenChange(false)}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                Manage Gmail OAuth in Settings →
              </Link>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={isMiningGmail}
                onClick={() => void handleMineGmailClick()}
                className="h-7 cursor-pointer gap-1.5 px-2.5 text-xs"
              >
                <RefreshCw02
                  className={
                    isMiningGmail ? "size-3 animate-spin" : "size-3"
                  }
                  strokeWidth={1.7}
                />
                {isMiningGmail ? "Mining…" : "Mine Gmail Now"}
              </Button>
            </div>

            {gmailFeedback && (
              <p
                role={gmailFeedback.ok ? "status" : "alert"}
                className={
                  gmailFeedback.ok
                    ? "rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300"
                    : "rounded border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
                }
              >
                {gmailFeedback.message}
              </p>
            )}
          </div>

          {/* Card 3: Exa Research & 4-Tier Affinity Discovery */}
          <div className="flex flex-col gap-2.5 rounded-md border bg-muted/25 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Stars02 className="size-4 text-primary" strokeWidth={1.7} />
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    3. Exa Research &amp; Affinity Discovery
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Discovers Target Execs, Chiefs of Staff &amp; Recruiters +
                    10-day company dossiers
                  </p>
                </div>
              </div>
              <Badge
                variant="outline"
                className={
                  integrations.exa.status === "connected"
                    ? "border-emerald-500/35 bg-emerald-500/10 font-mono text-[10px] text-emerald-600 dark:text-emerald-400"
                    : "font-mono text-[10px] text-muted-foreground"
                }
              >
                {exaSourceLabel}
              </Badge>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Auto-discover decision-makers for promoted opportunities
                </span>
                <Switch
                  checked={autoDiscoverWarmPaths}
                  onCheckedChange={setAutoDiscoverWarmPaths}
                  aria-label="Auto-discover decision-makers"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Cross-reference against My Background &amp; Affiliations (e.g.,
                  SMU)
                </span>
                <Switch
                  checked={crossReferenceAffiliations}
                  onCheckedChange={setCrossReferenceAffiliations}
                  aria-label="Cross-reference affiliations"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <Link
                href={bagchaseHref.config("context")}
                onClick={() => onOpenChange(false)}
                className="text-[11px] font-medium text-primary hover:underline"
              >
                Edit My Affiliations (schools, past employers) in Config →
              </Link>
              {integrations.exa.firecrawlAvailable && (
                <span className="font-mono text-[10px] text-muted-foreground">
                  Firecrawl fallback ready
                </span>
              )}
            </div>

            <label className="flex flex-col gap-1 pt-0.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                Optional BYOK Exa Key (write-only, encrypted server-side)
              </span>
              <Input
                type="password"
                value={exaByokInput}
                onChange={(e) => setExaByokInput(e.target.value)}
                placeholder={
                  integrations.exa.keyLast4
                    ? `Saved ••••${integrations.exa.keyLast4} — paste to rotate`
                    : "Leave blank to use server EXA_API_KEY"
                }
                className="h-8 font-mono text-xs"
              />
            </label>
          </div>

          {/* Card 4: Hunter.io (Direct or via Composio) */}
          <div className="flex flex-col gap-2.5 rounded-md border bg-muted/25 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldTick
                  className="size-4 text-primary"
                  strokeWidth={1.7}
                />
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    4. Hunter.io Email Finder &amp; Verifier
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    30-day cache + free Gmail/contacts check first · Direct API
                    or Composio fallback
                  </p>
                </div>
              </div>
              <Badge
                variant="outline"
                className={
                  integrations.hunter.status === "connected"
                    ? "border-emerald-500/35 bg-emerald-500/10 font-mono text-[10px] text-emerald-600 dark:text-emerald-400"
                    : "font-mono text-[10px] text-muted-foreground"
                }
              >
                {hunterModeLabel}
              </Badge>
            </div>

            {integrations.hunter.creditsRemaining !== null &&
              integrations.hunter.creditsLimit !== null && (
                <p className="font-mono text-[11px] text-muted-foreground">
                  Hunter monthly quota:{" "}
                  <strong className="text-foreground">
                    {integrations.hunter.creditsRemaining.toLocaleString()}
                  </strong>{" "}
                  / {integrations.hunter.creditsLimit.toLocaleString()} credits
                  remaining
                </p>
              )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Auto-verify decision-maker emails before adding to Outbound
                Queue
              </span>
              <Switch
                checked={autoVerifyEmails}
                onCheckedChange={setAutoVerifyEmails}
                aria-label="Auto-verify emails"
              />
            </div>

            <div className="rounded border border-amber-500/30 bg-amber-500/5 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              Deliverability Guardrail: Emails marked{" "}
              <code className="font-semibold">invalid</code> or{" "}
              <code className="font-semibold">bounced</code> are automatically
              blocked from outbound sending.
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                Optional BYOK Hunter.io Key (write-only, encrypted server-side)
              </span>
              <Input
                type="password"
                value={hunterByokInput}
                onChange={(e) => setHunterByokInput(e.target.value)}
                placeholder={
                  integrations.hunter.keyLast4
                    ? `Saved ••••${integrations.hunter.keyLast4} — paste to rotate`
                    : "Leave blank to use HUNTER_API_KEY or Composio fallback"
                }
                className="h-8 font-mono text-xs"
              />
            </label>
          </div>

          <Separator />

          {/* Background Sync Cadence */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-medium text-foreground">
                Background Sync Cadence
              </p>
              <p className="text-[11px] text-muted-foreground">
                Refresh Gmail correspondents and opportunity connection tiers
              </p>
            </div>
            <Select
              value={syncCadence}
              onValueChange={(value) => {
                if (
                  value === "15m" ||
                  value === "1h" ||
                  value === "6h" ||
                  value === "manual"
                ) {
                  setSyncCadence(value);
                }
              }}
            >
              <SelectTrigger className="w-48 text-xs">
                <SelectValue>{CADENCE_LABELS[syncCadence]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="15m">Every 15 minutes</SelectItem>
                <SelectItem value="1h">Hourly (Recommended)</SelectItem>
                <SelectItem value="6h">Every 6 hours</SelectItem>
                <SelectItem value="manual">Manual only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {error && (
            <p className="rounded border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <DialogClose
            render={<Button type="button" variant="outline" size="sm" />}
          >
            Close
          </DialogClose>
          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => void handleSave()}
            className="cursor-pointer"
          >
            <CheckCircle className="size-3.5" strokeWidth={1.7} />
            {saving ? "Saving…" : "Save Preferences"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
