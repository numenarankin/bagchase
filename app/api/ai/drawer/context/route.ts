import { NextResponse } from "next/server";
import { loadDrawerContext } from "@/lib/ai/orion-server";
import { isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error: "Supabase is not configured yet.",
        code: "ENV_NOT_CONFIGURED",
        configured: false,
        authenticated: false,
      },
      { status: 503 }
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: "Supabase client unavailable.",
        code: "ENV_NOT_CONFIGURED",
        configured: false,
        authenticated: false,
      },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json(
      {
        error: "Unauthorized",
        configured: true,
        authenticated: false,
      },
      { status: 401 }
    );
  }

  const url = new URL(request.url);
  const rawPathname = url.searchParams.get("pathname") || "/";
  const pathname = rawPathname.startsWith("/") ? rawPathname : "/";

  const payload = await loadDrawerContext(supabase, user.id, pathname, {
    card: url.searchParams.get("card"),
    job: url.searchParams.get("job"),
    thread: url.searchParams.get("thread"),
    contact: url.searchParams.get("contact"),
    variant: url.searchParams.get("variant"),
  });

  return NextResponse.json(payload);
}
