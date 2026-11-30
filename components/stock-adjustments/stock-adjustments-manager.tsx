"use client"

// Manages administrator-entered stock corrections with audit reasons.
import { useMemo, useState } from "react"
import { formatStock, type PackUnit } from "@/lib/utils/units"
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FieldError, RequiredMark } from "@/components/ui/field-error"
import { ProductSearchSelect } from "@/components/products/product-search-select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatInKigali } from "@/lib/utils/time"

type ProductOption = {
  _id: string
  name: string
  sku: string
  unit: string
  packUnits?: PackUnit[]
  quantity: number
}

type AdjustmentClient = {
  _id: string
  productId: string
  sku: string
  quantityChange: number
  reason: string
  createdAt?: string
}

export function StockAdjustmentsManager({
  initialAdjustments,
  products,
}: {
  initialAdjustments: AdjustmentClient[]
  products: ProductOption[]
}) {
  const [adjustments, setAdjustments] = useState(initialAdjustments)
  const [productId, setProductId] = useState("")
  const [quantityChange, setQuantityChange] = useState("")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<string | null>(null)
  // Client-side validation errors are shown under the field they belong to.
  const fieldError = (field: string) => (errorField === field ? error : null)
  const showFieldError = (field: string, message: string) => {
    setErrorField(field)
    setError(message)
  }
  const [submitting, setSubmitting] = useState(false)

  const productMap = useMemo(
    () => new Map(products.map((product) => [product._id, product])),
    [products]
  )

  const selectedProduct = productId ? productMap.get(productId) : null

  const submitAdjustment = async () => {
    setError(null)
    setErrorField(null)

    const numericChange = Number(quantityChange)
    if (!productId) {
      showFieldError("product", "Please select a product.")
      return
    }
    if (!Number.isInteger(numericChange) || numericChange === 0) {
      showFieldError("quantity", "Quantity change must be a non-zero integer.")
      return
    }
    if (reason.trim().length < 2) {
      showFieldError("reason", "Reason must be at least 2 characters.")
      return
    }

    if (selectedProduct && selectedProduct.quantity + numericChange < 0) {
      showFieldError("quantity", "Adjustment would make stock negative.")
      return
    }

    setSubmitting(true)
    try {
      const response = await fetch("/api/stock-adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId,
          quantityChange: numericChange,
          reason: reason.trim(),
        }),
      })

      const body = await response.json()
      if (!response.ok || !body?.success) {
        setError(body?.error ?? "Failed to create adjustment.")
        return
      }

      setAdjustments((current) => [body.data as AdjustmentClient, ...current])
      setQuantityChange("")
      setReason("")
    } catch {
      setError("Failed to create adjustment.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          Inventory Control
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">Stock Adjustments</h2>
      </div>

      <section className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-xs sm:p-5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal aria-hidden="true" className="size-4 text-muted-foreground" />
          <h3 className="text-base font-semibold">Adjust Stock</h3>
        </div>

        <div className="grid gap-3 md:grid-cols-[1.5fr_0.9fr_1.4fr_auto]">
          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            <span>
              Product
              <RequiredMark />
            </span>
            <ProductSearchSelect
              products={products}
              value={productId}
              onValueChange={setProductId}
            />
            <FieldError id="adjustment-product-error" message={fieldError("product")} />
          </label>

          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            {/* Adjustments are counted in the base unit (e.g. bottles, not crates). */}
            <span>
              Change ({selectedProduct?.unit ?? "base unit"})
              <RequiredMark />
            </span>
            <Input
              aria-invalid={fieldError("quantity") ? true : undefined}
              aria-describedby={fieldError("quantity") ? "adjustment-quantity-error" : undefined}
              aria-required="true"
              type="number"
              step="1"
              placeholder="-3 or 10"
              value={quantityChange}
              onChange={(event) => setQuantityChange(event.target.value)}
            />
            <FieldError id="adjustment-quantity-error" message={fieldError("quantity")} />
          </label>

          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            <span>
              Reason
              <RequiredMark />
            </span>
            <Input
              aria-invalid={fieldError("reason") ? true : undefined}
              aria-describedby={fieldError("reason") ? "adjustment-reason-error" : undefined}
              aria-required="true"
              placeholder="Damaged items, recount, etc."
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <FieldError id="adjustment-reason-error" message={fieldError("reason")} />
          </label>

          <div className="flex items-start md:pt-6">
            <Button
              onClick={submitAdjustment}
              disabled={submitting || products.length === 0}
            >
              {submitting ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>

        {selectedProduct ? (
          <p className="text-xs text-muted-foreground">
            Current stock: {formatStock(selectedProduct.quantity, selectedProduct)}
            {(selectedProduct.packUnits?.length ?? 0) > 0
              ? ` (${selectedProduct.quantity} ${selectedProduct.unit})`
              : ""}
          </p>
        ) : null}
        {error && !errorField ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </section>

      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Change</TableHead>
              <TableHead>Reason</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {adjustments.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={4} className="py-10 text-center text-muted-foreground">
                  No stock adjustments recorded yet.
                </TableCell>
              </TableRow>
            ) : null}
            {adjustments.map((adjustment, adjustmentIndex) => {
              const isIncrease = adjustment.quantityChange > 0
              return (
                <TableRow
                  key={adjustment._id}
                  className={
                    adjustmentIndex % 2 === 1
                      ? "bg-muted/30"
                      : undefined
                  }
                >
                  <TableCell>
                    {adjustment.createdAt
                      ? formatInKigali(adjustment.createdAt, {
                          year: "numeric",
                          month: "short",
                          day: "2-digit",
                        })
                      : "-"}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {adjustment.sku}
                  </TableCell>
                  <TableCell>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
                        isIncrease
                          ? "bg-success/10 text-success ring-success/20"
                          : "bg-warning/10 text-warning ring-warning/20"
                      }`}
                    >
                      {isIncrease ? (
                        <ArrowUp aria-hidden="true" className="size-3.5" />
                      ) : (
                        <ArrowDown aria-hidden="true" className="size-3.5" />
                      )}
                      {adjustment.quantityChange > 0
                        ? `+${adjustment.quantityChange}`
                        : adjustment.quantityChange}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-normal">{adjustment.reason}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
