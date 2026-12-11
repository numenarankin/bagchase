"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import {
  LogIn01,
  LogOut01,
  Moon01,
  Settings01,
  Stars01,
  Sun,
} from "@untitledui/icons";
import { useUserSession } from "@/components/user-session-provider";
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
  if (parts.length === 0) return "BC";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function NavUser({
  name: nameProp,
  email: emailProp,
  avatarUrl: avatarUrlProp,
}: NavUserProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const { user, configured, hydrated, signingOut, signOut } = useUserSession();

  const resolvedName =
    nameProp ??
    user?.fullName ??
    (!configured && hydrated ? "Local Preview" : "BagChase Account");
  const resolvedEmail =
    emailProp ??
    user?.email ??
    (!configured && hydrated
      ? "Supabase not configured"
      : hydrated
        ? "Not signed in"
        : "Loading session…");
  const resolvedAvatarUrl =
    avatarUrlProp !== undefined ? avatarUrlProp : (user?.avatarUrl ?? null);

  const initials = getInitials(resolvedName);
  const isAuthenticated = Boolean(user);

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
          {resolvedAvatarUrl && (
            <AvatarImage src={resolvedAvatarUrl} className="rounded-md" />
          )}
          <AvatarFallback className="rounded-md bg-secondary font-mono text-[11px] font-medium tracking-tight text-foreground/85">
            {initials}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <div className="flex items-center gap-3 px-1.5 py-1.5">
          <Avatar className="size-9 rounded-md after:rounded-md">
            {resolvedAvatarUrl && (
              <AvatarImage src={resolvedAvatarUrl} className="rounded-md" />
            )}
            <AvatarFallback className="rounded-md bg-secondary font-mono text-xs font-medium tracking-tight text-foreground/85">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-foreground">
              {resolvedName}
            </div>
            <div className="truncate text-xs text-muted-foreground">
              {resolvedEmail}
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
          {isAuthenticated && user && !user.onboardingCompleted && (
            <DropdownMenuItem
              className="w-full cursor-pointer"
              render={<Link href="/onboarding" />}
            >
              <Stars01 strokeWidth={1.6} />
              Resume onboarding
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className="w-full cursor-pointer"
            render={<Link href="/settings" />}
          >
            <Settings01 strokeWidth={1.6} />
            Settings
          </DropdownMenuItem>
          {isAuthenticated ? (
            <DropdownMenuItem
              className="w-full cursor-pointer"
              variant="destructive"
              disabled={signingOut}
              onClick={() => void signOut()}
            >
              <LogOut01 strokeWidth={1.6} />
              {signingOut ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className="w-full cursor-pointer"
              render={<Link href="/auth" />}
            >
              <LogIn01 strokeWidth={1.6} />
              Sign in
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
