export function GoalsSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-6 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div className="space-y-2">
          <div className="h-6 w-28 animate-pulse rounded bg-muted" />
          <div className="h-4 w-80 animate-pulse rounded bg-muted/70" />
        </div>
        <div className="flex items-center gap-4">
          <div className="h-5 w-16 animate-pulse rounded bg-muted" />
          <div className="h-5 w-16 animate-pulse rounded bg-muted/70" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="flex flex-col gap-2 rounded-[0.15rem] border border-border/70 px-4 py-3.5"
          >
            <div className="h-3 w-24 animate-pulse rounded bg-muted/70" />
            <div className="h-6 w-16 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3">
        <div className="h-7 w-full animate-pulse rounded bg-muted/60" />
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-12 w-full animate-pulse rounded border border-border/40 bg-muted/30"
          />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="h-24 animate-pulse rounded-[0.15rem] border border-border/60 bg-muted/30"
          />
        ))}
      </div>
    </div>
  );
}
