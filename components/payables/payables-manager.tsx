"use client"

// Lists what the branch owes outside shops for sourced sale items and records
// payments to them.
import { Fragment, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle, CreditCard, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { FieldError, RequiredMark } from "@/components/ui/field-error"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { StatsCard } from "@/components/dashboard/stats-card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatCurrency } from "@/lib/utils/format"
import { formatInKigali, formatKigaliDateInput } from "@/lib/utils/time"

type PaymentMethod = "cash" | "bank" | "mobile"

type PayableClient = {
  _id: string
  saleId: string
  customerName: string
  supplierName: string
  supplierPhone: string
  purchasedAt?: string
  purchasedAtLabel: string
  items: Array<{
    name: string
    unit: string
    quantity: number
    unitCost: number
    lineTotal: number
  }>
  totalCost: number
  amountPaid: number
  remainingBalance: number
  status: "paid" | "unpaid"
  dueDate?: string
  payments: Array<{
    amount: number
    paymentMethod: PaymentMethod
    paidAt?: string
    notes?: string
  }>
  createdByName: string
}

type StatusFilter = "unpaid" | "paid" | "all"

const dateOptions: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "2-digit",
}

function roundToCents(value: number) {
  return Math.round(value * 100) / 100
}

function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

function getPaymentMethodLabel(value: PaymentMethod) {
  if (value === "mobile") return "Mobile Money"
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function summarizeItems(items: PayableClient["items"]) {
  if (!items.length) return "-"
  return items
    .map((item) => `${item.name} (${item.quantity} ${item.unit})`)
    .join(", ")
}

// The header badge fetches independently, so payments trigger its refresh.
function refreshNotifications() {
  window.dispatchEvent(new Event("loan-notifications:refresh"))
}

export function PayablesManager({
  initialPayables,
}: {
  initialPayables: PayableClient[]
}) {
  const router = useRouter()
  const [payables, setPayables] = useState(initialPayables)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("unpaid")
  const [search, setSearch] = useState("")
  // Fixed for the life of the page so render stays pure.
  const [today] = useState(() => formatKigaliDateInput(new Date()))
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<string | null>(null)
  const fieldError = (field: string) => (errorField === field ? error : null)
  const showFieldError = (field: string, message: string) => {
    setErrorField(field)
    setError(message)
  }
  const [paymentTarget, setPaymentTarget] = useState<PayableClient | null>(null)
  const [paymentAmount, setPaymentAmount] = useState("")
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash")
  const [paymentNotes, setPaymentNotes] = useState("")
  const [savingId, setSavingId] = useState<string | null>(null)

  const isOverdue = (payable: PayableClient) =>
    payable.status === "unpaid" &&
    Boolean(payable.dueDate) &&
    formatKigaliDateInput(payable.dueDate) < today

  const filteredPayables = useMemo(() => {
    const query = search.trim().toLowerCase()
    const normalizedQuery = normalizeSearchText(search.trim())
    return payables.filter((payable) => {
      if (statusFilter !== "all" && payable.status !== statusFilter) return false
      if (!query) return true
      const name = payable.supplierName.toLowerCase()
      const phone = payable.supplierPhone.toLowerCase()
      return (
        name.includes(query) ||
        phone.includes(query) ||
        normalizeSearchText(name).includes(normalizedQuery) ||
        normalizeSearchText(phone).includes(normalizedQuery)
      )
    })
  }, [payables, statusFilter, search])

  // Totals cover everything still owed, whatever filter is showing.
  const totals = useMemo(() => {
    const unpaid = payables.filter((payable) => payable.status === "unpaid")
    return {
      owed: unpaid.reduce((sum, payable) => sum + payable.remainingBalance, 0),
      overdue: unpaid
        .filter(
          (payable) =>
            payable.dueDate && formatKigaliDateInput(payable.dueDate) < today
        )
        .reduce((sum, payable) => sum + payable.remainingBalance, 0),
      shops: new Set(
        unpaid.map((payable) => payable.supplierName.trim().toLowerCase())
      ).size,
    }
  }, [payables, today])

  const openPaymentDialog = (payable: PayableClient) => {
    setError(null)
    setErrorField(null)
    setPaymentTarget(payable)
    setPaymentAmount(String(roundToCents(payable.remainingBalance)))
    setPaymentMethod("cash")
    setPaymentNotes("")
  }

  const recordPayment = async () => {
    if (!paymentTarget) return
    setErrorField(null)

    const amount = Math.round(Number(paymentAmount) * 100) / 100
    if (!Number.isFinite(amount) || amount <= 0) {
      showFieldError("paymentAmount", "Enter an amount of at least 0.01.")
      return
    }
    // Balances are exact; compare with the balance as shown.
    if (amount > roundToCents(paymentTarget.remainingBalance)) {
      showFieldError(
        "paymentAmount",
        "Payment cannot be more than the amount still owed."
      )
      return
    }

    setError(null)
    setSavingId(paymentTarget._id)
    try {
      const response = await fetch(
        `/api/payables/${paymentTarget._id}/payments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount,
            paymentMethod,
            notes: paymentNotes,
          }),
        }
      )
      const body = await response.json().catch(() => null)
      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to record payment.")
        return
      }

      const updated = body.data as {
        amountPaid: number
        remainingBalance: number
        status: "paid" | "unpaid"
        dueDate?: string | null
        payments: Array<{
          amount: number
          paymentMethod: PaymentMethod
          paidAt?: string
          notes?: string
        }>
      }
      setPayables((current) =>
        current.map((payable) =>
          payable._id === paymentTarget._id
            ? {
                ...payable,
                amountPaid: updated.amountPaid,
                remainingBalance: updated.remainingBalance,
                status: updated.status,
                dueDate: updated.dueDate ?? undefined,
                payments: updated.payments.map((payment) => ({
                  amount: payment.amount,
                  paymentMethod: payment.paymentMethod,
                  paidAt: payment.paidAt,
                  notes: payment.notes ?? "",
                })),
              }
            : payable
        )
      )
      setPaymentTarget(null)
      refreshNotifications()
      router.refresh()
    } catch {
      setError("Failed to record payment.")
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Owed to other shops
          </p>
          <h2 className="text-2xl font-semibold tracking-tight">Payables</h2>
          <p className="text-sm text-muted-foreground">
            Items bought from other shops to fill a sale, and what is still
            owed for them.
          </p>
        </div>
        <div className="relative w-full sm:max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            className="pl-9"
            aria-label="Search by shop name or phone"
            placeholder="Search by shop name or phone"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <StatsCard label="Still owed" value={formatCurrency(totals.owed)} />
        <StatsCard label="Overdue" value={formatCurrency(totals.overdue)} />
        <StatsCard label="Shops owed" value={totals.shops} />
      </div>

      <div
        role="group"
        aria-label="Filter payables by status"
        className="inline-flex rounded-md border border-border bg-card p-0.5 shadow-xs"
      >
        {(
          [
            ["unpaid", "Unpaid"],
            ["paid", "Paid"],
            ["all", "All"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={statusFilter === value ? "default" : "ghost"}
            aria-pressed={statusFilter === value}
            onClick={() => setStatusFilter(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      {error && !errorField && !paymentTarget ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead data-sticky-col>Bought On</TableHead>
              <TableHead>Shop</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>For Customer</TableHead>
              <TableHead>Pay By</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Owed</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredPayables.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={9}
                  className="py-8 text-center text-muted-foreground"
                >
                  {search.trim()
                    ? "No matching payables."
                    : statusFilter === "unpaid"
                      ? "Nothing is owed to other shops."
                      : "No payables found."}
                </TableCell>
              </TableRow>
            ) : (
              filteredPayables.map((payable, index) => {
                const overdue = isOverdue(payable)
                const striped = index % 2 === 1 ? "bg-muted/30" : undefined
                return (
                  <Fragment key={payable._id}>
                    <TableRow className={striped}>
                      <TableCell data-sticky-col>
                        <div className="w-32 whitespace-normal sm:w-auto sm:whitespace-nowrap">
                          {payable.purchasedAtLabel}
                          <span className="mt-0.5 block font-medium text-foreground sm:hidden">
                            {payable.supplierName}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <p className="font-medium">{payable.supplierName}</p>
                        {payable.supplierPhone ? (
                          <p className="text-xs text-muted-foreground">
                            {payable.supplierPhone}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {summarizeItems(payable.items)}
                      </TableCell>
                      <TableCell className="whitespace-normal text-muted-foreground">
                        {payable.customerName || "-"}
                      </TableCell>
                      <TableCell>
                        {payable.status === "paid" ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-success/10 px-2 py-0.5 text-xs font-medium text-success ring-1 ring-success/20 ring-inset">
                            <span
                              aria-hidden="true"
                              className="size-1.5 rounded-full bg-current"
                            />
                            Paid
                          </span>
                        ) : (
                          <div className="flex flex-col items-start gap-1">
                            <span>
                              {formatInKigali(payable.dueDate, dateOptions)}
                            </span>
                            {overdue ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive ring-1 ring-destructive/20 ring-inset">
                                <AlertTriangle
                                  aria-hidden="true"
                                  className="size-3"
                                />
                                Overdue
                              </span>
                            ) : null}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(payable.totalCost)}
                      </TableCell>
                      <TableCell className="text-right text-success">
                        {formatCurrency(payable.amountPaid)}
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        {formatCurrency(payable.remainingBalance)}
                      </TableCell>
                      <TableCell>
                        {payable.remainingBalance > 0 ? (
                          <Button
                            size="sm"
                            type="button"
                            onClick={() => openPaymentDialog(payable)}
                            disabled={savingId === payable._id}
                          >
                            <CreditCard aria-hidden="true" className="size-4" />
                            {savingId === payable._id ? "Saving..." : "Pay"}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            -
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                    {payable.payments.length > 0 ? (
                      <TableRow className={striped}>
                        <TableCell
                          colSpan={9}
                          className="h-auto border-l-2 border-l-success/40 py-1.5 text-xs whitespace-normal text-muted-foreground"
                        >
                          <span className="font-medium text-foreground">
                            Payments:
                          </span>{" "}
                          {payable.payments
                            .map((payment) => {
                              const notes = payment.notes?.trim()
                              return `${formatCurrency(payment.amount)} via ${getPaymentMethodLabel(
                                payment.paymentMethod
                              )} on ${formatInKigali(payment.paidAt, dateOptions)}${
                                notes ? ` (${notes})` : ""
                              }`
                            })
                            .join("; ")}
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={paymentTarget !== null}
        onOpenChange={(open) => {
          if (!open && !savingId) {
            setPaymentTarget(null)
            setError(null)
            setErrorField(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pay {paymentTarget?.supplierName ?? "shop"}</DialogTitle>
            <DialogDescription>
              Record money paid to this shop. You can pay part now and the
              rest later.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Cost</p>
                <p className="font-semibold tabular-nums">
                  {formatCurrency(paymentTarget?.totalCost ?? 0)}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Paid</p>
                <p className="font-semibold tabular-nums">
                  {formatCurrency(paymentTarget?.amountPaid ?? 0)}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Owed</p>
                <p className="font-semibold tabular-nums">
                  {formatCurrency(paymentTarget?.remainingBalance ?? 0)}
                </p>
              </div>
            </div>
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              <span>
                Amount paid
                <RequiredMark />
              </span>
              <Input
                aria-invalid={fieldError("paymentAmount") ? true : undefined}
                aria-describedby={
                  fieldError("paymentAmount")
                    ? "payable-payment-amount-error"
                    : undefined
                }
                aria-required="true"
                type="number"
                min="0"
                step="0.01"
                value={paymentAmount}
                onChange={(event) => setPaymentAmount(event.target.value)}
              />
              <FieldError
                id="payable-payment-amount-error"
                message={fieldError("paymentAmount")}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Payment method
              <Select
                value={paymentMethod}
                onValueChange={(value) =>
                  setPaymentMethod(value as PaymentMethod)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select method" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank">Bank</SelectItem>
                  <SelectItem value="mobile">Mobile Money</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Notes
              <Input
                value={paymentNotes}
                onChange={(event) => setPaymentNotes(event.target.value)}
                placeholder="Optional note"
              />
            </label>
            {error && !errorField ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPaymentTarget(null)}
              disabled={savingId !== null}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={recordPayment}
              disabled={savingId !== null}
            >
              {savingId ? "Recording..." : "Record Payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
