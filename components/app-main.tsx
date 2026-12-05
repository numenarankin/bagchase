"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Main content wrapper. Uses comfortable `px-4` padding on mobile and aligns
 * flush with the topbar's breadcrumb icon on desktop (`md:px-[85px]`):
 *   px-6 (24) + trigger (28) + gap-3 (12) + separator (1) + mr-2 (8) + gap-3 (12) = 85px
 */
export function AppMain({
  children,
  fullBleed: fullBleedProp = false,
}: {
  children: React.ReactNode;
  fullBleed?: boolean;
}) {
  const pathname = usePathname();
  const fullBleed =
    fullBleedProp ||
    pathname === "/orion" ||
    pathname === "/pipeline" ||
    pathname === "/jobs" ||
    pathname === "/network" ||
    pathname === "/inbox";

  if (fullBleed) {
    return (
      <div className="flex h-[calc(100svh-3.5rem)] min-h-0 flex-col overflow-hidden">
        {children}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex w-full flex-1 flex-col px-4 py-4 md:px-[85px] md:py-6"
      )}
    >
      {children}
    </div>
  );
}
