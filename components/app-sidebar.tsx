"use client";

import Link from "next/link";
import { TieLogo } from "@/components/brand/tie-logo";
import { cn } from "@/lib/utils";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { footerNavLinks, navGroups } from "@/components/app-shared";
import { NavGroup } from "@/components/nav-group";

export function AppSidebar() {
  return (
    <Sidebar
      className={cn(
        "*:data-[slot=sidebar-inner]:bg-background",
        "**:data-[slot=sidebar-menu-button]:font-medium",
        "**:data-[slot=sidebar-menu-button]:data-active:font-semibold",
        "**:data-[slot=sidebar-menu-button]:[&>span]:text-foreground/80",
        "**:data-[slot=sidebar-menu-button]:data-active:[&>span]:text-foreground",
        "**:data-[slot=sidebar-group-label]:font-semibold"
      )}
      collapsible="icon"
      variant="sidebar"
    >
      <SidebarHeader className="h-14 justify-center border-b px-2">
        <SidebarMenuButton
          tooltip="BagChase"
          className="group-data-[collapsible=icon]:p-1.5!"
          render={<Link href="/" />}
        >
          <TieLogo
            className="size-5! shrink-0 text-primary"
            strokeWidth={1.85}
          />
          <span className="text-base font-semibold tracking-tight text-foreground!">
            BagChase
          </span>
        </SidebarMenuButton>
      </SidebarHeader>

      <SidebarContent>
        {navGroups.map((group, index) => (
          <NavGroup key={`sidebar-group-${index}`} {...group} />
        ))}
      </SidebarContent>

      <SidebarFooter className="gap-0 p-0">
        {footerNavLinks.length > 0 && (
          <SidebarMenu className="border-t p-2">
            {footerNavLinks.map((item) => (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton
                  className="text-muted-foreground"
                  isActive={item.isActive}
                  size="sm"
                  tooltip={item.title}
                  render={<Link href={item.path ?? "#"} />}
                >
                  {item.icon}
                  <span>{item.title}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        )}
        <div className="border-t px-4 pt-3 pb-2.5 transition-opacity group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:opacity-0">
          <p className="text-nowrap text-[10px] font-medium text-muted-foreground">
            © 2026 BagChase
          </p>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
