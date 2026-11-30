// Records a payment to an outside shop against what the branch owes it.
import { NextRequest, NextResponse } from "next/server"
import { z, ZodError } from "zod"
import { requireAuth } from "@/lib/auth/middleware"
import { resolveStoreFromRequest } from "@/lib/auth/session"
import { connectToDatabase } from "@/lib/db/connection"
import { SupplierPayable } from "@/lib/db/models/SupplierPayable"
import { roundMoney } from "@/lib/utils/units"

const PayablePaymentSchema = z
  .object({
    amount: z.number().positive(),
    paymentMethod: z.enum(["cash", "bank", "mobile"]),
    notes: z.string().max(500).optional(),
  })
  .strict()

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params
    if (!/^[0-9a-fA-F]{24}$/.test(id)) {
      return NextResponse.json(
        { success: false, error: "Payable not found." },
        { status: 404 }
      )
    }
    const payload = PayablePaymentSchema.parse(await request.json())
    const amount = roundMoney(payload.amount)
    // A positive amount can still round to 0 (e.g. 0.004).
    if (amount <= 0) {
      return NextResponse.json(
        { success: false, error: "Enter an amount of at least 0.01." },
        { status: 400 }
      )
    }

    await connectToDatabase()
    const payable = await SupplierPayable.findOne({
      _id: id,
      store,
      deletedAt: null,
    })
      .select("remainingBalance amountPaid")
      .lean<{ remainingBalance: number; amountPaid: number } | null>()

    if (!payable) {
      return NextResponse.json(
        { success: false, error: "Payable not found." },
        { status: 404 }
      )
    }

    if (payable.remainingBalance <= 0) {
      return NextResponse.json(
        { success: false, error: "This shop has already been paid in full." },
        { status: 400 }
      )
    }

    // Balances are kept exact and shown rounded, so paying the balance as
    // shown settles the exact balance.
    const shownBalance = roundMoney(payable.remainingBalance)
    if (amount > shownBalance) {
      return NextResponse.json(
        {
          success: false,
          error: "Payment cannot be more than the amount still owed.",
        },
        { status: 400 }
      )
    }

    const isSettled = amount === shownBalance
    const paidAmount = isSettled ? payable.remainingBalance : amount
    const remainingBalance = isSettled
      ? 0
      : payable.remainingBalance - paidAmount

    // Guarded on the balance read above, so two people paying at once cannot
    // both succeed against the same balance.
    const updated = await SupplierPayable.findOneAndUpdate(
      {
        _id: id,
        store,
        deletedAt: null,
        remainingBalance: payable.remainingBalance,
      },
      {
        $push: {
          payments: {
            amount: paidAmount,
            paymentMethod: payload.paymentMethod,
            paidAt: new Date(),
            paidBy: session.userId,
            notes: payload.notes?.trim() ?? "",
          },
        },
        $set: {
          amountPaid: payable.amountPaid + paidAmount,
          remainingBalance,
          status: isSettled ? "paid" : "unpaid",
          ...(isSettled ? { dueDate: null } : {}),
        },
      },
      { new: true }
    ).lean()

    if (!updated) {
      return NextResponse.json(
        {
          success: false,
          error: "The balance changed while saving. Reload and try again.",
        },
        { status: 409 }
      )
    }

    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { success: false, error: "Invalid payment details." },
        { status: 400 }
      )
    }
    return NextResponse.json(
      { success: false, error: "Failed to record payment." },
      { status: 500 }
    )
  }
}
