import { NextResponse } from "next/server";
import { z } from "zod";
import { mapVoiceRuleRow } from "@/lib/cover-letters/server";
import { requireAuthedSupabase } from "@/lib/resumes/server";

const voiceSettingsPatchSchema = z.object({
  avoidPhrases: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  toggleRuleId: z.string().uuid().optional(),
  toggleRuleActive: z.boolean().optional(),
  deleteRuleId: z.string().uuid().optional(),
});

export async function PATCH(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = voiceSettingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;

  if (input.avoidPhrases !== undefined) {
    const { error } = await supabase
      .from("search_configs")
      .upsert(
        { user_id: user.id, avoid_phrases: input.avoidPhrases },
        { onConflict: "user_id" }
      );
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  let updatedRule = null;
  if (input.toggleRuleId && input.toggleRuleActive !== undefined) {
    const { data, error } = await supabase
      .from("agent_memory_rules")
      .update({ active: input.toggleRuleActive })
      .eq("id", input.toggleRuleId)
      .eq("user_id", user.id)
      .eq("category", "outbound_voice")
      .select("*")
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (data) {
      updatedRule = mapVoiceRuleRow(data as Record<string, unknown>);
    }
  }

  if (input.deleteRuleId) {
    const { error } = await supabase
      .from("agent_memory_rules")
      .delete()
      .eq("id", input.deleteRuleId)
      .eq("user_id", user.id)
      .eq("category", "outbound_voice");
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  return NextResponse.json({
    ok: true,
    avoidPhrases: input.avoidPhrases,
    updatedRule,
    deletedRuleId: input.deleteRuleId ?? null,
  });
}
