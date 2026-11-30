// Defines the shared styled text input primitive.
import * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        // Token-driven field (MASTER.md §5 Input). text-base on mobile avoids
        // iOS zoom; tabular figures keep prices and quantities aligned.
        "h-9 w-full min-w-0 rounded-md border border-input bg-card px-3 py-1 text-base font-normal text-foreground tabular-nums shadow-xs transition-[color,border-color,box-shadow] duration-150 outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 read-only:bg-muted/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 pointer-coarse:h-11 md:text-sm",
        className
      )}
      {...props}
    />
  )
}

export { Input }
