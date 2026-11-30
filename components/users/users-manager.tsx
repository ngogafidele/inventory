"use client"

// Manages administrator user provisioning, access assignment, and activity.
import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { PasswordConfirmDialog } from "@/components/auth/password-confirm-dialog"
import { Input } from "@/components/ui/input"
import { FieldError, RequiredMark } from "@/components/ui/field-error"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { STORE_LABELS } from "@/lib/utils/constants"
import { formatInKigali } from "@/lib/utils/time"

type StoreKey = "store1" | "store2"
type UserRole = "admin" | "manager" | "staff"

type UserClient = {
  _id: string
  name: string
  email: string
  role: UserRole
  stores: StoreKey[]
  isActive: boolean
  isAdmin: boolean
  createdAt?: string
  updatedAt?: string
}

type LoginLogClient = {
  _id: string
  userId: string
  name: string
  email: string
  role: UserRole
  loginAt?: string
  logoutAt?: string
}

export type UsersManagerProps = {
  initialUsers: UserClient[]
  loginLogs: LoginLogClient[]
  currentUserId: string
}

type FormState = {
  name: string
  email: string
  password: string
  role: "manager" | "staff"
  store: StoreKey
  isActive: boolean
}

const emptyForm: FormState = {
  name: "",
  email: "",
  password: "",
  role: "staff",
  store: "store1",
  isActive: true,
}

function formatActivityDate(date: string | Date | undefined) {
  if (!date) return "Never"

  return formatInKigali(date, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  })
}

