// Renders a compact list of recent sale records for overview displays.
export type RecentSale = {
  id: string
  customer: string
  total: string
  date: string
}

// Not currently imported anywhere; styled to MASTER.md for consistency.
export function RecentSales({ items }: { items: RecentSale[] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-base font-semibold text-foreground">Latest</h3>
        <p className="text-xs text-muted-foreground">Recent Sales</p>
      </div>
      <div className="divide-y divide-border">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-accent/50"
          >
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">{item.customer}</p>
              <p className="text-xs text-muted-foreground">{item.date}</p>
            </div>
            <p className="font-semibold text-foreground tabular-nums">{item.total}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
