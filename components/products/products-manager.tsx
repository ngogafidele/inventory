"use client"

// Manages product records, catalog actions, and branch inventory display.
import { useMemo, useState } from "react"
import { formatCurrency } from "@/lib/utils/format"
import { formatKigaliDateInput } from "@/lib/utils/time"
import {
  Activity,
  CircleX,
  ClipboardCheck,
  Clock,
  FileText,
  PackagePlus,
  PackageSearch,
  Plus,
  TriangleAlert,
  X,
} from "lucide-react"
import type { ProductRequestClient } from "@/lib/db/product-requests"
import { productEditSnapshot } from "@/lib/product-edit"
import { Button } from "@/components/ui/button"
import {
  ProductMonitorDialog,
  type MonitorProduct,
} from "@/components/products/product-monitor-dialog"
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
  COMMON_UNITS,
  describeUnit,
  findUnitOption,
  formatStock,
  getCostUnit,
  getUnitOptions,
  roundCost,
  roundMoney,
  toBaseQuantity,
  type PackUnit,
} from "@/lib/utils/units"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

type ProductClient = {
  _id: string
  name: string
  sku: string
  // Base unit; stock, cost, threshold, and price are per one of it.
  unit: string
  packUnits?: PackUnit[]
  costUnit?: string
  quantity: number
  lowStockThreshold: number
  // Per base unit; entered and shown per cost unit (see getCostUnit).
  costPrice: number
  price: number
  lastRestock?: string
  lastRestockLabel?: string
  supplierName?: string
  createdAt?: string
  updatedAt?: string
}

export type ProductsManagerProps = {
  initialProducts: ProductClient[]
  // Admins get every pending request to review; other users their own
  // pending and recently rejected ones.
  initialRequests: ProductRequestClient[]
  initialReviewRequestId?: string
  isAdmin: boolean
  // Whether the active store sells in package units (see PACK_UNIT_STORES).
  packUnitsEnabled: boolean
}

type PackUnitRow = {
  name: string
  factor: string
  price: string
}

type FormState = {
  name: string
  sku: string
  unit: string
  packUnits: PackUnitRow[]
  // Unit the cost field is in; empty means the default (largest package).
  costUnit: string
  // Unit the stock field is counted in; empty means the cost unit.
  stockUnit: string
  // Unit the low-stock threshold is counted in; empty means the cost unit.
  thresholdUnit: string
  quantity: string
  lowStockThreshold: string
  costPrice: string
  price: string
  supplierName: string
  supplierPhone: string
}

type ReceiveFormState = {
  supplierName: string
  supplierPhone: string
  // Unit bought in; empty means the base unit.
  unit: string
  quantity: string
  unitCost: string
  receivedAt: string
}

const emptyForm: FormState = {
  name: "",
  sku: "",
  unit: "",
  packUnits: [],
  costUnit: "",
  stockUnit: "",
  thresholdUnit: "",
  quantity: "",
  lowStockThreshold: "",
  costPrice: "",
  price: "",
  supplierName: "",
  supplierPhone: "",
}

function getEmptyReceiveForm(): ReceiveFormState {
  return {
    supplierName: "",
    supplierPhone: "",
    unit: "",
    quantity: "",
    unitCost: "",
    receivedAt: formatKigaliDateInput(new Date()),
  }
}

function requestFormState(request: ProductRequestClient): FormState {
  const costUnit = getCostUnit(request)
  // Stock and threshold reopen in the unit they were counted in when that
  // divides evenly (240 bottles -> 10 crates), else in the base unit.
  const inUnit = (baseCount: number, unitName?: string) => {
    const unit = unitName ? findUnitOption(request, unitName) : costUnit
    return unit && baseCount > 0 && baseCount % unit.factor === 0
      ? { unit: unit.name, count: String(baseCount / unit.factor) }
      : { unit: request.unit, count: String(baseCount) }
  }
  const stock = inUnit(request.quantity, request.openingUnit)
  const threshold = inUnit(request.lowStockThreshold)
  return {
    name: request.name,
    sku: "",
    unit: request.unit,
    packUnits: request.packUnits.map((pack) => ({
      name: pack.name,
      factor: String(pack.factor),
      price: String(pack.price),
    })),
    costUnit: costUnit.name,
    stockUnit: stock.unit,
    quantity: stock.count,
    thresholdUnit: threshold.unit,
    lowStockThreshold: threshold.count,
    costPrice: String(roundMoney(request.costPrice * costUnit.factor)),
    price: String(request.price),
    supplierName: request.supplierName ?? "",
    supplierPhone: request.supplierPhone ?? "",
  }
}

const PRODUCTS_PER_PAGE = 20

