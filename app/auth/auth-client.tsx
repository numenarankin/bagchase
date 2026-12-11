"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { TieLogo } from "@/components/brand/tie-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import {
  resetPasswordAction,
  sendMagicLinkAction,
  signInWithGoogleAction,
  signInWithPasswordAction,
  signUpWithPasswordAction,
} from "@/app/auth/actions";

type AuthMode = "signin" | "signup" | "magic";

export interface AuthClientProps {
  supabaseConfigured: boolean;
  nextPath?: string;
  initialError?: string;
  initialMessage?: string;
}

const ERROR_MESSAGES: Record<string, string> = {
  callback_failed:
    "Your sign-in link expired or was already used. Please request a fresh link or sign in with password.",
  missing_code:
    "The authentication callback was missing its verification code. Please try signing in again.",
  supabase_not_configured:
    "Supabase environment variables are not configured yet.",
  invite_only:
    "BagChase is currently invite-only. Ask the workspace owner to add your email to the access list.",
};

function resolveErrorText(raw?: string): string | null {
  if (!raw) return null;
  return ERROR_MESSAGES[raw] ?? raw;
}

export function AuthClient({
  supabaseConfigured,
  nextPath,
  initialError,
  initialMessage,
}: AuthClientProps) {
  const [mode, setMode] = React.useState<AuthMode>("signin");
  const [showReset, setShowReset] = React.useState(false);

  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");

  const [error, setError] = React.useState<string | null>(
    resolveErrorText(initialError)
  );
  const [notice, setNotice] = React.useState<string | null>(
    initialMessage ?? null
  );
  const [isPending, startTransition] = React.useTransition();
  const [isGooglePending, startGoogleTransition] = React.useTransition();

  function clearFeedback() {
    setError(null);
    setNotice(null);
  }

  function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    clearFeedback();
    startTransition(async () => {
      const res = await signInWithPasswordAction({
        email,
        password,
        next: nextPath,
      });
      if (res && !res.ok) {
        setError(res.error ?? "Unable to sign in.");
      }
    });
  }

  function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    clearFeedback();
    startTransition(async () => {
      const res = await signUpWithPasswordAction({
        fullName,
        email,
        password,
      });
      if (res) {
        if (!res.ok) {
          setError(res.error ?? "Unable to create account.");
        } else if (res.message) {
          setNotice(res.message);
        }
      }
    });
  }

  function handleMagicLink(e: React.FormEvent) {
    e.preventDefault();
    clearFeedback();
    startTransition(async () => {
      const res = await sendMagicLinkAction({
        email,
        next: nextPath,
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to send magic link.");
      } else if (res.message) {
        setNotice(res.message);
      }
    });
  }

  function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    clearFeedback();
    startTransition(async () => {
      const res = await resetPasswordAction({ email });
      if (!res.ok) {
        setError(res.error ?? "Unable to send password reset email.");
      } else if (res.message) {
        setNotice(res.message);
        setShowReset(false);
      }
    });
  }

  function handleGoogleSignIn() {
    clearFeedback();
    startGoogleTransition(async () => {
      const res = await signInWithGoogleAction(nextPath);
      if (res && !res.ok) {
        setError(res.error ?? "Unable to start Google sign-in.");
      }
    });
  }

  const busy = isPending || isGooglePending;

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center space-y-2 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg border border-border/70 bg-card px-3 py-1.5 transition-colors hover:bg-muted/50"
          >
            <TieLogo className="size-4 text-primary" strokeWidth={1.9} />
            <span className="text-sm font-semibold tracking-tight text-foreground">
              BagChase
            </span>
          </Link>
          <p className="font-mono text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
            Agentic GTM Job-Search CRM
          </p>
        </div>

        {/* Setup-Required Notice when .env.local lacks Supabase keys */}
        {!supabaseConfigured && (
          <div
            role="status"
            className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <div className="space-y-2">
                <p className="font-medium text-foreground">
                  Supabase setup required to enable sign-in
                </p>
                <p className="leading-relaxed text-muted-foreground">
                  Add{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    NEXT_PUBLIC_SUPABASE_URL
                  </code>{" "}
                  and{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    NEXT_PUBLIC_SUPABASE_ANON_KEY
                  </code>{" "}
                  to <code className="font-mono text-[11px]">.env.local</code>{" "}
                  to activate live accounts and multi-tenant RLS.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    render={<Link href="/onboarding" />}
                  >
                    Preview Onboarding
                    <ArrowRight className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    render={<Link href="/" />}
                  >
                    Continue to Workspace
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Main Auth Card */}
        <div className="rounded-xl border border-border/80 bg-card p-6 shadow-sm">
          <div className="mb-5 space-y-1">
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              {showReset
                ? "Reset your password"
                : mode === "signin"
                  ? "Welcome back"
                  : mode === "signup"
                    ? "Create your workspace"
                    : "Sign in with a magic link"}
            </h1>
            <p className="text-xs text-muted-foreground">
              {showReset
                ? "Enter the email associated with your BagChase account."
                : mode === "signin"
                  ? "Sign in to your personal job-search pipeline and outbound queue."
                  : mode === "signup"
                    ? "Start with your Dream Job prompt and calibrate your search in 6 quick steps."
                    : "We'll email you a one-click sign-in link—no password required."}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-600 dark:text-emerald-300"
            >
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
              <span className="leading-relaxed">{notice}</span>
            </div>
          )}

          {showReset ? (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="reset-email"
                  className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
                >
                  Email address
                </label>
                <Input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@domain.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy || !supabaseConfigured}
                />
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="submit"
                  className="flex-1"
                  disabled={busy || !supabaseConfigured}
                >
                  {isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Mail className="size-4" />
                  )}
                  Send reset link
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setShowReset(false);
                    clearFeedback();
                  }}
                >
                  Back
                </Button>
              </div>
            </form>
          ) : (
            <Tabs
              value={mode}
              onValueChange={(val) => {
                setMode(val as AuthMode);
                clearFeedback();
              }}
              className="w-full"
            >
              <TabsList className="mb-4 grid w-full grid-cols-3">
                <TabsTrigger value="signin">Sign in</TabsTrigger>
                <TabsTrigger value="signup">Sign up</TabsTrigger>
                <TabsTrigger value="magic">Magic link</TabsTrigger>
              </TabsList>

              <TabsContent value="signin">
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="signin-email"
                      className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
                    >
                      Email
                    </label>
                    <Input
                      id="signin-email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="you@domain.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={busy || !supabaseConfigured}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="signin-password"
                        className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setShowReset(true);
                          clearFeedback();
                        }}
                        className="text-[11px] text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <Input
                      id="signin-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={busy || !supabaseConfigured}
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    disabled={busy || !supabaseConfigured}
                  >
                    {isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <KeyRound className="size-4" />
                    )}
                    Sign in
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="signup">
                <form onSubmit={handleSignUp} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-name"
                      className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
                    >
                      Full name
                    </label>
                    <Input
                      id="signup-name"
                      type="text"
                      autoComplete="name"
                      required
                      placeholder="Jordan Taylor"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      disabled={busy || !supabaseConfigured}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-email"
                      className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
                    >
                      Email
                    </label>
                    <Input
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="you@domain.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={busy || !supabaseConfigured}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-password"
                      className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
                    >
                      Password
                    </label>
                    <Input
                      id="signup-password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      placeholder="Minimum 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={busy || !supabaseConfigured}
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    disabled={busy || !supabaseConfigured}
                  >
                    {isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Sparkles className="size-4" />
                    )}
                    Create account
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="magic">
                <form onSubmit={handleMagicLink} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="magic-email"
                      className="block font-mono text-[10px] tracking-widest text-muted-foreground uppercase"
                    >
                      Email
                    </label>
                    <Input
                      id="magic-email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="you@domain.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={busy || !supabaseConfigured}
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    disabled={busy || !supabaseConfigured}
                  >
                    {isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Mail className="size-4" />
                    )}
                    Email me a magic link
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          )}

          {!showReset && (
            <>
              <div className="my-5 flex items-center gap-3">
                <Separator className="flex-1" />
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
                  or
                </span>
                <Separator className="flex-1" />
              </div>

              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                onClick={handleGoogleSignIn}
                disabled={busy || !supabaseConfigured}
              >
                {isGooglePending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <svg
                    className="size-4"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.46-1.7 4.29-5.27 4.29-3.17 0-5.76-2.62-5.76-5.85s2.59-5.85 5.76-5.85c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.07 14.7 3.15 12.17 3.15 7.21 3.15 3.2 7.16 3.2 12.12s4.01 8.97 8.97 8.97c5.18 0 8.61-3.64 8.61-8.77 0-.59-.06-1.04-.14-1.22Z"
                    />
                  </svg>
                )}
                Continue with Google
              </Button>
              <p className="mt-2.5 text-center text-[11px] leading-relaxed text-muted-foreground">
                Signs you into BagChase. Gmail inbox sync &amp; sending are
                connected separately in onboarding or Settings with your chosen
                permissions.
              </p>
            </>
          )}
        </div>

        <p className="text-center font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
          Private workspace · Row-level isolated · Zero Data Retention AI
        </p>
      </div>
    </div>
  );
}
