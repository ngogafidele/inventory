// Keeps a sale's supplier payables in step with its sourced lines.
//
// A sale's sourced lines are grouped by shop; each shop gets one payable
// holding the cost of what was bought there. Payments already made to a shop
// are kept when the sale is edited, so an edit can never silently erase them.
import type { ClientSession, Types } from "mongoose"
import { SupplierPayable } from "@/lib/db/models/SupplierPayable"
import { isSourcedLine, supplierKey } from "@/lib/db/sale-items"
import { formatKigaliDateInput, parseKigaliDateInput } from "@/lib/utils/time"
import type { StoreKey } from "@/lib/utils/constants"

type StoredSaleLine = {
  source?: string | null
  name: string
  unit?: string | null
  quantity: number
  basePrice: number
  lineTotal?: number
  supplierName?: string | null
}

export type SupplierSettlement = {
  name: string
  phone?: string
  paymentStatus: "paid" | "unpaid"
  paymentMethod?: "cash" | "bank" | "mobile"
  dueDate?: string
}

type PayablePayment = {
  amount: number
  paymentMethod: "cash" | "bank" | "mobile"
  paidAt: Date
  paidBy: Types.ObjectId | string
  notes?: string
}

type PayableGroup = {
  name: string
  items: Array<{
    name: string
    unit: string
    quantity: number
    unitCost: number
    lineTotal: number
  }>
  totalCost: number
}

// Message safe to show the user; the sale change is rolled back.
export class PayableSyncError extends Error {}

export function groupSourcedLines(items: StoredSaleLine[]) {
  const groups = new Map<string, PayableGroup>()
  items.forEach((item) => {
    if (!isSourcedLine(item) || !item.supplierName) return
    const key = supplierKey(item.supplierName)
    const group = groups.get(key) ?? {
      name: item.supplierName.trim(),
      items: [],
      totalCost: 0,
    }
    // Not rounded: this must equal the line's cost of goods in reports
    // (basePrice x quantity), or the balance sheet drifts by the rounding.
    const lineTotal = item.basePrice * item.quantity
    group.items.push({
      name: item.name,
      unit: item.unit || "pcs",
      quantity: item.quantity,
      unitCost: item.basePrice,
      lineTotal,
    })
    group.totalCost += lineTotal
    groups.set(key, group)
  })
  return groups
}

function sumPayments(payments: Array<{ amount: number }>) {
  return payments.reduce((sum, payment) => sum + payment.amount, 0)
}

// Amounts are kept exact (see groupSourcedLines); differences this small are
// floating-point noise, not money.
const MONEY_EPSILON = 1e-9

export function owedAfter(totalCost: number, amountPaid: number) {
  const owed = totalCost - amountPaid
  return owed > MONEY_EPSILON ? owed : 0
}

