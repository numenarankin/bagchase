"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import {
  LogOut01,
  Moon01,
  Settings01,
  Sun,
} from "@untitledui/icons";
import { CANDIDATE_PROFILE } from "@/lib/bagchase/canonical";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface NavUserProps {
  name?: string;
  email?: string;
  avatarUrl?: string | null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return CANDIDATE_PROFILE.initials;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function NavUser({
  name = CANDIDATE_PROFILE.name,
  email = CANDIDATE_PROFILE.email,
  avatarUrl,
}: NavUserProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const initials = getInitials(name);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Account menu"
            className="cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          />
        }
      >
        <Avatar className="size-8 rounded-md after:rounded-md">
          {avatarUrl && (
            <AvatarImage src={avatarUrl} className="rounded-md" />
          )}
          <AvatarFallback className="rounded-md bg-secondary font-mono text-[11px] font-medium tracking-tight text-foreground/85">
            {initials}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <div className="flex items-center gap-3 px-1.5 py-1.5">
          <Avatar className="size-9 rounded-md after:rounded-md">
            {avatarUrl && (
              <AvatarImage src={avatarUrl} className="rounded-md" />
            )}
            <AvatarFallback className="rounded-md bg-secondary font-mono text-xs font-medium tracking-tight text-foreground/85">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">{name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {email}
            </div>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            className="w-full cursor-pointer"
            onClick={() =>
              setTheme(resolvedTheme === "dark" ? "light" : "dark")
            }
          >
            {resolvedTheme === "dark" ? (
              <Sun strokeWidth={1.6} />
            ) : (
              <Moon01 strokeWidth={1.6} />
            )}
            {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="w-full cursor-pointer"
            render={<Link href="/settings" />}
          >
            <Settings01 strokeWidth={1.6} />
            Settings
          </DropdownMenuItem>
          <DropdownMenuItem
            className="w-full cursor-pointer"
            variant="destructive"
          >
            <LogOut01 strokeWidth={1.6} />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
