"use client";

import { usePathname } from "next/navigation";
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

/** Routes that render full-screen, outside the app chrome (sidebar/topbar). */
const BARE_ROUTES = ["/auth", "/onboarding"];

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
