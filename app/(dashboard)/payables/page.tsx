// Loads what the branch owes outside shops for items bought to fill sales.
import "@/lib/db/models/User"
import "@/lib/db/models/Sale"
import { connectToDatabase } from "@/lib/db/connection"
import { SupplierPayable } from "@/lib/db/models/SupplierPayable"
import { PayablesManager } from "@/components/payables/payables-manager"
import { getCurrentStore, requireServerSession } from "@/lib/auth/server"
import { formatInKigali } from "@/lib/utils/time"

type PopulatedUser = {
  _id: { toString(): string }
  name?: string
  email?: string
}

type PopulatedSale = {
  _id: { toString(): string }
  customer?: { name?: string }
  outstanding?: { customerName?: string }
}

type PayablePageRow = {
  _id: { toString(): string }
  saleId?: PopulatedSale | { toString(): string } | null
  supplierName: string
  supplierPhone?: string
  purchasedAt?: Date
  items: Array<{
    name: string
    unit?: string
    quantity: number
    unitCost: number
    lineTotal: number
  }>
  totalCost: number
  amountPaid: number
  remainingBalance: number
  status: "paid" | "unpaid"
  dueDate?: Date | null
  payments?: Array<{
    amount: number
    paymentMethod: "cash" | "bank" | "mobile"
    paidAt?: Date
    notes?: string
  }>
  createdBy?: PopulatedUser | { toString(): string }
}

function isPopulated<T extends { _id: unknown }>(
  value: unknown
): value is T {
  return typeof value === "object" && value !== null && "_id" in value
}

const dateOptions: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "2-digit",
}

export default async function PayablesPage() {
  const session = await requireServerSession()
  const store = getCurrentStore(session)

  await connectToDatabase()
  const payables = await SupplierPayable.find({ store, deletedAt: null })
    .populate("saleId", "customer outstanding")
    .populate("createdBy", "name email")
    .sort({ status: -1, dueDate: 1, purchasedAt: -1 })
    .lean<PayablePageRow[]>()

  const serialized = payables.map((payable) => {
    const sale = isPopulated<PopulatedSale>(payable.saleId)
      ? payable.saleId
      : null
    return {
      _id: payable._id.toString(),
      saleId: sale
        ? sale._id.toString()
        : (payable.saleId?.toString() ?? ""),
      customerName:
        sale?.customer?.name?.trim() ||
        sale?.outstanding?.customerName?.trim() ||
        "",
      supplierName: payable.supplierName,
      supplierPhone: payable.supplierPhone ?? "",
      purchasedAt: payable.purchasedAt?.toISOString(),
      purchasedAtLabel: formatInKigali(payable.purchasedAt, dateOptions),
      items: payable.items.map((item) => ({
        name: item.name,
        unit: item.unit ?? "pcs",
        quantity: item.quantity,
        unitCost: item.unitCost,
        lineTotal: item.lineTotal,
      })),
      totalCost: payable.totalCost,
      amountPaid: payable.amountPaid,
      remainingBalance: payable.remainingBalance,
      status: payable.status,
      dueDate: payable.dueDate?.toISOString(),
      payments: (payable.payments ?? []).map((payment) => ({
        amount: payment.amount,
        paymentMethod: payment.paymentMethod,
        paidAt: payment.paidAt?.toISOString(),
        notes: payment.notes ?? "",
      })),
      createdByName: isPopulated<PopulatedUser>(payable.createdBy)
        ? payable.createdBy.name ?? payable.createdBy.email ?? "Unknown User"
        : "Unknown User",
    }
  })

  return <PayablesManager initialPayables={serialized} />
}
