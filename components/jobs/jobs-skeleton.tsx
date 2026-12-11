export function JobsSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Toolbar skeleton */}
      <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2 md:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-7 w-44 animate-pulse rounded-sm bg-muted/60" />
          <div className="h-7 w-28 animate-pulse rounded-sm bg-muted/50" />
          <div className="h-7 w-20 animate-pulse rounded-sm bg-muted/50" />
          <div className="h-7 w-24 animate-pulse rounded-sm bg-muted/50" />
          <div className="h-7 w-16 animate-pulse rounded-sm bg-muted/50" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-7 w-24 animate-pulse rounded-sm bg-muted/50" />
          <div className="h-7 w-24 animate-pulse rounded-sm bg-muted/50" />
          <div className="h-7 w-48 animate-pulse rounded-md bg-muted/50" />
        </div>
      </div>

      {/* Dense job rows skeleton */}
      <div className="divide-y divide-border/50">
        {Array.from({ length: 7 }).map((_, idx) => (
          <div
            key={idx}
            className="flex items-center gap-4 px-4 py-4 md:px-6"
          >
            <div className="w-16 shrink-0 space-y-1">
              <div className="h-5 w-10 animate-pulse rounded bg-muted/60" />
              <div className="h-3 w-14 animate-pulse rounded bg-muted/40" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-4 w-56 animate-pulse rounded bg-muted/60" />
                <div className="h-3.5 w-24 animate-pulse rounded bg-muted/40" />
              </div>
              <div className="h-3 w-3/4 animate-pulse rounded bg-muted/40" />
              <div className="flex items-center gap-1.5">
                <div className="h-4 w-20 animate-pulse rounded-sm bg-muted/50" />
                <div className="h-4 w-24 animate-pulse rounded-sm bg-muted/50" />
                <div className="h-4 w-28 animate-pulse rounded-sm bg-muted/50" />
                <div className="h-4 w-24 animate-pulse rounded-sm bg-muted/50" />
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="h-7 w-7 animate-pulse rounded bg-muted/50" />
              <div className="h-7 w-7 animate-pulse rounded bg-muted/50" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
