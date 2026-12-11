"use client";

import { useState } from "react";
import { Plus } from "@untitledui/icons";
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
import { Switch } from "@/components/ui/switch";
import {
  CONNECTION_TIERS,
  ROLE_CATEGORIES,
  type ConnectionTier,
  type NetworkContact,
  type NetworkOpportunityOption,
  type RoleCategory,
} from "@/lib/network/data";
import { cn } from "@/lib/utils";

interface AddContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: string[];
  bridges: NetworkContact[];
  opportunities: NetworkOpportunityOption[];
  defaultCompany?: string;
  onAddContact: (contact: NetworkContact) => void;
}

function AddContactForm({
  companies,
  bridges,
  opportunities,
  defaultCompany,
  onAddContact,
  onClose,
}: {
  companies: string[];
  bridges: NetworkContact[];
  opportunities: NetworkOpportunityOption[];
  defaultCompany?: string;
  onAddContact: (contact: NetworkContact) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [company, setCompany] = useState(
    defaultCompany && defaultCompany !== "all" ? defaultCompany : ""
  );
  const [title, setTitle] = useState("");
  const [roleCategory, setRoleCategory] =
    useState<RoleCategory>("Target Executive");
  const [connectionTier, setConnectionTier] =
    useState<ConnectionTier>("direct_1st");
  const [email, setEmail] = useState("");
  const [linkedinHandle, setLinkedinHandle] = useState("");
  const [location, setLocation] = useState("");
  const [bridgeId, setBridgeId] = useState<string>("none");
  const [opportunityId, setOpportunityId] = useState<string>("none");
  const [sharedAffinityNote, setSharedAffinityNote] = useState("");
  const [verifyEmail, setVerifyEmail] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = Boolean(name.trim() && company.trim() && title.trim() && !saving);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/network/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          company: company.trim(),
          title: title.trim(),
          roleCategory,
          connectionTier,
          email: email.trim() || undefined,
          linkedinHandle: linkedinHandle.trim() || undefined,
          location: location.trim() || undefined,
          bridgeId:
            connectionTier === "inferred_2nd_bridge" && bridgeId !== "none"
              ? bridgeId
              : undefined,
          opportunityId: opportunityId !== "none" ? opportunityId : undefined,
          sharedAffinityNote: sharedAffinityNote.trim() || undefined,
          verifyEmail,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        contact?: NetworkContact;
        error?: string;
      };
      if (!res.ok || !json.contact) {
        setError(json.error ?? `Failed to save contact (HTTP ${res.status}).`);
        return;
      }

      onAddContact(json.contact);
      onClose();
    } catch {
      setError("Network error creating contact.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3.5">
      <DialogHeader>
        <DialogTitle className="text-base font-semibold tracking-tight">
          Add Network Contact
        </DialogTitle>
        <DialogDescription className="text-xs leading-relaxed">
          Persist a 1st-degree contact, 2nd-degree bridge target, or
          Shared-Affinity decision-maker directly to Supabase.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-3 py-1">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Full name
            </span>
            <Input
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Claire Bennett"
              className="h-8 text-xs"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Company
            </span>
            <Input
              required
              list="network-company-suggestions"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Acme Corp"
              className="h-8 text-xs"
            />
            <datalist id="network-company-suggestions">
              {companies.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Role / Title
            </span>
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Chief of Staff"
              className="h-8 text-xs"
            />
          </label>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Role Category
            </span>
            <Select
              value={roleCategory}
              onValueChange={(val) => {
                if (val) setRoleCategory(val as RoleCategory);
              }}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue>{roleCategory}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {ROLE_CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* 4-Tier Selector */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-muted-foreground">
            Connection &amp; Affinity Tier
          </span>
          <div className="grid grid-cols-2 gap-1 rounded-md border bg-muted/40 p-1 sm:grid-cols-4">
            {CONNECTION_TIERS.map((tier) => (
              <button
                key={tier.value}
                type="button"
                onClick={() => setConnectionTier(tier.value)}
                className={cn(
                  "cursor-pointer rounded-sm px-2 py-1 font-mono text-[10.5px] transition-colors",
                  connectionTier === tier.value
                    ? "bg-background font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {tier.shortLabel}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Work email (optional)
            </span>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="claire@acme.com"
              className="h-8 font-mono text-xs"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              LinkedIn URL / handle
            </span>
            <Input
              value={linkedinHandle}
              onChange={(e) => setLinkedinHandle(e.target.value)}
              placeholder="in/claire-bennett"
              className="h-8 font-mono text-xs"
            />
          </label>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Shared Affinity / Context Note
            </span>
            <Input
              value={sharedAffinityNote}
              onChange={(e) => setSharedAffinityNote(e.target.value)}
              placeholder="SMU alum, former colleague…"
              className="h-8 text-xs"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Location (optional)
            </span>
            <Input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Dallas, TX / Remote"
              className="h-8 text-xs"
            />
          </label>
        </div>

        {connectionTier === "inferred_2nd_bridge" && bridges.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              1st-Degree Bridge Contact (optional)
            </span>
            <Select
              value={bridgeId}
              onValueChange={(val) => {
                if (val) setBridgeId(val);
              }}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue>
                  {bridgeId === "none"
                    ? "Select a 1st-degree bridge…"
                    : (() => {
                        const b = bridges.find((x) => x.id === bridgeId);
                        return b ? `${b.name} · ${b.company}` : "Select bridge…";
                      })()}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No bridge selected</SelectItem>
                {bridges.slice(0, 40).map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name} · {b.company}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {opportunities.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Link to Pipeline Opportunity (optional)
            </span>
            <Select
              value={opportunityId}
              onValueChange={(val) => {
                if (val) setOpportunityId(val);
              }}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue>
                  {opportunityId === "none"
                    ? "None"
                    : (() => {
                        const o = opportunities.find(
                          (x) => x.id === opportunityId
                        );
                        return o ? `${o.company} · ${o.role}` : "None";
                      })()}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {opportunities.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.company} · {o.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="flex items-center justify-between pt-0.5">
          <span className="text-xs text-muted-foreground">
            Verify email with Hunter.io on save
          </span>
          <Switch
            checked={verifyEmail}
            onCheckedChange={setVerifyEmail}
            aria-label="Verify email on save"
          />
        </div>

        {error && (
          <p className="rounded border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
            {error}
          </p>
        )}
      </div>

      <DialogFooter>
        <DialogClose
          render={<Button type="button" variant="outline" size="sm" />}
        >
          Cancel
        </DialogClose>
        <Button
          type="submit"
          size="sm"
          disabled={!canSubmit}
          className="cursor-pointer gap-1"
        >
          <Plus className="size-3.5" strokeWidth={1.8} />
          {saving ? "Saving…" : "Add Contact"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AddContactDialog({
  open,
  onOpenChange,
  companies,
  bridges,
  opportunities,
  defaultCompany,
  onAddContact,
}: AddContactDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {open ? (
          <AddContactForm
            companies={companies}
            bridges={bridges}
            opportunities={opportunities}
            defaultCompany={defaultCompany}
            onAddContact={onAddContact}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