export function ProductsManager({
  initialProducts,
  initialRequests,
  initialReviewRequestId,
  isAdmin,
  packUnitsEnabled,
}: ProductsManagerProps) {
  const initialReview = isAdmin
    ? initialRequests.find((request) => request._id === initialReviewRequestId && request.status === "pending")
    : undefined
  const [products, setProducts] = useState(initialProducts)
  const [requests, setRequests] = useState(initialRequests)
  const [formState, setFormState] = useState<FormState>(() => initialReview ? requestFormState(initialReview) : emptyForm)
  const [activeProductId, setActiveProductId] = useState<string | null>(initialReview?.kind === "edit" ? initialReview.productId ?? null : null)
  // Set while an admin is reviewing a request in the product form.
  const [reviewRequestId, setReviewRequestId] = useState<string | null>(initialReview?._id ?? null)
  const reviewingRequest = requests.find((request) => request._id === reviewRequestId)
  const editRequestMode = Boolean((activeProductId && !isAdmin) || reviewingRequest?.kind === "edit")
  const [rejectTarget, setRejectTarget] = useState<ProductRequestClient | null>(
    null
  )
  const [rejectReason, setRejectReason] = useState("")
  const [requestError, setRequestError] = useState<string | null>(null)
  const [receiveProduct, setReceiveProduct] = useState<ProductClient | null>(
    null
  )
  const [receiveForm, setReceiveForm] =
    useState<ReceiveFormState>(getEmptyReceiveForm)
  const [monitorProduct, setMonitorProduct] = useState<MonitorProduct | null>(
    null
  )
  const [monitorOpen, setMonitorOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(Boolean(initialReview))
  const [receiveDialogOpen, setReceiveDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(
    initialReviewRequestId && !initialReview ? "This request is no longer pending or is not available in this branch." : null
  )
  const [errorField, setErrorField] = useState<string | null>(null)
  // Client-side validation errors are shown under the field they belong to.
  const fieldError = (field: string) => (errorField === field ? error : null)
  const showFieldError = (field: string, message: string) => {
    setErrorField(field)
    setError(message)
  }
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [currentPage, setCurrentPage] = useState(1)
  const [catalogDownloading, setCatalogDownloading] = useState(false)

  // The form's units as currently typed, so the cost field can be entered per
  // crate even before the product is saved.
  const formBaseUnit = formState.unit.trim() || "pcs"
  const formPackUnits: PackUnit[] = formState.packUnits
    .map((row) => ({
      name: row.name.trim(),
      factor: Number(row.factor),
      price: Number(row.price) || 0,
    }))
    .filter((pack) => pack.name && Number.isInteger(pack.factor) && pack.factor >= 2)
  const formCostUnit = getCostUnit({
    unit: formBaseUnit,
    price: Number(formState.price) || 0,
    packUnits: formPackUnits,
    costUnit: formState.costUnit,
  })
  const formCostUnitOptions = getUnitOptions({
    unit: formBaseUnit,
    price: 0,
    packUnits: formPackUnits,
  })
  // Stock can be counted in any of the form's units (10 crates); it is saved
  // in base units.
  const formStockUnit =
    findUnitOption(
      { unit: formBaseUnit, price: 0, packUnits: formPackUnits },
      formState.stockUnit || formCostUnit.name
    ) ?? formCostUnitOptions[0]
  const formStockQuantity = Number(formState.quantity)
  const formStockBase =
    formState.quantity.trim() === ""
      ? 0
      : formStockQuantity === 0
        ? 0
        : toBaseQuantity(formStockQuantity, formStockUnit.factor)
  // The threshold is counted the same way (alert below 2 crates) and saved in
  // base units.
  const formThresholdUnit =
    findUnitOption(
      { unit: formBaseUnit, price: 0, packUnits: formPackUnits },
      formState.thresholdUnit || formCostUnit.name
    ) ?? formCostUnitOptions[0]
  const formThresholdCount = Number(formState.lowStockThreshold)
  const formThresholdBase =
    formState.lowStockThreshold.trim() === "" || formThresholdCount === 0
      ? 0
      : toBaseQuantity(formThresholdCount, formThresholdUnit.factor)
  // Cost per base unit, derived from what was typed per cost unit.
  const costValue = Number(formState.costPrice) / formCostUnit.factor
  const hasFormCost =
    formState.costPrice.trim() !== "" && Number.isFinite(costValue) && costValue >= 0
  const priceValue = Number(formState.price)
  const showPriceWarning =
    formState.costPrice.trim() !== "" &&
    formState.price.trim() !== "" &&
    !Number.isNaN(costValue) &&
    !Number.isNaN(priceValue) &&
    priceValue < costValue
  const receiveQuantityValue = Number(receiveForm.quantity)
  const receiveUnitCostValue = Number(receiveForm.unitCost)
  const receiveUnit = receiveProduct
    ? findUnitOption(receiveProduct, receiveForm.unit)
    : null
  const receiveBaseQuantity =
    receiveUnit && receiveForm.quantity.trim() !== ""
      ? toBaseQuantity(receiveQuantityValue, receiveUnit.factor)
      : null
  const receiveTotal =
    Number.isFinite(receiveQuantityValue) &&
    Number.isFinite(receiveUnitCostValue)
      ? Math.max(0, receiveQuantityValue) * Math.max(0, receiveUnitCostValue)
      : 0
  // The supplier price becomes the product's cost, stored per base unit: a
  // crate of 24 bought at 24,000 costs 1,000 per bottle.
  const receiveCostPreview =
    receiveUnit &&
    receiveForm.unitCost.trim() !== "" &&
    Number.isFinite(receiveUnitCostValue) &&
    receiveUnitCostValue >= 0
      ? receiveUnitCostValue / receiveUnit.factor
      : null

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return products

    return products.filter((product) => {
      return (
        product.name.toLowerCase().includes(query) ||
        product.sku.toLowerCase().includes(query) ||
        (product.unit ?? "").toLowerCase().includes(query)
      )
    })
  }, [products, search])

  const pageCount = Math.max(
    1,
    Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE)
  )
  const safeCurrentPage = Math.min(currentPage, pageCount)
  const pageStart = (safeCurrentPage - 1) * PRODUCTS_PER_PAGE
  const paginatedProducts = filteredProducts.slice(
    pageStart,
    pageStart + PRODUCTS_PER_PAGE
  )
  const visibleStart = filteredProducts.length === 0 ? 0 : pageStart + 1
  const visibleEnd = Math.min(
    pageStart + PRODUCTS_PER_PAGE,
    filteredProducts.length
  )

  const resetForm = () => {
    setFormState({
      ...emptyForm,
    })
    setActiveProductId(null)
    setReviewRequestId(null)
    setError(null)
    setErrorField(null)
  }

  const setPackUnitRow = (
    rowIndex: number,
    field: keyof PackUnitRow,
    value: string
  ) => {
    setFormState((prev) => ({
      ...prev,
      packUnits: prev.packUnits.map((row, index) =>
        index === rowIndex ? { ...row, [field]: value } : row
      ),
    }))
  }

  const openCreate = () => {
    resetForm()
    setDialogOpen(true)
  }

  const openEdit = (product: ProductClient) => {
    setReviewRequestId(null)
    setFormState({
      name: product.name,
      sku: product.sku,
      unit: product.unit ?? "pcs",
      packUnits: (product.packUnits ?? []).map((pack) => ({
        name: pack.name,
        factor: String(pack.factor),
        price: String(pack.price),
      })),
      // Existing stock opens in the base unit: 187 bottles is not a whole
      // number of crates.
      stockUnit: product.unit ?? "pcs",
      quantity: String(product.quantity ?? 0),
      // Shown in the cost unit when it divides evenly (48 bottles -> 2 crates).
      ...(() => {
        const threshold = product.lowStockThreshold ?? 0
        const unit = getCostUnit(product)
        return threshold > 0 && threshold % unit.factor === 0
          ? {
              thresholdUnit: unit.name,
              lowStockThreshold: String(threshold / unit.factor),
            }
          : {
              thresholdUnit: product.unit ?? "pcs",
              lowStockThreshold: String(threshold),
            }
      })(),
      costUnit: getCostUnit(product).name,
      // Shown per cost unit: 500 per bottle appears as 12,000 per crate.
      costPrice: String(
        roundMoney((product.costPrice ?? 0) * getCostUnit(product).factor)
      ),
      price: String(product.price ?? 0),
      supplierName: "",
      supplierPhone: "",
    })
    setActiveProductId(product._id)
    setError(null)
    setErrorField(null)
    setDialogOpen(true)
  }

  // Opens the request in the product form so the admin can correct it before
  // approving; what the form holds on approval is what gets created.
  const openReview = (request: ProductRequestClient) => {
    setFormState(requestFormState(request))
    setActiveProductId(request.kind === "edit" ? request.productId ?? null : null)
    setReviewRequestId(request._id)
    setError(null)
    setErrorField(null)
    setDialogOpen(true)
  }

  const submitReject = async () => {
    if (!rejectTarget) return
    setSubmitting(true)
    setRequestError(null)

    try {
      const response = await fetch(
        `/api/product-requests/${rejectTarget._id}/reject`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: rejectReason.trim() }),
        }
      )
      const body = await response.json()
      if (!response.ok || !body?.success) {
        setRequestError(body?.error ?? "Failed to reject product.")
        return
      }

      setRequests((current) =>
        current.filter((request) => request._id !== rejectTarget._id)
      )
      window.dispatchEvent(new Event("product-requests:refresh"))
      // Rejecting from the review form closes it too.
      if (reviewRequestId === rejectTarget._id) {
        setDialogOpen(false)
        resetForm()
      }
      setRejectTarget(null)
      setRejectReason("")
    } catch {
      setRequestError("Failed to reject product.")
    } finally {
      setSubmitting(false)
    }
  }

  const withdrawRequest = async (request: ProductRequestClient) => {
    if (!window.confirm(`Withdraw the request for "${request.name}"?`)) return
    setSubmitting(true)
    setError(null)
    setErrorField(null)

    try {
      const response = await fetch(`/api/product-requests/${request._id}`, {
        method: "DELETE",
      })
      const body = await response.json()
      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to withdraw request.")
        return
      }

      setRequests((current) => current.filter((item) => item._id !== request._id))
      window.dispatchEvent(new Event("product-requests:refresh"))
    } catch {
      setError("Failed to withdraw request.")
    } finally {
      setSubmitting(false)
    }
  }

  const openMonitor = (product: ProductClient) => {
    setMonitorProduct({
      _id: product._id,
      name: product.name,
      sku: product.sku,
      unit: product.unit ?? "pcs",
    })
    setMonitorOpen(true)
  }

  const openReceive = (product: ProductClient) => {
    setReceiveProduct(product)
    // Deliveries default to the unit cost is thought of in (e.g. crates),
    // with the current cost for that unit as the starting supplier price.
    const costUnit = getCostUnit(product)
    setReceiveForm({
      ...getEmptyReceiveForm(),
      unit: costUnit.name,
      unitCost: String(roundMoney((product.costPrice ?? 0) * costUnit.factor)),
    })
    setError(null)
    setErrorField(null)
    setReceiveDialogOpen(true)
  }

  const submitReceive = async () => {
    if (!receiveProduct) return
    setErrorField(null)

    const supplierName = receiveForm.supplierName.trim()
    const supplierPhone = receiveForm.supplierPhone.trim()
    const quantity = Number(receiveForm.quantity)
    const unitCost = Number(receiveForm.unitCost)

    if (!supplierName) {
      showFieldError("receiveSupplierName", "Supplier name is required.")
      return
    }
    if (!supplierPhone) {
      showFieldError("receiveSupplierPhone", "Supplier phone is required.")
      return
    }
    if (!receiveForm.receivedAt) {
      showFieldError("receiveReceivedAt", "Received date is required.")
      return
    }

    const unit = findUnitOption(receiveProduct, receiveForm.unit)
    if (!unit || !Number.isFinite(quantity) || quantity <= 0) {
      showFieldError("receiveQuantity", "Quantity must be more than 0.")
      return
    }
    if (Number.isNaN(unitCost) || unitCost < 0) {
      showFieldError("receiveUnitCost", "Cost must be 0 or more.")
      return
    }
    if (toBaseQuantity(quantity, unit.factor) === null) {
      showFieldError(
        "receiveQuantity",
        `${quantity} ${unit.name} is not a whole number of ${receiveProduct.unit}.`
      )
      return
    }

    setSubmitting(true)
    setError(null)
    setErrorField(null)

    try {
      const response = await fetch(
        `/api/products/${receiveProduct._id}/receipts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            supplierName,
            supplierPhone,
            unit: unit.name,
            quantity,
            unitCost,
            receivedAt: receiveForm.receivedAt,
          }),
        }
      )
      const body = await response.json()

      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to receive product.")
        return
      }

      const updatedProduct = body.data.product as ProductClient
      const receipt = body.data.receipt as
        | { supplierName?: string; receivedAt?: string }
        | undefined
      setProducts((current) =>
        current.map((product) =>
          product._id === receiveProduct._id
            ? {
                ...updatedProduct,
                lastRestock: receipt?.receivedAt,
                lastRestockLabel: receiveForm.receivedAt,
                supplierName: receipt?.supplierName ?? supplierName,
              }
            : product
        )
      )
      setReceiveDialogOpen(false)
      setReceiveProduct(null)
      setReceiveForm(getEmptyReceiveForm())
    } catch {
      setError("Failed to receive product.")
    } finally {
      setSubmitting(false)
    }
  }

  const submitForm = async () => {
    const trimmedName = formState.name.trim()
    const trimmedUnit = formState.unit.trim()
    const supplierName = formState.supplierName?.trim() ?? ""
    const supplierPhone = formState.supplierPhone?.trim() ?? ""

    setErrorField(null)

    if (!trimmedName) {
      showFieldError("name", "Name is required.")
      return
    }

    if (!trimmedUnit) {
      showFieldError("unit", "Base unit is required.")
      return
    }

    if (!activeProductId && Boolean(supplierName) !== Boolean(supplierPhone)) {
      showFieldError(
        supplierName ? "supplierPhone" : "supplierName",
        "Supplier name and phone must be provided together."
      )
      return
    }

    // Blank rows are ignored; a partly filled row is an error.
    const packUnits: PackUnit[] = []
    for (const row of formState.packUnits) {
      const name = row.name.trim()
      if (!name && !row.factor.trim() && !row.price.trim()) continue
      const factor = Number(row.factor)
      const price = Number(row.price)
      if (
        !name ||
        !Number.isInteger(factor) ||
        factor < 2 ||
        row.price.trim() === "" ||
        !Number.isFinite(price) ||
        price < 0
      ) {
        setError(
          `Package unit "${name || "(no name)"}" needs a name, how many ${trimmedUnit} it holds (2 or more), and a price.`
        )
        return
      }
      packUnits.push({ name, factor, price })
    }

    // Stock is saved in base units: 10 crates of 24 saves as 240 bottles.
    // Same default as the form shows: an unset stock unit means the cost unit.
    const stockUnit = formState.stockUnit
      ? findUnitOption({ unit: trimmedUnit, price: 0, packUnits }, formState.stockUnit)
      : null
    const stockCount = Number(formState.quantity || 0)
    const stockUnitUsed =
      stockUnit ??
      getCostUnit({ unit: trimmedUnit, price: 0, packUnits, costUnit: formState.costUnit })
    const baseStock =
      stockCount === 0 ? 0 : toBaseQuantity(stockCount, stockUnitUsed.factor)
    if (!editRequestMode && (baseStock === null || !Number.isFinite(stockCount) || stockCount < 0)) {
      setError(
        `${formState.quantity} ${stockUnitUsed.name} is not a whole number of ${trimmedUnit}.`
      )
      return
    }

    // Threshold likewise: 2 crates of 24 saves as 48 bottles.
    const thresholdUnitUsed =
      (formState.thresholdUnit
        ? findUnitOption({ unit: trimmedUnit, price: 0, packUnits }, formState.thresholdUnit)
        : null) ??
      getCostUnit({ unit: trimmedUnit, price: 0, packUnits, costUnit: formState.costUnit })
    const thresholdCount = Number(formState.lowStockThreshold || 0)
    const baseThreshold =
      thresholdCount === 0
        ? 0
        : toBaseQuantity(thresholdCount, thresholdUnitUsed.factor)
    if (
      baseThreshold === null ||
      !Number.isFinite(thresholdCount) ||
      thresholdCount < 0
    ) {
      setError(
        `Low stock threshold: ${formState.lowStockThreshold} ${thresholdUnitUsed.name} is not a whole number of ${trimmedUnit}.`
      )
      return
    }

    // Stored per base unit: 12,000 entered per crate of 24 saves as 500.
    const costUnit = getCostUnit({
      unit: trimmedUnit,
      price: 0,
      packUnits,
      costUnit: formState.costUnit,
    })

    setSubmitting(true)
    setError(null)
    setErrorField(null)

    const payload = {
      name: trimmedName,
      unit: trimmedUnit,
      packUnits,
      quantity: baseStock,
      ...(!activeProductId && stockUnitUsed.factor > 1
        ? { openingUnit: stockUnitUsed.name }
        : {}),
      lowStockThreshold: baseThreshold,
      costUnit: costUnit.name,
      costPrice: roundCost(Number(formState.costPrice || 0) / costUnit.factor),
      price: Number(formState.price || 0),
      ...(!activeProductId && supplierName && supplierPhone
        ? { supplierName, supplierPhone }
        : {}),
    }

    // Admins create directly or approve a request; everyone else submits a
    // request that waits for an admin.
    const endpoint = reviewRequestId
      ? `/api/product-requests/${reviewRequestId}/approve`
      : activeProductId && !isAdmin
      ? "/api/product-requests"
      : activeProductId
      ? `/api/products/${activeProductId}`
        : isAdmin
          ? "/api/products"
          : "/api/product-requests"

    try {
      const response = await fetch(endpoint, {
        method: activeProductId && isAdmin && !reviewRequestId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editRequestMode
          ? reviewRequestId
            ? productEditSnapshot(payload)
            : { kind: "edit", productId: activeProductId,
                original: productEditSnapshot(products.find((product) => product._id === activeProductId)!),
                changes: productEditSnapshot(payload) }
          : payload),
      })

      const body = await response.json()
      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to save product.")
        return
      }

      if (!reviewRequestId && !isAdmin) {
        window.dispatchEvent(new Event("product-requests:refresh"))
        setRequests((current) => [body.data as ProductRequestClient, ...current])
        setDialogOpen(false)
        resetForm()
        return
      }

      if (reviewRequestId) {
        window.dispatchEvent(new Event("product-requests:refresh"))
        setRequests((current) =>
          current.filter((request) => request._id !== reviewRequestId)
        )
      }

      const updated = body.data as ProductClient
      const productForList =
        !activeProductId && supplierName && supplierPhone && updated.quantity > 0
          ? {
              ...updated,
              lastRestock: new Date().toISOString(),
              lastRestockLabel: "Today",
              supplierName,
            }
          : updated

      setProducts((current) => {
        if (activeProductId) {
          return current.map((item) =>
            item._id === activeProductId ? { ...item, ...productForList } : item
          )
        }
        return [productForList, ...current]
      })
      setCurrentPage(1)

      setDialogOpen(false)
      resetForm()
    } catch {
      setError("Failed to save product.")
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (password: string) => {
    const productId = deleteTarget
    if (!productId) return

    setSubmitting(true)
    setError(null)
    setErrorField(null)
    setDeleteError(null)

    try {
      const response = await fetch(`/api/products/${productId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      })
      const body = await response.json()
      if (!response.ok || !body?.success) {
        // Kept inside the dialog so a mistyped password can be corrected
        // without losing which product was being deleted.
        setDeleteError(body?.error ?? "Failed to delete product.")
        return
      }

      setProducts((current) =>
        current.filter((product) => product._id !== productId)
      )
      setDeleteTarget(null)
    } catch {
      setDeleteError("Failed to delete product.")
    } finally {
      setSubmitting(false)
    }
  }

  const produceCatalogPdf = async () => {
    setCatalogDownloading(true)
    setError(null)
    setErrorField(null)

    try {
      const response = await fetch("/api/products/catalog/pdf")

      if (!response.ok) {
        const body = await response.json().catch(() => null)
        setError(body?.error ?? "Failed to download catalog PDF.")
        return
      }

      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      const disposition = response.headers.get("content-disposition")
      const filename =
        disposition?.match(/filename="(.+)"/)?.[1] ?? "products-catalog.pdf"
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch {
      setError("Failed to download catalog PDF.")
    } finally {
      setCatalogDownloading(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Catalog
          </p>
          <h2 className="text-2xl font-semibold tracking-tight">Products</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label="Search products"
            placeholder="Search products"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setCurrentPage(1)
            }}
            className="w-full sm:w-56"
          />
          <Button
            variant="outline"
            onClick={produceCatalogPdf}
            disabled={catalogDownloading}
          >
            <FileText className="size-4" />
            {catalogDownloading ? "Preparing..." : "Catalog PDF"}
          </Button>
          {/* Open to every user: non-admins submit a request for approval. */}
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button onClick={openCreate}>
                  {isAdmin ? "Add Product" : "Request Product"}
                </Button>
              </DialogTrigger>
              {/* Wide enough for quantity + unit pickers and the package-units table. */}
              <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>
                    {editRequestMode
                      ? reviewRequestId ? "Review product edit" : "Request product edit"
                      : activeProductId
                      ? "Edit product"
                      : reviewRequestId
                        ? "Review product request"
                        : isAdmin
                          ? "Add product"
                          : "Request new product"}
                  </DialogTitle>
                </DialogHeader>
                <div className="grid gap-4">
                  {!isAdmin ? (
                    <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
                      {activeProductId ? "Your changes take effect only after admin approval. The current product remains available." : "An admin will confirm this product before it can be sold."}
                    </p>
                  ) : reviewRequestId ? (
                    <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                      {editRequestMode ? "Compare the values below. You can change the proposed details in the form before approving. Stock quantity is unchanged." : "Correct anything that needs it, then approve to add the product to the catalog."}
                    </p>
                  ) : null}
                  {reviewingRequest?.kind === "edit" ? (
                    <div className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-3">
                      <Table>
                        <TableHeader><TableRow><TableHead>Detail</TableHead><TableHead>Current</TableHead><TableHead>Requested</TableHead></TableRow></TableHeader>
                        <TableBody>
                          {(["name", "unit", "costUnit", "costPrice", "price", "lowStockThreshold", "packUnits"] as const).map((field) => {
                            const current = products.find((product) => product._id === reviewingRequest.productId)
                            const labels = { name: "Name", unit: "Base unit", costUnit: "Cost unit", costPrice: "Cost / base unit", price: "Price / base unit", lowStockThreshold: "Low stock / base units", packUnits: "Package units" }
                            const display = (value: unknown) => Array.isArray(value)
                              ? (value as PackUnit[]).map((pack) => `${pack.name}: ${pack.factor} base units, ${formatCurrency(pack.price)}`).join("; ") || "None"
                              : String(value ?? "—")
                            return <TableRow key={field}><TableCell>{labels[field]}</TableCell><TableCell>{current ? display(productEditSnapshot(current)[field]) : "Product unavailable"}</TableCell><TableCell>{display(reviewingRequest[field])}</TableCell></TableRow>
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  ) : null}
                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    <span>
                      Name
                      <RequiredMark />
                    </span>
                    <Input
                      aria-invalid={fieldError("name") ? true : undefined}
                      aria-describedby={fieldError("name") ? "product-name-error" : undefined}
                      aria-required="true"
                      value={formState.name}
                      onChange={(event) =>
                        setFormState((prev) => ({
                          ...prev,
                          name: event.target.value,
                        }))
                      }
                    />
                    <FieldError id="product-name-error" message={fieldError("name")} />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium text-foreground">
                    <span>
                      Base unit (smallest unit sold)
                      <RequiredMark />
                    </span>
                    <Input
                      aria-invalid={fieldError("unit") ? true : undefined}
                      aria-describedby={fieldError("unit") ? "product-unit-error" : undefined}
                      aria-required="true"
                      placeholder="pcs, bottle, g"
                      list="product-unit-suggestions"
                      value={formState.unit}
                      onChange={(event) =>
                        setFormState((prev) => ({
                          ...prev,
                          unit: event.target.value,
                        }))
                      }
                    />
                    <FieldError id="product-unit-error" message={fieldError("unit")} />
                  </label>
                  <datalist id="product-unit-suggestions">
                    {COMMON_UNITS.map((unit) => (
                      <option key={unit} value={unit} />
                    ))}
                  </datalist>
                  {/* Package units are offered only where the store sells in them. */}
                  {packUnitsEnabled ? (
                    <div className="grid gap-2 rounded-lg border border-border bg-muted/40 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">Package units</p>
                          <p className="text-xs text-muted-foreground">
                            Bought or sold by the crate, box, or sack? Add it here with how
                            many {formState.unit.trim() || "base units"} it holds. Its selling
                            price is set with the other prices below.
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={formState.packUnits.length >= 10}
                          onClick={() =>
                            setFormState((prev) => ({
                              ...prev,
                              packUnits: [
                                ...prev.packUnits,
                                { name: "", factor: "", price: "" },
                              ],
                            }))
                          }
                        >
                          <Plus aria-hidden="true" className="size-4" />
                          Add unit
                        </Button>
                      </div>
                      {formState.packUnits.map((row, rowIndex) => (
                        <div
                          key={rowIndex}
                          className="grid grid-cols-[1fr_1fr_auto] items-end gap-2"
                        >
                          <label className="grid gap-1 text-xs font-medium text-foreground">
                            Unit
                            <Input
                              placeholder="crate"
                              list="product-unit-suggestions"
                              value={row.name}
                              onChange={(event) =>
                                setPackUnitRow(rowIndex, "name", event.target.value)
                              }
                            />
                          </label>
                          <label className="grid gap-1 text-xs font-medium text-foreground">
                            {formState.unit.trim() || "Base units"} in it
                            <Input
                              type="number"
                              min={2}
                              step={1}
                              placeholder="24"
                              value={row.factor}
                              onChange={(event) =>
                                setPackUnitRow(rowIndex, "factor", event.target.value)
                              }
                            />
                          </label>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setFormState((prev) => ({
                                ...prev,
                                packUnits: prev.packUnits.filter(
                                  (_, index) => index !== rowIndex
                                ),
                              }))
                            }
                          >
                            <X aria-hidden="true" className="size-4" />
                            Remove
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {!editRequestMode ? <label className="grid gap-1.5 text-sm font-medium text-foreground">
                      {activeProductId ? "Quantity" : "Opening stock"} (
                      {formStockUnit.name})
                      <div className="flex gap-2 [&>input]:min-w-24 [&>input]:flex-1">
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          placeholder="e.g. 10"
                          value={formState.quantity}
                          onChange={(event) =>
                            setFormState((prev) => ({
                              ...prev,
                              quantity: event.target.value,
                            }))
                          }
                        />
                        {formCostUnitOptions.length > 1 ? (
                          <Select
                            value={formStockUnit.name}
                            onValueChange={(value) =>
                              // Converts when the count divides evenly, so
                              // 240 bottles becomes 10 crates.
                              setFormState((prev) => {
                                const next = formCostUnitOptions.find(
                                  (option) => option.name === value
                                )
                                if (!next) return prev
                                const count = Number(prev.quantity)
                                const base =
                                  prev.quantity.trim() === "" || count === 0
                                    ? null
                                    : toBaseQuantity(count, formStockUnit.factor)
                                return {
                                  ...prev,
                                  stockUnit: next.name,
                                  quantity:
                                    base !== null && base % next.factor === 0
                                      ? String(base / next.factor)
                                      : prev.quantity,
                                }
                              })
                            }
                          >
                            <SelectTrigger className="w-36 shrink-0">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {formCostUnitOptions.map((option) => (
                                <SelectItem key={option.name} value={option.name}>
                                  {describeUnit(option, formBaseUnit)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : null}
                      </div>
                      {formStockUnit.factor > 1 && formState.quantity.trim() !== "" ? (
                        <span
                          className={`text-xs ${
                            formStockBase === null
                              ? "text-destructive"
                              : "text-muted-foreground"
                          }`}
                        >
                          {formStockBase === null
                            ? `Not a whole number of ${formBaseUnit}.`
                            : `= ${formatStock(formStockBase, { unit: formBaseUnit, packUnits: formPackUnits })} (${formStockBase} ${formBaseUnit})`}
                        </span>
                      ) : null}
                    </label> : null}
                    <label className="grid gap-1.5 text-sm font-medium text-foreground">
                      Low Stock Threshold ({formThresholdUnit.name}, optional)
                      <div className="flex gap-2 [&>input]:min-w-24 [&>input]:flex-1">
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          placeholder="Defaults to 0"
                          value={formState.lowStockThreshold}
                          onChange={(event) =>
                            setFormState((prev) => ({
                              ...prev,
                              lowStockThreshold: event.target.value,
                            }))
                          }
                        />
                        {formCostUnitOptions.length > 1 ? (
                          <Select
                            value={formThresholdUnit.name}
                            onValueChange={(value) =>
                              // Converts when the count divides evenly, so
                              // 48 bottles becomes 2 crates.
                              setFormState((prev) => {
                                const next = formCostUnitOptions.find(
                                  (option) => option.name === value
                                )
                                if (!next) return prev
                                const count = Number(prev.lowStockThreshold)
                                const base =
                                  prev.lowStockThreshold.trim() === "" || count === 0
                                    ? null
                                    : toBaseQuantity(count, formThresholdUnit.factor)
                                return {
                                  ...prev,
                                  thresholdUnit: next.name,
                                  lowStockThreshold:
                                    base !== null && base % next.factor === 0
                                      ? String(base / next.factor)
                                      : prev.lowStockThreshold,
                                }
                              })
                            }
                          >
                            <SelectTrigger className="w-36 shrink-0">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {formCostUnitOptions.map((option) => (
                                <SelectItem key={option.name} value={option.name}>
                                  {describeUnit(option, formBaseUnit)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : null}
                      </div>
                      {formThresholdUnit.factor > 1 &&
                      formState.lowStockThreshold.trim() !== "" ? (
                        <span
                          className={`text-xs ${
                            formThresholdBase === null
                              ? "text-destructive"
                              : "text-muted-foreground"
                          }`}
                        >
                          {formThresholdBase === null
                            ? `Not a whole number of ${formBaseUnit}.`
                            : `= ${formThresholdBase} ${formBaseUnit}`}
                        </span>
                      ) : null}
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="grid gap-1.5 text-sm font-medium text-foreground">
                      Cost Price (per {formCostUnit.name})
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="e.g. 12000"
                        value={formState.costPrice}
                        onChange={(event) =>
                          setFormState((prev) => ({
                            ...prev,
                            costPrice: event.target.value,
                          }))
                        }
                      />
                    </label>
                    {formCostUnitOptions.length > 1 ? (
                      <label className="grid gap-1.5 text-sm font-medium text-foreground">
                        Cost entered per
                        <Select
                          value={formCostUnit.name}
                          onValueChange={(value) =>
                            // Keeps the same total value: 12,000 per crate
                            // becomes 500 per bottle, not 12,000 per bottle.
                            setFormState((prev) => {
                              const next = formCostUnitOptions.find(
                                (option) => option.name === value
                              )
                              const entered = Number(prev.costPrice)
                              if (!next) return prev
                              return {
                                ...prev,
                                costUnit: next.name,
                                costPrice:
                                  prev.costPrice.trim() === "" ||
                                  !Number.isFinite(entered)
                                    ? prev.costPrice
                                    : String(
                                        roundMoney(
                                          (entered / formCostUnit.factor) *
                                            next.factor
                                        )
                                      ),
                              }
                            })
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {formCostUnitOptions.map((option) => (
                              <SelectItem key={option.name} value={option.name}>
                                {describeUnit(option, formBaseUnit)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </label>
                    ) : null}
                  </div>
                  {formCostUnit.factor > 1 ? (
                    // Calculated from the package cost as it is typed; the
                    // value saved is this per-base-unit cost.
                    <div className="grid gap-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          Cost per {formBaseUnit} (calculated)
                        </span>
                        <span className="font-semibold text-foreground">
                          {hasFormCost ? formatCurrency(costValue) : "-"}
                        </span>
                      </div>
                      {formCostUnitOptions
                        .filter(
                          (option) =>
                            !option.isBase && option.name !== formCostUnit.name
                        )
                        .map((option) => (
                          <div
                            key={option.name}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="text-muted-foreground">
                              Cost per {option.name}
                            </span>
                            <span className="text-foreground">
                              {hasFormCost
                                ? formatCurrency(costValue * option.factor)
                                : "-"}
                            </span>
                          </div>
                        ))}
                    </div>
                  ) : null}
                  {!activeProductId ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="grid gap-1.5 text-sm font-medium text-foreground">
                        Supplier name
                        <Input
                          aria-invalid={fieldError("supplierName") ? true : undefined}
                          aria-describedby={fieldError("supplierName") ? "product-supplier-name-error" : undefined}
                          value={formState.supplierName}
                          onChange={(event) =>
                            setFormState((prev) => ({
                              ...prev,
                              supplierName: event.target.value,
                            }))
                          }
                        />
                        <FieldError id="product-supplier-name-error" message={fieldError("supplierName")} />
                      </label>
                      <label className="grid gap-1.5 text-sm font-medium text-foreground">
                        Supplier phone
                        <Input
                          aria-invalid={fieldError("supplierPhone") ? true : undefined}
                          aria-describedby={fieldError("supplierPhone") ? "product-supplier-phone-error" : undefined}
                          inputMode="tel"
                          value={formState.supplierPhone}
                          onChange={(event) =>
                            setFormState((prev) => ({
                              ...prev,
                              supplierPhone: event.target.value,
                            }))
                          }
                        />
                        <FieldError id="product-supplier-phone-error" message={fieldError("supplierPhone")} />
                      </label>
                    </div>
                  ) : null}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="grid gap-1.5 text-sm font-medium text-foreground">
                      Selling Price (per {formState.unit.trim() || "base unit"})
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="e.g. 1000"
                        value={formState.price}
                        onChange={(event) =>
                          setFormState((prev) => ({
                            ...prev,
                            price: event.target.value,
                          }))
                        }
                      />
                      {showPriceWarning ? (
                        <span className="text-xs font-normal text-warning">
                          Warning: selling price is below cost price.
                        </span>
                      ) : null}
                    </label>
                    {/* Package unit prices sit with the base price; the units themselves are
                        defined under the base unit above. */}
                    {formState.packUnits.map((row, rowIndex) => {
                      const factor = Number(row.factor)
                      const packPrice = Number(row.price)
                      const belowCost =
                        hasFormCost &&
                        row.price.trim() !== "" &&
                        Number.isFinite(packPrice) &&
                        Number.isInteger(factor) &&
                        factor >= 2 &&
                        packPrice < costValue * factor
                      return (
                        <label key={rowIndex} className="grid gap-1 text-sm">
                          Selling Price (per{" "}
                          {row.name.trim() || `package unit ${rowIndex + 1}`})
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="e.g. 13500"
                            value={row.price}
                            onChange={(event) =>
                              setPackUnitRow(rowIndex, "price", event.target.value)
                            }
                          />
                          {belowCost ? (
                            <span className="text-xs font-normal text-warning">
                              Warning: selling price is below cost price.
                            </span>
                          ) : null}
                        </label>
                      )
                    })}
                  </div>
                  {error && !errorField ? (
                    <p role="alert" className="text-sm text-destructive">{error}</p>
                  ) : null}
                </div>
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => setDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  {reviewRequestId ? (
                    <Button
                      variant="destructive"
                      disabled={submitting}
                      onClick={() => {
                        const request = requests.find(
                          (item) => item._id === reviewRequestId
                        )
                        if (!request) return
                        setRequestError(null)
                        setRejectReason("")
                        setRejectTarget(request)
                      }}
                    >
                      Reject
                    </Button>
                  ) : null}
                  <Button onClick={submitForm} disabled={submitting}>
                    {submitting
                      ? "Saving..."
                      : editRequestMode
                        ? reviewRequestId ? "Approve changes" : "Submit for approval"
                      : activeProductId
                        ? "Save changes"
                        : reviewRequestId
                          ? "Approve product"
                          : isAdmin
                            ? "Create product"
                            : "Submit for approval"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
        </div>
      </div>
      {error && !errorField ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {requests.length > 0 ? (
        <section className="space-y-3 rounded-lg border border-warning/30 bg-warning/5 p-4">
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <ClipboardCheck aria-hidden="true" className="size-4 text-warning" />
              {isAdmin
                ? `Awaiting approval (${requests.length})`
                : "Your product requests"}
            </h3>
            <p className="text-xs text-muted-foreground">
              {isAdmin
                ? "Review new products and proposed edits before they take effect."
                : "New products and edits take effect after admin approval."}
            </p>
          </div>
          <div className="overflow-hidden rounded-md border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Opening Stock</TableHead>
                  <TableHead>Cost Price</TableHead>
                  <TableHead>Selling Price</TableHead>
                  <TableHead>{isAdmin ? "Submitted By" : "Status"}</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.map((request) => {
                  const costUnit = getCostUnit(request)
                  return (
                    <TableRow key={request._id}>
                      <TableCell className="font-medium">{request.name}<span className="block text-xs font-normal text-muted-foreground">{request.kind === "edit" ? "Product edit" : "New product"}</span></TableCell>
                      <TableCell>{request.kind === "edit" ? "Unchanged" : formatStock(request.quantity, request)}</TableCell>
                      <TableCell>
                        {formatCurrency(request.costPrice * costUnit.factor)}
                        {request.packUnits.length > 0 ? (
                          <span className="text-xs font-normal text-muted-foreground">
                            {" "}
                            / {costUnit.name}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        {formatCurrency(request.price)}
                        <span className="text-xs font-normal text-muted-foreground">
                          {" "}
                          / {request.unit}
                        </span>
                      </TableCell>
                      <TableCell>
                        {isAdmin ? (
                          request.submittedByName
                        ) : request.status === "rejected" ? (
                          <div className="grid gap-0.5">
                            <span className="inline-flex w-fit items-center gap-1 rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive ring-1 ring-destructive/20 ring-inset">
                              <CircleX aria-hidden="true" className="size-3.5" />
                              Rejected
                            </span>
                            {request.rejectionReason ? (
                              <span className="text-xs font-normal text-muted-foreground">
                                {request.rejectionReason}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning ring-1 ring-warning/20 ring-inset">
                            <Clock aria-hidden="true" className="size-3.5" />
                            Pending
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{request.createdAtLabel}</TableCell>
                      <TableCell className="text-right">
                        {isAdmin ? (
                          <div className="flex flex-wrap justify-end gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openReview(request)}
                              disabled={submitting}
                            >
                              Review
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => {
                                setRequestError(null)
                                setRejectReason("")
                                setRejectTarget(request)
                              }}
                              disabled={submitting}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : request.status === "pending" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => withdrawRequest(request)}
                            disabled={submitting}
                          >
                            Withdraw
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </section>
      ) : null}
      <Dialog
        open={rejectTarget !== null}
        onOpenChange={(open) => {
          if (!open && !submitting) {
            setRejectTarget(null)
            setRequestError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject {rejectTarget?.name ?? "product"}?</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              Reason (optional, shown to {rejectTarget?.submittedByName ?? "the submitter"})
              <Input
                maxLength={300}
                placeholder="e.g. Already sold under another name"
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
              />
            </label>
            {requestError ? (
              <p role="alert" className="text-sm text-destructive">{requestError}</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRejectTarget(null)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={submitReject}
              disabled={submitting}
            >
              {submitting ? "Rejecting..." : "Reject request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={receiveDialogOpen}
        onOpenChange={(open) => {
            setReceiveDialogOpen(open)
          if (!open) {
            setReceiveProduct(null)
            setReceiveForm(getEmptyReceiveForm())
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Receive {receiveProduct?.name ?? "product"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              <span>
                Supplier name
                <RequiredMark />
              </span>
              <Input
                aria-invalid={fieldError("receiveSupplierName") ? true : undefined}
                aria-describedby={fieldError("receiveSupplierName") ? "receive-supplier-name-error" : undefined}
                aria-required="true"
                value={receiveForm.supplierName}
                onChange={(event) =>
                  setReceiveForm((prev) => ({
                    ...prev,
                    supplierName: event.target.value,
                  }))
                }
              />
              <FieldError id="receive-supplier-name-error" message={fieldError("receiveSupplierName")} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              <span>
                Supplier phone
                <RequiredMark />
              </span>
              <Input
                aria-invalid={fieldError("receiveSupplierPhone") ? true : undefined}
                aria-describedby={fieldError("receiveSupplierPhone") ? "receive-supplier-phone-error" : undefined}
                aria-required="true"
                inputMode="tel"
                value={receiveForm.supplierPhone}
                onChange={(event) =>
                  setReceiveForm((prev) => ({
                    ...prev,
                    supplierPhone: event.target.value,
                  }))
                }
              />
              <FieldError id="receive-supplier-phone-error" message={fieldError("receiveSupplierPhone")} />
            </label>
            {receiveProduct && (receiveProduct.packUnits?.length ?? 0) > 0 ? (
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                Received in
                <Select
                  value={receiveUnit?.name ?? receiveProduct.unit}
                  onValueChange={(value) =>
                    // The cost follows the unit: 24,000 per crate of 24
                    // becomes 1,000 per bottle.
                    setReceiveForm((prev) => {
                      const current = findUnitOption(receiveProduct, prev.unit)
                      const next = findUnitOption(receiveProduct, value)
                      const entered = Number(prev.unitCost)
                      if (!current || !next) return prev
                      return {
                        ...prev,
                        unit: next.name,
                        unitCost:
                          prev.unitCost.trim() === "" || !Number.isFinite(entered)
                            ? prev.unitCost
                            : String(
                                roundMoney((entered / current.factor) * next.factor)
                              ),
                      }
                    })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {getUnitOptions(receiveProduct).map((option) => (
                      <SelectItem key={option.name} value={option.name}>
                        {describeUnit(option, receiveProduct.unit)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                <span>
                  Quantity ({receiveUnit?.name ?? receiveProduct?.unit ?? "pcs"})
                  <RequiredMark />
                </span>
                <Input
                  aria-invalid={fieldError("receiveQuantity") ? true : undefined}
                  aria-describedby={fieldError("receiveQuantity") ? "receive-quantity-error" : undefined}
                  aria-required="true"
                  type="number"
                  min={0}
                  step="any"
                  value={receiveForm.quantity}
                  onChange={(event) =>
                    setReceiveForm((prev) => ({
                      ...prev,
                      quantity: event.target.value,
                    }))
                  }
                />
                <FieldError id="receive-quantity-error" message={fieldError("receiveQuantity")} />
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-foreground">
                Cost per {receiveUnit?.name ?? receiveProduct?.unit ?? "unit"}{" "}
                (supplier price)
                <Input
                  aria-invalid={fieldError("receiveUnitCost") ? true : undefined}
                  aria-describedby={fieldError("receiveUnitCost") ? "receive-unit-cost-error" : undefined}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Price on the supplier invoice"
                  value={receiveForm.unitCost}
                  onChange={(event) =>
                    setReceiveForm((prev) => ({
                      ...prev,
                      unitCost: event.target.value,
                    }))
                  }
                />
                <FieldError id="receive-unit-cost-error" message={fieldError("receiveUnitCost")} />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm font-medium text-foreground">
              <span>
                Received date
                <RequiredMark />
              </span>
              <Input
                aria-invalid={fieldError("receiveReceivedAt") ? true : undefined}
                aria-describedby={fieldError("receiveReceivedAt") ? "receive-received-at-error" : undefined}
                aria-required="true"
                type="date"
                value={receiveForm.receivedAt}
                onChange={(event) =>
                  setReceiveForm((prev) => ({
                    ...prev,
                    receivedAt: event.target.value,
                  }))
                }
              />
              <FieldError id="receive-received-at-error" message={fieldError("receiveReceivedAt")} />
            </label>
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
              <span className="text-muted-foreground">Supplied goods cost</span>
              <span className="font-semibold text-foreground">
                {formatCurrency(receiveTotal)}
              </span>
            </div>
            {receiveProduct && (receiveProduct.packUnits?.length ?? 0) > 0 ? (
              <div className="grid gap-1 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">
                    In stock
                  </span>
                  <span className="font-medium text-foreground">
                    {formatStock(receiveProduct.quantity, receiveProduct)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">
                    New cost per {receiveProduct.unit} after receiving
                  </span>
                  <span className="font-semibold text-foreground">
                    {receiveCostPreview === null
                      ? "-"
                      : formatCurrency(receiveCostPreview)}
                  </span>
                </div>
              </div>
            ) : null}
            {error && !errorField ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReceiveDialogOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="button" onClick={submitReceive} disabled={submitting}>
              {submitting ? "Receiving..." : "Receive"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ProductMonitorDialog
        product={monitorProduct}
        open={monitorOpen}
        onOpenChange={(open) => {
          setMonitorOpen(open)
          if (!open) setMonitorProduct(null)
        }}
      />
      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead data-sticky-col>Name</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead className="text-right">Low Stock Threshold</TableHead>
              <TableHead className="text-right">Cost Price</TableHead>
              <TableHead className="text-right">Selling Price</TableHead>
              <TableHead>Last Restock</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedProducts.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={10}
                  className="py-10 text-center text-muted-foreground"
                >
                  <PackageSearch
                    aria-hidden="true"
                    className="mx-auto mb-2 size-5"
                  />
                  No products found.
                </TableCell>
              </TableRow>
            ) : (
              paginatedProducts.map((product, productIndex) => (
                <TableRow
                  key={product._id.toString()}
                  className={
                    productIndex % 2 === 1
                      ? "bg-muted/30"
                      : undefined
                  }
                >
                  <TableCell data-sticky-col className="font-medium">
                    <div className="w-32 whitespace-normal sm:w-auto sm:whitespace-nowrap">
                      {product.name}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {product.sku}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <span>{formatStock(product.quantity, product)}</span>
                      {product.quantity <= 0 ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive ring-1 ring-destructive/20 ring-inset">
                          <CircleX aria-hidden="true" className="size-3.5" />
                          Out of stock
                        </span>
                      ) : product.quantity <= (product.lowStockThreshold ?? 0) ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning ring-1 ring-warning/20 ring-inset">
                          <TriangleAlert aria-hidden="true" className="size-3.5" />
                          Low
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="grid gap-0.5">
                      <span>{product.unit ?? "pcs"}</span>
                      {(product.packUnits ?? []).map((pack) => (
                        <span
                          key={pack.name}
                          className="text-xs text-muted-foreground"
                        >
                          {pack.name} = {pack.factor} {product.unit} ·{" "}
                          {formatCurrency(pack.price)}
                        </span>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {formatStock(product.lowStockThreshold ?? 0, product)}
                  </TableCell>
                  <TableCell className="text-right">
                    {formatCurrency(
                      (product.costPrice ?? 0) * getCostUnit(product).factor
                    )}
                    {(product.packUnits?.length ?? 0) > 0 ? (
                      <span className="text-xs font-normal text-muted-foreground">
                        {" "}
                        / {getCostUnit(product).name}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <span className="font-medium">{formatCurrency(product.price)}</span>
                      {product.price < (product.costPrice ?? 0) ||
                      (product.packUnits ?? []).some(
                        (pack) => pack.price < (product.costPrice ?? 0) * pack.factor
                      ) ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning ring-1 ring-warning/20 ring-inset">
                          <TriangleAlert aria-hidden="true" className="size-3.5" />
                          Below cost
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>{product.lastRestockLabel ?? "-"}</TableCell>
                  <TableCell>{product.supplierName ?? "-"}</TableCell>
                  {isAdmin ? (
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openMonitor(product)}
                        >
                          <Activity className="size-4" />
                          Monitor
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openReceive(product)}
                          disabled={submitting}
                        >
                          <PackagePlus className="size-4" />
                          Receive
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(product)}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            setDeleteError(null)
                            setDeleteTarget(product._id)
                          }}
                          disabled={submitting}
                        >
                          Delete
                        </Button>
                      </div>
                    </TableCell>
                  ) : <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => openEdit(product)} disabled={submitting}>Request edit</Button></TableCell>}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-col gap-3 text-sm text-muted-foreground tabular-nums sm:flex-row sm:items-center sm:justify-between">
        <p>
          Showing {visibleStart}-{visibleEnd} of {filteredProducts.length} products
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

      <PasswordConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !submitting) {
            setDeleteTarget(null)
            setDeleteError(null)
          }
        }}
        title="Delete product?"
        description="This removes the product from the catalogue and from branch inventory."
        confirmLabel="Delete Product"
        pendingLabel="Deleting..."
        pending={submitting}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </div>
  )
}
