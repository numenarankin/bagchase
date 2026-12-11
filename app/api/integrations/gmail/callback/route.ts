import { after, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getEnv, isEncryptionConfigured } from "@/lib/env";
import { getGmailProvider } from "@/lib/gmail/composio-provider";
import { syncGmailForUser } from "@/lib/gmail/sync";
import { verifyStateToken } from "@/lib/security/encryption";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const OAUTH_STATE_COOKIE = "bc_gmail_oauth_state";

interface GmailOAuthState {
  uid: string;
  nonce: string;
  scope?: string;
  returnTo?: string;
}

function buildAppRedirectUrl(
  returnTo: string,
  extraParams?: Record<string, string>
): URL {
  const base = getEnv().appUrl.replace(/\/$/, "");
  const safePath =
    returnTo.startsWith("/") && !returnTo.startsWith("//")
      ? returnTo
      : "/inbox";
  const url = new URL(`${base}${safePath}`);
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      url.searchParams.set(k, v);
    }
  }
  return url;
}

/**
 * GET /api/integrations/gmail/callback
 *
 * Handles redirect back from Composio Connect Link.
 * Verifies CSRF state cookie, resolves the Composio `connectedAccountId` & Gmail profile,
 * updates `connected_integrations`, triggers bounded initial sync via `after()`,
 * and redirects cleanly to `returnTo` using `NEXT_PUBLIC_APP_URL`.
 */
export async function GET(req: Request) {
  const reqUrl = new URL(req.url);
  const stateParam = reqUrl.searchParams.get("state") ?? "";
  const queryAccountId =
    reqUrl.searchParams.get("connectedAccountId") ||
    reqUrl.searchParams.get("connected_account_id") ||
    null;
  const queryStatus = reqUrl.searchParams.get("status");

  let parsedState: GmailOAuthState | null = null;
  if (stateParam) {
    if (isEncryptionConfigured()) {
      parsedState = verifyStateToken<GmailOAuthState>(stateParam);
    } else {
      try {
        parsedState = JSON.parse(
          Buffer.from(stateParam, "base64url").toString("utf8")
        ) as GmailOAuthState;
      } catch {
        parsedState = null;
      }
    }
  }

  const returnTo = parsedState?.returnTo || "/inbox";
  const cookieStore = await cookies();
  const expectedNonce = cookieStore.get(OAUTH_STATE_COOKIE)?.value;

  const clearCookieAndRedirect = (params: Record<string, string>) => {
    const res = NextResponse.redirect(buildAppRedirectUrl(returnTo, params));
    res.cookies.set(OAUTH_STATE_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return res;
  };

  if (queryStatus && queryStatus.toLowerCase() === "failed") {
    return clearCookieAndRedirect({ gmail: "failed" });
  }

  if (!parsedState || !expectedNonce || parsedState.nonce !== expectedNonce) {
    return clearCookieAndRedirect({ gmail: "invalid_state" });
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return clearCookieAndRedirect({ gmail: "setup_required" });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || user.id !== parsedState.uid) {
    return clearCookieAndRedirect({ gmail: "unauthorized" });
  }

  try {
    const provider = getGmailProvider();
    const { data: existing } = await supabase
      .from("connected_integrations")
      .select("external_account_id")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle();

    // Verify ownership strictly via user-scoped & gmail-scoped Composio listing.
    // Never trust an arbitrary connectedAccountId from query params without proof of ownership.
    const statusInfo = await provider.getConnectionStatus(
      user.id,
      queryAccountId ?? null
    );

    const finalAccountId = statusInfo.connectedAccountId;

    if (!statusInfo.connected || !finalAccountId) {
      await supabase
        .from("connected_integrations")
        .upsert(
          {
            user_id: user.id,
            provider: "gmail",
            status: statusInfo.status === "reauth_required" ? "reauth_required" : "error",
            external_account_id:
              statusInfo.connectedAccountId ?? existing?.external_account_id ?? null,
            last_error: statusInfo.error ?? "Gmail authorization did not complete.",
          },
          { onConflict: "user_id,provider" }
        );
      return clearCookieAndRedirect({ gmail: "incomplete" });
    }

    let emailAddress = statusInfo.email ?? null;
    let initialHistoryId: string | null = null;
    try {
      const profile = await provider.getProfile({
        userId: user.id,
        connectedAccountId: finalAccountId,
      });
      emailAddress = profile.emailAddress || emailAddress;
      initialHistoryId = profile.historyId || null;
    } catch {
      // Initial sync will also hydrate profile/historyId
    }

    await supabase
      .from("connected_integrations")
      .upsert(
        {
          user_id: user.id,
          provider: "gmail",
          status: "connected",
          external_account_id: finalAccountId,
          external_email: emailAddress,
          ...(parsedState.scope ? { permission_scope: parsedState.scope } : {}),
          ...(initialHistoryId ? { sync_cursor: initialHistoryId } : {}),
          last_error: null,
        },
        { onConflict: "user_id,provider" }
      );

    // Kick off bounded initial 14-day Gmail sync in the background
    if (tryCreateAdminSupabaseClient()) {
      after(async () => {
        try {
          await syncGmailForUser(user.id, { maxResults: 30, fallbackDays: 14 });
        } catch {
          // Non-fatal background initial sync
        }
      });
    }

    return clearCookieAndRedirect({ gmail: "connected" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to finalize Gmail connection";
    await supabase
      .from("connected_integrations")
      .upsert(
        {
          user_id: user.id,
          provider: "gmail",
          status: "error",
          last_error: msg,
        },
        { onConflict: "user_id,provider" }
      );
    return clearCookieAndRedirect({ gmail: "error" });
  }
}
