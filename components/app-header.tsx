"use client";

import { cn } from "@/lib/utils";
import { Separator } from "@/components/ui/separator";
import { DecorIcon } from "@/components/decor-icon";
import { AppBreadcrumbs } from "@/components/app-breadcrumbs";
import { CustomSidebarTrigger } from "@/components/custom-sidebar-trigger";
import { NavUser } from "@/components/nav-user";
import { AiDrawerTrigger } from "@/components/ai/ai-drawer-trigger";
import { CommandPaletteTrigger } from "@/components/command-palette";

export function AppHeader({ minimal = false }: { minimal?: boolean }) {
  return (
    <header
      className={cn(
        "sticky top-0 z-50 flex shrink-0 items-center gap-2 px-4 md:px-6",
        minimal
          ? "h-auto justify-end pt-6 pb-3"
          : "h-14 justify-between border-b",
        "bg-background/95 backdrop-blur-sm supports-backdrop-filter:bg-background/50"
      )}
    >
      {!minimal && (
        <>
          <DecorIcon className="hidden md:block" position="bottom-left" />
          <div className="flex items-center gap-3">
            <CustomSidebarTrigger />
            <Separator
              className="mr-2 h-4 data-[orientation=vertical]:self-center"
              orientation="vertical"
            />
            <AppBreadcrumbs />
          </div>
        </>
      )}

      <div className="flex items-center gap-2.5">
        <CommandPaletteTrigger />
        <AiDrawerTrigger />
        <Separator
          className="h-4 data-[orientation=vertical]:self-center"
          orientation="vertical"
        />
        <NavUser />
      </div>
    </header>
  );
}
