import { Skeleton } from "@/components/ui/skeleton";

export function NetworkSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Toolbar skeleton */}
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4 py-2 md:px-6">
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-44 rounded-sm" />
          <Skeleton className="h-7 w-24 rounded-sm" />
          <Skeleton className="h-7 w-24 rounded-sm" />
          <Skeleton className="h-7 w-24 rounded-sm" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-36 rounded-sm" />
          <Skeleton className="h-7 w-28 rounded-sm" />
          <Skeleton className="h-7 w-28 rounded-md" />
        </div>
      </div>

      {/* Main Graph + Inspector skeleton */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <div className="flex flex-1 flex-col gap-4 p-6">
          <Skeleton className="h-4 w-64" />
          <div className="grid flex-1 grid-cols-3 items-center gap-6">
            <Skeleton className="mx-auto h-16 w-32 rounded-lg" />
            <div className="space-y-4">
              <Skeleton className="h-14 w-full rounded-lg" />
              <Skeleton className="h-14 w-full rounded-lg" />
              <Skeleton className="h-14 w-full rounded-lg" />
            </div>
            <div className="space-y-4">
              <Skeleton className="h-14 w-full rounded-lg" />
              <Skeleton className="h-14 w-full rounded-lg" />
              <Skeleton className="h-14 w-full rounded-lg" />
            </div>
          </div>
        </div>

        <aside className="flex w-full shrink-0 flex-col gap-4 border-t border-border/60 p-5 lg:w-[360px] lg:border-t-0 lg:border-l">
          <div className="flex items-center gap-3">
            <Skeleton className="size-8 rounded-md" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-48" />
            </div>
          </div>
          <Skeleton className="h-12 w-full rounded-md" />
          <Skeleton className="h-28 w-full rounded-md" />
          <Skeleton className="h-24 w-full rounded-md" />
        </aside>
      </div>
    </div>
  );
}
