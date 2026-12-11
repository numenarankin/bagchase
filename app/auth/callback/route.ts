import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getEnv, isSupabaseConfigured } from "@/lib/env";
import { isEmailWhitelisted } from "@/lib/auth/whitelist";

function sanitizeNextPath(next: string | null): string {
  if (!next) return "/";
  const trimmed = next.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "https://bagchase.local");
    if (parsed.origin !== "https://bagchase.local") {
      return "/";
    }
    if (parsed.pathname === "/auth" || parsed.pathname.startsWith("/auth/")) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

function getRequestOrigin(request: NextRequest): string {
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const forwardedProto =
    request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase() ?? "https";

  if (
    forwardedHost &&
    process.env.NODE_ENV !== "development" &&
    (forwardedProto === "http" || forwardedProto === "https")
  ) {
    try {
      const expectedHost = new URL(getEnv().appUrl).host.toLowerCase();
      if (forwardedHost === expectedHost) {
        return `${forwardedProto}://${forwardedHost}`;
      }
    } catch {
      // Fall back to request.nextUrl.origin if appUrl cannot be parsed
    }
  }
  return request.nextUrl.origin;
}

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request);
  const { searchParams } = request.nextUrl;

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(
      `${origin}/auth?error=${encodeURIComponent("Supabase is not configured yet.")}`
    );
  }

  const oauthError = searchParams.get("error");
  const oauthErrorDescription = searchParams.get("error_description");
  if (oauthError) {
    return NextResponse.redirect(
      `${origin}/auth?error=${encodeURIComponent(oauthErrorDescription || oauthError)}`
    );
  }

  const { supabaseUrl, supabaseAnonKey } = getEnv();
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.redirect(
      `${origin}/auth?error=${encodeURIComponent("Authentication service unavailable.")}`
    );
  }

  const cookieMap = new Map(
    request.cookies.getAll().map((cookie) => [cookie.name, cookie.value])
  );
  const pendingCookies: Array<{
    name: string;
    value: string;
    options?: Parameters<NextResponse["cookies"]["set"]>[2];
  }> = [];

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return Array.from(cookieMap.entries()).map(([name, value]) => ({
          name,
          value,
        }));
      },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) {
          if (cookie.value === "" || cookie.options?.maxAge === 0) {
            cookieMap.delete(cookie.name);
          } else {
            cookieMap.set(cookie.name, cookie.value);
          }
          const existingIndex = pendingCookies.findIndex(
            (item) => item.name === cookie.name
          );
          if (existingIndex >= 0) {
            pendingCookies[existingIndex] = cookie;
          } else {
            pendingCookies.push(cookie);
          }
        }
      },
    },
  });

  function redirectWithCookies(url: string): NextResponse {
    const response = NextResponse.redirect(url);
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, options);
    }
    return response;
  }

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const otpType = searchParams.get("type") as EmailOtpType | null;
  const safeNext = sanitizeNextPath(searchParams.get("next"));

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return redirectWithCookies(`${origin}/auth?error=callback_failed`);
    }
  } else if (tokenHash && otpType) {
    const { error } = await supabase.auth.verifyOtp({
      type: otpType,
      token_hash: tokenHash,
    });
    if (error) {
      return redirectWithCookies(`${origin}/auth?error=callback_failed`);
    }
  } else {
    return NextResponse.redirect(`${origin}/auth?error=missing_code`);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return redirectWithCookies(`${origin}/auth?error=callback_failed`);
  }

  // Enforce invite-only email whitelist before granting workspace access (covers OAuth & OTP)
  if (!(await isEmailWhitelisted(user.email))) {
    await supabase.auth.signOut();
    return redirectWithCookies(`${origin}/auth?error=invite_only`);
  }

  let onboardingCompleted = user.user_metadata?.onboarding_completed === true;
  if (!onboardingCompleted) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarding_completed_at")
      .eq("id", user.id)
      .maybeSingle();

    onboardingCompleted = Boolean(profile?.onboarding_completed_at);
  }

  const destination = onboardingCompleted ? safeNext : "/onboarding";
  return redirectWithCookies(`${origin}${destination}`);
}
