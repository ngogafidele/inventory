"use client"

// Lets administrators change the active store represented by their session.
import { useTransition } from "react"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { STORE_KEYS, STORE_LABELS, type StoreKey } from "@/lib/utils/constants"
import { Store } from "lucide-react"

export function StoreSwitcher({
  currentStore,
  availableStores,
  isAdmin,
}: {
  currentStore: StoreKey
  availableStores: StoreKey[]
  isAdmin: boolean
}) {
  const [isPending, startTransition] = useTransition()

  if (!isAdmin) {
    return null
  }

  const handleChange = (value: string) => {
    if (!STORE_KEYS.includes(value as StoreKey)) return
    const store = value as StoreKey
    if (store === currentStore) return

    startTransition(async () => {
      const response = await fetch("/api/auth/switch-store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        alert(body?.error ?? "Failed to switch store")
        return
      }

      window.location.reload()
    })
  }

  return (
    <Select value={currentStore} onValueChange={handleChange}>
      <SelectTrigger
        aria-label="Active store"
        className="min-w-36 gap-2 border-primary/30 bg-primary/5 font-semibold text-primary hover:bg-primary/10"
        disabled={isPending || availableStores.length < 2}
      >
        <Store aria-hidden="true" className="size-4 text-primary" />
        <SelectValue placeholder="Select store" />
      </SelectTrigger>
      <SelectContent>
        {availableStores.map((store) => (
          <SelectItem key={store} value={store}>
            {STORE_LABELS[store]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
