"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "@untitledui/icons";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";
import type { SidebarNavGroup } from "@/components/app-shared";

/** The item's tag ("Beta"), hidden with the labels when the sidebar collapses to icons. */
function NavBadge({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <Badge
      variant="secondary"
      className="-ml-1 px-1.5 py-0 text-[10px] leading-4 font-semibold text-muted-foreground group-data-[collapsible=icon]:hidden group-data-active/menu-button:bg-background group-data-active/menu-button:text-foreground"
    >
      {text}
    </Badge>
  );
}

/**
 * Whether a nav path matches the current route. The home route ("/") only
 * matches exactly; every other route also matches its nested sub-routes.
 */
function isPathActive(pathname: string, path?: string): boolean {
  if (!path) return false;
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(`${path}/`);
}

export function NavGroup({ label, items }: SidebarNavGroup) {
  const pathname = usePathname();

  return (
    <SidebarGroup>
      {label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarMenu>
        {items.map((item) => {
          const subActive = item.subItems?.some((i) =>
            isPathActive(pathname, i.path)
          );
          const itemActive = isPathActive(pathname, item.path) || subActive;

          return (
            <Collapsible
              className="group/collapsible"
              defaultOpen={itemActive}
              key={item.title}
              render={<SidebarMenuItem />}
            >
              {item.subItems?.length ? (
                <>
                  <CollapsibleTrigger
                    render={
                      <SidebarMenuButton
                        isActive={itemActive}
                        tooltip={item.title}
                      />
                    }
                  >
                    {item.icon}
                    <span>{item.title}</span>
                    <ChevronRight
                      className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"
                      strokeWidth={1.6}
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub>
                      {item.subItems.map((subItem) => (
                        <SidebarMenuSubItem key={subItem.title}>
                          <SidebarMenuSubButton
                            isActive={isPathActive(pathname, subItem.path)}
                            render={<Link href={subItem.path ?? "#"} />}
                          >
                            {subItem.icon}
                            <span>{subItem.title}</span>
                            <NavBadge text={subItem.badge} />
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      ))}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </>
              ) : (
                <SidebarMenuButton
                  isActive={itemActive}
                  tooltip={item.title}
                  render={<Link href={item.path ?? "#"} />}
                >
                  {item.icon}
                  <span>{item.title}</span>
                  <NavBadge text={item.badge} />
                </SidebarMenuButton>
              )}
            </Collapsible>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}
