import { NextResponse } from "next/server";
import { loadSettingsWorkspaceData } from "@/lib/config/dream-job";
import { getEnvStatus } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

/**
 * GET /api/integrations/status
 *
 * Returns live, sanitized status for Gmail (Composio), Exa, Hunter.io,
 * JSearch (with live rolling 7-day spend vs JSEARCH_WEEKLY_SPEND_LIMIT_USD),
 * and LinkedIn Connections.csv. Never exposes raw API keys or OAuth tokens,
 * and requires an authenticated user whenever Supabase is configured.
 */
export async function GET() {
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

  const [snapshot, envStatus] = await Promise.all([
    loadSettingsWorkspaceData(),
    Promise.resolve(getEnvStatus()),
  ]);

  return NextResponse.json({
    persistenceMode: snapshot.persistenceMode,
    setupReason: snapshot.setupReason,
    gmail: snapshot.gmail,
    integrations: snapshot.integrations,
    envStatus: {
      supabase: envStatus.supabase,
      openrouter: envStatus.openrouter,
      exa: envStatus.exa,
      hunter: envStatus.hunter,
      composio: envStatus.composio,
      jsearch: envStatus.jsearch,
      encryption: envStatus.encryption,
    },
    checkedAt: new Date().toISOString(),
  });
}
