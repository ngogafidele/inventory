// Renders a reusable summary metric card for dashboards and workflows.
import { cn } from "@/lib/utils"

export function StatsCard({
  label,
  value,
  className,
}: {
  label: string
  value: string | number
  className?: string
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-card p-4 shadow-xs",
        className
      )}
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground tabular-nums">
        {value}
      </p>
    </div>
  )
}
