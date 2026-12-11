import { NextResponse } from "next/server";
import { z } from "zod";
import { loadGmailHealthForUser } from "@/lib/gmail/queries";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const PatchGmailSettingsSchema = z.object({
  permissionScope: z
    .enum(["read-only", "draft-creation", "full-send"])
    .optional(),
  dailySendLimit: z.number().int().min(1).max(200).optional(),
  syncCadence: z.enum(["2m", "5m", "15m", "30m", "manual"]).optional(),
  config: z
    .object({
      sendWindowStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      sendWindowEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      jitterMinSec: z.number().int().min(60).max(1800).optional(),
      jitterMaxSec: z.number().int().min(120).max(3600).optional(),
    })
    .optional(),
});

/**
 * GET /api/integrations/gmail/settings
 */
export async function GET() {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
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

  const [health, rowRes] = await Promise.all([
    loadGmailHealthForUser(supabase, user.id),
    supabase
      .from("connected_integrations")
      .select("sync_cadence, config")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle(),
  ]);

  return NextResponse.json({
    gmail: health,
    syncCadence: rowRes.data?.sync_cadence ?? "5m",
    config: rowRes.data?.config ?? {},
  });
}

/**
 * PATCH /api/integrations/gmail/settings
 */
export async function PATCH(req: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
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

  let parsed: z.infer<typeof PatchGmailSettingsSchema>;
  try {
    parsed = PatchGmailSettingsSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof z.ZodError
            ? err.issues[0]?.message ?? "Invalid settings payload."
            : "Invalid settings payload.",
      },
      { status: 400 }
    );
  }

  const { data: existing } = await supabase
    .from("connected_integrations")
    .select("config")
    .eq("user_id", user.id)
    .eq("provider", "gmail")
    .maybeSingle();

  const mergedConfig = parsed.config
    ? {
        ...((existing?.config as Record<string, unknown> | null) ?? {}),
        ...parsed.config,
      }
    : undefined;

  const { error } = await supabase.from("connected_integrations").upsert(
    {
      user_id: user.id,
      provider: "gmail",
      ...(parsed.permissionScope ? { permission_scope: parsed.permissionScope } : {}),
      ...(parsed.dailySendLimit !== undefined
        ? { daily_send_limit: parsed.dailySendLimit }
        : {}),
      ...(parsed.syncCadence ? { sync_cadence: parsed.syncCadence } : {}),
      ...(mergedConfig ? { config: mergedConfig } : {}),
    },
    { onConflict: "user_id,provider" }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const gmail = await loadGmailHealthForUser(supabase, user.id);
  return NextResponse.json({ ok: true, gmail });
}
