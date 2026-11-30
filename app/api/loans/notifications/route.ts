// Returns due and overdue unpaid sales for the loan notification badge.
import { NextRequest, NextResponse } from "next/server"
import { connectToDatabase } from "@/lib/db/connection"
import { Sale } from "@/lib/db/models/Sale"
import { SupplierPayable } from "@/lib/db/models/SupplierPayable"
import { requireAuth } from "@/lib/auth/middleware"
import { resolveStoreFromRequest } from "@/lib/auth/session"
import {
  formatInKigali,
  formatKigaliDateInput,
  parseKigaliDateInput,
} from "@/lib/utils/time"
import type { LoanNotification } from "@/types/loan-notification"

type NotificationSale = {
  _id: { toString(): string }
  totalAmount: number
  remainingBalance?: number
  outstanding?: {
    customerName?: string
    customerPhone?: string
    paymentDate?: Date
  }
}

type NotificationPayable = {
  _id: { toString(): string }
  supplierName: string
  supplierPhone?: string
  remainingBalance: number
  dueDate?: Date | null
}

export async function GET(request: NextRequest) {
  try {
    const { authorized, session } = await requireAuth(request)
    if (!authorized || !session) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      )
    }

    const store = resolveStoreFromRequest(request, session)
    if (!store) {
      return NextResponse.json(
        { success: false, error: "Access denied" },
        { status: 403 }
      )
    }

    const todayInput = formatKigaliDateInput(new Date())
    const todayStart = parseKigaliDateInput(todayInput) ?? new Date()
    const tomorrowStart = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000)

    await connectToDatabase()
    const sales = await Sale.find({
      store,
      paymentStatus: "unpaid",
      deletedAt: null,
      "outstanding.paymentDate": { $lt: tomorrowStart },
    })
      .select("totalAmount remainingBalance outstanding")
      .sort({ "outstanding.paymentDate": 1, createdAt: -1 })
      .lean<NotificationSale[]>()

    // Money owed to outside shops for sourced items, due today or overdue.
    const payables = await SupplierPayable.find({
      store,
      status: "unpaid",
      deletedAt: null,
      dueDate: { $lt: tomorrowStart },
    })
      .select("supplierName supplierPhone remainingBalance dueDate")
      .sort({ dueDate: 1, createdAt: -1 })
      .lean<NotificationPayable[]>()

    const loanNotifications: LoanNotification[] = sales
      .filter((sale) => sale.outstanding?.paymentDate)
      .map((sale) => {
        const paymentDate = sale.outstanding?.paymentDate
        const status =
          paymentDate && paymentDate < todayStart ? "overdue" : "due"

        return {
          id: sale._id.toString(),
          kind: "loan" as const,
          customerName:
            sale.outstanding?.customerName?.trim() || "Unknown customer",
          customerPhone: sale.outstanding?.customerPhone,
          amount: sale.remainingBalance ?? sale.totalAmount,
          paymentDateLabel: formatInKigali(paymentDate, {
            year: "numeric",
            month: "short",
            day: "2-digit",
          }),
          status,
        }
      })

    const payableNotifications: LoanNotification[] = payables
      .filter((payable) => payable.dueDate)
      .map((payable) => ({
        id: payable._id.toString(),
        kind: "payable" as const,
        customerName: payable.supplierName,
        customerPhone: payable.supplierPhone || undefined,
        amount: payable.remainingBalance,
        paymentDateLabel: formatInKigali(payable.dueDate ?? undefined, {
          year: "numeric",
          month: "short",
          day: "2-digit",
        }),
        status:
          payable.dueDate && payable.dueDate < todayStart ? "overdue" : "due",
      }))

    // Overdue first across both kinds, so nothing urgent is pushed off the list.
    const notifications = [...loanNotifications, ...payableNotifications].sort(
      (a, b) =>
        (a.status === "overdue" ? 0 : 1) - (b.status === "overdue" ? 0 : 1)
    )

    return NextResponse.json({ success: true, data: notifications })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: "Failed to fetch loan notifications" },
      { status: 500 }
    )
  }
}
