"use client";

import { useState } from "react";
import {
  CheckCircle,
  Eye,
  EyeOff,
  Key01,
  Link01,
  ShieldTick,
  Zap,
} from "@untitledui/icons";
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
import type { IntegrationSettings } from "@/lib/network/data";

interface IntegrationsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: IntegrationSettings;
  onSave: (next: IntegrationSettings) => void;
}

const CADENCE_LABELS: Record<IntegrationSettings["syncCadence"], string> = {
  "15m": "Every 15 minutes",
  "1h": "Hourly (Recommended)",
  "6h": "Every 6 hours",
  manual: "Manual only",
};

export function IntegrationsDialog({
  open,
  onOpenChange,
  settings,
  onSave,
}: IntegrationsDialogProps) {
  const [draft, setDraft] = useState<IntegrationSettings>(settings);
  const [showUnipileKey, setShowUnipileKey] = useState(false);
  const [showGtmKey, setShowGtmKey] = useState(false);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraft(settings);
      setShowUnipileKey(false);
      setShowGtmKey(false);
    }
    onOpenChange(nextOpen);
  };

  const handleSave = () => {
    onSave(draft);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold tracking-tight">
            Configure Network Integrations
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Manage your Unipile LinkedIn bridge and GTM API enrichment keys to
            sync 1st/2nd-degree connections, org charts, and hiring manager
            signals.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-1">
          {/* Unipile section */}
          <div className="flex flex-col gap-3 rounded-md border bg-muted/25 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link01 className="size-4 text-primary" strokeWidth={1.7} />
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    Unipile — LinkedIn Account & Messages
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Syncs connections, mutual graph edges, and DM thread state
                  </p>
                </div>
              </div>
              <Switch
                checked={draft.unipileConnected}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, unipileConnected: checked }))
                }
                aria-label="Toggle Unipile integration"
              />
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Unipile API Key
                </span>
                <div className="relative">
                  <Key01
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    strokeWidth={1.6}
                  />
                  <Input
                    type={showUnipileKey ? "text" : "password"}
                    value={draft.unipileApiKey}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        unipileApiKey: e.target.value,
                      }))
                    }
                    className="h-8 pr-8 pl-8 font-mono text-xs"
                    placeholder="uni_live_..."
                  />
                  <button
                    type="button"
                    aria-label={
                      showUnipileKey
                        ? "Hide Unipile API key"
                        : "Show Unipile API key"
                    }
                    onClick={() => setShowUnipileKey((v) => !v)}
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showUnipileKey ? (
                      <EyeOff className="size-3.5" strokeWidth={1.6} />
                    ) : (
                      <Eye className="size-3.5" strokeWidth={1.6} />
                    )}
                  </button>
                </div>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  LinkedIn Account ID
                </span>
                <Input
                  value={draft.unipileAccountId}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      unipileAccountId: e.target.value,
                    }))
                  }
                  className="h-8 font-mono text-xs"
                  placeholder="unip_acc_..."
                />
              </label>
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <span className="text-xs text-muted-foreground">
                Sync LinkedIn DM threads for reply detection
              </span>
              <Switch
                checked={draft.syncLinkedinMessages}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({
                    ...prev,
                    syncLinkedinMessages: checked,
                  }))
                }
                aria-label="Sync LinkedIn DM threads"
              />
            </div>
          </div>

          {/* GTM API section */}
          <div className="flex flex-col gap-3 rounded-md border bg-muted/25 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="size-4 text-primary" strokeWidth={1.7} />
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    GTM API — Org-Chart & Contact Enrichment
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Maps hiring managers, team leads, and verified work emails
                  </p>
                </div>
              </div>
              <Switch
                checked={draft.gtmConnected}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, gtmConnected: checked }))
                }
                aria-label="Toggle GTM API integration"
              />
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                GTM API Key
              </span>
              <div className="relative">
                <ShieldTick
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.6}
                />
                <Input
                  type={showGtmKey ? "text" : "password"}
                  value={draft.gtmApiKey}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, gtmApiKey: e.target.value }))
                  }
                  className="h-8 pr-8 pl-8 font-mono text-xs"
                  placeholder="gtm_prod_..."
                />
                <button
                  type="button"
                  aria-label={
                    showGtmKey ? "Hide GTM API key" : "Show GTM API key"
                  }
                  onClick={() => setShowGtmKey((v) => !v)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showGtmKey ? (
                    <EyeOff className="size-3.5" strokeWidth={1.6} />
                  ) : (
                    <Eye className="size-3.5" strokeWidth={1.6} />
                  )}
                </button>
              </div>
            </label>

            <div className="flex items-center justify-between pt-0.5">
              <span className="text-xs text-muted-foreground">
                Enrich company org charts & open headcount signals
              </span>
              <Switch
                checked={draft.enrichOrgCharts}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, enrichOrgCharts: checked }))
                }
                aria-label="Enrich company org charts"
              />
            </div>
          </div>

          <Separator />

          {/* Sync cadence & automation */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-medium text-foreground">
                Background Sync Cadence
              </p>
              <p className="text-[11px] text-muted-foreground">
                Refresh warm paths and connection strength scores
              </p>
            </div>
            <Select
              value={draft.syncCadence}
              onValueChange={(value) => {
                if (
                  value === "15m" ||
                  value === "1h" ||
                  value === "6h" ||
                  value === "manual"
                ) {
                  setDraft((prev) => ({ ...prev, syncCadence: value }));
                }
              }}
            >
              <SelectTrigger className="w-48 text-xs">
                <SelectValue>
                  {CADENCE_LABELS[draft.syncCadence]}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="15m">Every 15 minutes</SelectItem>
                <SelectItem value="1h">Hourly (Recommended)</SelectItem>
                <SelectItem value="6h">Every 6 hours</SelectItem>
                <SelectItem value="manual">Manual only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              Auto-discover 2nd-degree warm paths for saved pipeline jobs
            </span>
            <Switch
              checked={draft.autoDiscoverWarmPaths}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({
                  ...prev,
                  autoDiscoverWarmPaths: checked,
                }))
              }
              aria-label="Auto-discover warm paths"
            />
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" size="sm" />}>
            Cancel
          </DialogClose>
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            className="cursor-pointer"
          >
            <CheckCircle className="size-3.5" strokeWidth={1.7} />
            Save Configuration
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
