"use client";

import { useState } from "react";
import { Stars02 } from "@untitledui/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type {
  NetworkContact,
  NetworkOpportunityOption,
} from "@/lib/network/types";

interface EnrichCompanyPopoverProps {
  opportunities: NetworkOpportunityOption[];
  defaultCompany?: string;
  onEnriched: (result: {
    contacts: NetworkContact[];
    company: string;
    discoveredCount: number;
    verifiedCount: number;
    warnings: string[];
  }) => void;
}

export function EnrichCompanyPopover({
  opportunities,
  defaultCompany,
  onEnriched,
}: EnrichCompanyPopoverProps) {
  const [open, setOpen] = useState(false);
  const [selectedOppId, setSelectedOppId] = useState<string>("custom");
  const [company, setCompany] = useState(
    defaultCompany && defaultCompany !== "all" ? defaultCompany : ""
  );
  const [companyDomain, setCompanyDomain] = useState("");
  const [role, setRole] = useState("Executive Assistant");
  const [verifyEmails, setVerifyEmails] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelectOpp = (val: string | null) => {
    const next = val ?? "custom";
    setSelectedOppId(next);
    if (next !== "custom") {
      const opp = opportunities.find((o) => o.id === next);
      if (opp) {
        setCompany(opp.company);
        setCompanyDomain(opp.companyDomain ?? "");
        setRole(opp.role || "Executive Assistant");
      }
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setError(null);
      if (defaultCompany && defaultCompany !== "all" && !company) {
        setCompany(defaultCompany);
      }
    }
    setOpen(next);
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!company.trim() || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/network/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company: company.trim(),
          companyDomain: companyDomain.trim() || undefined,
          role: role.trim() || undefined,
          opportunityId: selectedOppId !== "custom" ? selectedOppId : undefined,
          maxContacts: 3,
          verifyEmails,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        contacts?: NetworkContact[];
        discoveredCount?: number;
        verifiedCount?: number;
        warnings?: string[];
        error?: string;
      };

      if (!res.ok) {
        setError(json.error ?? `Enrichment failed (HTTP ${res.status}).`);
        return;
      }

      onEnriched({
        contacts: json.contacts ?? [],
        company: company.trim(),
        discoveredCount: json.discoveredCount ?? 0,
        verifiedCount: json.verifiedCount ?? 0,
        warnings: json.warnings ?? [],
      });
      setOpen(false);
    } catch {
      setError("Network error while enriching decision-makers.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 cursor-pointer gap-1.5 rounded-sm border-primary/35 bg-primary/5 px-2.5 text-xs text-foreground hover:bg-primary/10"
          />
        }
      >
        <Stars02 className="size-3.5 text-primary" strokeWidth={1.8} />
        <span className="hidden sm:inline">Enrich Decision Makers</span>
        <span className="sm:hidden">Enrich</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3.5">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-foreground">
              Enrich Company Decision-Makers
            </p>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Exa research + LinkedIn exec discovery → 4-tier Affinity match (incl.
              your affiliations) → Hunter.io email verification.
            </p>
          </div>

          {opportunities.length > 0 && (
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                Active Pipeline Opportunity
              </span>
              <Select value={selectedOppId} onValueChange={handleSelectOpp}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>
                    {selectedOppId === "custom"
                      ? "Custom company…"
                      : (() => {
                          const o = opportunities.find(
                            (x) => x.id === selectedOppId
                          );
                          return o ? `${o.company} · ${o.role}` : "Select…";
                        })()}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="custom">Custom company…</SelectItem>
                  {opportunities.map((opp) => (
                    <SelectItem key={opp.id} value={opp.id}>
                      {opp.company} · {opp.role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                Company
              </span>
              <Input
                required
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Acme Corp"
                className="h-8 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                Domain (optional)
              </span>
              <Input
                value={companyDomain}
                onChange={(e) => setCompanyDomain(e.target.value)}
                placeholder="acme.com"
                className="h-8 font-mono text-xs"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Target Role
            </span>
            <Input
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Executive Assistant to CEO"
              className="h-8 text-xs"
            />
          </label>

          <div className="flex items-center justify-between pt-0.5">
            <span className="text-[11px] text-muted-foreground">
              Find &amp; verify work emails via Hunter
            </span>
            <Switch
              checked={verifyEmails}
              onCheckedChange={setVerifyEmails}
              aria-label="Verify emails with Hunter"
            />
          </div>

          {error && (
            <p className="rounded border border-destructive/30 bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-1.5 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setOpen(false)}
              className="h-7 cursor-pointer text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="xs"
              disabled={loading || !company.trim()}
              className="h-7 cursor-pointer gap-1.5 px-3 text-xs"
            >
              <Stars02 className="size-3" strokeWidth={1.8} />
              {loading ? "Enriching…" : "Run Enrichment"}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
