"use client"

// Manages branch expense entry, filtering, editing, and deletion interactions.
import { useMemo, useState } from "react"
import { Pencil, Plus, Search, Trash2 } from "lucide-react"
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
import { StatsCard } from "@/components/dashboard/stats-card"
import { formatCurrency } from "@/lib/utils/format"
import { formatInKigali } from "@/lib/utils/time"

const PAYMENT_METHODS: Array<{ value: "cash" | "mobile-money" | "bank"; label: string }> = [
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank" },
  { value: "mobile-money", label: "Mobile Money" },
]

type ExpenseClient = {
  _id: string
  description: string
  amount: number
  category: string
  paymentMethod: "cash" | "mobile-money" | "bank"
  date?: string
  notes?: string
  createdByName?: string
  dateLabel?: string
}

type FormState = {
  description: string
  amount: string
  category: string
  paymentMethod: "cash" | "mobile-money" | "bank"
  date: string
  notes: string
}

const emptyForm: FormState = {
  description: "",
  amount: "",
  category: "",
  paymentMethod: "cash",
  date: "",
  notes: "",
}

const RECENT_DAYS = 30

export function ExpensesManager({
  initialExpenses,
}: {
  initialExpenses: ExpenseClient[]
}) {
  const [expenses, setExpenses] = useState(initialExpenses)
  const [search, setSearch] = useState("")
  const [dialogOpen, setDialogOpen] = useState(false)
  const [activeExpenseId, setActiveExpenseId] = useState<string | null>(null)
  const [formState, setFormState] = useState<FormState>(emptyForm)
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

  const filteredExpenses = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return expenses

    return expenses.filter((expense) => {
      return (
        expense.description.toLowerCase().includes(query) ||
        expense.category.toLowerCase().includes(query)
      )
    })
  }, [expenses, search])

  const totalExpenses = useMemo(() => {
    return filteredExpenses.reduce((sum, expense) => sum + expense.amount, 0)
  }, [filteredExpenses])

  // Read the clock once per mount; calling Date.now() during render is impure.
  const [now] = useState(() => Date.now())

  const recentCount = useMemo(() => {
    const cutoff = now - RECENT_DAYS * 24 * 60 * 60 * 1000
    return filteredExpenses.filter((expense) => {
      if (!expense.date) return false
      return new Date(expense.date).getTime() >= cutoff
    }).length
  }, [filteredExpenses, now])

  const resetForm = () => {
    setFormState(emptyForm)
    setActiveExpenseId(null)
    setError(null)
    setErrorField(null)
  }

  const openCreate = () => {
    resetForm()
    setDialogOpen(true)
  }

  const openEdit = (expense: ExpenseClient) => {
    setFormState({
      description: expense.description,
      amount: String(expense.amount),
      category: expense.category,
      paymentMethod: expense.paymentMethod,
      date: expense.date ? expense.date.slice(0, 10) : "",
      notes: expense.notes ?? "",
    })
    setActiveExpenseId(expense._id)
    setError(null)
    setErrorField(null)
    setDialogOpen(true)
  }

  const submitForm = async () => {
    setErrorField(null)
    const description = formState.description.trim()
    const category = formState.category.trim()
    const amount = Number(formState.amount)

    if (!description) {
      showFieldError("description", "Description is required.")
      return
    }

    if (!Number.isFinite(amount) || amount < 0) {
      showFieldError("amount", "Amount must be 0 or greater.")
      return
    }

    if (!formState.date) {
      showFieldError("date", "Select a date for the expense.")
      return
    }

    setSubmitting(true)
    setError(null)
    setErrorField(null)

    const payload = {
      description,
      amount,
      category,
      paymentMethod: formState.paymentMethod,
      date: formState.date,
      notes: formState.notes.trim(),
    }

    try {
      const response = await fetch(
        activeExpenseId ? `/api/expenses/${activeExpenseId}` : "/api/expenses",
        {
          method: activeExpenseId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      )

      const body = await response.json()
      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to save expense.")
        return
      }

      const saved = body.data as ExpenseClient
      const dateLabel = saved.date
        ? formatInKigali(saved.date, {
            year: "numeric",
            month: "short",
            day: "2-digit",
          })
        : "-"

      const normalized = {
        ...saved,
        _id: saved._id.toString(),
        dateLabel,
      }

      setExpenses((current) =>
        activeExpenseId
          ? current.map((expense) =>
              expense._id === activeExpenseId ? normalized : expense
            )
          : [normalized, ...current]
      )

      setDialogOpen(false)
      resetForm()
    } catch {
      setError("Failed to save expense.")
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (password: string) => {
    const expenseId = deleteTarget
    if (!expenseId) return

    setSubmitting(true)
    setError(null)
    setErrorField(null)
    setDeleteError(null)

    try {
      const response = await fetch(`/api/expenses/${expenseId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      })
      const body = await response.json().catch(() => null)

      if (!response.ok || !body?.success) {
        // Kept inside the dialog so a mistyped password can be corrected
        // without losing which expense was being deleted.
        setDeleteError(body?.error ?? "Failed to delete expense.")
        return
      }

      setExpenses((current) =>
        current.filter((expense) => expense._id !== expenseId)
      )
      setDeleteTarget(null)
    } catch {
      setDeleteError("Failed to delete expense.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Operations
          </p>
          <h2 className="text-2xl font-semibold tracking-tight">Expenses</h2>
          <p className="text-sm text-muted-foreground">
            Track operational expenses by category and payment method.
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              aria-label="Search expenses"
              placeholder="Search expenses"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={openCreate}>
                <Plus className="size-4" />
                Add Expense
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {activeExpenseId ? "Edit expense" : "Add expense"}
                </DialogTitle>
              </DialogHeader>
              <div className="grid gap-4">
                <label className="grid gap-1.5 text-sm font-medium text-foreground">
                  <span>
                    Description
                    <RequiredMark />
                  </span>
                  <Input
                    aria-invalid={fieldError("description") ? true : undefined}
                    aria-describedby={fieldError("description") ? "expense-description-error" : undefined}
                    aria-required="true"
                    value={formState.description}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        description: event.target.value,
                      }))
                    }
                  />
                  <FieldError id="expense-description-error" message={fieldError("description")} />
                </label>
                <label className="grid gap-1.5 text-sm font-medium text-foreground">
                  Category (optional)
                  <Input
                    value={formState.category}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        category: event.target.value,
                      }))
                    }
                  />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    <span>
                      Amount
                      <RequiredMark />
                    </span>
                    <Input
                      aria-invalid={fieldError("amount") ? true : undefined}
                      aria-describedby={fieldError("amount") ? "expense-amount-error" : undefined}
                      aria-required="true"
                      type="number"
                      min={0}
                      step="0.01"
                      value={formState.amount}
                      onChange={(event) =>
                        setFormState((prev) => ({
                          ...prev,
                          amount: event.target.value,
                        }))
                      }
                    />
                    <FieldError id="expense-amount-error" message={fieldError("amount")} />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    <span>
                      Date
                      <RequiredMark />
                    </span>
                    <Input
                      aria-invalid={fieldError("date") ? true : undefined}
                      aria-describedby={fieldError("date") ? "expense-date-error" : undefined}
                      aria-required="true"
                      type="date"
                      value={formState.date}
                      onChange={(event) =>
                        setFormState((prev) => ({
                          ...prev,
                          date: event.target.value,
                        }))
                      }
                    />
                    <FieldError id="expense-date-error" message={fieldError("date")} />
                  </label>
                </div>
                <label className="grid gap-1.5 text-sm font-medium text-foreground">
                  Payment Method
                  <Select
                    value={formState.paymentMethod}
                    onValueChange={(value) =>
                      setFormState((prev) => ({
                        ...prev,
                        paymentMethod: value as FormState["paymentMethod"],
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select method" />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem key={method.value} value={method.value}>
                          {method.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="grid gap-1.5 text-sm font-medium text-foreground">
                  Notes (optional)
                  <textarea
                    value={formState.notes}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        notes: event.target.value,
                      }))
                    }
                    className="min-h-20 w-full rounded-md border border-input bg-card px-3 py-2 text-base font-normal text-foreground shadow-xs transition-[color,border-color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 md:text-sm"
                  />
                </label>
                {error && !errorField ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialogOpen(false)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button type="button" onClick={submitForm} disabled={submitting}>
                  {submitting ? "Saving..." : "Save"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatsCard label="Total Expenses" value={formatCurrency(totalExpenses)} />
        <StatsCard label={`Last ${RECENT_DAYS} Days`} value={recentCount} />
      </div>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Payment Method</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Recorded By</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredExpenses.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  No expenses recorded yet.
                </TableCell>
              </TableRow>
            ) : (
              filteredExpenses.map((expense, expenseIndex) => (
                <TableRow
                  key={expense._id}
                  className={
                    expenseIndex % 2 === 1
                      ? "bg-muted/30"
                      : undefined
                  }
                >
                  <TableCell>
                    {expense.dateLabel ??
                      (expense.date
                        ? formatInKigali(expense.date, {
                            year: "numeric",
                            month: "short",
                            day: "2-digit",
                          })
                        : "-")}
                  </TableCell>
                  <TableCell className="whitespace-normal wrap-break-word">
                    {expense.description}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{expense.category}</TableCell>
                  <TableCell>
                    {PAYMENT_METHODS.find(
                      (method) => method.value === expense.paymentMethod
                    )?.label ?? expense.paymentMethod}
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    {formatCurrency(expense.amount)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {expense.createdByName ?? "-"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openEdit(expense)}
                      >
                        <Pencil className="size-4" />
                        Edit
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => {
                          setDeleteError(null)
                          setDeleteTarget(expense._id)
                        }}
                        disabled={submitting}
                      >
                        <Trash2 className="size-4" />
                        Delete
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <PasswordConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !submitting) {
            setDeleteTarget(null)
            setDeleteError(null)
          }
        }}
        title="Delete expense?"
        description="This removes the expense from records and from business numbers."
        confirmLabel="Delete Expense"
        pendingLabel="Deleting..."
        pending={submitting}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </div>
  )
}
