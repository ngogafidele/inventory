"use client"

// Lists and manages sales-linked invoices for the selected branch.
import { useEffect, useMemo, useRef, useState } from "react"
import Image from "next/image"
import { Download, Eye, Filter, Pencil, Search, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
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
import type { StoreKey } from "@/lib/auth/session"
import { formatCurrency } from "@/lib/utils/format"
import { formatInKigali } from "@/lib/utils/time"

type InvoiceStatus = "unpaid" | "paid"

type SalesInvoice = {
  _id: string
  saleId?: string
  invoiceNumber: string
  customerName: string
  customerEmail?: string
  customerPhone?: string
  totalAmount: number
  status: InvoiceStatus
  issuedAt?: string
  dueDate?: string
}

export type SaleInvoiceSaleOption = {
  _id: string
  label: string
  customerName?: string
  totalAmount: number
}

type FormState = {
  saleId: string
  customerName: string
  customerEmail: string
  customerPhone: string
  status: InvoiceStatus
}

const emptyForm: FormState = {
  saleId: "",
  customerName: "",
  customerEmail: "",
  customerPhone: "",
  status: "unpaid",
}

function formatDate(date: string | undefined) {
  if (!date) return "-"
  return formatInKigali(date, {
    year: "numeric",
    month: "short",
    day: "2-digit",
  })
}

function StatusBadge({ status }: { status: InvoiceStatus }) {
  const classes =
    status === "paid"
      ? "bg-success/10 text-success ring-success/20"
      : "bg-warning/10 text-warning ring-warning/20"

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${classes}`}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {status}
    </span>
  )
}

export function SalesInvoicesList({
  storeId,
  sales,
  canCreateInvoices,
  canManageInvoices,
  canDeleteInvoices,
  newInvoiceSignal,
}: {
  storeId: StoreKey
  sales: SaleInvoiceSaleOption[]
  canCreateInvoices: boolean
  canManageInvoices: boolean
  canDeleteInvoices: boolean
  newInvoiceSignal: number
}) {
  const [invoices, setInvoices] = useState<SalesInvoice[]>([])
  const [search, setSearch] = useState("")
  const [saleSearch, setSaleSearch] = useState("")
  const [dialogOpen, setDialogOpen] = useState(false)
  const [detailInvoice, setDetailInvoice] = useState<SalesInvoice | null>(null)
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null)
  const [formState, setFormState] = useState<FormState>(emptyForm)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lastNewInvoiceSignalRef = useRef(newInvoiceSignal)

  useEffect(() => {
    async function loadInvoices() {
      const response = await fetch(`/api/sales-invoices?store=${storeId}`)
      const body = await response.json()
      if (response.ok && body?.success) {
        setInvoices(
          body.data.map((invoice: SalesInvoice) => ({
            ...invoice,
            _id: invoice._id.toString(),
            saleId: invoice.saleId?.toString(),
          }))
        )
      }
    }

    loadInvoices().catch(() => setError("Failed to load sales invoices."))
  }, [storeId])

  useEffect(() => {
    if (
      newInvoiceSignal > lastNewInvoiceSignalRef.current &&
      canCreateInvoices
    ) {
      setActiveInvoiceId(null)
      setFormState(emptyForm)
      setSaleSearch("")
      setError(null)
      setDialogOpen(true)
    }

    lastNewInvoiceSignalRef.current = newInvoiceSignal
  }, [canCreateInvoices, newInvoiceSignal])

  const resetForm = () => {
    setActiveInvoiceId(null)
    setFormState(emptyForm)
    setSaleSearch("")
    setError(null)
  }

  const openEdit = (invoice: SalesInvoice) => {
    setActiveInvoiceId(invoice._id)
    setFormState({
      saleId: invoice.saleId ?? "",
      customerName: invoice.customerName,
      customerEmail: invoice.customerEmail ?? "",
      customerPhone: invoice.customerPhone ?? "",
      status: invoice.status,
    })
    setSaleSearch("")
    setError(null)
    setDialogOpen(true)
  }

  const availableSales = useMemo(() => {
    if (activeInvoiceId) return sales

    const invoicedSaleIds = new Set(
      invoices.map((invoice) => invoice.saleId).filter(Boolean)
    )
    return sales.filter((sale) => !invoicedSaleIds.has(sale._id))
  }, [activeInvoiceId, invoices, sales])

  const visibleInvoices = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) return invoices
    return invoices.filter((invoice) =>
      [invoice.invoiceNumber, invoice.customerName, invoice.customerEmail]
        .filter(Boolean)
        .some((value) => value?.toLowerCase().includes(needle))
    )
  }, [invoices, search])

  const filteredAvailableSales = useMemo(() => {
    const needle = saleSearch.trim().toLowerCase()
    if (!needle) return availableSales

    return availableSales.filter((sale) =>
      [sale.label, sale.customerName, formatCurrency(sale.totalAmount)]
        .filter(Boolean)
        .some((value) => value?.toLowerCase().includes(needle))
    )
  }, [availableSales, saleSearch])

  const handleSaleChange = (saleId: string) => {
    const selectedSale = sales.find((sale) => sale._id === saleId)
    setFormState((prev) => ({
      ...prev,
      saleId,
      customerName: prev.customerName || selectedSale?.customerName || "",
    }))
    setSaleSearch("")
  }

  const submitForm = async () => {
    if (!activeInvoiceId && !formState.saleId) {
      setError("Select a sale.")
      return
    }

    if (!formState.customerName.trim()) {
      setError("Select a sale and enter the customer name.")
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const invoiceFields = {
        customerName: formState.customerName.trim(),
        customerEmail: formState.customerEmail.trim() || undefined,
        customerPhone: formState.customerPhone.trim() || undefined,
        status: formState.status,
      }
      const response = await fetch(
        activeInvoiceId
          ? `/api/sales-invoices/${activeInvoiceId}?store=${storeId}`
          : `/api/sales-invoices?store=${storeId}`,
        {
          method: activeInvoiceId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            activeInvoiceId
              ? invoiceFields
              : { ...invoiceFields, saleId: formState.saleId }
          ),
        }
      )
      const body = await response.json()
      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to save sales invoice.")
        return
      }

      const savedInvoice = {
        ...body.data,
        _id: body.data._id.toString(),
        saleId: body.data.saleId?.toString(),
      } as SalesInvoice

      setInvoices((current) =>
        activeInvoiceId
          ? current.map((invoice) =>
              invoice._id === activeInvoiceId ? savedInvoice : invoice
            )
          : [savedInvoice, ...current]
      )
      setDialogOpen(false)
      resetForm()
    } catch {
      setError("Failed to save sales invoice.")
    } finally {
      setSubmitting(false)
    }
  }

  const downloadPdf = async (invoice: SalesInvoice) => {
    setError(null)

    try {
      const response = await fetch(
        `/api/sales-invoices/${invoice._id}/pdf?store=${storeId}`
      )
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        setError(body?.error ?? "Failed to download invoice PDF.")
        return
      }

      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `${invoice.invoiceNumber}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch {
      setError("Failed to download invoice PDF.")
    }
  }

  const deleteInvoice = async (invoice: SalesInvoice) => {
    if (!confirm(`Delete invoice ${invoice.invoiceNumber}?`)) {
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const response = await fetch(
        `/api/sales-invoices/${invoice._id}?store=${storeId}`,
        { method: "DELETE" }
      )
      const body = await response.json().catch(() => null)

      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to delete invoice.")
        return
      }

      setInvoices((current) =>
        current.filter((item) => item._id !== invoice._id)
      )
      if (detailInvoice?._id === invoice._id) {
        setDetailInvoice(null)
      }
    } catch {
      setError("Failed to delete invoice.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            aria-label="Search sales invoices"
            placeholder="Search sales invoices"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <Button variant="outline" type="button">
          <Filter className="size-4" />
          Filter
        </Button>
      </div>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleInvoices.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  No sales invoices found.
                </TableCell>
              </TableRow>
            ) : (
              visibleInvoices.map((invoice, invoiceIndex) => (
                <TableRow
                  key={invoice._id}
                  className={
                    invoiceIndex % 2 === 1
                      ? "bg-muted/30"
                      : undefined
                  }
                >
                  <TableCell className="font-mono text-[0.8125rem] font-medium">
                    {invoice.invoiceNumber}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatDate(invoice.issuedAt)}</TableCell>
                  <TableCell className="font-medium">{invoice.customerName}</TableCell>
                  <TableCell className="text-right font-medium">{formatCurrency(invoice.totalAmount)}</TableCell>
                  <TableCell>
                    <StatusBadge status={invoice.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setDetailInvoice(invoice)}
                      >
                        <Eye className="size-4" />
                        View
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => downloadPdf(invoice)}
                      >
                        <Download aria-hidden="true" className="size-4" />
                        <span className="sr-only">Download PDF</span>
                      </Button>
                      {canDeleteInvoices ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEdit(invoice)}
                            disabled={submitting}
                          >
                            <Pencil className="size-4" />
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => deleteInvoice(invoice)}
                            disabled={submitting}
                          >
                            <Trash2 aria-hidden="true" className="size-4" />
                            <span className="sr-only">Delete</span>
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) resetForm()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {activeInvoiceId ? "Edit sales invoice" : "New sales invoice"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Search sale/customer
              <Input
                value={saleSearch}
                onChange={(event) => setSaleSearch(event.target.value)}
                placeholder="Type customer name or sale date"
                disabled={Boolean(activeInvoiceId)}
              />
            </label>
            {!activeInvoiceId ? (
              <div className="grid gap-1 text-sm">
                <p>Sale</p>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-border">
                  {availableSales.length === 0 ? (
                    <p className="p-3 text-sm text-muted-foreground">
                      No sales available.
                    </p>
                  ) : filteredAvailableSales.length === 0 ? (
                    <p className="p-3 text-sm text-muted-foreground">
                      No matching sales.
                    </p>
                  ) : (
                    filteredAvailableSales.map((sale) => (
                      <button
                        key={sale._id}
                        type="button"
                        onClick={() => handleSaleChange(sale._id)}
                        className={`flex w-full items-start justify-between gap-3 border-b border-border px-3 py-2 text-left text-sm last:border-b-0 hover:bg-muted/60 ${
                          formState.saleId === sale._id ? "bg-muted" : ""
                        }`}
                      >
                        <span>
                          <span className="block">
                            {sale.label} - {formatCurrency(sale.totalAmount)}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {sale.customerName
                              ? `Customer: ${sale.customerName}`
                              : "Walk-in customer"}
                          </span>
                        </span>
                        {formState.saleId === sale._id ? (
                          <span className="text-xs font-medium text-primary">
                            Selected
                          </span>
                        ) : null}
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : null}
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Customer
              <Input
                value={formState.customerName}
                onChange={(event) =>
                  setFormState((prev) => ({
                    ...prev,
                    customerName: event.target.value,
                  }))
                }
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                aria-label="Customer email"
                placeholder="Email"
                type="email"
                value={formState.customerEmail}
                onChange={(event) =>
                  setFormState((prev) => ({
                    ...prev,
                    customerEmail: event.target.value,
                  }))
                }
              />
              <Input
                aria-label="Customer phone"
                placeholder="Phone"
                inputMode="tel"
                value={formState.customerPhone}
                onChange={(event) =>
                  setFormState((prev) => ({
                    ...prev,
                    customerPhone: event.target.value,
                  }))
                }
              />
            </div>
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Status
              <Select
                value={formState.status}
                onValueChange={(value) =>
                  setFormState((prev) => ({
                    ...prev,
                    status: value as InvoiceStatus,
                  }))
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                </SelectContent>
              </Select>
            </label>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitForm} disabled={submitting}>
              {submitting
                ? "Saving..."
                : activeInvoiceId
                  ? "Save changes"
                  : "Create invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(detailInvoice)}
        onOpenChange={(open) => !open && setDetailInvoice(null)}
      >
        <DialogContent>
          <DialogHeader>
            <div className="flex items-center gap-3">
              <Image
                src="/images/logo.png"
                alt="Company logo"
                width={48}
                height={48}
                className="h-12 w-12 rounded-md object-contain"
              />
              <DialogTitle>{detailInvoice?.invoiceNumber}</DialogTitle>
            </div>
          </DialogHeader>
          {detailInvoice ? (
            <div className="space-y-2 text-sm">
              <p>Customer: {detailInvoice.customerName}</p>
              <p>Date: {formatDate(detailInvoice.issuedAt)}</p>
              <p>Amount: {formatCurrency(detailInvoice.totalAmount)}</p>
              <p>Status: {detailInvoice.status}</p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
