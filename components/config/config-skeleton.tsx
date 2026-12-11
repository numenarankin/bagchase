import { Skeleton } from "@/components/ui/skeleton";

export function ConfigSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-6 pb-12">
      <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-6 w-44 rounded-[0.15rem]" />
          <Skeleton className="h-4 w-96 max-w-full rounded-[0.15rem]" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-28 rounded-[0.15rem]" />
          <Skeleton className="h-8 w-20 rounded-[0.15rem]" />
        </div>
      </div>

      {/* Dream Job Card Skeleton */}
      <div className="space-y-4 rounded-[0.15rem] border border-border/70 bg-card/60 p-4">
        <div className="flex items-center justify-between gap-4">
          <Skeleton className="h-4 w-36 rounded-[0.15rem]" />
          <Skeleton className="h-8 w-36 rounded-[0.15rem]" />
        </div>
        <Skeleton className="h-24 w-full rounded-[0.15rem]" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Skeleton className="h-20 w-full rounded-[0.15rem]" />
          <Skeleton className="h-20 w-full rounded-[0.15rem]" />
          <Skeleton className="h-20 w-full rounded-[0.15rem]" />
          <Skeleton className="h-20 w-full rounded-[0.15rem]" />
        </div>
      </div>

      {/* Readiness Strip Skeleton */}
      <Skeleton className="h-16 w-full rounded-[0.15rem]" />

      {/* Tabs + Rows Skeleton */}
      <div className="space-y-4">
        <div className="flex gap-6 border-b border-border/70 pb-2.5">
          <Skeleton className="h-4 w-32 rounded-[0.15rem]" />
          <Skeleton className="h-4 w-32 rounded-[0.15rem]" />
          <Skeleton className="h-4 w-28 rounded-[0.15rem]" />
          <Skeleton className="h-4 w-32 rounded-[0.15rem]" />
        </div>
        <div className="max-w-3xl space-y-4">
          <Skeleton className="h-16 w-full rounded-[0.15rem]" />
          <Skeleton className="h-16 w-full rounded-[0.15rem]" />
          <Skeleton className="h-16 w-full rounded-[0.15rem]" />
        </div>
      </div>
    </div>
  );
}
