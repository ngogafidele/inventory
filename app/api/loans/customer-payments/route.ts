// Records one customer payment split across that customer's unpaid loans,
// oldest due date first, in a single transaction.
import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { z, ZodError } from "zod"
import { requireAuth } from "@/lib/auth/middleware"
import { resolveStoreFromRequest } from "@/lib/auth/session"
import { connectToDatabase } from "@/lib/db/connection"
import { Invoice } from "@/lib/db/models/Invoice"
import { Sale } from "@/lib/db/models/Sale"
import { formatCurrency } from "@/lib/utils/format"
import {
  allocateOldestFirst,
  customerKey,
  roundMoney,
  totalOwed,
} from "@/lib/utils/loan-allocation"

const CustomerPaymentSchema = z
  .object({
    customerName: z.string().trim().min(1),
    customerPhone: z.string().trim().optional(),
    amount: z.number().positive(),
    paymentMethod: z.enum(["cash", "bank", "mobile"]),
    notes: z.string().optional(),
    // What the user saw when the split was previewed. If the loans or their
    // balances changed since, the payment is refused rather than split
    // differently from the preview.
    saleIds: z.array(z.string().min(1)).min(1),
    expectedTotal: z.number().nonnegative(),
  })
  .strict()

type LoanPayment = { amount?: number }

type CustomerLoan = {
  _id: { toString(): string }
  createdAt?: Date
  totalAmount: number
  amountPaid?: number
  remainingBalance?: number
  payments?: LoanPayment[]
  customer?: { name?: string; phone?: string }
  outstanding?: {
    customerName?: string
    customerPhone?: string
    paymentDate?: Date
  }
}

class CustomerPaymentError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

const CHANGED_MESSAGE =
  "This customer's loans changed while the payment was being saved. Refresh the page and try again."

function sumPayments(payments: LoanPayment[] | undefined) {
  if (!Array.isArray(payments)) return 0
  return roundMoney(
    payments.reduce((sum, payment) => sum + (payment.amount ?? 0), 0)
  )
}

// Same rules as the single-loan payment route.
function getAmountPaid(sale: CustomerLoan) {
  return typeof sale.amountPaid === "number"
    ? sale.amountPaid
    : sumPayments(sale.payments)
}

function getRemainingBalance(sale: CustomerLoan) {
  if (typeof sale.remainingBalance === "number") {
    return roundMoney(sale.remainingBalance)
  }
  return Math.max(0, roundMoney(sale.totalAmount - getAmountPaid(sale)))
}

