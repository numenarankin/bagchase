import { NextResponse } from "next/server";
import { loadConversationWithMessages } from "@/lib/ai/orion-server";
import { isUuid } from "@/lib/ai/orion-tools";
import { isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", code: "ENV_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable.", code: "ENV_NOT_CONFIGURED" },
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

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json(
      { error: "Invalid conversation ID." },
      { status: 400 }
    );
  }

  const conversation = await loadConversationWithMessages(supabase, user.id, id);
  if (!conversation) {
    return NextResponse.json(
      { error: "Conversation not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({ conversation });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", code: "ENV_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable.", code: "ENV_NOT_CONFIGURED" },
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

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json(
      { error: "Invalid conversation ID." },
      { status: 400 }
    );
  }

  // Clean up any private Storage objects attached to this conversation
  const { data: attachments } = await supabase
    .from("ai_attachments")
    .select("storage_bucket, storage_path")
    .eq("conversation_id", id)
    .eq("user_id", user.id);

  if (attachments && attachments.length > 0) {
    const paths = attachments
      .filter((a) => a.storage_bucket === "document-uploads" && a.storage_path)
      .map((a) => a.storage_path as string);
    if (paths.length > 0) {
      await supabase.storage.from("document-uploads").remove(paths);
    }
  }

  const { error } = await supabase
    .from("ai_conversations")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id });
}
