"use client"

// Coordinates sales-invoice and proforma tabs for the billing screen.
import { useState } from "react"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { StoreKey } from "@/lib/auth/session"
import { ProformaInvoicesList } from "@/components/invoices/proforma-list"
import { SalesInvoicesList, type SaleInvoiceSaleOption } from "@/components/invoices/sales-list"
import { DeliveryNotesList } from "@/components/invoices/delivery-notes-list"

type ActiveTab = "sales" | "proforma" | "delivery-notes"

export function InvoicesPageClient({
  storeId,
  canCreateInvoices,
  canManageInvoices,
  canDeleteInvoices,
  sales,
}: {
  storeId: StoreKey
  canCreateInvoices: boolean
  canManageInvoices: boolean
  canDeleteInvoices: boolean
  sales: SaleInvoiceSaleOption[]
}) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("sales")
  const [newSalesInvoiceSignal, setNewSalesInvoiceSignal] = useState(0)
  const [newProformaSignal, setNewProformaSignal] = useState(0)
  const [newDeliveryNoteSignal, setNewDeliveryNoteSignal] = useState(0)

  const tabs: Array<{ value: ActiveTab; label: string }> = [
    { value: "sales", label: "Sales invoices" },
    { value: "proforma", label: "Proforma invoices" },
    { value: "delivery-notes", label: "Delivery notes" },
  ]

  const createButtonLabel =
    activeTab === "sales"
      ? "New invoice"
      : activeTab === "proforma"
        ? "New proforma"
        : "New delivery note"

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Billing
          </p>
          <h2 className="text-2xl font-semibold tracking-tight">
            Invoices and Delivery Notes
          </h2>
        </div>
        {canCreateInvoices ? (
          <Button
            onClick={() => {
              if (activeTab === "sales") {
                setNewSalesInvoiceSignal((value) => value + 1)
                return
              }

              if (activeTab === "proforma") {
                setNewProformaSignal((value) => value + 1)
                return
              }

              setNewDeliveryNoteSignal((value) => value + 1)
            }}
          >
            <Plus aria-hidden="true" className="size-4" />
            {createButtonLabel}
          </Button>
        ) : null}
      </div>

      <div
        role="group"
        aria-label="Document type"
        className="inline-flex w-full rounded-md border border-border bg-muted p-1 sm:w-auto"
      >
        <div className="grid w-full grid-cols-3 gap-1 sm:flex">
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

      {activeTab === "sales" ? (
        <SalesInvoicesList
          storeId={storeId}
          sales={sales}
          canCreateInvoices={canCreateInvoices}
          canManageInvoices={canManageInvoices}
          canDeleteInvoices={canDeleteInvoices}
          newInvoiceSignal={newSalesInvoiceSignal}
        />
      ) : activeTab === "proforma" ? (
        <ProformaInvoicesList
          storeId={storeId}
          canCreateInvoices={canCreateInvoices}
          canManageInvoices={canManageInvoices}
          canDeleteInvoices={canDeleteInvoices}
          newInvoiceSignal={newProformaSignal}
        />
      ) : (
        <DeliveryNotesList
          storeId={storeId}
          sales={sales}
          canCreateInvoices={canCreateInvoices}
          canManageInvoices={canManageInvoices}
          canDeleteInvoices={canDeleteInvoices}
          newDeliveryNoteSignal={newDeliveryNoteSignal}
        />
      )}
    </div>
  )
}
