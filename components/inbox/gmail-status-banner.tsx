"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  LinkIcon,
  Loader2Icon,
  MailIcon,
  XIcon,
} from "lucide-react";
import type { GmailHealthView, GmailPermissionScope } from "@/lib/gmail/types";

export interface GmailCallbackNotice {
  tone: "success" | "error";
  message: string;
}

export function GmailStatusBanner({
  gmail,
  authenticated,
  setupReason,
  callbackNotice,
  onDismissCallbackNotice,
}: {
  gmail: GmailHealthView;
  authenticated: boolean;
  setupReason?: string | null;
  callbackNotice?: GmailCallbackNotice | null;
  onDismissCallbackNotice?: () => void;
}) {
  const [connecting, setConnecting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function handleConnect(scope: GmailPermissionScope = "full-send") {
    setConnecting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/gmail/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permissionScope: scope,
          dailySendLimit: gmail.dailySendLimit || 20,
          returnTo: "/inbox",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        redirectUrl?: string;
        authUrl?: string;
        error?: string;
      };
      const targetUrl = data.redirectUrl || data.authUrl;
      if (res.ok && targetUrl) {
        window.location.assign(targetUrl);
        return;
      }
      setFeedback(
        data.error ||
          `Could not start Gmail OAuth (HTTP ${res.status}). Check COMPOSIO_API_KEY in .env.local or configure Gmail in Settings.`
      );
    } catch {
      setFeedback("Network error reaching /api/integrations/gmail/connect.");
    } finally {
      setConnecting(false);
    }
  }

  const callbackStrip = callbackNotice ? (
    <div
      role={callbackNotice.tone === "error" ? "alert" : "status"}
      className={
        callbackNotice.tone === "error"
          ? "flex flex-wrap items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive"
          : "flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-700 dark:text-emerald-300"
      }
    >
      <span className="inline-flex items-center gap-2">
        {callbackNotice.tone === "error" ? (
          <AlertTriangleIcon className="size-3.5 shrink-0" />
        ) : (
          <CheckCircle2Icon className="size-3.5 shrink-0" />
        )}
        <span>{callbackNotice.message}</span>
      </span>
      {onDismissCallbackNotice ? (
        <button
          type="button"
          onClick={onDismissCallbackNotice}
          aria-label="Dismiss Gmail status notice"
          className="cursor-pointer opacity-75 hover:opacity-100"
        >
          <XIcon className="size-3.5" />
        </button>
      ) : null}
    </div>
  ) : null;

  if (setupReason) {
    return (
      <>
        {callbackStrip}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-900 dark:text-amber-200">
          <span className="inline-flex items-center gap-2">
            <AlertTriangleIcon className="size-3.5 shrink-0" />
            <span>{setupReason}</span>
          </span>
          <Link
            href="/settings?tab=gmail"
            className="font-mono text-[10px] font-medium uppercase tracking-wider underline"
          >
            Open Settings
          </Link>
        </div>
      </>
    );
  }

  if (!authenticated) {
    return (
      <>
        {callbackStrip}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
          <span>Sign in to sync Gmail, review your Outbound Queue, and track replies.</span>
          <Link
            href="/auth"
            className="font-mono text-[10px] font-medium uppercase tracking-wider text-primary hover:underline"
          >
            Sign in
          </Link>
        </div>
      </>
    );
  }

  if (gmail.status === "connected" && gmail.permissionScope === "full-send") {
    return callbackStrip;
  }

  if (gmail.status === "connected" && gmail.permissionScope !== "full-send") {
    return (
      <>
        {callbackStrip}
        <div className="border-b border-primary/25 bg-primary/5 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-foreground/90">
              <MailIcon className="size-3.5 shrink-0 text-primary" />
              <span>
                Gmail connected ({gmail.externalEmail ?? "active"}) in{" "}
                <strong className="font-medium">{gmail.permissionScope}</strong> mode.
                Upgrade to Full Send to dispatch Outbound Queue &amp; replies directly.
              </span>
            </div>
            <button
              type="button"
              disabled={connecting}
              onClick={() => handleConnect("full-send")}
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-2.5 font-mono text-[10px] font-medium uppercase tracking-wider text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {connecting ? (
                <Loader2Icon className="size-3 animate-spin" />
              ) : (
                <LinkIcon className="size-3" />
              )}
              {connecting ? "Connecting…" : "Upgrade to Send"}
            </button>
          </div>
          {feedback ? (
            <div
              role="alert"
              className="mt-2 flex items-center justify-between gap-2 rounded-sm border border-destructive/35 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
            >
              <span>{feedback}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Dismiss error"
                className="cursor-pointer opacity-75 hover:opacity-100"
              >
                <XIcon className="size-3" />
              </button>
            </div>
          ) : null}
        </div>
      </>
    );
  }

  const isReauth = gmail.status === "reauth_required" || gmail.status === "error";

  return (
    <>
      {callbackStrip}
      <div
        className={
          isReauth
            ? "border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-foreground"
            : "border-b border-border/60 bg-muted/35 px-4 py-2 text-xs text-foreground"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {isReauth ? (
              <AlertTriangleIcon className="size-3.5 shrink-0 text-destructive" />
            ) : (
              <MailIcon className="size-3.5 shrink-0 text-primary" />
            )}
            <span className="min-w-0">
              {isReauth
                ? gmail.lastError
                  ? `Gmail needs reconnection: ${gmail.lastError}`
                  : "Your Gmail session expired or needs reconnection. Pending multi-touch sequences are safely paused until you reconnect."
                : gmail.composioConfigured
                  ? "Connect Gmail via Composio to sync replies, auto-stop sequences, and send from your personal inbox."
                  : "Add COMPOSIO_API_KEY in .env.local to connect Gmail via Composio, or manage integration settings."}
            </span>
          </div>

          <button
            type="button"
            disabled={connecting}
            onClick={() => handleConnect("full-send")}
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-2.5 font-mono text-[10px] font-medium uppercase tracking-wider text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {connecting ? (
              <Loader2Icon className="size-3 animate-spin" />
            ) : (
              <LinkIcon className="size-3" />
            )}
            {connecting
              ? "Connecting…"
              : isReauth
                ? "Reconnect Gmail"
                : "Connect Gmail"}
          </button>
        </div>

        {feedback ? (
          <div
            role="alert"
            className="mt-2 flex items-center justify-between gap-2 rounded-sm border border-destructive/35 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
          >
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Dismiss error"
              className="cursor-pointer opacity-75 hover:opacity-100"
            >
              <XIcon className="size-3" />
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}
