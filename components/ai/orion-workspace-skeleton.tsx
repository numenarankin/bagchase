import { Skeleton } from "@/components/ui/skeleton";

export function OrionWorkspaceSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading Orion workspace"
      className="relative flex min-h-0 flex-1 overflow-hidden bg-background"
    >
      <div className="hidden h-full w-80 shrink-0 flex-col border-r border-border/60 bg-background md:flex">
        <div className="flex h-11 items-center justify-between border-b border-border/50 px-3.5">
          <Skeleton className="h-3.5 w-14" />
          <div className="flex gap-1.5">
            <Skeleton className="size-6 rounded-sm" />
            <Skeleton className="size-6 rounded-sm" />
          </div>
        </div>
        <div className="space-y-2 p-3">
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="h-8 w-5/6 rounded-md" />
          <Skeleton className="h-8 w-4/5 rounded-md" />
          <Skeleton className="h-8 w-11/12 rounded-md" />
          <Skeleton className="h-8 w-3/4 rounded-md" />
        </div>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center bg-background-surface px-6">
        <div className="flex w-full max-w-2xl flex-col items-center">
          <Skeleton className="mb-3 h-5 w-40 rounded-sm" />
          <Skeleton className="mb-2 h-9 w-72 rounded-md" />
          <Skeleton className="mb-7 h-4 w-80 rounded-sm" />
          <Skeleton className="h-28 w-full rounded-lg" />
          <div className="mt-4 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
            <Skeleton className="h-16 w-full rounded-sm" />
            <Skeleton className="h-16 w-full rounded-sm" />
            <Skeleton className="h-16 w-full rounded-sm" />
            <Skeleton className="h-16 w-full rounded-sm" />
          </div>
        </div>
      </div>
    </div>
  );
}
