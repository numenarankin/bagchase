export function DashboardSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-6 pb-8">
      {/* Morning Brief Skeleton */}
      <div className="max-w-4xl space-y-2.5 pt-2">
        <div className="h-6 w-40 animate-pulse rounded bg-muted" />
        <div className="h-4 w-full max-w-2xl animate-pulse rounded bg-muted/70" />
        <div className="h-4 w-3/4 max-w-xl animate-pulse rounded bg-muted/60" />
      </div>

      {/* Summary Stats Skeleton */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="flex flex-col gap-2 rounded-[0.15rem] border border-border/70 px-4 py-3.5"
          >
            <div className="h-3 w-24 animate-pulse rounded bg-muted/70" />
            <div className="h-6 w-16 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>

      {/* Activity Chart + Pipeline Pie Skeleton */}
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
        <div className="h-[310px] animate-pulse rounded-[0.15rem] border border-border/70 bg-muted/20 p-4 lg:col-span-2" />
        <div className="h-[310px] animate-pulse rounded-[0.15rem] border border-border/70 bg-muted/20 p-4" />
      </div>

      {/* Work Panel Skeleton */}
      <div className="space-y-3">
        <div className="h-8 w-44 animate-pulse rounded bg-muted/60" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-12 w-full animate-pulse rounded border border-border/40 bg-muted/25"
          />
        ))}
      </div>
    </div>
  );
}
