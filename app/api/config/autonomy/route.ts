import { NextResponse } from "next/server";
import {
  DEFAULT_AUTONOMY_SETTINGS,
  normalizeAutonomySettings,
} from "@/lib/config/data";
import { autonomySettingsSchema } from "@/lib/config/schemas";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({
      autonomySettings: DEFAULT_AUTONOMY_SETTINGS,
      setupRequired: true,
    });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data } = await supabase
    .from("search_configs")
    .select("autonomy_settings, config_version")
    .eq("user_id", user.id)
    .maybeSingle();

  return NextResponse.json({
    autonomySettings: normalizeAutonomySettings(data?.autonomy_settings),
    configVersion: typeof data?.config_version === "number" ? data.config_version : 1,
  });
}

export async function PATCH(request: Request) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const candidate =
    body && typeof body === "object" && "autonomySettings" in body
      ? (body as { autonomySettings: unknown }).autonomySettings
      : body;

  const parsed = autonomySettingsSchema.safeParse(candidate);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { data: existing } = await supabase
    .from("search_configs")
    .select("config_version")
    .eq("user_id", user.id)
    .maybeSingle();

  const nextVersion =
    (typeof existing?.config_version === "number"
      ? existing.config_version
      : 1) + 1;

  const { error } = await supabase.from("search_configs").upsert(
    {
      user_id: user.id,
      autonomy_settings: parsed.data,
      config_version: nextVersion,
    },
    { onConflict: "user_id" }
  );

  if (error) {
    return NextResponse.json(
      { error: "Failed to save autonomy settings", detail: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    autonomySettings: parsed.data,
    configVersion: nextVersion,
  });
}