export function UsersManager({
  initialUsers,
  loginLogs,
  currentUserId,
}: UsersManagerProps) {
  const [users, setUsers] = useState(initialUsers)
  const [formState, setFormState] = useState<FormState>(emptyForm)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<string | null>(null)
  // Client-side validation errors are shown under the field they belong to.
  const fieldError = (field: string) => (errorField === field ? error : null)
  const showFieldError = (field: string, message: string) => {
    setErrorField(field)
    setError(message)
  }
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const resetForm = () => {
    setFormState(emptyForm)
    setError(null)
    setErrorField(null)
  }

  const submitForm = async () => {
    setErrorField(null)

    if (!formState.name.trim()) {
      showFieldError("name", "Please provide a name.")
      return
    }

    if (!formState.email.trim()) {
      showFieldError("email", "Please provide an email or username.")
      return
    }

    if (formState.password.length < 8) {
      showFieldError("password", "Password must be at least 8 characters.")
      return
    }

    setSubmitting(true)
    setError(null)
    setErrorField(null)

    const payload = {
      name: formState.name.trim(),
      email: formState.email.trim(),
      password: formState.password,
      role: formState.role,
      stores: formState.store,
      isActive: formState.isActive,
    }

    try {
      const response = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })

      const body = await response.json()
      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Network Error")
        return
      }

      const created = body.data as {
        id: string
        name: string
        email: string
        role: "manager" | "staff"
        stores: StoreKey[]
        isActive: boolean
        isAdmin?: boolean
      }

      setUsers((current) => [
        {
          _id: created.id,
          name: created.name,
          email: created.email,
          role: created.role,
          stores: created.stores,
          isActive: created.isActive,
          isAdmin: created.isAdmin ?? false,
        },
        ...current,
      ])

      setDialogOpen(false)
      resetForm()
    } catch (err) {
      setError("Network error. Check your connection and try again.")
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (password: string) => {
    const userId = deleteTarget
    if (!userId) return

    setSubmitting(true)
    setError(null)
    setErrorField(null)
    setDeleteError(null)

    try {
      const response = await fetch(`/api/users/${userId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      })
      const body = await response.json()
      if (!response.ok || !body?.success) {
        // Kept inside the dialog so a mistyped password can be corrected
        // without losing which user was being deleted.
        setDeleteError(body?.error ?? "Failed to delete user.")
        return
      }

      setUsers((current) => current.filter((user) => user._id !== userId))
      setDeleteTarget(null)
    } catch {
      setDeleteError("Failed to delete user.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Access Control
          </p>
          <h2 className="text-2xl font-semibold tracking-tight">Users</h2>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button>Add User</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add user</DialogTitle>
            </DialogHeader>
            <div className="grid gap-4">
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                <span>
                  Name
                  <RequiredMark />
                </span>
                <Input
                  aria-invalid={fieldError("name") ? true : undefined}
                  aria-describedby={fieldError("name") ? "user-name-error" : undefined}
                  aria-required="true"
                  value={formState.name}
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      name: event.target.value,
                    }))
                  }
                />
                <FieldError id="user-name-error" message={fieldError("name")} />
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                <span>
                  Email or username
                  <RequiredMark />
                </span>
                <Input
                  aria-invalid={fieldError("email") ? true : undefined}
                  aria-describedby={fieldError("email") ? "user-email-error" : undefined}
                  aria-required="true"
                  type="text"
                  value={formState.email}
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      email: event.target.value,
                    }))
                  }
                />
                <FieldError id="user-email-error" message={fieldError("email")} />
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                <span>
                  Password
                  <RequiredMark />
                </span>
                <Input
                  aria-invalid={fieldError("password") ? true : undefined}
                  aria-describedby={fieldError("password") ? "user-password-error" : undefined}
                  aria-required="true"
                  type="password"
                  value={formState.password}
                  autoComplete="off"
                  name="inventory-user-passcode"
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      password: event.target.value,
                    }))
                  }
                />
                <FieldError id="user-password-error" message={fieldError("password")} />
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                Role
                <Select
                  value={formState.role}
                  onValueChange={(value) =>
                    setFormState((prev) => ({
                      ...prev,
                      role: value as "manager" | "staff",
                    }))
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manager">Manager</SelectItem>
                    <SelectItem value="staff">Staff</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                Store
                <Select
                  value={formState.store}
                  onValueChange={(value) =>
                    setFormState((prev) => ({
                      ...prev,
                      store: value as StoreKey,
                    }))
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select store" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="store1">{STORE_LABELS.store1}</SelectItem>
                    <SelectItem value="store2">{STORE_LABELS.store2}</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 rounded border-input accent-primary"
                  checked={formState.isActive}
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      isActive: event.target.checked,
                    }))
                  }
                />
                Active
              </label>
              {error && !errorField ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={submitForm} disabled={submitting}>
                {submitting ? "Saving..." : "Create user"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email or username</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Stores</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user, userIndex) => (
              <TableRow
                key={user._id}
                className={
                  userIndex % 2 === 1
                    ? "bg-muted/30"
                    : undefined
                }
              >
                <TableCell className="font-medium">{user.name}</TableCell>
                <TableCell className="text-muted-foreground">{user.email}</TableCell>
                <TableCell className="capitalize">{user.role}</TableCell>
                <TableCell>
                  {user.stores.map((store) => STORE_LABELS[store]).join(", ")}
                </TableCell>
                <TableCell>
                  <span
                    className={
                      user.isActive
                        ? "inline-flex items-center gap-1.5 rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success ring-1 ring-success/20 ring-inset"
                        : "inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border ring-inset"
                    }
                  >
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {user.isActive ? "Active" : "Inactive"}
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setDeleteError(null)
                        setDeleteTarget(user._id)
                      }}
                      disabled={submitting || user.isAdmin || user._id === currentUserId}
                    >
                      Delete
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <section className="space-y-3 pt-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Activity
          </p>
          <h3 className="text-base font-semibold">Logs</h3>
          <p className="text-sm text-muted-foreground">
            20 most recent logins.
          </p>
        </div>
        <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Email or username</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Logged In</TableHead>
                <TableHead>Logged Out</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loginLogs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    No login logs yet.
                  </TableCell>
                </TableRow>
              ) : (
                loginLogs.map((log, logIndex) => (
                  <TableRow
                    key={log._id}
                    className={
                      logIndex % 2 === 1
                        ? "bg-muted/30"
                        : undefined
                    }
                  >
                    <TableCell className="font-medium">{log.name}</TableCell>
                    <TableCell className="text-muted-foreground">{log.email}</TableCell>
                    <TableCell className="capitalize">{log.role}</TableCell>
                    <TableCell>{formatActivityDate(log.loginAt)}</TableCell>
                    <TableCell className={log.logoutAt ? undefined : "font-medium text-success"}>
                      {log.logoutAt ? formatActivityDate(log.logoutAt) : "Still logged in"}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <PasswordConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !submitting) {
            setDeleteTarget(null)
            setDeleteError(null)
          }
        }}
        title="Delete user?"
        description="This removes the account and its access to the system."
        confirmLabel="Delete User"
        pendingLabel="Deleting..."
        pending={submitting}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </div>
  )
}
