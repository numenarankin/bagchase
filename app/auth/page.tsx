import { Suspense } from "react";
import type { Metadata } from "next";
import { isSupabaseConfigured } from "@/lib/env";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthClient } from "@/app/auth/auth-client";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your BagChase job-search CRM workspace.",
};

interface AuthPageProps {
  searchParams: Promise<{
    next?: string;
    error?: string;
    message?: string;
  }>;
}

async function AuthPageContent({ searchParams }: AuthPageProps) {
  const params = await searchParams;
  const supabaseConfigured = isSupabaseConfigured();

  return (
    <AuthClient
      supabaseConfigured={supabaseConfigured}
      nextPath={typeof params.next === "string" ? params.next : undefined}
      initialError={typeof params.error === "string" ? params.error : undefined}
      initialMessage={
        typeof params.message === "string" ? params.message : undefined
      }
    />
  );
}

function AuthPageFallback() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center space-y-2">
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="h-3 w-44" />
        </div>
        <div className="space-y-4 rounded-xl border border-border/80 bg-card p-6">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}

export default function AuthPage({ searchParams }: AuthPageProps) {
  return (
    <Suspense fallback={<AuthPageFallback />}>
      <AuthPageContent searchParams={searchParams} />
    </Suspense>
  );
}
