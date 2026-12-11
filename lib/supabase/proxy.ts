import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import {
  isEmailWhitelistedSync,
  isEnvWhitelistActive,
} from "@/lib/auth/whitelist-sync";

const PUBLIC_AUTH_PREFIXES = ["/auth"];
const BYPASS_API_PREFIXES = [
  "/api/cron/",
  "/api/webhooks/",
  "/api/health",
  "/api/integrations/gmail/callback",
  "/api/integrations/gmail/oauth/callback",
];

function isPublicAuthPath(pathname: string): boolean {
  return PUBLIC_AUTH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function isBypassApiPath(pathname: string): boolean {
  return BYPASS_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
}

function copyResponseCookies(source: NextResponse, target: NextResponse): NextResponse {
  for (const cookie of source.cookies.getAll()) {
    target.cookies.set(cookie);
  }
  return target;
}

function redirectWithCookies(
  url: URL,
  source: NextResponse,
  status: 302 | 303 | 307 | 308 = 307
): NextResponse {
  return copyResponseCookies(source, NextResponse.redirect(url, status));
}

/**
 * Next.js 16 Proxy session manager for Supabase Auth (`@supabase/ssr`).
 *
 * - Gracefully passes through when `NEXT_PUBLIC_SUPABASE_URL` or
 *   `NEXT_PUBLIC_SUPABASE_ANON_KEY` is not yet configured (prevents bricking
 *   dev/build before `.env.local` is populated).
 * - Refreshes auth cookies on every matched request via authoritative `getUser()`.
 * - Protects app pages and `/api/*` routes once Supabase is configured.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;

  // Always bypass cron jobs, webhooks, and OAuth callbacks (they run their own auth)
  if (isBypassApiPath(pathname)) {
    return NextResponse.next({ request });
  }

  const { supabaseUrl, supabaseAnonKey } = getEnv();
  if (!supabaseUrl || !supabaseAnonKey) {
    // Allow browsing cleanly before Supabase env vars are configured.
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        supabaseResponse = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  // Authoritative JWT verification on the server (never trust getSession() alone)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isAuthRoute = isPublicAuthPath(pathname);
  const isApiRoute = pathname.startsWith("/api/");
  const isOnboardingRoute =
    pathname === "/onboarding" || pathname.startsWith("/onboarding/");

  if (!user) {
    if (isAuthRoute) {
      return supabaseResponse;
    }

    if (isApiRoute) {
      return copyResponseCookies(
        supabaseResponse,
        NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      );
    }

    const authUrl = request.nextUrl.clone();
    authUrl.pathname = "/auth";
    const nextTarget = `${pathname}${search}`;
    authUrl.search = nextTarget && nextTarget !== "/" ? `?next=${encodeURIComponent(nextTarget)}` : "";
    return redirectWithCookies(authUrl, supabaseResponse, 307);
  }

  // Let auth callback handle its own code exchange & whitelist verification
  if (pathname === "/auth/callback") {
    return supabaseResponse;
  }

  // Defense-in-depth email whitelist gate when ALLOWED_SIGNUP_EMAILS is configured
  if (isEnvWhitelistActive() && !isEmailWhitelistedSync(user.email)) {
    await supabase.auth.signOut();

    if (isApiRoute) {
      return copyResponseCookies(
        supabaseResponse,
        NextResponse.json(
          { error: "Forbidden: invite-only workspace" },
          { status: 403 }
        )
      );
    }

    if (
      pathname === "/auth" &&
      request.nextUrl.searchParams.get("error") === "invite_only"
    ) {
      return supabaseResponse;
    }

    const authUrl = request.nextUrl.clone();
    authUrl.pathname = "/auth";
    authUrl.search = "?error=invite_only";
    return redirectWithCookies(authUrl, supabaseResponse, 307);
  }

  // Authenticated, whitelisted user: let API routes & password update pass through with refreshed cookies
  if (isApiRoute || pathname === "/auth/update-password") {
    return supabaseResponse;
  }

  // Check onboarding completion (fast JWT metadata check first, DB fallback)
  let onboardingCompleted = user.user_metadata?.onboarding_completed === true;
  if (!onboardingCompleted) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarding_completed_at")
      .eq("id", user.id)
      .maybeSingle();

    onboardingCompleted = Boolean(profile?.onboarding_completed_at);
  }

  if (!onboardingCompleted && !isOnboardingRoute) {
    const onboardingUrl = request.nextUrl.clone();
    onboardingUrl.pathname = "/onboarding";
    onboardingUrl.search = "";
    return redirectWithCookies(onboardingUrl, supabaseResponse, 307);
  }

  if (onboardingCompleted && isAuthRoute) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.search = "";
    return redirectWithCookies(homeUrl, supabaseResponse, 307);
  }

  return supabaseResponse;
}
