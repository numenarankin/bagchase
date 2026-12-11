"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert, X } from "lucide-react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppHeader } from "@/components/app-header";
import { AppSidebar } from "@/components/app-sidebar";
import { AppMain } from "@/components/app-main";
import { AiDrawer } from "@/components/ai/ai-drawer";
import { AiDrawerProvider } from "@/components/ai/ai-drawer-context";
import { BreadcrumbProvider } from "@/components/breadcrumb-context";
import {
  CommandPalette,
  CommandPaletteProvider,
} from "@/components/command-palette";
import { useUserSession } from "@/components/user-session-provider";

/** Routes that render full-screen, outside the app chrome (sidebar/topbar). */
const BARE_ROUTES = ["/auth", "/onboarding"];

function SetupStatusBanner() {
  const { configured, hydrated } = useUserSession();
  const [dismissed, setDismissed] = React.useState(false);

  if (!hydrated || configured || dismissed) {
    return null;
  }

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-foreground md:px-6"
    >
      <div className="flex items-center gap-2">
        <ShieldAlert className="size-3.5 shrink-0 text-amber-400" />
        <span className="text-muted-foreground">
          <strong className="font-medium text-foreground">
            Setup required:
          </strong>{" "}
          Add Supabase keys in{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
            .env.local
          </code>{" "}
          to enable live auth and database persistence.
        </span>
        <Link
          href="/auth"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          View setup
        </Link>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss setup banner"
        className="rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const bare = BARE_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );

  if (bare) {
    return <>{children}</>;
  }

  return (
    <TooltipProvider delay={150}>
      <BreadcrumbProvider>
        <CommandPaletteProvider>
          <AiDrawerProvider>
            <SidebarProvider>
              <AppSidebar />
              <SidebarInset className="min-w-0">
                <AppHeader />
                <SetupStatusBanner />
                <AppMain>{children}</AppMain>
              </SidebarInset>
              <AiDrawer />
              <CommandPalette />
            </SidebarProvider>
          </AiDrawerProvider>
        </CommandPaletteProvider>
      </BreadcrumbProvider>
    </TooltipProvider>
  );
}
