"use client"

// Captures a simple sale form payload for reusable form contexts.
import { useState } from "react"

export function SalesForm() {
  const [saving, setSaving] = useState(false)

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        setSaving(true)
        setTimeout(() => setSaving(false), 300)
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
        Notes
        <textarea className="min-h-[120px] w-full rounded-md border border-input bg-card px-3 py-2 text-base font-normal text-foreground shadow-xs transition-[color,border-color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 md:text-sm" />
      </label>
      <button
        type="submit"
        className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        disabled={saving}
      >
        {saving ? "Saving..." : "Record Sale"}
      </button>
    </form>
  )
}
