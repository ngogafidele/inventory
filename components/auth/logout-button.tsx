"use client"

// Provides the interactive logout action in the authenticated header.
import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { LogOut } from "lucide-react"
import { Button } from "@/components/ui/button"

export function LogoutButton() {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  const handleLogout = () => {
    startTransition(async () => {
      await fetch("/api/auth/logout", { method: "POST" })
      router.push("/")
      router.refresh()
    })
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground hover:text-foreground"
      onClick={handleLogout}
      disabled={isPending}
    >
      <LogOut aria-hidden="true" className="size-4" />
      Sign out
    </Button>
  )
}
