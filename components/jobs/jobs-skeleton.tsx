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

      {/* Table header skeleton */}
      <div className="grid grid-cols-12 items-center gap-3 border-b border-border/60 bg-muted/20 px-4 py-2.5 md:px-6">
        <div className="col-span-5 h-3 w-28 animate-pulse rounded bg-muted/50" />
        <div className="col-span-2 h-3 w-12 animate-pulse rounded bg-muted/50" />
        <div className="col-span-2 h-3 w-16 animate-pulse rounded bg-muted/50" />
        <div className="col-span-1 h-3 w-14 animate-pulse rounded bg-muted/50" />
        <div className="col-span-2 ml-auto h-3 w-14 animate-pulse rounded bg-muted/50" />
      </div>

      {/* Crisp table rows skeleton */}
      <div className="divide-y divide-border/50">
        {Array.from({ length: 7 }).map((_, idx) => (
          <div
            key={idx}
            className="grid grid-cols-12 items-center gap-3 px-4 py-3.5 md:px-6"
          >
            <div className="col-span-5 min-w-0 space-y-1.5">
              <div className="h-4 w-56 animate-pulse rounded bg-muted/60" />
              <div className="h-3 w-40 animate-pulse rounded bg-muted/40" />
            </div>
            <div className="col-span-2">
              <div className="h-3.5 w-24 animate-pulse rounded bg-muted/50" />
            </div>
            <div className="col-span-2 flex items-center gap-1.5">
              <div className="h-4 w-16 animate-pulse rounded-sm bg-muted/50" />
              <div className="h-4 w-16 animate-pulse rounded-sm bg-muted/50" />
            </div>
            <div className="col-span-1 space-y-1">
              <div className="h-4 w-8 animate-pulse rounded bg-muted/60" />
              <div className="h-3 w-14 animate-pulse rounded bg-muted/40" />
            </div>
            <div className="col-span-2 flex items-center justify-end gap-1.5">
              <div className="h-7 w-7 animate-pulse rounded bg-muted/50" />
              <div className="h-7 w-7 animate-pulse rounded bg-muted/50" />
              <div className="h-7 w-7 animate-pulse rounded bg-muted/50" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
