// Handles settlement, correction, and deletion of a recorded branch sale.
import { NextRequest, NextResponse } from "next/server"
import type { ClientSession } from "mongoose"
import { connectToDatabase } from "@/lib/db/connection"
import { Invoice } from "@/lib/db/models/Invoice"
import { Product } from "@/lib/db/models/Product"
import { ReturnModel } from "@/lib/db/models/Return"
import { Sale } from "@/lib/db/models/Sale"
import { requireAdmin, requireAuth } from "@/lib/auth/middleware"
import { resolveStoreFromRequest } from "@/lib/auth/session"
import { verifyActionPassword } from "@/lib/auth/step-up"
import { syncLowStockAlert } from "@/lib/db/alerts"
import { UpdateSaleSchema } from "@/lib/db/validators/sale"
import { parseKigaliDateInput } from "@/lib/utils/time"
import { lineBaseQuantity, type PackUnit } from "@/lib/utils/units"
import {
  buildSaleItems,
  SaleLineError,
  stockLinesOf,
  stockProductIds,
} from "@/lib/db/sale-items"
import {
  getSaleSuppliers,
  setSalePayablesDeleted,
  syncSalePayables,
} from "@/lib/db/supplier-payables"
import {
  getReturnCreditForSale,
  reconcileLoanAfterReturn,
} from "@/lib/db/loan-reconciliation"

// Quantities below are in the unit each line was sold in; stock math converts
// them with lineBaseQuantity.
type StockLine = {
  productId: { toString(): string }
  quantity: number
  unitFactor?: number | null
  baseQuantity?: number | null
}

type SaleItemForRestock = StockLine

type ReturnForSaleDelete = {
  returnItems: StockLine[]
  replacementItems: StockLine[]
}

type SaleItemForEdit = StockLine & {
  name: string
  sku: string
  unit?: string
  basePrice?: number
  sellingPrice: number
  lineTotal: number
}

type ProductForEdit = {
  _id: { toString(): string }
  name: string
  sku: string
  unit?: string
  packUnits?: PackUnit[]
  quantity: number
  price: number
  costPrice?: number
  lowStockThreshold?: number
}

type ExistingLoanPayment = {
  amount?: number
}

function addQuantity(map: Map<string, number>, productId: string, quantity: number) {
  map.set(productId, (map.get(productId) ?? 0) + quantity)
}

function getSaleQuantities(items: SaleItemForEdit[]) {
  const quantities = new Map<string, number>()
  items.forEach((item) =>
    addQuantity(quantities, item.productId.toString(), lineBaseQuantity(item))
  )
  return quantities
}

function getRestockQuantities(items: SaleItemForRestock[]) {
  const quantities = new Map<string, number>()
  items.forEach((item) =>
    addQuantity(quantities, item.productId.toString(), lineBaseQuantity(item))
  )
  return quantities
}

function getReturnDeletionStockChanges(returns: ReturnForSaleDelete[]) {
  const quantities = new Map<string, number>()
  returns.forEach((entry) => {
    entry.returnItems.forEach((item) =>
      addQuantity(quantities, item.productId.toString(), -lineBaseQuantity(item))
    )
    const replacementItems = entry.replacementItems ?? []
    replacementItems.forEach((item) =>
      addQuantity(quantities, item.productId.toString(), lineBaseQuantity(item))
    )
  })
  return quantities
}

function getAmountPaidFromPayments(payments: ExistingLoanPayment[] | undefined) {
  if (!Array.isArray(payments)) return 0
  return payments.reduce((sum, payment) => sum + (payment.amount ?? 0), 0)
}

async function applyStockChanges(
  entries: Array<{ productId: string; change: number }>,
  store: string,
  session?: ClientSession
) {
  const applied: Array<{ productId: string; change: number }> = []

  for (const entry of entries) {
    if (entry.change === 0) continue

    const filter =
      entry.change < 0
        ? { _id: entry.productId, store, quantity: { $gte: Math.abs(entry.change) } }
        : { _id: entry.productId, store }

    const result = await Product.updateOne(
      filter,
      { $inc: { quantity: entry.change } },
      { session }
    )

    if (result.modifiedCount !== 1) {
      if (applied.length > 0) {
        await Product.bulkWrite(
          applied.map((appliedEntry) => ({
            updateOne: {
              filter: { _id: appliedEntry.productId, store },
              update: { $inc: { quantity: -appliedEntry.change } },
            },
          })),
          { session }
        )
      }
      throw new Error("Insufficient stock for one or more products")
    }

    applied.push(entry)
  }

  return applied
}

