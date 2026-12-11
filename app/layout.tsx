import { Suspense } from "react";
import type { Metadata } from "next";
import { Figtree, Geist_Mono } from "next/font/google";
import { connection } from "next/server";

import { AppShell } from "@/components/app-shell";
import { ThemeProvider } from "@/components/theme-provider";
import {
  UserSessionProvider,
  UserSessionSync,
  type SessionUserProfile,
} from "@/components/user-session-provider";
import { isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    template: "%s | BagChase",
    default: "BagChase",
  },
  description: "Agentic CRM for your personal job search",
};

/**
 * Dynamic request-time session hydrator wrapped inside `<Suspense fallback={null}>`
 * so `RootLayout` stays 100% static under Next.js 16 `cacheComponents: true` &
 * `partialPrefetching: true`.
 */
async function UserSessionHydrator() {
  await connection();

  if (!isSupabaseConfigured()) {
    return (
      <UserSessionSync
        state={{
          configured: false,
          hydrated: true,
          user: null,
        }}
      />
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return (
      <UserSessionSync
        state={{
          configured: false,
          hydrated: true,
          user: null,
        }}
      />
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <UserSessionSync
        state={{
          configured: true,
          hydrated: true,
          user: null,
        }}
      />
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "full_name, reply_to_email, headline, avatar_url, onboarding_completed_at"
    )
    .eq("id", user.id)
    .maybeSingle();

  const metaName = String(
    user.user_metadata?.full_name ?? user.user_metadata?.name ?? ""
  ).trim();

  const hydratedUser: SessionUserProfile = {
    id: user.id,
    fullName:
      profile?.full_name?.trim() ||
      metaName ||
      user.email?.split("@")[0] ||
      "Account",
    email: profile?.reply_to_email?.trim() || user.email || "",
    avatarUrl:
      profile?.avatar_url ??
      (typeof user.user_metadata?.avatar_url === "string"
        ? user.user_metadata.avatar_url
        : null),
    headline: profile?.headline ?? "",
    onboardingCompleted: Boolean(
      profile?.onboarding_completed_at ||
        user.user_metadata?.onboarding_completed === true
    ),
  };

  return (
    <UserSessionSync
      state={{
        configured: true,
        hydrated: true,
        user: hydratedUser,
      }}
    />
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${figtree.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          <UserSessionProvider>
            <Suspense fallback={null}>
              <UserSessionHydrator />
            </Suspense>
            <AppShell>{children}</AppShell>
          </UserSessionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
