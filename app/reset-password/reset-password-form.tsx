"use client"

// Captures and submits a replacement password for a valid reset token.
import Link from "next/link"
import { useState, useTransition } from "react"
import { KeyRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [message, setMessage] = useState<string | null>(null)
  const [isSuccess, setIsSuccess] = useState(false)
  const [isPending, startTransition] = useTransition()

  const handleReset = () => {
    setMessage(null)
    setIsSuccess(false)

    if (!token) {
      setMessage("Reset token is missing. Use the link from your email.")
      return
    }

    if (password !== confirmPassword) {
      setMessage("Passwords do not match.")
      return
    }

    startTransition(async () => {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      })

      const data = await response.json()
      if (!response.ok) {
        setMessage(data?.error ?? "Failed to reset password")
        return
      }

      setIsSuccess(true)
      setMessage(data?.message ?? "Password reset successfully.")
      setPassword("")
      setConfirmPassword("")
    })
  }

  return (
    <section className="rounded-lg border border-border bg-card/95 p-5 shadow-xs backdrop-blur sm:p-6">
      <div className="mb-4 flex items-center gap-2">
        <KeyRound className="size-4 text-primary" />
        <h1 className="text-xl font-semibold">Reset admin password</h1>
      </div>

      {message ? (
        <div
          role={isSuccess ? "status" : "alert"}
          className={
            isSuccess
              ? "mb-4 rounded-md border border-success/30 bg-success/10 px-3 py-2.5 text-sm text-success"
              : "mb-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
          }
        >
          {message}
        </div>
      ) : null}

      {!isSuccess ? (
        <div className="space-y-3">
          <Input
            aria-label="New password"
            placeholder="New password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            autoComplete="off"
            name="inventory-reset-passcode"
          />
          <Input
            aria-label="Confirm new password"
            placeholder="Confirm new password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            type="password"
            autoComplete="off"
            name="inventory-reset-passcode-confirm"
          />
          <Button onClick={handleReset} disabled={isPending}>
            Reset password
          </Button>
        </div>
      ) : (
        <Button asChild>
          <Link href="/">Back to sign in</Link>
        </Button>
      )}
    </section>
  )
}
