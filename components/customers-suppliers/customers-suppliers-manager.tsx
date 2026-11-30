"use client"

// Shows customer purchase history and supplier receipt history.
import Link from "next/link"
import { useMemo, useState } from "react"
import { ShoppingCart } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatCurrency } from "@/lib/utils/format"
import { cn } from "@/lib/utils"

type CustomerSale = {
  _id: string
  createdAtLabel: string
  items: string
  totalAmount: number
  paymentStatus: "paid" | "unpaid"
}

type CustomerSummary = {
  id: string
  name: string
  phone: string
  totalPurchases: number
  salesCount: number
  purchases: CustomerSale[]
}

type SupplierReceipt = {
  _id: string
  receivedAtLabel: string
  productName: string
  sku: string
  quantity: number
  unit: string
  unitCost: number
  totalCost: number
}

type SupplierSummary = {
  id: string
  name: string
  phone: string
  totalSupplied: number
  receiptsCount: number
  receipts: SupplierReceipt[]
}

type ActiveTab = "customers" | "suppliers"

function buildSaleHref(customer: CustomerSummary) {
  const params = new URLSearchParams({
    customerName: customer.name,
  })
  if (customer.phone) params.set("customerPhone", customer.phone)
  return `/sales?${params.toString()}`
}

export function CustomersSuppliersManager({
  customers,
  suppliers,
}: {
  customers: CustomerSummary[]
  suppliers: SupplierSummary[]
}) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("customers")
  const [activeCustomerId, setActiveCustomerId] = useState("")
  const [activeSupplierId, setActiveSupplierId] = useState("")
  const [customerSearch, setCustomerSearch] = useState("")
  const [supplierSearch, setSupplierSearch] = useState("")

  const activeCustomer = useMemo(
    () =>
      customers.find((customer) => customer.id === activeCustomerId) ?? null,
    [activeCustomerId, customers]
  )
  const activeSupplier = useMemo(
    () =>
      suppliers.find((supplier) => supplier.id === activeSupplierId) ?? null,
    [activeSupplierId, suppliers]
  )
  const filteredCustomers = useMemo(() => {
    const query = customerSearch.trim().toLowerCase()
    if (!query) return customers
    return customers.filter((customer) =>
      `${customer.name} ${customer.phone}`.toLowerCase().includes(query)
    )
  }, [customerSearch, customers])
  const filteredSuppliers = useMemo(() => {
    const query = supplierSearch.trim().toLowerCase()
    if (!query) return suppliers
    return suppliers.filter((supplier) =>
      `${supplier.name} ${supplier.phone}`.toLowerCase().includes(query)
    )
  }, [supplierSearch, suppliers])

  const tabs: Array<{ value: ActiveTab; label: string }> = [
    { value: "customers", label: "Customers" },
    { value: "suppliers", label: "Suppliers" },
  ]

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          Relationships
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">Customers / Suppliers</h2>
      </div>

      <div
        role="group"
        aria-label="Directory"
        className="inline-flex w-full rounded-md border border-border bg-muted p-1 sm:w-auto"
      >
        <div className="grid w-full grid-cols-2 gap-1 sm:flex">
          {tabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              aria-pressed={activeTab === tab.value}
              onClick={() => setActiveTab(tab.value)}
              className={cn(
                "min-h-9 rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 sm:px-4",
                activeTab === tab.value &&
                  "bg-card text-foreground shadow-xs ring-1 ring-border"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "customers" ? (
        <div
          className={cn(
            "grid gap-4",
            activeCustomer && "xl:grid-cols-[0.9fr_1.4fr]"
          )}
        >
          <section
            className={cn(
              "space-y-3",
              activeCustomer && "min-w-0"
            )}
          >
            <h3 className="text-base font-semibold">Customers</h3>
            <Input
              aria-label="Search customers by name or phone"
              value={customerSearch}
              onChange={(event) => setCustomerSearch(event.target.value)}
              placeholder="Search by name or phone"
            />
            <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead className="text-right">Sales</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        No customers recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : filteredCustomers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        No customers match your search.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredCustomers.map((customer, customerIndex) => (
                      <TableRow
                        key={customer.id}
                        className={cn(
                          "cursor-pointer",
                          customerIndex % 2 === 1 &&
                            "bg-muted/30",
                          activeCustomer?.id === customer.id &&
                            "bg-primary/10 font-medium shadow-[inset_3px_0_0_var(--brand)] hover:bg-primary/15"
                        )}
                        onClick={() => setActiveCustomerId(customer.id)}
                      >
                        <TableCell className="font-medium">
                          {/* Keyboard users reach the row through this button
                              (Tab, then Enter or Space); mouse users can still
                              click anywhere on the row. */}
                          <button
                            type="button"
                            aria-pressed={activeCustomer?.id === customer.id}
                            onClick={() => setActiveCustomerId(customer.id)}
                            className="-mx-1 rounded-sm px-1 text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {customer.name}
                          </button>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{customer.phone || "-"}</TableCell>
                        <TableCell className="text-right">{customer.salesCount}</TableCell>
                        <TableCell className="text-right">
                          {formatCurrency(customer.totalPurchases)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </section>

          {activeCustomer ? (
            <section className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold">
                    {activeCustomer.name}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {activeCustomer.phone || "No phone recorded"}
                  </p>
                </div>
                <Button asChild>
                  <Link href={buildSaleHref(activeCustomer)}>
                    <ShoppingCart aria-hidden="true" className="size-4" />
                    Sell to customer
                  </Link>
                </Button>
              </div>
              <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Items</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeCustomer.purchases.map((purchase, purchaseIndex) => (
                      <TableRow
                        key={purchase._id}
                        className={
                          purchaseIndex % 2 === 1
                            ? "bg-muted/30"
                            : undefined
                        }
                      >
                        <TableCell>{purchase.createdAtLabel}</TableCell>
                        <TableCell className="whitespace-normal">
                          {purchase.items}
                        </TableCell>
                        <TableCell className="capitalize text-muted-foreground">
                          {purchase.paymentStatus}
                        </TableCell>
                        <TableCell className="text-right font-medium">{formatCurrency(purchase.totalAmount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        <div
          className={cn(
            "grid gap-4",
            activeSupplier && "xl:grid-cols-[0.9fr_1.4fr]"
          )}
        >
          <section
            className={cn(
              "space-y-3",
              activeSupplier && "min-w-0"
            )}
          >
            <h3 className="text-base font-semibold">Suppliers</h3>
            <Input
              aria-label="Search suppliers by name or phone"
              value={supplierSearch}
              onChange={(event) => setSupplierSearch(event.target.value)}
              placeholder="Search by name or phone"
            />
            <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead className="text-right">Receipts</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {suppliers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        No suppliers recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : filteredSuppliers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        No suppliers match your search.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredSuppliers.map((supplier, supplierIndex) => (
                      <TableRow
                        key={supplier.id}
                        className={cn(
                          "cursor-pointer",
                          supplierIndex % 2 === 1 &&
                            "bg-muted/30",
                          activeSupplier?.id === supplier.id &&
                            "bg-primary/10 font-medium shadow-[inset_3px_0_0_var(--brand)] hover:bg-primary/15"
                        )}
                        onClick={() => setActiveSupplierId(supplier.id)}
                      >
                        <TableCell className="font-medium">
                          {/* Keyboard users reach the row through this button
                              (Tab, then Enter or Space); mouse users can still
                              click anywhere on the row. */}
                          <button
                            type="button"
                            aria-pressed={activeSupplier?.id === supplier.id}
                            onClick={() => setActiveSupplierId(supplier.id)}
                            className="-mx-1 rounded-sm px-1 text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {supplier.name}
                          </button>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{supplier.phone}</TableCell>
                        <TableCell className="text-right">{supplier.receiptsCount}</TableCell>
                        <TableCell className="text-right">{formatCurrency(supplier.totalSupplied)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </section>

          {activeSupplier ? (
            <section className="space-y-3">
              <div>
                <h3 className="text-base font-semibold">
                  {activeSupplier.name}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {activeSupplier.phone}
                </p>
              </div>
              <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Product</TableHead>
                      <TableHead className="text-right">Quantity</TableHead>
                      <TableHead className="text-right">Unit Cost</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeSupplier.receipts.map((receipt, receiptIndex) => (
                      <TableRow
                        key={receipt._id}
                        className={
                          receiptIndex % 2 === 1
                            ? "bg-muted/30"
                            : undefined
                        }
                      >
                        <TableCell>{receipt.receivedAtLabel}</TableCell>
                        <TableCell>
                          <p className="font-medium">{receipt.productName}</p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {receipt.sku}
                          </p>
                        </TableCell>
                        <TableCell className="text-right">
                          {receipt.quantity} {receipt.unit}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">{formatCurrency(receipt.unitCost)}</TableCell>
                        <TableCell className="text-right font-medium">{formatCurrency(receipt.totalCost)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  )
}
