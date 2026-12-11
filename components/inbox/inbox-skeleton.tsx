export function InboxSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-background">
      {/* Left rail skeleton */}
      <aside className="hidden w-44 shrink-0 flex-col gap-2 border-r border-border/60 p-3 lg:flex">
        <div className="h-8 w-full animate-pulse rounded-sm bg-muted/70" />
        <div className="mt-2 space-y-1.5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-7 w-full animate-pulse rounded-sm bg-muted/40"
            />
          ))}
        </div>
      </aside>

      {/* Thread list skeleton */}
      <section className="flex min-h-0 w-full shrink-0 flex-col border-r border-border/60 md:w-[340px] lg:w-[360px]">
        <div className="h-11 shrink-0 border-b border-border/60 px-3 py-2.5">
          <div className="h-6 w-full animate-pulse rounded-sm bg-muted/40" />
        </div>
        <div className="flex-1 divide-y divide-border/40 p-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-2 py-3.5">
              <div className="flex justify-between gap-2">
                <div className="h-3 w-28 animate-pulse rounded-sm bg-muted/60" />
                <div className="h-3 w-10 animate-pulse rounded-sm bg-muted/40" />
              </div>
              <div className="h-3.5 w-4/5 animate-pulse rounded-sm bg-muted/50" />
              <div className="h-3 w-full animate-pulse rounded-sm bg-muted/30" />
            </div>
          ))}
        </div>
      </section>

      {/* Reader skeleton */}
      <section className="hidden min-h-0 flex-1 flex-col md:flex">
        <div className="h-11 shrink-0 border-b border-border/60 px-6 py-2.5">
          <div className="h-5 w-48 animate-pulse rounded-sm bg-muted/50" />
        </div>
        <div className="mx-auto w-full max-w-2xl space-y-4 px-10 py-8">
          <div className="h-6 w-3/5 animate-pulse rounded-sm bg-muted/60" />
          <div className="h-3 w-2/5 animate-pulse rounded-sm bg-muted/40" />
          <div className="mt-6 space-y-2.5">
            <div className="h-3.5 w-full animate-pulse rounded-sm bg-muted/35" />
            <div className="h-3.5 w-11/12 animate-pulse rounded-sm bg-muted/35" />
            <div className="h-3.5 w-4/5 animate-pulse rounded-sm bg-muted/35" />
          </div>
        </div>
      </section>
    </div>
  );
}
