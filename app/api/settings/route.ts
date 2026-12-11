import { NextResponse } from "next/server";
import { toDbDiscoveryCadence, toDbJobSources } from "@/lib/config/data";
import { loadSettingsWorkspaceData } from "@/lib/config/dream-job";
import { settingsPatchSchema } from "@/lib/config/schemas";
import { isEncryptionConfigured } from "@/lib/env";
import { encryptSecret } from "@/lib/security/encryption";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await tryCreateServerSupabaseClient();
  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const snapshot = await loadSettingsWorkspaceData();
  return NextResponse.json(snapshot);
}

export async function PATCH(request: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: "Supabase is not configured yet. Add env vars in .env.local.",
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = settingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const pathLabel = firstIssue?.path?.length
      ? `${firstIssue.path.join(".")}: `
      : "";
    return NextResponse.json(
      {
        error: firstIssue
          ? `${pathLabel}${firstIssue.message}`
          : "Validation failed",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const patch = parsed.data;

  // 1. Profile fields -> public.profiles
  if (patch.profile) {
    const profileUpdate: Record<string, unknown> = { id: user.id };
    if (patch.profile.fullName !== undefined) {
      profileUpdate.full_name = patch.profile.fullName;
    }
    if (patch.profile.replyToEmail !== undefined) {
      profileUpdate.reply_to_email = patch.profile.replyToEmail;
    }
    if (patch.profile.headline !== undefined) {
      profileUpdate.headline = patch.profile.headline;
    }
    if (patch.profile.location !== undefined) {
      profileUpdate.location = patch.profile.location;
    }
    if (patch.profile.timezone !== undefined) {
      profileUpdate.timezone = patch.profile.timezone;
    }
    if (patch.profile.defaultResumeVariantId !== undefined) {
      profileUpdate.default_resume_variant_id =
        patch.profile.defaultResumeVariantId;
    }

    const { error } = await supabase
      .from("profiles")
      .upsert(profileUpdate, { onConflict: "id" });

    if (error) {
      return NextResponse.json(
        { error: "Failed to save profile", detail: error.message },
        { status: 500 }
      );
    }
  }

  // 2. Criteria, Autopilot, Autonomy -> public.search_configs (unified with /config)
  const searchUpdate: Record<string, unknown> = {};
  if (patch.criteria) {
    if (patch.criteria.workModes !== undefined) {
      searchUpdate.work_modes = patch.criteria.workModes;
    }
    if (patch.criteria.compFloorUsd !== undefined) {
      searchUpdate.comp_floor_usd = patch.criteria.compFloorUsd;
    }
    if (patch.criteria.requiresHealthcare !== undefined) {
      searchUpdate.requires_healthcare = patch.criteria.requiresHealthcare;
    }
    if (patch.criteria.excludeAgencies !== undefined) {
      searchUpdate.exclude_agencies = patch.criteria.excludeAgencies;
    }
    if (patch.criteria.employmentTypes !== undefined) {
      searchUpdate.employment_types = patch.criteria.employmentTypes;
    }
  }

  if (patch.autopilot) {
    if (patch.autopilot.discoveryCadence !== undefined) {
      searchUpdate.discovery_cadence = toDbDiscoveryCadence(
        patch.autopilot.discoveryCadence
      );
    }
    if (patch.autopilot.matchScoreThreshold !== undefined) {
      searchUpdate.match_score_threshold = patch.autopilot.matchScoreThreshold;
    }
    if (patch.autopilot.jobSources !== undefined) {
      searchUpdate.job_sources = toDbJobSources(patch.autopilot.jobSources);
    }
    if (patch.autopilot.enableTriggerSourcing !== undefined) {
      searchUpdate.enable_trigger_sourcing =
        patch.autopilot.enableTriggerSourcing;
    }
  }

  if (patch.autonomy) {
    searchUpdate.autonomy_settings = patch.autonomy;
  }

  let nextConfigVersion: number | undefined;
  if (Object.keys(searchUpdate).length > 0) {
    const { data: existing } = await supabase
      .from("search_configs")
      .select("config_version")
      .eq("user_id", user.id)
      .maybeSingle();

    nextConfigVersion =
      (typeof existing?.config_version === "number"
        ? existing.config_version
        : 1) + 1;

    const { error } = await supabase.from("search_configs").upsert(
      {
        user_id: user.id,
        ...searchUpdate,
        config_version: nextConfigVersion,
      },
      { onConflict: "user_id" }
    );

    if (error) {
      return NextResponse.json(
        { error: "Failed to save search config", detail: error.message },
        { status: 500 }
      );
    }
  }

  // 3. Gmail preferences -> public.connected_integrations & public.email_labels
  if (patch.gmail) {
    const { data: existingGmail } = await supabase
      .from("connected_integrations")
      .select("id, config, permission_scope, daily_send_limit")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle();

    const prevConfig =
      existingGmail?.config && typeof existingGmail.config === "object"
        ? (existingGmail.config as Record<string, unknown>)
        : {};

    const nextConfig: Record<string, unknown> = { ...prevConfig };
    if (patch.gmail.sendWindowStart !== undefined) {
      nextConfig.sendWindowStart = patch.gmail.sendWindowStart;
    }
    if (patch.gmail.sendWindowEnd !== undefined) {
      nextConfig.sendWindowEnd = patch.gmail.sendWindowEnd;
    }
    if (patch.gmail.autoDetectStage !== undefined) {
      nextConfig.autoDetectStage = patch.gmail.autoDetectStage;
    }
    if (patch.gmail.syncedLabelIds !== undefined) {
      nextConfig.syncedLabelIds = patch.gmail.syncedLabelIds;
    }

    const gmailUpsert: Record<string, unknown> = {
      user_id: user.id,
      provider: "gmail",
      config: nextConfig,
    };
    if (patch.gmail.permissionScope !== undefined) {
      gmailUpsert.permission_scope = patch.gmail.permissionScope;
    }
    if (patch.gmail.dailySendLimit !== undefined) {
      gmailUpsert.daily_send_limit = patch.gmail.dailySendLimit;
    }

    const { error: gmailErr } = await supabase
      .from("connected_integrations")
      .upsert(gmailUpsert, { onConflict: "user_id,provider" });

    if (gmailErr) {
      return NextResponse.json(
        { error: "Failed to save Gmail settings", detail: gmailErr.message },
        { status: 500 }
      );
    }

    if (patch.gmail.labelToggle) {
      const { id, name, enabled } = patch.gmail.labelToggle;
      // Update existing email_labels row if UUID, otherwise upsert by (user_id, name)
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          id
        );
      const labelErr = isUuid
        ? (
            await supabase
              .from("email_labels")
              .update({ sync_enabled: enabled })
              .eq("id", id)
              .eq("user_id", user.id)
          ).error
        : (
            await supabase.from("email_labels").upsert(
              {
                user_id: user.id,
                name,
                sync_enabled: enabled,
              },
              { onConflict: "user_id,name" }
            )
          ).error;

      if (labelErr) {
        return NextResponse.json(
          {
            error: "Failed to update Gmail label sync preference",
            detail: labelErr.message,
          },
          { status: 500 }
        );
      }
    }
  }

  // 4. Optional integration config or write-only BYOK encrypted API key
  let savedKeyLast4: string | null | undefined;
  if (patch.integration) {
    const { provider, autoDiscoverWarmPaths, apiKey, clearPersonalKey } =
      patch.integration;

    const { data: existingInt } = await supabase
      .from("connected_integrations")
      .select("id, config")
      .eq("user_id", user.id)
      .eq("provider", provider)
      .maybeSingle();

    const prevCfg =
      existingInt?.config && typeof existingInt.config === "object"
        ? (existingInt.config as Record<string, unknown>)
        : {};
    const nextCfg: Record<string, unknown> = { ...prevCfg };
    if (autoDiscoverWarmPaths !== undefined) {
      nextCfg.autoDiscoverWarmPaths = autoDiscoverWarmPaths;
    }

    const intUpsert: Record<string, unknown> = {
      user_id: user.id,
      provider,
      config: nextCfg,
    };
    if (apiKey) {
      intUpsert.status = "connected";
    }

    const { data: upsertedInt, error: intErr } = await supabase
      .from("connected_integrations")
      .upsert(intUpsert, { onConflict: "user_id,provider" })
      .select("id")
      .single();

    if (intErr || !upsertedInt) {
      return NextResponse.json(
        {
          error: "Failed to save integration metadata",
          detail: intErr?.message,
        },
        { status: 500 }
      );
    }

    if (apiKey || clearPersonalKey) {
      const admin = tryCreateAdminSupabaseClient();
      if (!admin) {
        return NextResponse.json(
          {
            error:
              "SUPABASE_SERVICE_ROLE_KEY is required on the server to store encrypted BYOK keys.",
            setupRequired: true,
          },
          { status: 503 }
        );
      }

      if (clearPersonalKey) {
        const { error: clearErr } = await admin
          .from("integration_secrets")
          .update({
            encrypted_api_key: null,
            key_last4: null,
          })
          .eq("integration_id", upsertedInt.id)
          .eq("user_id", user.id);
        if (clearErr) {
          return NextResponse.json(
            { error: "Failed to clear personal API key", detail: clearErr.message },
            { status: 500 }
          );
        }
        savedKeyLast4 = null;
      } else if (apiKey) {
        if (!isEncryptionConfigured()) {
          return NextResponse.json(
            {
              error:
                "TOKEN_ENCRYPTION_KEY is not configured yet. Add a 32-byte key in .env.local to store personal API keys safely.",
              setupRequired: true,
            },
            { status: 503 }
          );
        }

        const encrypted = encryptSecret(apiKey);
        const last4 = apiKey.slice(-4);
        const { error: secErr } = await admin
          .from("integration_secrets")
          .upsert(
            {
              integration_id: upsertedInt.id,
              user_id: user.id,
              encrypted_api_key: encrypted,
              key_last4: last4,
            },
            { onConflict: "integration_id" }
          );

        if (secErr) {
          return NextResponse.json(
            { error: "Failed to store encrypted API key" },
            { status: 500 }
          );
        }
        savedKeyLast4 = last4;
      }
    }
  }

  return NextResponse.json({
    ok: true,
    configVersion: nextConfigVersion,
    keyLast4: savedKeyLast4,
    updatedAt: new Date().toISOString(),
  });
}