// Creates, updates, or removes the sale's payables to match its sourced lines.
// Must run inside the transaction that saves the sale.
export async function syncSalePayables({
  store,
  saleId,
  saleDate,
  items,
  suppliers,
  userId,
  session,
}: {
  store: StoreKey
  saleId: Types.ObjectId | string
  saleDate: Date
  items: StoredSaleLine[]
  suppliers: SupplierSettlement[]
  userId: string
  session: ClientSession
}) {
  const groups = groupSourcedLines(items)
  const settlements = new Map(
    suppliers.map((supplier) => [supplierKey(supplier.name), supplier])
  )

  const existing = await SupplierPayable.find({
    store,
    saleId,
    deletedAt: null,
  }).session(session)
  const existingByKey = new Map(
    existing.map((payable) => [supplierKey(payable.supplierName), payable])
  )

  for (const [key, payable] of existingByKey.entries()) {
    if (groups.has(key)) continue
    if ((payable.payments?.length ?? 0) > 0) {
      throw new PayableSyncError(
        `Payments to ${payable.supplierName} are already recorded, so its items cannot be removed from this sale.`
      )
    }
    await SupplierPayable.deleteOne({ _id: payable._id, store }, { session })
  }

  for (const [key, group] of groups.entries()) {
    const settlement = settlements.get(key)
    if (!settlement) {
      throw new PayableSyncError(`Say how ${group.name} is being paid.`)
    }

    const payable = existingByKey.get(key)
    const payments: PayablePayment[] = (payable?.payments ?? []).map(
      (payment) => ({
        amount: payment.amount,
        paymentMethod: payment.paymentMethod,
        paidAt: payment.paidAt,
        paidBy: payment.paidBy,
        notes: payment.notes ?? "",
      })
    )
    let amountPaid = sumPayments(payments)
    if (amountPaid > group.totalCost + MONEY_EPSILON) {
      throw new PayableSyncError(
        `${group.name} has already been paid more than the new cost of its items.`
      )
    }

    let remainingBalance = owedAfter(group.totalCost, amountPaid)
    let dueDate: Date | null = null
    if (settlement.paymentStatus === "paid") {
      // "Paid" settles whatever is still owed to the shop, now, by the
      // method chosen on the form.
      if (remainingBalance > 0) {
        if (!settlement.paymentMethod) {
          throw new PayableSyncError(`Choose how ${group.name} was paid.`)
        }
        payments.push({
          amount: remainingBalance,
          paymentMethod: settlement.paymentMethod,
          paidAt: new Date(),
          paidBy: userId,
          notes: payable ? "Paid when the sale was edited" : "Paid at sale",
        })
        amountPaid = group.totalCost
        remainingBalance = 0
      }
    } else if (settlement.dueDate) {
      // Optional: a shop can be owed with no agreed date to pay.
      dueDate = parseKigaliDateInput(settlement.dueDate)
      if (!dueDate) {
        throw new PayableSyncError(
          `Choose a valid date for paying ${group.name}.`
        )
      }
    }

    const status: "paid" | "unpaid" = remainingBalance > 0 ? "unpaid" : "paid"
    const fields = {
      supplierName: group.name,
      supplierPhone: settlement.phone?.trim() ?? "",
      items: group.items,
      totalCost: group.totalCost,
      payments,
      amountPaid,
      remainingBalance,
      status,
      dueDate: status === "unpaid" ? dueDate : null,
    }

    if (payable) {
      await SupplierPayable.updateOne(
        { _id: payable._id, store },
        { $set: fields },
        { session }
      )
    } else {
      await SupplierPayable.create(
        [
          {
            store,
            saleId,
            purchasedAt: saleDate,
            createdBy: userId,
            ...fields,
          },
        ],
        { session }
      )
    }
  }
}

// Hides or revives a sale's payables together with the sale itself.
export async function setSalePayablesDeleted(
  {
    store,
    saleId,
    deletedAt,
    deletedBy,
  }: {
    store: StoreKey
    saleId: Types.ObjectId | string
    deletedAt: Date | null
    deletedBy: string | null
  },
  session: ClientSession
) {
  await SupplierPayable.updateMany(
    {
      store,
      saleId,
      deletedAt: deletedAt ? null : { $ne: null },
    },
    { $set: { deletedAt, deletedBy } },
    { session }
  )
}

type PayableForSale = {
  supplierName: string
  supplierPhone?: string | null
  status: "paid" | "unpaid"
  dueDate?: Date | null
  amountPaid: number
  remainingBalance: number
  payments?: Array<{ paymentMethod: "cash" | "bank" | "mobile" }> | null
}

// The shops on one sale as the sales screen shows them: how each stands, and
// the method of the latest payment so an edit starts from what really happened.
export function toSaleSupplier(payable: PayableForSale) {
  const payments = payable.payments ?? []
  return {
    name: payable.supplierName,
    phone: payable.supplierPhone ?? "",
    paymentStatus: payable.status,
    paymentMethod: payments.length
      ? payments[payments.length - 1].paymentMethod
      : undefined,
    dueDate: formatKigaliDateInput(payable.dueDate ?? undefined),
    amountPaid: payable.amountPaid,
    remainingBalance: payable.remainingBalance,
  }
}

export async function getSaleSuppliers(
  store: StoreKey,
  saleId: Types.ObjectId | string
) {
  const payables = await SupplierPayable.find({ store, saleId, deletedAt: null })
    .select("supplierName supplierPhone status dueDate amountPaid remainingBalance payments.paymentMethod")
    .lean<PayableForSale[]>()
  return payables.map(toSaleSupplier)
}
