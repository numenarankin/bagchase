"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangleIcon, LinkIcon, Loader2Icon, MailIcon } from "lucide-react";
import type { GmailHealthView, GmailPermissionScope } from "@/lib/gmail/types";

export function GmailStatusBanner({
  gmail,
  authenticated,
  setupReason,
}: {
  gmail: GmailHealthView;
  authenticated: boolean;
  setupReason?: string | null;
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
          "Could not start Gmail OAuth. Add COMPOSIO_API_KEY in .env.local or configure Gmail in Settings."
      );
    } catch {
      setFeedback("Network error reaching /api/integrations/gmail/connect.");
    } finally {
      setConnecting(false);
    }
  }

  if (setupReason) {
    return (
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
    );
  }

  if (!authenticated) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
        <span>Sign in to sync Gmail, review your Outbound Queue, and track replies.</span>
        <Link
          href="/auth"
          className="font-mono text-[10px] font-medium uppercase tracking-wider text-primary hover:underline"
        >
          Sign in
        </Link>
      </div>
    );
  }

  if (gmail.status === "connected" && gmail.permissionScope === "full-send") {
    return null;
  }

  if (gmail.status === "connected" && gmail.permissionScope !== "full-send") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/25 bg-primary/5 px-4 py-2 text-xs">
        <div className="flex items-center gap-2 text-foreground/90">
          <MailIcon className="size-3.5 shrink-0 text-primary" />
          <span>
            Gmail connected ({gmail.externalEmail ?? "active"}) in{" "}
            <strong className="font-medium">{gmail.permissionScope}</strong> mode.
            Upgrade to Full Send to dispatch Outbound Queue &amp; replies directly.
          </span>
        </div>
        <div className="flex items-center gap-2">
          {feedback ? (
            <span className="text-[11px] text-destructive">{feedback}</span>
          ) : null}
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
            Upgrade to Send
          </button>
        </div>
      </div>
    );
  }

  const isReauth = gmail.status === "reauth_required" || gmail.status === "error";

  return (
    <div
      className={
        isReauth
          ? "flex flex-wrap items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-foreground"
          : "flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/35 px-4 py-2 text-xs text-foreground"
      }
    >
      <div className="flex items-center gap-2">
        {isReauth ? (
          <AlertTriangleIcon className="size-3.5 shrink-0 text-destructive" />
        ) : (
          <MailIcon className="size-3.5 shrink-0 text-primary" />
        )}
        <span>
          {isReauth
            ? "Your Gmail session expired or needs reconnection. Pending multi-touch sequences are safely paused until you reconnect."
            : gmail.composioConfigured
              ? "Connect Gmail via Composio to sync replies, auto-stop sequences, and send from your personal inbox."
              : "Add COMPOSIO_API_KEY in .env.local to connect Gmail via Composio, or manage integration settings."}
        </span>
      </div>

      <div className="flex items-center gap-2">
        {feedback ? (
          <span className="text-[11px] text-destructive">{feedback}</span>
        ) : null}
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
          {isReauth ? "Reconnect Gmail" : "Connect Gmail"}
        </button>
      </div>
    </div>
  );
}
