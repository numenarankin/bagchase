import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isComposioConfigured, isEncryptionConfigured } from "@/lib/env";
import {
  buildGmailCallbackUrl,
  getGmailProvider,
} from "@/lib/gmail/composio-provider";
import {
  GmailNotConfiguredError,
  GmailProviderError,
} from "@/lib/gmail/provider";
import { signStateToken } from "@/lib/security/encryption";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const ConnectBodySchema = z.object({
  permissionScope: z
    .enum(["read-only", "draft-creation", "full-send"])
    .default("full-send"),
  dailySendLimit: z.number().int().min(1).max(200).optional(),
  returnTo: z.string().max(300).optional(),
});

const OAUTH_STATE_COOKIE = "bc_gmail_oauth_state";

function sanitizeReturnTo(raw?: string): string {
  if (!raw) return "/inbox";
  const trimmed = raw.trim();
  if (
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !trimmed.startsWith("/\\") &&
    !trimmed.includes("\\") &&
    !/[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return trimmed;
  }
  return "/inbox";
}

/**
 * POST /api/integrations/gmail/connect
 *
 * Accepts `{ permissionScope, dailySendLimit?, returnTo? }` (unified contract used by
 * Onboarding Step 6, Settings, and Inbox banner) and returns `{ redirectUrl, authUrl }`.
 */
export async function POST(req: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error:
          "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.",
        setupRequired: true,
      },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isComposioConfigured()) {
    return NextResponse.json(
      {
        error:
          "Composio Gmail is not configured yet. Add COMPOSIO_API_KEY in .env.local to enable 1-click Gmail OAuth.",
        setupRequired: true,
        missingVars: ["COMPOSIO_API_KEY"],
      },
      { status: 503 }
    );
  }

  let parsedBody: z.infer<typeof ConnectBodySchema>;
  try {
    const json = await req.json().catch(() => ({}));
    parsedBody = ConnectBodySchema.parse(json);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid request payload."
            : "Invalid request payload.",
      },
      { status: 400 }
    );
  }

  const returnTo = sanitizeReturnTo(parsedBody.returnTo);

  // Persist user's Gmail scope & daily limit preferences before redirect
  const { error: upsertErr } = await supabase
    .from("connected_integrations")
    .upsert(
      {
        user_id: user.id,
        provider: "gmail",
        permission_scope: parsedBody.permissionScope,
        ...(parsedBody.dailySendLimit
          ? { daily_send_limit: parsedBody.dailySendLimit }
          : {}),
      },
      { onConflict: "user_id,provider" }
    );

  if (upsertErr) {
    return NextResponse.json(
      { error: `Failed to save Gmail preferences: ${upsertErr.message}` },
      { status: 500 }
    );
  }

  // Create CSRF state payload (signed with TOKEN_ENCRYPTION_KEY when configured, else nonce cookie)
  const nonce = crypto.randomBytes(16).toString("hex");
  const statePayload = {
    uid: user.id,
    nonce,
    scope: parsedBody.permissionScope,
    returnTo,
  };
  const stateToken = isEncryptionConfigured()
    ? signStateToken(statePayload, 900)
    : Buffer.from(JSON.stringify(statePayload), "utf8").toString("base64url");

  // Callback URL ALWAYS derived from NEXT_PUBLIC_APP_URL (`getEnv().appUrl`)
  const callbackUrl = buildGmailCallbackUrl(stateToken);

  try {
    const provider = getGmailProvider();
    const result = await provider.initiateConnection({
      userId: user.id,
      permissionScope: parsedBody.permissionScope,
      callbackUrl,
    });

    if (result.connectedAccountId) {
      await supabase
        .from("connected_integrations")
        .update({ external_account_id: result.connectedAccountId })
        .eq("user_id", user.id)
        .eq("provider", "gmail");
    }

    const response = NextResponse.json({
      redirectUrl: result.redirectUrl,
      authUrl: result.redirectUrl,
      connectedAccountId: result.connectedAccountId ?? null,
    });

    response.cookies.set(OAUTH_STATE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 900,
    });

    return response;
  } catch (err) {
    if (err instanceof GmailNotConfiguredError) {
      return NextResponse.json(
        {
          error: err.message,
          setupRequired: true,
          missingVars: err.missingVars,
        },
        { status: 503 }
      );
    }
    if (err instanceof GmailProviderError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error && err.message.trim()
            ? `Failed to initiate Composio Gmail connection: ${err.message}`
            : "Unexpected error initiating Composio Gmail connection.",
      },
      { status: 500 }
    );
  }
}