export async function GET(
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

    await connectToDatabase()
    const sale = await Sale.findOne({ _id: id, store })

    if (!sale) {
      return NextResponse.json(
        { success: false, error: "Sale not found" },
        { status: 404 }
      )
    }

    const saleResponse =
      typeof sale.toObject === "function" ? sale.toObject() : sale

    return NextResponse.json({ success: true, data: saleResponse })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: "Failed to fetch sale" },
      { status: 500 }
    )
  }
}

export async function PATCH(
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
    const payload = (await request.json().catch(() => null)) as
      | {
          paymentStatus?: "paid" | "unpaid"
          paymentMethod?: "cash" | "bank" | "mobile"
        }
      | null

    if (!payload?.paymentStatus || payload.paymentStatus !== "paid") {
      return NextResponse.json(
        { success: false, error: "Only paymentStatus 'paid' is supported." },
        { status: 400 }
      )
    }
    if (
      !payload.paymentMethod ||
      !["cash", "bank", "mobile"].includes(payload.paymentMethod)
    ) {
      return NextResponse.json(
        { success: false, error: "Payment method is required." },
        { status: 400 }
      )
    }

    // Collection settles the receivable only; inventory moved at sale creation.
    await connectToDatabase()
    const existingSale = await Sale.findOne({ _id: id, store })
    if (!existingSale) {
      return NextResponse.json(
        { success: false, error: "Sale not found" },
        { status: 404 }
      )
    }

    if (existingSale.deletedAt) {
      return NextResponse.json(
        { success: false, error: "Cannot update a deleted sale. Restore it first." },
        { status: 400 }
      )
    }

    const customerFromOutstanding = existingSale.outstanding
      ? {
          name: existingSale.outstanding.customerName ?? "",
          phone: existingSale.outstanding.customerPhone ?? "",
        }
      : null

    // Record the settled balance as a payment so it shows in the payment-method
    // breakdown; otherwise this direct settlement leaves no trace in payments[].
    const alreadyPaid = Math.max(
      typeof existingSale.amountPaid === "number" ? existingSale.amountPaid : 0,
      getAmountPaidFromPayments(
        existingSale.payments as ExistingLoanPayment[] | undefined
      )
    )
    const returnCredit = await getReturnCreditForSale(existingSale._id, store)
    const returnAdjustedTotal = Math.max(
      0,
      Math.round((existingSale.totalAmount - returnCredit) * 100) / 100
    )
    const settlementAmount =
      Math.round((returnAdjustedTotal - alreadyPaid) * 100) / 100

    const update: Record<string, unknown> = {
      paymentStatus: "paid",
      wasLoan: existingSale.wasLoan || existingSale.paymentStatus === "unpaid",
      paymentMethod: payload.paymentMethod,
      remainingBalance: 0,
      amountPaid: Math.max(alreadyPaid, returnAdjustedTotal),
      ...(customerFromOutstanding && !existingSale.customer
        ? { customer: customerFromOutstanding }
        : {}),
      $unset: { outstanding: "" },
    }
    if (settlementAmount > 0) {
      update.$push = {
        payments: {
          amount: settlementAmount,
          paymentMethod: payload.paymentMethod,
          paidAt: new Date(),
          receivedBy: session.userId,
          notes: "Loan settled",
        },
      }
    }

    const sale = await Sale.findOneAndUpdate({ _id: id, store }, update, {
      new: true,
    })

    if (!sale) {
      return NextResponse.json(
        { success: false, error: "Sale not found" },
        { status: 404 }
      )
    }

    if (customerFromOutstanding && !existingSale.customer) {
      await Sale.collection.updateOne(
        { _id: sale._id, store },
        { $set: { customer: customerFromOutstanding } }
      )
    }
    await Invoice.updateOne({ saleId: sale._id, store }, { status: "paid" })

    const saleResponse =
      typeof sale.toObject === "function" ? sale.toObject() : sale
    if (customerFromOutstanding && !saleResponse.customer) {
      saleResponse.customer = customerFromOutstanding
    }

    return NextResponse.json({ success: true, data: saleResponse })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: "Failed to update sale" },
      { status: 500 }
    )
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { authorized, session } = await requireAdmin(request)
    if (!authorized || !session) {
      return NextResponse.json(
        { success: false, error: "Admin only" },
        { status: 403 }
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
    const payload = UpdateSaleSchema.parse(await request.json())

    await connectToDatabase()

    const sale = await Sale.findOne({ _id: id, store })
    if (!sale) {
      return NextResponse.json(
        { success: false, error: "Sale not found" },
        { status: 404 }
      )
    }

    if (sale.deletedAt) {
      return NextResponse.json(
        { success: false, error: "Cannot update a deleted sale. Restore it first." },
        { status: 400 }
      )
    }

    // Only stock lines move inventory; sourced lines were bought in for the sale.
    const oldItems = stockLinesOf(sale.items as SaleItemForEdit[])
    const oldQuantities = getSaleQuantities(oldItems)
    const requestedProductIds = stockProductIds(payload.items)

    const productIds = Array.from(
      new Set([...oldQuantities.keys(), ...requestedProductIds])
    )
    const products = await Product.find({ _id: { $in: productIds }, store })
    const productMap = new Map(
      products.map((product) => [product._id.toString(), product as ProductForEdit])
    )

    for (const productId of requestedProductIds) {
      if (!productMap.has(productId)) {
        return NextResponse.json(
          { success: false, error: "One or more products not found" },
          { status: 404 }
        )
      }
    }

    // Lines are rebuilt from the products' current units and costs, the same
    // way a new sale is; stock is reconciled in base units.
    let built
    try {
      built = buildSaleItems(payload.items, productMap, { allowCostOverride: true })
    } catch (error) {
      if (error instanceof SaleLineError) {
        return NextResponse.json(
          { success: false, error: error.message },
          { status: 400 }
        )
      }
      throw error
    }
    const { items: saleItems, baseQuantities: newQuantities, totalAmount } = built

    for (const [productId, newQuantity] of newQuantities.entries()) {
      const product = productMap.get(productId)
      if (!product) {
        return NextResponse.json(
          { success: false, error: "One or more products not found" },
          { status: 404 }
        )
      }

      const oldQuantity = oldQuantities.get(productId) ?? 0
      const availableQuantity = product.quantity + oldQuantity
      if (availableQuantity < newQuantity) {
        return NextResponse.json(
          { success: false, error: `Insufficient stock for ${product.name}` },
          { status: 400 }
        )
      }
    }

    const paymentStatus = payload.paymentStatus ?? "paid"
    const customer = {
      name:
        payload.customer?.name?.trim() ||
        payload.outstanding?.customerName?.trim() ||
        "",
      phone:
        payload.customer?.phone?.trim() ||
        payload.outstanding?.customerPhone?.trim() ||
        "",
    }
    const paymentDate =
      paymentStatus === "unpaid"
        ? parseKigaliDateInput(payload.outstanding?.paymentDate)
        : null

    if (paymentStatus === "unpaid" && !paymentDate) {
      return NextResponse.json(
        { success: false, error: "Invalid payment date." },
        { status: 400 }
      )
    }

    const stockChanges = productIds
      .map((productId) => ({
        productId,
        change:
          (oldQuantities.get(productId) ?? 0) -
          (newQuantities.get(productId) ?? 0),
      }))
      .filter((entry) => entry.change !== 0)

    // What the sale looked like when read, before this edit changes anything.
    const paymentsCountAtRead = sale.payments?.length ?? 0
    const statusAtRead = sale.paymentStatus

    // Keep the sale, linked invoice, and inventory correction atomic.
    const db = await connectToDatabase()
    const dbSession = await db.startSession()
    try {
      await dbSession.withTransaction(async () => {
        // The sale was read before this transaction. A loan payment recorded
        // since then would be missed below (and counted twice by the
        // settlement payment), so refuse the edit if the stored payments or
        // status no longer match what was read.
        const current = await Sale.findOne({ _id: sale._id, store })
          .select("payments paymentStatus")
          .session(dbSession)
          .lean<{ payments?: unknown[]; paymentStatus?: string } | null>()
        if (
          !current ||
          (current.payments?.length ?? 0) !== paymentsCountAtRead ||
          current.paymentStatus !== statusAtRead
        ) {
          throw new Error(
            "A payment was recorded on this sale while it was being edited. Refresh the page and try again."
          )
        }

        await applyStockChanges(stockChanges, store, dbSession)

        sale.items = saleItems
        sale.totalAmount = totalAmount
        sale.paymentStatus = paymentStatus
        sale.wasLoan = sale.wasLoan || paymentStatus === "unpaid"
        sale.paymentMethod =
          paymentStatus === "paid" ? payload.paymentMethod : undefined
        const existingPayments = sale.payments as ExistingLoanPayment[] | undefined
        const amountPaid = getAmountPaidFromPayments(existingPayments)
        const returnCredit = await getReturnCreditForSale(sale._id, store, dbSession)
        const returnAdjustedTotal = Math.max(0, totalAmount - returnCredit)
        if (paymentStatus === "unpaid" && amountPaid > returnAdjustedTotal) {
          throw new Error("Existing payments exceed the updated sale total.")
        }
        // A loan's cash is counted only from its dated payments, so a loan
        // marked paid here must record what it collects, the same way the
        // settle route does. Without it the money never reaches Cash & Bank
        // and the sale stays in Accounts Receivable. Only when this edit is
        // what settles it: re-saving a loan settled earlier must not turn an
        // old gap between amountPaid and payments into cash received today.
        if (
          statusAtRead === "unpaid" &&
          paymentStatus === "paid" &&
          payload.paymentMethod
        ) {
          const settlementAmount =
            Math.round((returnAdjustedTotal - amountPaid) * 100) / 100
          if (settlementAmount > 0) {
            sale.payments.push({
              amount: settlementAmount,
              paymentMethod: payload.paymentMethod,
              paidAt: new Date(),
              receivedBy: session.userId,
              notes: "Loan settled",
            })
          }
        }
        sale.amountPaid =
          paymentStatus === "unpaid" ? amountPaid : returnAdjustedTotal
        sale.remainingBalance =
          paymentStatus === "unpaid" ? returnAdjustedTotal - amountPaid : 0
        sale.customer =
          customer.name || customer.phone
            ? {
                name: customer.name,
                phone: customer.phone,
              }
            : undefined
        sale.outstanding =
          paymentStatus === "unpaid"
            ? {
                customerName: customer.name,
                customerPhone: customer.phone,
                paymentDate: paymentDate ?? undefined,
              }
            : undefined
        sale.notes = payload.notes?.trim() ?? ""

        const invoice = await Invoice.findOne({ saleId: sale._id, store }).session(
          dbSession
        )
        if (invoice) {
          invoice.items = saleItems.map((item) => ({
            description: item.name,
            sku: item.sku,
            unit: item.unit,
            quantity: item.quantity,
            unitPrice: item.sellingPrice,
            lineTotal: item.lineTotal,
          }))
          invoice.totalAmount = totalAmount
        }

        await sale.save({ session: dbSession })
        if (customer.name || customer.phone) {
          await Sale.collection.updateOne(
            { _id: sale._id, store },
            {
              $set: {
                customer: {
                  name: customer.name,
                  phone: customer.phone,
                },
              },
            },
            { session: dbSession }
          )
        } else {
          await Sale.collection.updateOne(
            { _id: sale._id, store },
            { $unset: { customer: "" } },
            { session: dbSession }
          )
        }

        if (invoice) {
          await invoice.save({ session: dbSession })
        }
        await syncSalePayables({
          store,
          saleId: sale._id,
          saleDate: sale.createdAt ?? new Date(),
          items: saleItems,
          suppliers: payload.suppliers ?? [],
          userId: session.userId,
          session: dbSession,
        })
        if (sale.wasLoan) {
          await reconcileLoanAfterReturn(sale._id, store, dbSession)
        }
      })
    } finally {
      await dbSession.endSession()
    }

    try {
      await Promise.all(
        productIds.map(async (productId) => {
          const product = productMap.get(productId)
          if (!product) return

          const newQuantity =
            product.quantity +
            ((oldQuantities.get(productId) ?? 0) -
              (newQuantities.get(productId) ?? 0))

          await syncLowStockAlert({
            store,
            productId,
            name: product.name,
            sku: product.sku,
            quantity: newQuantity,
            threshold: product.lowStockThreshold ?? 0,
          })
        })
      )
    } catch (error) {
      console.error("[Low Stock Alert Sync Error]", error)
    }

    // Payments made on the Payables page are kept by an edit; send the stored
    // payables back so the screen shows them rather than the form's guess.
    return NextResponse.json({
      success: true,
      data: {
        ...sale.toObject(),
        suppliers: await getSaleSuppliers(store, sale._id),
      },
    })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update sale"
    return NextResponse.json(
      { success: false, error: message },
      { status: 400 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { authorized, session } = await requireAdmin(request)
    if (!authorized || !session) {
      return NextResponse.json(
        { success: false, error: "Admin only" },
        { status: 403 }
      )
    }

    // Before any lookup, so a wrong password cannot be used to probe which
    // sale ids exist.
    const verified = await verifyActionPassword(request, session)
    if (!verified.ok) {
      return verified.response
    }

    const store = resolveStoreFromRequest(request, session)
    if (!store) {
      return NextResponse.json(
        { success: false, error: "Access denied" },
        { status: 403 }
      )
    }

    const { id } = await context.params
    const loanOnly = request.nextUrl.searchParams.get("loan") === "true"

    const db = await connectToDatabase()
    const sale = await Sale.findOne({ _id: id, store })

    if (!sale) {
      return NextResponse.json(
        { success: false, error: "Sale not found" },
        { status: 404 }
      )
    }

    if (sale.deletedAt) {
      return NextResponse.json(
        { success: false, error: "Sale is already deleted" },
        { status: 400 }
      )
    }

    if (loanOnly && sale.paymentStatus !== "unpaid") {
      return NextResponse.json(
        { success: false, error: "Only unpaid loan sales can be deleted here." },
        { status: 400 }
      )
    }

    const saleItems = stockLinesOf(sale.items as SaleItemForRestock[])
    const restockQuantities = getRestockQuantities(saleItems)
    const linkedReturns = await ReturnModel.find({ saleId: sale._id, store })
      .select("returnItems replacementItems")
      .lean<ReturnForSaleDelete[]>()
    const returnDeletionChanges = getReturnDeletionStockChanges(linkedReturns)
    const stockChanges = new Map(restockQuantities)
    returnDeletionChanges.forEach((change, productId) => {
      addQuantity(stockChanges, productId, change)
    })
    const productIds = Array.from(stockChanges.keys()).filter(
      (productId) => (stockChanges.get(productId) ?? 0) !== 0
    )
    const products = await Product.find({ _id: { $in: productIds }, store })
    const productMap = new Map(
      products.map((product) => [product._id.toString(), product])
    )

    if (products.length !== productIds.length) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Cannot delete this sale because one or more products are missing.",
        },
        { status: 409 }
      )
    }

    for (const productId of productIds) {
      const product = productMap.get(productId)
      const change = stockChanges.get(productId) ?? 0
      if (!product || product.quantity + change < 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Cannot delete this sale because stock from one or more linked returns is no longer available.",
          },
          { status: 409 }
        )
      }
    }

    const dbSession = await db.startSession()
    try {
      await dbSession.withTransaction(async () => {
        // Soft-deleting a recorded sale reverses its physical stock movement
        // while linked returns are hard-deleted and their stock effect reversed.
        if (productIds.length > 0) {
          await Product.bulkWrite(
            productIds.map((productId) => ({
              updateOne: {
                filter: { _id: productId, store },
                update: { $inc: { quantity: stockChanges.get(productId) ?? 0 } },
              },
            })),
            { session: dbSession }
          )
        }

        const deletionMeta = {
          deletedAt: new Date(),
          deletedBy: session.userId,
        }
        await Sale.updateOne(
          { _id: sale._id, store },
          { $set: deletionMeta },
          { session: dbSession }
        )
        // The linked invoice follows its source sale out of the active set.
        await Invoice.updateMany(
          { saleId: sale._id, store, deletedAt: null },
          { $set: deletionMeta },
          { session: dbSession }
        )
        // What was owed to shops for sourced lines leaves with the sale.
        await setSalePayablesDeleted(
          {
            store,
            saleId: sale._id,
            deletedAt: deletionMeta.deletedAt,
            deletedBy: session.userId,
          },
          dbSession
        )
        if (linkedReturns.length > 0) {
          await ReturnModel.deleteMany(
            { saleId: sale._id, store },
            { session: dbSession }
          )
        }
      })
    } finally {
      await dbSession.endSession()
    }

    try {
      await Promise.all(
        productIds.map(
          async (productId) => {
            const product = productMap.get(productId)
            if (!product) return
            const newQuantity = product.quantity + (stockChanges.get(productId) ?? 0)
            await syncLowStockAlert({
              store,
              productId: product._id.toString(),
              name: product.name,
              sku: product.sku,
              quantity: newQuantity,
              threshold: product.lowStockThreshold ?? 0,
            })
          }
        )
      )
    } catch (error) {
      console.error("[Low Stock Alert Sync Error]", error)
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: "Failed to delete sale" },
      { status: 400 }
    )
  }
}
