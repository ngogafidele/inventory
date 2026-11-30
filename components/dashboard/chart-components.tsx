// Contains simple dashboard chart placeholders used by overview layouts.
export function ChartPlaceholder({ title }: { title: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">
      {title} chart placeholder
    </div>
  )
}
