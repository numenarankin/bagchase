"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { isSupabaseConfigured } from "@/lib/env";
import { INVITE_ONLY_ACTION_ERROR, isEmailWhitelisted } from "@/lib/auth/whitelist";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const AUTH_SITE_URL = "https://bagchase.vercel.app";

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  needsEmailConfirmation?: boolean;
}

const emailSchema = z.string().trim().email("Please enter a valid email address.");

const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Please enter your password."),
  next: z.string().optional(),
});

const signUpSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Please enter your full name.")
    .max(120, "Name is too long."),
  email: emailSchema,
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password is too long."),
});

const magicLinkSchema = z.object({
  email: emailSchema,
  next: z.string().optional(),
});

function sanitizeNextPath(next?: string | null): string {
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

export async function signInWithPasswordAction(input: {
  email: string;
  password: string;
  next?: string;
}): Promise<AuthActionResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error:
        "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.",
    };
  }

  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please check your sign-in details.",
    };
  }

  if (!(await isEmailWhitelisted(parsed.data.email))) {
    return {
      ok: false,
      error: INVITE_ONLY_ACTION_ERROR,
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return { ok: false, error: "Authentication service is unavailable." };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    const msg = error?.message?.toLowerCase() ?? "";
    if (msg.includes("email not confirmed")) {
      return {
        ok: false,
        error: "Please confirm your email address first, or request a magic link.",
      };
    }
    return {
      ok: false,
      error: "Invalid email or password. Please try again.",
    };
  }

  let onboardingCompleted = data.user.user_metadata?.onboarding_completed === true;
  if (!onboardingCompleted) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarding_completed_at")
      .eq("id", data.user.id)
      .maybeSingle();

    onboardingCompleted = Boolean(profile?.onboarding_completed_at);
  }

  if (!onboardingCompleted) {
    redirect("/onboarding");
  }

  redirect(sanitizeNextPath(parsed.data.next));
}

export async function signUpWithPasswordAction(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<AuthActionResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error:
        "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.",
    };
  }

  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please check your registration details.",
    };
  }

  if (!(await isEmailWhitelisted(parsed.data.email))) {
    return {
      ok: false,
      error: INVITE_ONLY_ACTION_ERROR,
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return { ok: false, error: "Authentication service is unavailable." };
  }

  // Whitelisted invite-only users are auto-confirmed via service_role so
  // signup logs straight into /onboarding without relying on Supabase SMTP templates.
  const admin = tryCreateAdminSupabaseClient();
  if (admin) {
    const { error: createError } = await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: {
        full_name: parsed.data.fullName,
      },
    });

    if (createError) {
      const msg = createError.message.toLowerCase();
      if (msg.includes("already") || msg.includes("exists") || msg.includes("registered")) {
        return {
          ok: false,
          error: "An account with this email already exists. Please sign in instead.",
        };
      }
      return {
        ok: false,
        error: createError.message || "Could not create your account. Please try again.",
      };
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (signInError) {
      return {
        ok: false,
        error: "Account created, but automatic sign-in failed. Please sign in with your password.",
      };
    }

    redirect("/onboarding");
  }

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.fullName,
      },
      emailRedirectTo: `${AUTH_SITE_URL}/auth/callback?next=/onboarding`,
    },
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Could not create your account. Please try again.",
    };
  }

  if (data.session) {
    redirect("/onboarding");
  }

  return {
    ok: true,
    needsEmailConfirmation: true,
    message:
      "Account created! Check your inbox for a confirmation link to launch onboarding.",
  };
}

export async function sendMagicLinkAction(input: {
  email: string;
  next?: string;
}): Promise<AuthActionResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error:
        "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.",
    };
  }

  const parsed = magicLinkSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please enter a valid email address.",
    };
  }

  if (!(await isEmailWhitelisted(parsed.data.email))) {
    return {
      ok: false,
      error: INVITE_ONLY_ACTION_ERROR,
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return { ok: false, error: "Authentication service is unavailable." };
  }

  const safeNext = sanitizeNextPath(parsed.data.next);
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      emailRedirectTo: `${AUTH_SITE_URL}/auth/callback?next=${encodeURIComponent(safeNext)}`,
    },
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to send magic link right now. Please try again.",
    };
  }

  return {
    ok: true,
    message: "Magic link sent! Open the link in your email to sign in to BagChase.",
  };
}

export async function signInWithGoogleAction(
  next?: string
): Promise<AuthActionResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error:
        "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.",
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return { ok: false, error: "Authentication service is unavailable." };
  }

  const safeNext = sanitizeNextPath(next);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${AUTH_SITE_URL}/auth/callback?next=${encodeURIComponent(safeNext)}`,
      scopes: "openid email profile",
    },
  });

  if (error || !data.url) {
    return {
      ok: false,
      error: error?.message || "Unable to start Google sign-in.",
    };
  }

  redirect(data.url);
}

export async function resetPasswordAction(input: {
  email: string;
}): Promise<AuthActionResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: "Supabase is not configured yet.",
    };
  }

  const parsed = z.object({ email: emailSchema }).safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please enter a valid email address.",
    };
  }

  if (!(await isEmailWhitelisted(parsed.data.email))) {
    return {
      ok: false,
      error: INVITE_ONLY_ACTION_ERROR,
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return { ok: false, error: "Authentication service is unavailable." };
  }

  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${AUTH_SITE_URL}/auth/callback?next=/settings`,
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("rate") || msg.includes("limit") || msg.includes("seconds")) {
      return {
        ok: false,
        error: "Too many reset requests. Please wait a minute and try again.",
      };
    }
    return {
      ok: false,
      error: "Unable to send password reset email right now. Please try again shortly.",
    };
  }

  return {
    ok: true,
    message:
      "If an account exists for that email, a password reset link is on its way.",
  };
}

export async function signOutAction(): Promise<void> {
  const supabase = await tryCreateServerSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  redirect("/auth");
}
