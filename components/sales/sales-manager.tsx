"use client"

// Manages sale recording, editing, payment state, and visible sales history.
import { Fragment, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { formatCurrency } from "@/lib/utils/format"
import { formatKigaliDateInput } from "@/lib/utils/time"
import {
  describeUnit,
  findUnitOption,
  formatStock,
  getCostUnit,
  getUnitOptions,
  lineBaseQuantity,
  roundCost,
  toBaseQuantity,
  type PackUnit,
} from "@/lib/utils/units"
import { supplierKey } from "@/lib/db/sale-items"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { FieldError, RequiredMark } from "@/components/ui/field-error"
import { ProductSearchSelect } from "@/components/products/product-search-select"
import { PasswordConfirmDialog } from "@/components/auth/password-confirm-dialog"
import {
  AlertTriangle,
  FilePlus2,
  Pencil,
  Plus,
  RotateCcw,
  Store,
  Trash2,
  X,
} from "lucide-react"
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

type ProductOption = {
  _id: string
  name: string
  sku: string
  // Base unit; quantity is stock in it and price is per one of it.
  unit: string
  packUnits?: PackUnit[]
  costUnit?: string
  price: number
  costPrice?: number
  quantity: number
}

type SaleItemClient = {
  // "sourced": bought from another shop for this sale; productId is "".
  source?: "stock" | "sourced"
  supplierName?: string
  productId: string
  name?: string
  sku?: string
  unit?: string
  // In the unit sold; stock moved by baseQuantity (see lineBaseQuantity).
  quantity: number
  unitFactor?: number
  baseQuantity?: number
  baseUnit?: string
  basePrice?: number
  sellingPrice: number
  lineTotal: number
}

type StockQuantityClient = {
  productId: string
  quantity: number
  unitFactor?: number
  baseQuantity?: number
}

type SaleClient = {
  _id: string
  items: SaleItemClient[]
  returnedItems?: StockQuantityClient[]
  totalAmount: number
  notes: string
  paymentStatus?: "paid" | "unpaid"
  paymentMethod?: "cash" | "bank" | "mobile"
  returnStatus?: "none" | "partial" | "returned"
  customer?: {
    name?: string
    phone?: string
  }
  outstanding?: {
    customerName?: string
    customerPhone?: string
    paymentDate?: string
  }
  createdByName?: string
  createdAtLabel?: string
  createdAt?: string
  // Shops this sale's sourced lines came from, and how each is being paid.
  suppliers?: SaleSupplierClient[]
}

type SaleSupplierClient = {
  name: string
  phone: string
  paymentStatus: "paid" | "unpaid"
  // Method of the latest payment to the shop, if any.
  paymentMethod?: "cash" | "bank" | "mobile"
  dueDate: string
  amountPaid: number
  remainingBalance: number
}

type DeletedSaleClient = SaleClient & {
  deletedByName?: string
  deletedAtLabel?: string
}

type DraftItem = {
  // "sourced": bought from another shop for this sale instead of from stock.
  source: "stock" | "sourced"
  productId: string
  // Stock: unit sold in, empty means the product's base unit.
  // Sourced: the unit typed in (pcs, kg, ...).
  unit: string
  quantity: string
  sellingPrice: string
  // Stock: admin-only override. Sourced: price paid to the shop per unit.
  costPrice?: string
  // Sourced lines only.
  name: string
  supplierName: string
}

// How the branch pays one shop it bought sourced items from.
type SupplierDraft = {
  phone: string
  paymentStatus: "paid" | "unpaid"
  paymentMethod: "cash" | "bank" | "mobile"
  dueDate: string
}

// Unticked by default: a shop counts as unpaid until "Paid" is ticked.
const emptySupplierDraft: SupplierDraft = {
  phone: "",
  paymentStatus: "unpaid",
  paymentMethod: "cash",
  dueDate: "",
}

type OutstandingDraft = {
  paymentDate: string
}

type CustomerDraft = {
  name: string
  phone: string
}

type InvoiceDraft = {
  customerName: string
  customerEmail: string
  customerPhone: string
  status: "paid" | "unpaid"
}

const emptyDraft: DraftItem = {
  source: "stock",
  productId: "",
  unit: "",
  quantity: "",
  sellingPrice: "",
  costPrice: "",
  name: "",
  supplierName: "",
}

const emptySourcedDraft: DraftItem = {
  ...emptyDraft,
  source: "sourced",
  unit: "pcs",
}

const SALES_PER_PAGE = 20

function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

function getStatusLabel(status?: SaleClient["paymentStatus"]) {
  return status === "unpaid" ? "Unpaid" : "Paid"
}

function getReturnStatusLabel(status?: SaleClient["returnStatus"]) {
  if (status === "returned") return "Returned"
  if (status === "partial") return "Partially returned"
  return null
}

function refreshLoanNotifications() {
  window.dispatchEvent(new Event("loan-notifications:refresh"))
}

export function SalesManager({
  initialSales,
  initialDeletedSales,
  products,
  currentUserLabel,
  isAdmin,
  initialInvoicedSaleIds,
  initialCustomer,
}: {
  initialSales: SaleClient[]
  initialDeletedSales: DeletedSaleClient[]
  products: ProductOption[]
  currentUserLabel: string
  isAdmin: boolean
  initialInvoicedSaleIds: string[]
  initialCustomer?: CustomerDraft
}) {
  const router = useRouter()
  const [sales, setSales] = useState(initialSales)
  const [deletedSales, setDeletedSales] = useState(initialDeletedSales)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [restoreTarget, setRestoreTarget] = useState<DeletedSaleClient | null>(
    null
  )
  const [productOptions, setProductOptions] = useState(products)
  const [draftItems, setDraftItems] = useState<DraftItem[]>([emptyDraft])
  const [activeSaleId, setActiveSaleId] = useState<string | null>(null)
  const [notes, setNotes] = useState("")
  const [paymentStatus, setPaymentStatus] = useState<"paid" | "unpaid">(
    "paid"
  )
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "bank" | "mobile"
  >("cash")
  const [customerDraft, setCustomerDraft] = useState<CustomerDraft>({
    name: initialCustomer?.name ?? "",
    phone: initialCustomer?.phone ?? "",
  })
  // Keyed by supplierKey(shop name).
  const [supplierDrafts, setSupplierDrafts] = useState<
    Record<string, SupplierDraft>
  >({})
  const [outstandingOpen, setOutstandingOpen] = useState(false)
  const [outstandingDraft, setOutstandingDraft] = useState<OutstandingDraft>({
    paymentDate: "",
  })
  const [invoiceDialogOpen, setInvoiceDialogOpen] = useState(false)
  const [invoiceSale, setInvoiceSale] = useState<SaleClient | null>(null)
  const [invoiceDraft, setInvoiceDraft] = useState<InvoiceDraft>({
    customerName: "",
    customerEmail: "",
    customerPhone: "",
    status: "unpaid",
  })
  const [invoicedSaleIds, setInvoicedSaleIds] = useState(
    () => new Set(initialInvoicedSaleIds)
  )
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<string | null>(null)
  // Client-side validation errors are shown under the field they belong to.
  const fieldError = (field: string) => (errorField === field ? error : null)
  const showFieldError = (field: string, message: string) => {
    setErrorField(field)
    setError(message)
  }
  const [invoiceError, setInvoiceError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [invoiceSubmitting, setInvoiceSubmitting] = useState(false)
  const [deletingSaleId, setDeletingSaleId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SaleClient | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [search, setSearch] = useState("")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")

  const productMap = useMemo(
    () => new Map(productOptions.map((product) => [product._id, product])),
    [productOptions]
  )

  const activeSale = useMemo(
    () => sales.find((sale) => sale._id === activeSaleId) ?? null,
    [activeSaleId, sales]
  )

  const draftTotal = useMemo(() => {
    return draftItems.reduce((sum, item) => {
      const quantity = Number(item.quantity)
      const sellingPrice = Number(item.sellingPrice)

      if (!Number.isFinite(quantity) || !Number.isFinite(sellingPrice)) {
        return sum
      }

      return sum + Math.max(0, quantity) * Math.max(0, sellingPrice)
    }, 0)
  }, [draftItems])

  // The shops named on sourced lines, in order, with what is owed to each.
  const draftShops = useMemo(() => {
    const shops = new Map<string, { name: string; cost: number }>()
    draftItems.forEach((item) => {
      if (item.source !== "sourced" || !item.supplierName.trim()) return
      const key = supplierKey(item.supplierName)
      const quantity = Number(item.quantity)
      const costPrice = Number(item.costPrice)
      const lineCost =
        Number.isFinite(quantity) && Number.isFinite(costPrice)
          ? Math.max(0, quantity) * Math.max(0, costPrice)
          : 0
      const shop = shops.get(key) ?? { name: item.supplierName.trim(), cost: 0 }
      shop.cost += lineCost
      shops.set(key, shop)
    })
    return Array.from(shops.entries()).map(([key, shop]) => ({ key, ...shop }))
  }, [draftItems])

  // Shop names already used on this branch's sales, offered as suggestions.
  const knownShopNames = useMemo(() => {
    const names = new Map<string, string>()
    sales.forEach((sale) =>
      sale.items.forEach((item) => {
        if (item.source === "sourced" && item.supplierName) {
          names.set(supplierKey(item.supplierName), item.supplierName)
        }
      })
    )
    return Array.from(names.values()).sort((a, b) => a.localeCompare(b))
  }, [sales])

  const getSupplierDraft = (key: string) =>
    supplierDrafts[key] ?? emptySupplierDraft

  const setSupplierDraft = (key: string, fields: Partial<SupplierDraft>) => {
    setSupplierDrafts((current) => ({
      ...current,
      [key]: { ...(current[key] ?? emptySupplierDraft), ...fields },
    }))
  }

  const activeSaleQuantities = useMemo(() => {
    const quantities = new Map<string, number>()
    // Base units, so a crate on the sale being edited frees its 24 bottles.
    // Sourced lines never came from stock, so they free nothing.
    activeSale?.items.forEach((item) => {
      if (item.source === "sourced") return
      quantities.set(
        item.productId,
        (quantities.get(item.productId) ?? 0) + lineBaseQuantity(item)
      )
    })
    return quantities
  }, [activeSale])

  const filteredSales = useMemo(() => {
    const query = search.trim().toLowerCase()
    const normalizedQuery = normalizeSearchText(search.trim())

    return sales.filter((sale) => {
      const saleDate = sale.createdAt ? formatKigaliDateInput(sale.createdAt) : ""
      if (dateFrom && (!saleDate || saleDate < dateFrom)) return false
      if (dateTo && (!saleDate || saleDate > dateTo)) return false

      if (!query) return true

      const name = getSaleCustomerName(sale).toLowerCase()
      const phone = getSaleCustomerPhone(sale).toLowerCase()
      const normalizedName = normalizeSearchText(name)
      const normalizedPhone = normalizeSearchText(phone)

      return (
        name.includes(query) ||
        phone.includes(query) ||
        normalizedName.includes(normalizedQuery) ||
        normalizedPhone.includes(normalizedQuery)
      )
    })
  }, [sales, search, dateFrom, dateTo])

  const filteredDeletedSales = useMemo(() => {
    const query = search.trim().toLowerCase()
    const normalizedQuery = normalizeSearchText(search.trim())

    return deletedSales.filter((sale) => {
      const saleDate = sale.createdAt ? formatKigaliDateInput(sale.createdAt) : ""
      if (dateFrom && (!saleDate || saleDate < dateFrom)) return false
      if (dateTo && (!saleDate || saleDate > dateTo)) return false

      if (!query) return true

      const name = getSaleCustomerName(sale).toLowerCase()
      const phone = getSaleCustomerPhone(sale).toLowerCase()
      const normalizedName = normalizeSearchText(name)
      const normalizedPhone = normalizeSearchText(phone)

      return (
        name.includes(query) ||
        phone.includes(query) ||
        normalizedName.includes(normalizedQuery) ||
        normalizedPhone.includes(normalizedQuery)
      )
    })
  }, [deletedSales, search, dateFrom, dateTo])

  const pageCount = Math.max(1, Math.ceil(filteredSales.length / SALES_PER_PAGE))
  const safeCurrentPage = Math.min(currentPage, pageCount)
  const pageStart = (safeCurrentPage - 1) * SALES_PER_PAGE
  const paginatedSales = filteredSales.slice(pageStart, pageStart + SALES_PER_PAGE)
  const visibleStart = filteredSales.length === 0 ? 0 : pageStart + 1
  const visibleEnd = Math.min(pageStart + SALES_PER_PAGE, filteredSales.length)

  const setDraftItem = (
    index: number,
    key: keyof DraftItem,
    value: string
  ) => {
    setDraftItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item
      )
    )
  }

  const setDraftFields = (index: number, fields: Partial<DraftItem>) => {
    setDraftItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...fields } : item
      )
    )
  }

  const addDraftItem = () => {
    setDraftItems((current) => [...current, emptyDraft])
  }

  // Switching where a line comes from starts it fresh, so no stock product
  // or price is carried into a sourced line (or the reverse).
  const setDraftSource = (index: number, source: DraftItem["source"]) => {
    setDraftItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index && item.source !== source
          ? source === "sourced"
            ? emptySourcedDraft
            : emptyDraft
          : item
      )
    )
  }

  const removeDraftItem = (index: number) => {
    setDraftItems((current) =>
      current.length === 1
        ? current
        : current.filter((_, itemIndex) => itemIndex !== index)
    )
  }

  const resetForm = () => {
    setDraftItems([emptyDraft])
    setActiveSaleId(null)
    setNotes("")
    setPaymentStatus("paid")
    setPaymentMethod("cash")
    setCustomerDraft({
      name: "",
      phone: "",
    })
    setOutstandingDraft({
      paymentDate: "",
    })
    setSupplierDrafts({})
    setError(null)
    setErrorField(null)
  }

  const getItemLabel = (item: SaleItemClient) => {
    return item.name?.trim() || item.sku?.trim() || "Unnamed item"
  }

  const isSoldBelowCost = (item: SaleItemClient) => {
    return item.basePrice !== undefined && item.sellingPrice < item.basePrice
  }

  function getSaleCustomerName(sale: SaleClient) {
    return sale.customer?.name?.trim() || sale.outstanding?.customerName || ""
  }

  function getSaleCustomerPhone(sale: SaleClient) {
    return sale.customer?.phone?.trim() || sale.outstanding?.customerPhone || ""
  }

  const openInvoiceDialog = (sale: SaleClient) => {
    setInvoiceSale(sale)
    setInvoiceDraft({
      customerName: getSaleCustomerName(sale),
      customerEmail: "",
      customerPhone: getSaleCustomerPhone(sale),
      status: sale.paymentStatus === "paid" ? "paid" : "unpaid",
    })
    setInvoiceError(null)
    setInvoiceDialogOpen(true)
  }

  const closeInvoiceDialog = () => {
    setInvoiceDialogOpen(false)
    setInvoiceSale(null)
    setInvoiceError(null)
  }

  const createInvoice = async () => {
    if (!invoiceSale) return

    if (!invoiceDraft.customerName.trim()) {
      setInvoiceError("Customer name is required for an invoice.")
      return
    }

    setInvoiceSubmitting(true)
    setInvoiceError(null)

    try {
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          saleId: invoiceSale._id,
          customerName: invoiceDraft.customerName.trim(),
          customerEmail: invoiceDraft.customerEmail.trim() || undefined,
          customerPhone: invoiceDraft.customerPhone.trim() || undefined,
          status: invoiceDraft.status,
        }),
      })

      const body = await response.json()
      if (!response.ok || !body?.success) {
        setInvoiceError(body?.error ?? "Failed to create invoice.")
        return
      }

      setInvoicedSaleIds((current) => {
        const next = new Set(current)
        next.add(invoiceSale._id)
        return next
      })
      closeInvoiceDialog()
      router.refresh()
    } catch {
      setInvoiceError("Failed to create invoice.")
    } finally {
      setInvoiceSubmitting(false)
    }
  }

  const deleteSale = async (password: string) => {
    const sale = deleteTarget
    if (!sale) return

    setDeletingSaleId(sale._id)
    setError(null)
    setErrorField(null)
    setDeleteError(null)

    try {
      const response = await fetch(`/api/sales/${sale._id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      })
      const body = await response.json().catch(() => null)

      if (!response.ok || !body?.success) {
        // Kept inside the dialog so a mistyped password can be corrected
        // without losing which sale was being deleted.
        setDeleteError(body?.error ?? "Failed to delete sale.")
        return
      }

      updateProductQuantities(sale.items, sale.returnedItems ?? [])
      setSales((current) => current.filter((item) => item._id !== sale._id))
      setInvoicedSaleIds((current) => {
        const next = new Set(current)
        next.delete(sale._id)
        return next
      })
      if (activeSaleId === sale._id) {
        resetForm()
      }
      setDeleteTarget(null)
      refreshLoanNotifications()
      router.refresh()
    } catch {
      setDeleteError("Failed to delete sale.")
    } finally {
      setDeletingSaleId(null)
    }
  }

  const updateProductQuantities = (
    previousItems: StockQuantityClient[],
    nextItems: StockQuantityClient[]
  ) => {
    const changes = new Map<string, number>()

    previousItems.forEach((item) => {
      changes.set(
        item.productId,
        (changes.get(item.productId) ?? 0) + lineBaseQuantity(item)
      )
    })
    nextItems.forEach((item) => {
      changes.set(
        item.productId,
        (changes.get(item.productId) ?? 0) - lineBaseQuantity(item)
      )
    })

    setProductOptions((current) =>
      current.map((product) => ({
        ...product,
        quantity: product.quantity + (changes.get(product._id) ?? 0),
      }))
    )
  }

  const normalizeSaleResponse = (
    sale: SaleClient,
    previous?: SaleClient | null
  ): SaleClient => ({
    ...previous,
    ...sale,
    _id: sale._id,
    notes: sale.notes ?? "",
    paymentStatus: sale.paymentStatus ?? "paid",
    items: sale.items.map((item) => ({
      ...item,
      source: item.source ?? "stock",
      productId: item.productId ? String(item.productId) : "",
      unit: item.unit ?? "pcs",
    })),
    createdAtLabel: sale.createdAtLabel ?? previous?.createdAtLabel,
    createdByName: sale.createdByName ?? previous?.createdByName ?? currentUserLabel,
  })

  const restoreSale = async (password: string) => {
    const sale = restoreTarget
    if (!sale) return

    setRestoreError(null)
    setRestoringId(sale._id)

    try {
      const response = await fetch(`/api/sales/${sale._id}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      })
      const body = await response.json().catch(() => null)

      if (!response.ok || !body?.success) {
        setRestoreError(body?.error ?? "Failed to restore sale.")
        return
      }

      const { deletedByName: _deletedByName, deletedAtLabel: _deletedAtLabel, ...restored } =
        sale
      // Restoring re-applies the original stock deduction.
      updateProductQuantities([], restored.items)
      setDeletedSales((current) =>
        current.filter((item) => item._id !== sale._id)
      )
      setSales((current) =>
        [restored, ...current].sort((a, b) =>
          (b.createdAt ?? "").localeCompare(a.createdAt ?? "")
        )
      )
      setRestoreTarget(null)
      refreshLoanNotifications()
      router.refresh()
    } catch {
      setRestoreError("Failed to restore sale.")
    } finally {
      setRestoringId(null)
    }
  }

  const openEdit = (sale: SaleClient) => {
    setActiveSaleId(sale._id)
    setDraftItems(
      sale.items.length
        ? sale.items.map((item) =>
            item.source === "sourced"
              ? {
                  ...emptySourcedDraft,
                  name: item.name ?? "",
                  unit: item.unit ?? "pcs",
                  quantity: String(item.quantity),
                  sellingPrice: String(item.sellingPrice),
                  costPrice: String(item.basePrice ?? ""),
                  supplierName: item.supplierName ?? "",
                }
              : {
                  ...emptyDraft,
                  productId: item.productId,
                  // Base-unit lines (all older ones) stay "" so they keep matching
                  // even if the product's base unit is renamed later.
                  unit: (item.unitFactor ?? 1) > 1 ? (item.unit ?? "") : "",
                  quantity: String(item.quantity),
                  sellingPrice: String(item.sellingPrice),
                  costPrice: isAdmin ? String(item.basePrice ?? "") : "",
                }
          )
        : [emptyDraft]
    )
    setSupplierDrafts(
      Object.fromEntries(
        (sale.suppliers ?? []).map((supplier) => [
          supplierKey(supplier.name),
          {
            phone: supplier.phone,
            paymentStatus: supplier.paymentStatus,
            // How the shop was last paid, so an edit never assumes cash.
            paymentMethod: supplier.paymentMethod ?? "cash",
            dueDate: supplier.dueDate,
          },
        ])
      )
    )
    setNotes(sale.notes ?? "")
    setPaymentStatus(sale.paymentStatus ?? "paid")
    setPaymentMethod(sale.paymentMethod ?? "cash")
    setCustomerDraft({
      name: getSaleCustomerName(sale),
      phone: getSaleCustomerPhone(sale),
    })
    setOutstandingDraft({
      paymentDate: sale.outstanding?.paymentDate ?? "",
    })
    setError(null)
    setErrorField(null)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const submitSale = async (outstanding?: OutstandingDraft) => {
    setError(null)
    setErrorField(null)

    // Built in form order; each line is either from stock or bought in.
    const orderedItems = draftItems.map((item) =>
      item.source === "sourced"
        ? {
            source: "sourced" as const,
            name: item.name.trim(),
            unit: item.unit.trim(),
            quantity: Number(item.quantity),
            sellingPrice: Number(item.sellingPrice),
            costPrice:
              item.costPrice === "" ? Number.NaN : Number(item.costPrice),
            supplierName: item.supplierName.trim(),
          }
        : {
            source: "stock" as const,
            productId: item.productId,
            unit: item.unit || undefined,
            quantity: Number(item.quantity),
            sellingPrice: Number(item.sellingPrice),
            costPrice:
              isAdmin && item.costPrice !== undefined && item.costPrice !== ""
                ? Number(item.costPrice)
                : undefined,
          }
    )
    const payloadItems = orderedItems.filter((item) => item.source === "stock")
    const sourcedPayloadItems = orderedItems.filter(
      (item) => item.source === "sourced"
    )

    if (payloadItems.some((item) => !item.productId)) {
      setError("Select a product for each line.")
      return
    }

    for (const item of sourcedPayloadItems) {
      if (!item.name) {
        setError("Enter the item name for each item bought from another shop.")
        return
      }
      if (!item.unit) {
        setError(`Enter the unit for ${item.name}.`)
        return
      }
      if (!item.supplierName) {
        setError(`Enter the shop ${item.name} was bought from.`)
        return
      }
      if (
        Number.isNaN(item.quantity) ||
        item.quantity <= 0 ||
        Number.isNaN(item.sellingPrice) ||
        item.sellingPrice < 0 ||
        Number.isNaN(item.costPrice) ||
        item.costPrice < 0
      ) {
        setError(
          `For ${item.name}, quantity must be more than 0 and both prices must be 0 or more.`
        )
        return
      }
    }

    const supplierPayload = draftShops.map((shop) => {
      const draft = getSupplierDraft(shop.key)
      return {
        name: shop.name,
        phone: draft.phone.trim() || undefined,
        paymentStatus: draft.paymentStatus,
        paymentMethod:
          draft.paymentStatus === "paid" ? draft.paymentMethod : undefined,
        // Optional: a shop can be owed with no agreed date.
        dueDate:
          draft.paymentStatus === "unpaid" && draft.dueDate
            ? draft.dueDate
            : undefined,
      }
    })

    if (
      payloadItems.some((item) => {
        const hasInvalidCostPrice =
          isAdmin &&
          item.costPrice !== undefined &&
          (Number.isNaN(item.costPrice) || item.costPrice < 0)

        return (
          Number.isNaN(item.quantity) ||
          item.quantity <= 0 ||
          Number.isNaN(item.sellingPrice) ||
          item.sellingPrice < 0 ||
          hasInvalidCostPrice
        )
      })
    ) {
      setError("Quantity must be more than 0 and price must be 0 or more.")
      return
    }

    // Stock is compared in base units: 1 crate + 5 bottles needs 29 bottles.
    const requestedByProduct = new Map<string, number>()
    for (const item of payloadItems) {
      const product = productMap.get(item.productId)
      const unit = product ? findUnitOption(product, item.unit) : null
      const baseQuantity = unit ? toBaseQuantity(item.quantity, unit.factor) : null
      if (!product || !unit || baseQuantity === null) {
        setError(
          product && unit
            ? `${item.quantity} ${unit.name} of ${product.name} is not a whole number of ${product.unit}.`
            : "One selected product is no longer available."
        )
        return
      }
      const current = requestedByProduct.get(item.productId) ?? 0
      requestedByProduct.set(item.productId, current + baseQuantity)
    }

    for (const [productId, totalRequested] of requestedByProduct.entries()) {
      const product = productMap.get(productId)
      if (!product) {
        setError("One selected product is no longer available.")
        return
      }
      const availableQuantity =
        product.quantity + (activeSaleQuantities.get(productId) ?? 0)
      if (totalRequested > availableQuantity) {
        setError(`Insufficient stock for ${product.name}.`)
        return
      }
    }

    setSubmitting(true)

    try {
      if (paymentStatus === "unpaid") {
        if (!customerDraft.name.trim()) {
          showFieldError("customerName", "Customer name is required for unpaid sales.")
          return false
        }
        if (!customerDraft.phone.trim()) {
          showFieldError("customerPhone", "Customer phone is required for unpaid sales.")
          return false
        }
        if (!outstanding?.paymentDate) {
          setError("Payment date is required for unpaid sales.")
          return false
        }
      }

      const previousSale = activeSale
      const response = await fetch(
        activeSaleId ? `/api/sales/${activeSaleId}` : "/api/sales",
        {
          method: activeSaleId ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: orderedItems,
            suppliers: supplierPayload.length ? supplierPayload : undefined,
            notes: notes.trim(),
            paymentStatus,
            paymentMethod: paymentStatus === "paid" ? paymentMethod : undefined,
            customer:
              customerDraft.name.trim() || customerDraft.phone.trim()
                ? {
                    name: customerDraft.name.trim(),
                    phone: customerDraft.phone.trim(),
                  }
                : undefined,
            outstanding:
              paymentStatus === "unpaid"
                ? {
                    customerName: customerDraft.name.trim(),
                    customerPhone: customerDraft.phone.trim(),
                    paymentDate: outstanding?.paymentDate,
                  }
                : undefined,
          }),
        }
      )

      const body = await response.json()
      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to save sale.")
        return false
      }

      const savedSale = normalizeSaleResponse(body.data as SaleClient, previousSale)
      // The server sends the payables it stored, including payments already
      // made on the Payables page.
      savedSale.suppliers =
        (body.data as SaleClient).suppliers ?? []
      if (!getSaleCustomerName(savedSale) && customerDraft.name.trim()) {
        savedSale.customer = {
          name: customerDraft.name.trim(),
          phone: customerDraft.phone.trim(),
        }
      }
      updateProductQuantities(previousSale?.items ?? [], savedSale.items)
      setSales((current) => {
        if (previousSale) {
          return current.map((sale) =>
            sale._id === savedSale._id ? savedSale : sale
          )
        }
        return [savedSale, ...current]
      })
      if (!previousSale) {
        setCurrentPage(1)
      }
      resetForm()
      refreshLoanNotifications()
      router.refresh()
      return true
    } catch {
      setError("Failed to save sale.")
      return false
    } finally {
      setSubmitting(false)
    }
  }

  const handleRecordSale = () => {
    if (paymentStatus === "unpaid") {
      setOutstandingOpen(true)
      return
    }

    submitSale()
  }

  const handleOutstandingSubmit = async () => {
    const didSubmit = await submitSale(outstandingDraft)
    if (didSubmit) {
      setOutstandingOpen(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          Transactions
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">Sales</h2>
        <p className="text-sm text-muted-foreground">
          Logged in as: {currentUserLabel}
        </p>
      </div>

      <section className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <h3 className="text-base font-semibold">
            {activeSaleId ? "Edit Sale" : "Record Sale"}
          </h3>
          {activeSaleId ? (
            <Button variant="outline" onClick={resetForm} disabled={submitting}>
              Cancel Edit
            </Button>
          ) : null}
        </div>
        <div className="space-y-3">
          {draftItems.map((item, index) => {
            const sourceToggle = (
              <div
                role="group"
                aria-label={`Where item ${index + 1} comes from`}
                className="inline-flex w-fit rounded-md border border-border bg-card p-0.5 md:col-span-full"
              >
                {(
                  [
                    ["stock", "From stock"],
                    ["sourced", "From another shop"],
                  ] as const
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    type="button"
                    size="sm"
                    variant={item.source === value ? "secondary" : "ghost"}
                    aria-pressed={item.source === value}
                    onClick={() => setDraftSource(index, value)}
                  >
                    {value === "sourced" ? (
                      <Store aria-hidden="true" className="size-4" />
                    ) : null}
                    {label}
                  </Button>
                ))}
              </div>
            )

            if (item.source === "sourced") {
              const quantity = Number(item.quantity)
              const sellingPrice = Number(item.sellingPrice)
              const costPrice = Number(item.costPrice)
              const showMargin =
                item.costPrice !== "" &&
                item.sellingPrice !== "" &&
                Number.isFinite(costPrice) &&
                Number.isFinite(sellingPrice)
              const margin = showMargin
                ? (sellingPrice - costPrice) *
                  (Number.isFinite(quantity) && quantity > 0 ? quantity : 1)
                : 0
              return (
                <div
                  key={`${index}-sourced`}
                  className="grid gap-3 rounded-md border border-dashed border-brand/60 bg-brand/5 p-3 md:grid-cols-[1.5fr_1.2fr_0.9fr_0.9fr_auto]"
                >
                  {sourceToggle}
                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    <span>
                      Item
                      <RequiredMark />
                    </span>
                    <Input
                      value={item.name}
                      placeholder="e.g. Blue plastic chair"
                      aria-required="true"
                      onChange={(event) =>
                        setDraftItem(index, "name", event.target.value)
                      }
                    />
                  </label>

                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    <span>
                      Quantity
                      <RequiredMark />
                    </span>
                    <div className="flex gap-2 [&>input]:min-w-0">
                      <Input
                        className="flex-1"
                        type="number"
                        min={0}
                        step="any"
                        placeholder="e.g. 3"
                        aria-required="true"
                        value={item.quantity}
                        onChange={(event) =>
                          setDraftItem(index, "quantity", event.target.value)
                        }
                      />
                      <Input
                        className="w-24 shrink-0"
                        aria-label="Unit"
                        placeholder="pcs"
                        value={item.unit}
                        onChange={(event) =>
                          setDraftItem(index, "unit", event.target.value)
                        }
                      />
                    </div>
                  </label>

                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    <span>
                      Selling Price
                      <RequiredMark />
                    </span>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="e.g. 1200"
                      aria-required="true"
                      value={item.sellingPrice}
                      onChange={(event) =>
                        setDraftItem(index, "sellingPrice", event.target.value)
                      }
                    />
                  </label>

                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    <span>
                      Price Paid
                      <RequiredMark />
                    </span>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="e.g. 900"
                      aria-required="true"
                      aria-describedby={`sourced-cost-hint-${index}`}
                      value={item.costPrice ?? ""}
                      onChange={(event) =>
                        setDraftItem(index, "costPrice", event.target.value)
                      }
                    />
                  </label>

                  <div className="flex items-end">
                    <Button
                      variant="ghost"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => removeDraftItem(index)}
                      disabled={draftItems.length === 1}
                    >
                      <X aria-hidden="true" className="size-4" />
                      Remove
                    </Button>
                  </div>

                  <label className="grid gap-1.5 text-sm font-medium text-foreground md:col-span-2">
                    <span>
                      Bought from (shop)
                      <RequiredMark />
                    </span>
                    <Input
                      list="sourced-shop-names"
                      value={item.supplierName}
                      placeholder="Shop name"
                      aria-required="true"
                      onChange={(event) =>
                        setDraftItem(index, "supplierName", event.target.value)
                      }
                    />
                  </label>

                  <p
                    id={`sourced-cost-hint-${index}`}
                    className="self-end text-xs text-muted-foreground tabular-nums md:col-span-3"
                  >
                    Price paid is per unit, to the other shop. Not taken from
                    stock.
                    {showMargin ? (
                      <>
                        {" "}
                        Profit on this line:{" "}
                        <span
                          className={
                            margin < 0
                              ? "font-medium text-destructive"
                              : "font-medium text-foreground"
                          }
                        >
                          {formatCurrency(margin)}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>
              )
            }

            const selectedProduct = item.productId
              ? productMap.get(item.productId)
              : null
            return (
              <div
                key={`${index}-${item.productId}`}
                className={`grid gap-3 rounded-md border border-border bg-muted/30 p-3 ${
                  isAdmin
                    ? // Quantity is wider: it holds the unit picker too.
                      "md:grid-cols-[1.4fr_1.4fr_0.8fr_0.8fr_auto]"
                    : "md:grid-cols-[1.5fr_1.4fr_1fr_auto]"
                }`}
              >
                {sourceToggle}
                <label className="grid gap-1.5 text-sm font-medium text-foreground">
                  Product
                  <ProductSearchSelect
                    products={productOptions}
                    value={item.productId}
                    onValueChange={(value) => {
                      const product = productMap.get(value)
                      setDraftFields(index, {
                        productId: value,
                        // A new product starts in its base unit.
                        unit: "",
                        ...(product
                          ? {
                              sellingPrice: String(product.price),
                              ...(isAdmin
                                ? {
                                    costPrice: String(
                                      product.costPrice ?? product.price
                                    ),
                                  }
                                : {}),
                            }
                          : {}),
                      })
                    }}
                  />
                </label>

                <label className="grid gap-1.5 text-sm font-medium text-foreground">
                  Quantity
                  <div className="flex gap-2 [&>input]:min-w-24 [&>input]:flex-1">
                    <Input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="e.g. 3"
                      value={item.quantity}
                      onChange={(event) =>
                        setDraftItem(index, "quantity", event.target.value)
                      }
                    />
                    {selectedProduct &&
                    (selectedProduct.packUnits?.length ?? 0) > 0 ? (
                      <Select
                        value={
                          findUnitOption(selectedProduct, item.unit)?.name ??
                          selectedProduct.unit
                        }
                        onValueChange={(value) => {
                          const option = findUnitOption(selectedProduct, value)
                          if (!option) return
                          // Each unit has its own price; the cost follows the
                          // unit so profit stays per unit sold.
                          setDraftFields(index, {
                            unit: option.isBase ? "" : option.name,
                            sellingPrice: String(option.price),
                            ...(isAdmin
                              ? {
                                  costPrice: String(
                                    roundCost(
                                      (selectedProduct.costPrice ??
                                        selectedProduct.price) * option.factor
                                    )
                                  ),
                                }
                              : {}),
                          })
                        }}
                      >
                        <SelectTrigger className="w-36 shrink-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {getUnitOptions(selectedProduct).map((option) => (
                            <SelectItem key={option.name} value={option.name}>
                              {describeUnit(option, selectedProduct.unit)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : null}
                  </div>
                </label>

                <label className="grid gap-1.5 text-sm font-medium text-foreground">
                  Selling Price
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="e.g. 1200"
                    value={item.sellingPrice}
                    onChange={(event) =>
                      setDraftItem(index, "sellingPrice", event.target.value)
                    }
                  />
                </label>

                {isAdmin ? (
                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    Cost Price
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="e.g. 800"
                      value={item.costPrice ?? ""}
                      onChange={(event) =>
                        setDraftItem(index, "costPrice", event.target.value)
                      }
                    />
                  </label>
                ) : null}

                <div className="flex items-end">
                  <Button
                    variant="ghost"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => removeDraftItem(index)}
                    disabled={draftItems.length === 1}
                  >
                    <X aria-hidden="true" className="size-4" />
                    Remove
                  </Button>
                </div>

                {selectedProduct ? (
                  <p className="text-xs text-muted-foreground tabular-nums md:col-span-full">
                    Base price:{" "}
                    {formatCurrency(
                      (selectedProduct.costPrice ?? selectedProduct.price) *
                        getCostUnit(selectedProduct).factor
                    )}{" "}
                    per {getCostUnit(selectedProduct).name} | Available:{" "}
                    {formatStock(
                      selectedProduct.quantity +
                        (activeSaleQuantities.get(item.productId) ?? 0),
                      selectedProduct
                    )}
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={addDraftItem}>
            <Plus aria-hidden="true" className="size-4" />
            Add Item
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              setDraftItems((current) => [...current, emptySourcedDraft])
            }
          >
            <Store aria-hidden="true" className="size-4" />
            Add Item From Another Shop
          </Button>
        </div>

        <datalist id="sourced-shop-names">
          {knownShopNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        {draftShops.length > 0 ? (
          <div className="space-y-3 rounded-md border border-border bg-card p-3">
            <div>
              <h4 className="text-sm font-semibold">Paying the other shops</h4>
              <p className="text-xs text-muted-foreground">
                Unpaid amounts are tracked on the Payables page until paid.
              </p>
            </div>
            {draftShops.map((shop) => {
              const draft = getSupplierDraft(shop.key)
              // Editing a shop that is already paid: if the cost went up,
              // keeping "Paid" ticked records the extra as paid today.
              const saved = activeSale?.suppliers?.find(
                (supplier) => supplierKey(supplier.name) === shop.key
              )
              const extraCost = saved ? shop.cost - saved.amountPaid : 0
              const showExtraWarning =
                draft.paymentStatus === "paid" &&
                saved !== undefined &&
                saved.amountPaid > 0 &&
                extraCost >= 0.005
              return (
                <div
                  key={shop.key}
                  className="grid gap-3 border-t border-border pt-3 md:grid-cols-[1.2fr_1fr_1fr_1fr]"
                >
                  <div className="grid content-start gap-0.5 text-sm">
                    <span className="font-medium">{shop.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Cost: {formatCurrency(shop.cost)}
                    </span>
                  </div>
                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    Shop phone
                    <Input
                      inputMode="tel"
                      placeholder="Optional"
                      value={draft.phone}
                      onChange={(event) =>
                        setSupplierDraft(shop.key, { phone: event.target.value })
                      }
                    />
                  </label>
                  <div className="grid content-start gap-1.5 text-sm font-medium text-foreground">
                    <span aria-hidden="true">Payment to shop</span>
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 font-normal">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 cursor-pointer accent-primary"
                        checked={draft.paymentStatus === "paid"}
                        onChange={(event) =>
                          setSupplierDraft(shop.key, {
                            paymentStatus: event.target.checked
                              ? "paid"
                              : "unpaid",
                          })
                        }
                      />
                      Paid
                    </label>
                    {draft.paymentStatus === "unpaid" ? (
                      <span className="text-xs font-normal text-muted-foreground">
                        Not ticked: owed, shown on Payables.
                      </span>
                    ) : null}
                  </div>
                  {draft.paymentStatus === "paid" ? (
                    <label className="grid gap-1.5 text-sm font-medium text-foreground">
                      Paid with
                      <Select
                        value={draft.paymentMethod}
                        onValueChange={(value) =>
                          setSupplierDraft(shop.key, {
                            paymentMethod: value as "cash" | "bank" | "mobile",
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="cash">Cash</SelectItem>
                          <SelectItem value="bank">Bank</SelectItem>
                          <SelectItem value="mobile">Mobile Money</SelectItem>
                        </SelectContent>
                      </Select>
                    </label>
                  ) : (
                    <label className="grid gap-1.5 text-sm font-medium text-foreground">
                      Pay by (optional)
                      <Input
                        type="date"
                        value={draft.dueDate}
                        onChange={(event) =>
                          setSupplierDraft(shop.key, {
                            dueDate: event.target.value,
                          })
                        }
                      />
                    </label>
                  )}
                  {showExtraWarning ? (
                    <p
                      role="status"
                      className="flex items-start gap-1.5 rounded-md bg-warning/10 px-3 py-2 text-xs text-warning ring-1 ring-warning/20 ring-inset md:col-span-full"
                    >
                      <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        This now costs {formatCurrency(extraCost)} more than was
                        already paid. Saving with &ldquo;Paid&rdquo; ticked
                        records that {formatCurrency(extraCost)} as paid today
                        by the method above. Untick it if the extra is still
                        owed.
                      </span>
                    </p>
                  ) : null}
                </div>
              )
            })}
          </div>
        ) : null}

        <div
          aria-live="polite"
          className="flex items-center justify-between rounded-md border border-primary/20 bg-primary/5 px-4 py-3 text-sm"
        >
          <span className="font-medium text-muted-foreground">Total to be paid</span>
          <span className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
            {formatCurrency(draftTotal)}
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            <span>
              Customer name
              {paymentStatus === "unpaid" ? <RequiredMark /> : null}
            </span>
            <Input
              aria-invalid={fieldError("customerName") ? true : undefined}
              aria-describedby={fieldError("customerName") ? "sale-customer-name-error" : undefined}
              aria-required={paymentStatus === "unpaid"}
              value={customerDraft.name}
              placeholder="Optional for paid sales"
              onChange={(event) =>
                setCustomerDraft((current) => ({
                  ...current,
                  name: event.target.value,
                }))
              }
            />
            <FieldError id="sale-customer-name-error" message={fieldError("customerName")} />
          </label>

          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            <span>
              Customer phone
              {paymentStatus === "unpaid" ? <RequiredMark /> : null}
            </span>
            <Input
              aria-invalid={fieldError("customerPhone") ? true : undefined}
              aria-describedby={fieldError("customerPhone") ? "sale-customer-phone-error" : undefined}
              aria-required={paymentStatus === "unpaid"}
              inputMode="tel"
              value={customerDraft.phone}
              placeholder="Optional for paid sales"
              onChange={(event) =>
                setCustomerDraft((current) => ({
                  ...current,
                  phone: event.target.value,
                }))
              }
            />
            <FieldError id="sale-customer-phone-error" message={fieldError("customerPhone")} />
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            Payment status
            <Select
              value={paymentStatus}
              onValueChange={(value) =>
                setPaymentStatus(value as "paid" | "unpaid")
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Select status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="paid">Paid</SelectItem>
                <SelectItem value="unpaid">Unpaid</SelectItem>
              </SelectContent>
            </Select>
          </label>

          {paymentStatus === "paid" ? (
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Payment method
              <Select
                value={paymentMethod}
                onValueChange={(value) =>
                  setPaymentMethod(value as "cash" | "bank" | "mobile")
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select method" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank">Bank</SelectItem>
                  <SelectItem value="mobile">Mobile Money</SelectItem>
                </SelectContent>
              </Select>
            </label>
          ) : null}
        </div>

        <label className="grid gap-1.5 text-sm font-medium text-foreground">
          Notes (optional)
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="min-h-20 w-full rounded-md border border-input bg-card px-3 py-2 text-base font-normal text-foreground shadow-xs transition-[color,border-color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 md:text-sm"
            placeholder="Any note for this sale"
          />
        </label>

        {error && !errorField ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

        <div className="flex justify-end border-t border-border pt-4">
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={handleRecordSale}
            disabled={
              submitting ||
              // With no products, a sale can still be made from sourced items.
              (productOptions.length === 0 &&
                !draftItems.some((item) => item.source === "sourced"))
            }
          >
            {submitting
              ? activeSaleId
                ? "Saving..."
                : "Recording..."
              : activeSaleId
                ? "Save Changes"
                : "Record Sale"}
          </Button>
        </div>
      </section>

      <Dialog open={outstandingOpen} onOpenChange={setOutstandingOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Loan details</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Payment date
              <Input
                type="date"
                value={outstandingDraft.paymentDate}
                onChange={(event) =>
                  setOutstandingDraft((current) => ({
                    ...current,
                    paymentDate: event.target.value,
                  }))
                }
              />
            </label>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOutstandingOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleOutstandingSubmit}
              disabled={submitting}
            >
              {submitting
                ? activeSaleId
                  ? "Saving..."
                  : "Recording..."
                : activeSaleId
                  ? "Save Changes"
                  : "Record Sale"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={invoiceDialogOpen}
        onOpenChange={(open) => {
          if (open) {
            setInvoiceDialogOpen(true)
          } else {
            closeInvoiceDialog()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create invoice from sale</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            {invoiceSale ? (
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                <p className="font-medium">
                  {invoiceSale.createdAtLabel ?? "Sale"} -{" "}
                  {formatCurrency(invoiceSale.totalAmount)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {invoiceSale.items.length} item
                  {invoiceSale.items.length === 1 ? "" : "s"}
                </p>
              </div>
            ) : null}
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Customer name
              <Input
                value={invoiceDraft.customerName}
                onChange={(event) =>
                  setInvoiceDraft((current) => ({
                    ...current,
                    customerName: event.target.value,
                  }))
                }
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                Customer phone
                <Input
                  inputMode="tel"
                  value={invoiceDraft.customerPhone}
                  onChange={(event) =>
                    setInvoiceDraft((current) => ({
                      ...current,
                      customerPhone: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                Customer email
                <Input
                  type="email"
                  value={invoiceDraft.customerEmail}
                  onChange={(event) =>
                    setInvoiceDraft((current) => ({
                      ...current,
                      customerEmail: event.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Invoice status
              <Select
                value={invoiceDraft.status}
                onValueChange={(value) =>
                  setInvoiceDraft((current) => ({
                    ...current,
                    status: value as "paid" | "unpaid",
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                </SelectContent>
              </Select>
            </label>
            {invoiceError ? (
              <p role="alert" className="text-sm text-destructive">{invoiceError}</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeInvoiceDialog}
              disabled={invoiceSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={createInvoice}
              disabled={invoiceSubmitting}
            >
              {invoiceSubmitting ? "Creating..." : "Create Invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="w-full sm:max-w-sm">
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setCurrentPage(1)
            }}
            placeholder="Search by customer name or phone"
            aria-label="Search sales by customer name or phone"
          />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            From
            <Input
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(event) => {
                setDateFrom(event.target.value)
                setCurrentPage(1)
              }}
              aria-label="Filter sales from date"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            To
            <Input
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(event) => {
                setDateTo(event.target.value)
                setCurrentPage(1)
              }}
              aria-label="Filter sales to date"
            />
          </label>
          {dateFrom || dateTo ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDateFrom("")
                setDateTo("")
                setCurrentPage(1)
              }}
            >
              Clear dates
            </Button>
          ) : null}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead data-sticky-col>Time</TableHead>
              <TableHead>Customer Name</TableHead>
              <TableHead>Customer Phone</TableHead>
              <TableHead>Items Sold</TableHead>
              <TableHead className="text-right">Cost Price</TableHead>
              <TableHead className="text-right">Sold Price</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Logged By</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedSales.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={10} className="py-10 text-center text-muted-foreground">
                  {search.trim() || dateFrom || dateTo
                    ? "No matching sales found."
                    : "No sales recorded yet."}
                </TableCell>
              </TableRow>
            ) : (
              paginatedSales.map((sale, saleIndex) => {
                const customerName = getSaleCustomerName(sale) || "-"
                const customerPhone = getSaleCustomerPhone(sale) || "-"
                const items = sale.items.length
                  ? sale.items
                  : [
                      {
                        productId: `${sale._id}-empty`,
                        quantity: 0,
                        sellingPrice: 0,
                        lineTotal: 0,
                      },
                    ]
                const rowSpan = items.length

                return (
                  <Fragment key={sale._id}>
                    {items.map((item, itemIndex) => (
                      <TableRow
                        key={`${sale._id}-${item.productId}-${itemIndex}`}
                        className={
                          saleIndex % 2 === 1
                            ? "bg-muted/30"
                            : undefined
                        }
                      >
                        {itemIndex === 0 ? (
                          <TableCell rowSpan={rowSpan} data-sticky-col className="align-top">
                            <div className="w-32 whitespace-normal sm:w-auto sm:whitespace-nowrap">
                              {sale.createdAtLabel ?? "-"}
                              <span className="mt-0.5 block font-medium text-foreground sm:hidden">
                                {customerName}
                              </span>
                            </div>
                          </TableCell>
                        ) : null}
                        {itemIndex === 0 ? (
                          <>
                            <TableCell rowSpan={rowSpan} className="align-top font-medium">
                              {customerName}
                            </TableCell>
                            <TableCell rowSpan={rowSpan} className="align-top text-muted-foreground">
                              {customerPhone}
                            </TableCell>
                          </>
                        ) : null}
                        <TableCell>
                          <div className="whitespace-normal wrap-break-word">
                            <p className="font-medium">
                              {getItemLabel(item)} ({item.quantity} {item.unit ?? "pcs"})
                            </p>
                            {item.sku ? (
                              <p className="font-mono text-xs text-muted-foreground">
                                {item.sku}
                              </p>
                            ) : null}
                            {item.source === "sourced" ? (
                              <span className="mt-1 inline-flex w-fit items-center gap-1 rounded-md bg-brand/10 px-2 py-0.5 text-xs font-medium text-foreground ring-1 ring-brand/30 ring-inset">
                                <Store aria-hidden="true" className="size-3" />
                                From {item.supplierName || "another shop"}
                                {sale.suppliers?.some(
                                  (supplier) =>
                                    supplier.paymentStatus === "unpaid" &&
                                    supplierKey(supplier.name) ===
                                      supplierKey(item.supplierName ?? "")
                                )
                                  ? " · not paid yet"
                                  : null}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {formatCurrency(item.basePrice ?? 0)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="grid justify-items-end gap-1">
                            <span>{formatCurrency(item.sellingPrice)}</span>
                            {isSoldBelowCost(item) ? (
                              <span className="inline-flex w-fit items-center gap-1 rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive ring-1 ring-destructive/20 ring-inset">
                                <AlertTriangle aria-hidden="true" className="size-3.5" />
                                Sold below cost
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        {itemIndex === 0 ? (
                          <>
                            <TableCell rowSpan={rowSpan} className="text-right align-top font-semibold">
                              {formatCurrency(sale.totalAmount)}
                            </TableCell>
                            <TableCell rowSpan={rowSpan} className="align-top">
                              <div className="flex flex-col items-start gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
                                    sale.paymentStatus === "unpaid"
                                      ? "bg-warning/10 text-warning ring-warning/20"
                                      : "bg-success/10 text-success ring-success/20"
                                  }`}
                                >
                                  <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                                  {getStatusLabel(sale.paymentStatus)}
                                </span>
                                {getReturnStatusLabel(sale.returnStatus) ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-info/10 px-2 py-0.5 text-xs font-medium text-info ring-1 ring-info/20 ring-inset">
                                    <RotateCcw aria-hidden="true" className="size-3" />
                                    {getReturnStatusLabel(sale.returnStatus)}
                                  </span>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell rowSpan={rowSpan} className="align-top text-muted-foreground">
                              {sale.createdByName ?? "Unknown User"}
                            </TableCell>
                            <TableCell rowSpan={rowSpan} className="align-top">
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openInvoiceDialog(sale)}
                                  disabled={invoicedSaleIds.has(sale._id)}
                                >
                                  <FilePlus2 className="size-4" />
                                  {invoicedSaleIds.has(sale._id)
                                    ? "Invoiced"
                                    : "Invoice"}
                                </Button>
                                {isAdmin ? (
                                  <>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => openEdit(sale)}
                                      disabled={deletingSaleId === sale._id}
                                    >
                                      <Pencil className="size-4" />
                                      Edit
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="destructive"
                                      size="sm"
                                      onClick={() => {
                                        setDeleteError(null)
                                        setDeleteTarget(sale)
                                      }}
                                      disabled={deletingSaleId === sale._id}
                                    >
                                      <Trash2 className="size-4" />
                                      {deletingSaleId === sale._id
                                        ? "Deleting..."
                                        : "Delete"}
                                    </Button>
                                  </>
                                ) : null}
                              </div>
                            </TableCell>
                          </>
                        ) : null}
                      </TableRow>
                    ))}
                  </Fragment>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-col gap-3 text-sm text-muted-foreground tabular-nums sm:flex-row sm:items-center sm:justify-between">
        <p>
          Showing {visibleStart}-{visibleEnd} of {filteredSales.length} sales
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
            disabled={safeCurrentPage === 1}
          >
            Previous
          </Button>
          <span className="min-w-20 text-center">
            Page {safeCurrentPage} of {pageCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setCurrentPage((page) => Math.min(pageCount, page + 1))
            }
            disabled={safeCurrentPage === pageCount}
          >
            Next
          </Button>
        </div>
      </div>

      {isAdmin ? (
        <section className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-xs sm:p-5">
          <div>
            <h3 className="text-base font-semibold">Deleted Sales</h3>
            <p className="text-sm text-muted-foreground">
              Retained for records and excluded from all business numbers.
              Restoring returns a sale to the active list and re-applies its
              stock movement.
            </p>
          </div>

          {restoreError ? (
            <p role="alert" className="text-sm text-destructive">{restoreError}</p>
          ) : null}

          <div className="overflow-hidden rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Items Sold</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Deleted By</TableHead>
                  <TableHead>Deleted On</TableHead>
                  <TableHead>Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDeletedSales.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                      {dateFrom || dateTo || search.trim()
                        ? "No matching deleted sales."
                        : "No deleted sales."}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredDeletedSales.map((sale) => (
                    <TableRow key={sale._id}>
                      <TableCell>{sale.createdAtLabel ?? "-"}</TableCell>
                      <TableCell className="whitespace-normal">
                        {getSaleCustomerName(sale) || "-"}
                      </TableCell>
                      <TableCell className="whitespace-normal wrap-break-word">
                        {sale.items
                          .map(
                            (item) =>
                              `${getItemLabel(item)} (${item.quantity} ${
                                item.unit ?? "pcs"
                              })`
                          )
                          .join(", ")}
                      </TableCell>
                      <TableCell className="text-right">{formatCurrency(sale.totalAmount)}</TableCell>
                      <TableCell className="text-muted-foreground">{getStatusLabel(sale.paymentStatus)}</TableCell>
                      <TableCell className="text-muted-foreground">{sale.deletedByName ?? "-"}</TableCell>
                      <TableCell>{sale.deletedAtLabel ?? "-"}</TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRestoreError(null)
                            setRestoreTarget(sale)
                          }}
                          disabled={restoringId === sale._id}
                        >
                          <RotateCcw className="size-4" />
                          {restoringId === sale._id ? "Restoring..." : "Restore"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      ) : null}

      <PasswordConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deletingSaleId) {
            setDeleteTarget(null)
            setDeleteError(null)
          }
        }}
        title="Delete sale?"
        description="The sold quantities return to inventory, any linked invoice is hidden, and any return recorded against this sale is deleted too. You can restore the sale later from Deleted Sales."
        confirmLabel="Delete Sale"
        pendingLabel="Deleting..."
        pending={deletingSaleId !== null}
        error={deleteError}
        onConfirm={deleteSale}
      />

      <PasswordConfirmDialog
        open={restoreTarget !== null}
        onOpenChange={(open) => {
          if (!open && !restoringId) {
            setRestoreTarget(null)
            setRestoreError(null)
          }
        }}
        title="Restore sale?"
        description="This returns the sale to the active list and business numbers, and its sold quantities are deducted from inventory again."
        confirmLabel="Restore Sale"
        pendingLabel="Restoring..."
        confirmVariant="default"
        pending={restoringId !== null}
        error={restoreError}
        onConfirm={restoreSale}
      />
    </div>
  )
}
