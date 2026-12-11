import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { OrionWorkspace } from "@/components/ai/orion-workspace";
import { OrionWorkspaceSkeleton } from "@/components/ai/orion-workspace-skeleton";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { loadOrionWorkspaceBootstrap } from "@/lib/ai/orion-server";
import { isSupabaseConfigured } from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Orion",
};

interface OrionPageProps {
  searchParams: Promise<{ conversation?: string }>;
}

async function OrionLoader({
  searchParams,
}: {
  searchParams: Promise<{ conversation?: string }>;
}) {
  await connection();
  const params = await searchParams;

  if (!isSupabaseConfigured()) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-background-surface px-6 text-center">
        <span className="mb-3 inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.06] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          <SparkleIcon className="size-3 text-primary" />
          Orion · Setup Required
        </span>
        <h1 className="font-heading text-2xl font-medium tracking-tight text-foreground">
          Connect Supabase & OpenRouter to activate Orion
        </h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          Populate <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
          <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{" "}
          <code className="font-mono text-xs">OPENROUTER_API_KEY</code> in{" "}
          <code className="font-mono text-xs">.env.local</code> to ground Orion in
          your live pipeline, inbox, and Dream Job rubric.
        </p>
      </div>
    );
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-background-surface px-6 text-center">
        <p className="text-sm text-muted-foreground">
          Supabase server client is temporarily unavailable.
        </p>
      </div>
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-background-surface px-6 text-center">
        <span className="mb-3 inline-flex items-center gap-1.5 rounded-sm border border-primary/25 bg-primary/[0.06] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          <SparkleIcon className="size-3 text-primary" />
          Orion · BagChase Agent
        </span>
        <h1 className="font-heading text-2xl font-medium tracking-tight text-foreground">
          Sign in to chat with Orion
        </h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          Orion grounds every reply in your Dream Job rubric, pipeline cards,
          Gmail threads, and resume variants.
        </p>
        <Link
          href="/auth?next=/orion"
          className="mt-5 inline-flex items-center gap-1.5 rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Sign in
          <span aria-hidden>→</span>
        </Link>
      </div>
    );
  }

  const bootstrap = await loadOrionWorkspaceBootstrap(
    supabase,
    user.id,
    params.conversation ?? null
  );

  return (
    <OrionWorkspace
      firstName={bootstrap.firstName}
      initialConversations={bootstrap.conversations}
      initialActiveId={bootstrap.initialActiveId}
      contextOptions={bootstrap.contextOptions}
      starterPrompts={bootstrap.starterPrompts}
      stats={bootstrap.stats}
      openRouterConfigured={bootstrap.openRouterConfigured}
    />
  );
}

export default function OrionPage({ searchParams }: OrionPageProps) {
  return (
    <Suspense fallback={<OrionWorkspaceSkeleton />}>
      <OrionLoader searchParams={searchParams} />
    </Suspense>
  );
}