export async function POST(request: NextRequest) {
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

    const payload = CustomerPaymentSchema.parse(await request.json())
    const amount = roundMoney(payload.amount)
    // positive() lets 0.004 through, which rounds to nothing to record.
    if (amount <= 0) {
      return NextResponse.json(
        { success: false, error: "Enter a payment amount greater than zero." },
        { status: 400 }
      )
    }
    const customerPhone = payload.customerPhone ?? ""
    const userNotes = payload.notes?.trim() ?? ""
    const batchId = randomUUID()

    const db = await connectToDatabase()
    const dbSession = await db.startSession()
    let updatedSales: unknown[] = []

    try {
      // Read and write inside the transaction, so a retry after a write
      // conflict re-reads the loans instead of reusing a stale copy.
      await dbSession.withTransaction(async () => {
        updatedSales = []

        // Group with the very function the Loans screen uses (customerKey),
        // so older records with stray spaces or unusual characters in a name
        // or phone fall in the same customer here as on screen. A branch has
        // few open loans, so filtering them here is cheap.
        const wantedKey = customerKey(payload.customerName, customerPhone)
        const openLoans = await Sale.find({
          store,
          paymentStatus: "unpaid",
          deletedAt: null,
        })
          .session(dbSession)
          .lean<CustomerLoan[]>()
        const sales = openLoans.filter(
          (sale) =>
            Boolean(sale.outstanding?.customerName?.trim()) &&
            customerKey(
              sale.outstanding?.customerName,
              sale.outstanding?.customerPhone
            ) === wantedKey
        )

        const foundIds = new Set(sales.map((sale) => sale._id.toString()))
        const expectedIds = new Set(payload.saleIds)
        const sameLoans =
          foundIds.size === expectedIds.size &&
          [...expectedIds].every((id) => foundIds.has(id))

        const loans = sales.map((sale) => ({
          id: sale._id.toString(),
          dueDate: sale.outstanding?.paymentDate ?? null,
          createdAt: sale.createdAt ?? null,
          remainingBalance: getRemainingBalance(sale),
        }))
        const owed = totalOwed(loans)

        if (!sameLoans || owed !== roundMoney(payload.expectedTotal)) {
          throw new CustomerPaymentError(CHANGED_MESSAGE, 409)
        }
        if (owed <= 0) {
          throw new CustomerPaymentError("This customer owes nothing.", 400)
        }
        if (amount > owed) {
          throw new CustomerPaymentError(
            `Payment cannot be more than the ${formatCurrency(owed)} this customer owes.`,
            400
          )
        }

        const allocations = allocateOldestFirst(loans, amount)
        const saleById = new Map(
          sales.map((sale) => [sale._id.toString(), sale])
        )
        const batchNote =
          allocations.length > 1
            ? `Part of ${formatCurrency(amount)} paid over ${allocations.length} sales`
            : ""
        const notes = [batchNote, userNotes].filter(Boolean).join(" - ")
        const paidAt = new Date()
        const settledIds: string[] = []

        for (const allocation of allocations) {
          const sale = saleById.get(allocation.id)
          if (!sale) throw new CustomerPaymentError(CHANGED_MESSAGE, 409)

          const isSettled = allocation.remainingAfter === 0
          const customerFromOutstanding =
            sale.outstanding && !sale.customer
              ? {
                  name: sale.outstanding.customerName ?? "",
                  phone: sale.outstanding.customerPhone ?? "",
                }
              : undefined

          const update = {
            $push: {
              payments: {
                amount: allocation.amount,
                paymentMethod: payload.paymentMethod,
                paidAt,
                receivedBy: session.userId,
                notes,
                batchId,
              },
            },
            $set: {
              amountPaid: roundMoney(getAmountPaid(sale) + allocation.amount),
              remainingBalance: allocation.remainingAfter,
              wasLoan: true,
              ...(isSettled
                ? {
                    paymentStatus: "paid",
                    paymentMethod: payload.paymentMethod,
                    ...(customerFromOutstanding
                      ? { customer: customerFromOutstanding }
                      : {}),
                  }
                : {}),
            },
            ...(isSettled ? { $unset: { outstanding: "" } } : {}),
          }

          // Same guard as a single payment: write only if the loan is exactly
          // as it was read.
          const updated = await Sale.findOneAndUpdate(
            {
              _id: sale._id,
              store,
              paymentStatus: "unpaid",
              deletedAt: null,
              ...(sale.payments?.length
                ? { payments: { $size: sale.payments.length } }
                : { "payments.0": { $exists: false } }),
              remainingBalance:
                typeof sale.remainingBalance === "number"
                  ? sale.remainingBalance
                  : { $exists: false },
            },
            update,
            { new: true, session: dbSession }
          )

          if (!updated) {
            throw new CustomerPaymentError(CHANGED_MESSAGE, 409)
          }
          if (isSettled) settledIds.push(allocation.id)
          updatedSales.push(updated)
        }

        if (settledIds.length > 0) {
          await Invoice.updateMany(
            { saleId: { $in: settledIds }, store },
            { status: "paid" },
            { session: dbSession }
          )
        }
      })
    } finally {
      await dbSession.endSession()
    }

    return NextResponse.json({ success: true, data: updatedSales })
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { success: false, error: "Invalid payment details." },
        { status: 400 }
      )
    }
    if (error instanceof CustomerPaymentError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status }
      )
    }

    console.error("[Customer Payment Error]", error)
    return NextResponse.json(
      { success: false, error: "Failed to record payment." },
      { status: 500 }
    )
  }
}
