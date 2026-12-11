"use client";

import { ClipboardCheckIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { EEO_PREFERENCE_OPTIONS } from "@/lib/config/data";
import type { ApplicationProfile, EeoPreference } from "@/lib/config/types";
import { cn } from "@/lib/utils";

interface ApplicationProfileEditorProps {
  profile: ApplicationProfile;
  onChange: (next: ApplicationProfile) => void;
}

export function ApplicationProfileEditor({
  profile,
  onChange,
}: ApplicationProfileEditorProps) {
  function patch(partial: Partial<ApplicationProfile>) {
    onChange({ ...profile, ...partial });
  }

  return (
    <div className="rounded-[0.15rem] border border-border/70 bg-card/50 p-4">
      <div className="space-y-1 border-b border-border/50 pb-3">
        <div className="flex items-center gap-2">
          <ClipboardCheckIcon className="size-4 text-primary" />
          <h3 className="font-heading text-[14px] font-semibold text-foreground">
            Application Profile
          </h3>
          <span className="rounded-[0.15rem] border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            AI Browser Prompt Generator
          </span>
        </div>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          Structured facts used when generating copy-ready AI browser prompts for
          Workday, Greenhouse, Lever, and LinkedIn Easy Apply portals (always
          stops before final Submit).
        </p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Phone number
          </span>
          <Input
            type="tel"
            value={profile.phone}
            onChange={(e) => patch({ phone: e.target.value })}
            placeholder="(214) 555-0192"
            className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
          />
        </label>

        <label className="space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            LinkedIn URL
          </span>
          <Input
            type="url"
            value={profile.linkedinUrl}
            onChange={(e) => patch({ linkedinUrl: e.target.value })}
            placeholder="https://linkedin.com/in/your-handle"
            className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
          />
        </label>

        <div className="grid grid-cols-[1.4fr_0.8fr_0.8fr] gap-2 sm:col-span-2">
          <label className="space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              City
            </span>
            <Input
              value={profile.city}
              onChange={(e) => patch({ city: e.target.value })}
              placeholder="Dallas"
              className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
            />
          </label>
          <label className="space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              State
            </span>
            <Input
              value={profile.state}
              onChange={(e) => patch({ state: e.target.value })}
              placeholder="TX"
              className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              ZIP
            </span>
            <Input
              value={profile.zip}
              onChange={(e) => patch({ zip: e.target.value })}
              placeholder="75205"
              className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
            />
          </label>
        </div>

        <label className="space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Notice period
          </span>
          <Input
            value={profile.noticePeriod}
            onChange={(e) => patch({ noticePeriod: e.target.value })}
            placeholder="2 weeks"
            className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
          />
        </label>

        <label className="space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Earliest start date (optional)
          </span>
          <Input
            value={profile.earliestStartDate}
            onChange={(e) => patch({ earliestStartDate: e.target.value })}
            placeholder="e.g. Immediate or May 1"
            className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
          />
        </label>

        <label className="space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Portfolio / Website (optional)
          </span>
          <Input
            type="url"
            value={profile.portfolioUrl}
            onChange={(e) => patch({ portfolioUrl: e.target.value })}
            placeholder="https://..."
            className="h-8 rounded-[0.15rem] border-border/70 font-mono text-xs"
          />
        </label>

        <label className="space-y-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Pronouns (optional)
          </span>
          <Input
            value={profile.pronouns}
            onChange={(e) => patch({ pronouns: e.target.value })}
            placeholder="e.g. she/her"
            className="h-8 rounded-[0.15rem] border-border/70 text-[12.5px]"
          />
        </label>

        <div className="flex items-center justify-between gap-3 rounded-[0.15rem] border border-border/60 px-3 py-2">
          <div>
            <div className="text-[12.5px] font-medium text-foreground">
              US Work Authorized
            </div>
            <div className="text-[11px] text-muted-foreground">
              Legally authorized to work in the United States
            </div>
          </div>
          <Switch
            checked={profile.workAuthorizedUs}
            onCheckedChange={(checked) => patch({ workAuthorizedUs: checked })}
            aria-label="Authorized to work in the US"
          />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[0.15rem] border border-border/60 px-3 py-2">
          <div>
            <div className="text-[12.5px] font-medium text-foreground">
              Requires Visa Sponsorship
            </div>
            <div className="text-[11px] text-muted-foreground">
              Now or in the future for employment
            </div>
          </div>
          <Switch
            checked={profile.requiresSponsorship}
            onCheckedChange={(checked) =>
              patch({ requiresSponsorship: checked })
            }
            aria-label="Requires visa sponsorship"
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            EEO auto-fill preference
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {EEO_PREFERENCE_OPTIONS.map((opt: EeoPreference) => {
              const active = profile.eeoPreference === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => patch({ eeoPreference: opt })}
                  className={cn(
                    "cursor-pointer rounded-[0.15rem] border px-2.5 py-1 font-mono text-[11px] transition-colors",
                    active
                      ? "border-primary/70 bg-primary/10 font-medium text-primary"
                      : "border-border/70 text-muted-foreground hover:border-border hover:text-foreground"
                  )}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
