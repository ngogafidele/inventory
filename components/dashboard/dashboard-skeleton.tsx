// Defines the skeleton arrangement displayed while dashboard data loads.
//
// Mirrors DashboardStats: metric cards, then admin-only Recent Sales and Top
// Products panels. Keep counts and spacing in step with that component or the
// page jumps when the data lands.
import { Skeleton } from "@/components/ui/skeleton"

const ADMIN_CARD_COUNT = 13
const RESTRICTED_CARD_COUNT = 9

function PanelSkeleton() {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="space-y-1.5">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="size-8" />
      </div>
      <div className="grid h-9 grid-cols-3 items-center gap-3 border-b border-border bg-muted/60 px-4">
        <Skeleton className="h-3 w-16 bg-border" />
        <Skeleton className="ml-auto h-3 w-20 bg-border" />
        <Skeleton className="ml-auto h-3 w-12 bg-border" />
      </div>
      <div className="divide-y divide-border">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="grid h-10 grid-cols-3 items-center gap-3 px-4">
            <Skeleton className="h-4 w-24 max-w-full" />
            <Skeleton className="ml-auto h-4 w-16 max-w-full" />
            <Skeleton className="ml-auto h-4 w-20 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function DashboardSkeleton({ restricted = false }: { restricted?: boolean }) {
  const cardCount = restricted ? RESTRICTED_CARD_COUNT : ADMIN_CARD_COUNT

  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: cardCount }).map((_, index) => (
          <div
            key={index}
            className="rounded-lg border border-border bg-card p-4 shadow-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="mt-1 h-3.5 w-24" />
              <Skeleton className="size-8" />
            </div>
            <Skeleton className="mt-1 h-8 w-32" />
          </div>
        ))}
      </div>

      {restricted ? null : (
        <div className="grid gap-4 xl:grid-cols-2">
          <PanelSkeleton />
          <PanelSkeleton />
        </div>
      )}
    </div>
  )
}
