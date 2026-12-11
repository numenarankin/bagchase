import { Skeleton } from "@/components/ui/skeleton";

export function PipelineSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Toolbar skeleton */}
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4 py-2 md:px-6">
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-44 rounded-sm" />
          <Skeleton className="h-7 w-24 rounded-sm" />
          <Skeleton className="h-7 w-20 rounded-sm" />
          <Skeleton className="h-7 w-20 rounded-sm" />
          <Skeleton className="h-7 w-20 rounded-sm" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-32 rounded-md" />
          <Skeleton className="h-7 w-16 rounded-md" />
        </div>
      </div>

      {/* Kanban columns skeleton */}
      <div className="flex flex-1 gap-5 overflow-x-auto px-4 pt-5 pb-4 md:px-6">
        {Array.from({ length: 5 }).map((_, colIdx) => (
          <div
            key={colIdx}
            className="flex h-full w-[288px] shrink-0 flex-col gap-2.5"
          >
            <div className="flex items-center justify-between px-1.5 pb-1">
              <Skeleton className="h-4 w-24 rounded-sm" />
              <Skeleton className="h-4 w-8 rounded-sm" />
            </div>
            {Array.from({ length: colIdx === 0 ? 3 : 2 }).map((__, cardIdx) => (
              <div
                key={cardIdx}
                className="space-y-2 rounded-lg border border-border/70 bg-card/70 p-3.5"
              >
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3 w-20 rounded-sm" />
                  <Skeleton className="h-3 w-8 rounded-sm" />
                </div>
                <Skeleton className="h-4 w-48 rounded-sm" />
                <div className="flex items-center justify-between pt-1">
                  <Skeleton className="h-3 w-28 rounded-sm" />
                  <Skeleton className="h-3 w-14 rounded-sm" />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
