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
import {
  findCanonicalOpportunity,
  ROLE_CATEGORIES,
  type ContactDegree,
  type NetworkContact,
  type RoleCategory,
} from "@/lib/network/data";
import { cn } from "@/lib/utils";

interface AddContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: string[];
  bridges: NetworkContact[];
  defaultCompany?: string;
  onAddContact: (contact: NetworkContact) => void;
}

let manualContactCounter = 1;

function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "NC";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

function normalizeHandle(raw: string, name: string): string {
  const clean = raw.trim();
  if (!clean) {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .trim()
      .replace(/\s+/g, "-");
    return `in/${slug || "contact"}`;
  }
  if (clean.startsWith("in/") || /^https?:\/\//i.test(clean)) return clean;
  return `in/${clean.replace(/^\/+/, "")}`;
}

function AddContactForm({
  companies,
  bridges,
  defaultCompany,
  onAddContact,
  onClose,
}: {
  companies: string[];
  bridges: NetworkContact[];
  defaultCompany?: string;
  onAddContact: (contact: NetworkContact) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [company, setCompany] = useState(
    defaultCompany && defaultCompany !== "all" ? defaultCompany : ""
  );
  const [role, setRole] = useState("");
  const [roleCategory, setRoleCategory] = useState<RoleCategory>("Engineer");
  const [degree, setDegree] = useState<ContactDegree>(1);
  const [linkedinHandle, setLinkedinHandle] = useState("");
  const [bridgeId, setBridgeId] = useState<string>("none");

  const canSubmit = Boolean(name.trim() && company.trim() && role.trim());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    manualContactCounter += 1;
    const cleanName = name.trim();
    const cleanCompany = company.trim();
    const cleanRole = role.trim();
    const matchedBridge =
      degree === 2 && bridgeId !== "none"
        ? bridges.find((b) => b.id === bridgeId)
        : undefined;
    const canonicalOpp = findCanonicalOpportunity(cleanCompany);

    const newContact: NetworkContact = {
      id: `${degree === 1 ? "bridge" : "target"}-manual-${manualContactCounter}`,
      name: cleanName,
      initials: computeInitials(cleanName),
      title: cleanRole,
      company: cleanCompany,
      targetCompany: cleanCompany,
      bridgedCompanies: degree === 1 ? [cleanCompany] : undefined,
      location: "San Francisco, CA",
      degree,
      roleCategory,
      strength: degree === 1 ? 84 : 78,
      responseLikelihood: matchedBridge
        ? `80% via ${matchedBridge.name.split(" ")[0]}`
        : degree === 1
          ? "82% likely"
          : "72% likely",
      sharedContext: matchedBridge
        ? `Connected via ${matchedBridge.name}`
        : "Added manually from LinkedIn",
      bridgeContext: matchedBridge
        ? `Works alongside ${matchedBridge.name} at ${cleanCompany}`
        : undefined,
      mutualCount: degree === 1 ? 14 : 6,
      bridgeIds: matchedBridge ? [matchedBridge.id] : [],
      targetRole: canonicalOpp?.role ?? cleanRole,
      outreachStatus: "Not Contacted",
      lastTouchpoint: "Added manually · Just now",
      linkedinHandle: normalizeHandle(linkedinHandle, cleanName),
      emailVerified: false,
      source: "Unipile",
      signals: [
        "Added manually to BagChase relationship graph",
        matchedBridge
          ? `Warm 2nd-degree route linked via ${matchedBridge.name}`
          : "Direct 1st-degree relationship ready for outreach",
      ],
    };

    onAddContact(newContact);
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
      <DialogHeader>
        <DialogTitle className="text-base font-semibold tracking-tight">
          Add LinkedIn Contact
        </DialogTitle>
        <DialogDescription className="text-xs leading-relaxed">
          Add a 1st-degree bridge or 2nd-degree target directly into your
          relationship graph and directory.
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
              placeholder="Samir Patel"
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
              placeholder="Anthropic, Stripe, Vercel…"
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
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Staff Product Engineer"
              className="h-8 text-xs"
            />
          </label>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Category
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

        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Connection degree
            </span>
            <div className="grid h-8 grid-cols-2 gap-1 rounded-md border bg-muted/40 p-0.5">
              {([1, 2] as const).map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => setDegree(deg)}
                  className={cn(
                    "cursor-pointer rounded-sm font-mono text-[11px] transition-colors",
                    degree === deg
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {deg === 1 ? "1st degree" : "2nd degree"}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              LinkedIn handle
            </span>
            <Input
              value={linkedinHandle}
              onChange={(e) => setLinkedinHandle(e.target.value)}
              placeholder="in/samir-patel"
              className="h-8 font-mono text-xs"
            />
          </label>
        </div>

        {degree === 2 ? (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Bridge contact (optional)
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
                {bridges.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name} · {b.company}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="sm" />}>
          Cancel
        </DialogClose>
        <Button
          type="submit"
          size="sm"
          disabled={!canSubmit}
          className="cursor-pointer gap-1"
        >
          <Plus className="size-3.5" strokeWidth={1.8} />
          Add Contact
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
  defaultCompany,
  onAddContact,
}: AddContactDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open ? (
          <AddContactForm
            companies={companies}
            bridges={bridges}
            defaultCompany={defaultCompany}
            onAddContact={onAddContact}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
