// Lists and records sales while applying their inventory movement.
import { NextRequest, NextResponse } from "next/server"
import { connectToDatabase } from "@/lib/db/connection"
import { Product } from "@/lib/db/models/Product"
import { Sale } from "@/lib/db/models/Sale"
import { requireAuth } from "@/lib/auth/middleware"
import { resolveStoreFromRequest } from "@/lib/auth/session"
import { CreateSaleSchema } from "@/lib/db/validators/sale"
import { buildSaleItems, stockProductIds } from "@/lib/db/sale-items"
import { getSaleSuppliers, syncSalePayables } from "@/lib/db/supplier-payables"
import { syncLowStockAlert } from "@/lib/db/alerts"
import { parseKigaliDateInput } from "@/lib/utils/time"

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

    await connectToDatabase()
    const sales = await Sale.find({ store, deletedAt: null }).sort({
      createdAt: -1,
    })

    return NextResponse.json({ success: true, data: sales })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: "Failed to fetch sales" },
      { status: 500 }
    )
  }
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

    const payload = CreateSaleSchema.parse(await request.json())

    const db = await connectToDatabase()

    // Sourced lines (bought from another shop) have no product to look up.
    const productIds = Array.from(new Set(stockProductIds(payload.items)))
    const products = productIds.length
      ? await Product.find({ _id: { $in: productIds }, store })
      : []

    if (products.length !== productIds.length) {
      return NextResponse.json(
        { success: false, error: "One or more products not found" },
        { status: 404 }
      )
    }

    const productMap = new Map(
      products.map((product) => [product._id.toString(), product])
    )

    // Stock is checked and deducted in base units, whatever unit each line
    // was sold in (e.g. a crate takes 24 bottles).
    const {
      items: saleItems,
      baseQuantities: requestedQuantities,
      totalAmount,
    } = buildSaleItems(payload.items, productMap, {
      allowCostOverride: session.isAdmin,
    })

    for (const [productId, quantity] of requestedQuantities.entries()) {
      const product = productMap.get(productId)
      if (!product) {
        throw new Error("Product not found")
      }
      if (product.quantity < quantity) {
        throw new Error(`Insufficient stock for ${product.name}`)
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
    let outstanding: {
      customerName: string
      customerPhone?: string
      paymentDate?: Date
    } | null = null

    if (paymentStatus === "unpaid") {
      const paymentDate = parseKigaliDateInput(payload.outstanding?.paymentDate)
      if (!paymentDate) {
        return NextResponse.json(
          { success: false, error: "Invalid payment date." },
          { status: 400 }
        )
      }

      outstanding = {
        customerName: customer.name,
        customerPhone: customer.phone,
        paymentDate,
      }
    }

    let sale
    const dbSession = await db.startSession()
    try {
      sale = await dbSession.withTransaction(async () => {
        // Goods leave inventory when sold, including sales awaiting payment.
        for (const [productId, quantity] of requestedQuantities.entries()) {
          const result = await Product.updateOne(
            { _id: productId, store, quantity: { $gte: quantity } },
            { $inc: { quantity: -quantity } },
            { session: dbSession }
          )

          if (result.modifiedCount !== 1) {
            const product = productMap.get(productId)
            throw new Error(
              product
                ? `Insufficient stock for ${product.name}`
                : "One or more products not found"
            )
          }
        }

        const createdSales = await Sale.create(
          [
            {
              store,
              items: saleItems,
              totalAmount,
              createdBy: session.userId,
              paymentStatus,
              wasLoan: paymentStatus === "unpaid",
              paymentMethod:
                paymentStatus === "paid" ? payload.paymentMethod : undefined,
              customer:
                customer.name || customer.phone
                  ? {
                      name: customer.name,
                      phone: customer.phone,
                    }
                  : undefined,
              outstanding: paymentStatus === "unpaid" ? outstanding : undefined,
              payments: [],
              amountPaid: 0,
              remainingBalance:
                paymentStatus === "unpaid" ? totalAmount : 0,
              notes: payload.notes ?? "",
            },
          ],
          { session: dbSession }
        )
        const createdSale = createdSales[0]

        // What is owed to each shop for sourced lines is recorded with the
        // sale, so neither can exist without the other.
        await syncSalePayables({
          store,
          saleId: createdSale._id,
          saleDate: createdSale.createdAt ?? new Date(),
          items: saleItems,
          suppliers: payload.suppliers ?? [],
          userId: session.userId,
          session: dbSession,
        })

        if (customer.name || customer.phone) {
          await Sale.collection.updateOne(
            { _id: createdSale._id, store },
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
        }

        return createdSale
      })
    } finally {
      await dbSession.endSession()
    }

    if (!sale) {
      throw new Error("Failed to create sale")
    }

    try {
      await Promise.all(
        Array.from(requestedQuantities.entries()).map(
          async ([productId, quantity]) => {
            const product = productMap.get(productId)
            if (!product) return
            const newQuantity = product.quantity - quantity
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

    const saleResponse =
      typeof sale.toObject === "function" ? sale.toObject() : sale
    if (customer.name || customer.phone) {
      saleResponse.customer = {
        name: customer.name,
        phone: customer.phone,
      }
    }

    // The stored payables, so the screen shows what was really recorded.
    const suppliers = await getSaleSuppliers(store, sale._id)

    return NextResponse.json(
      { success: true, data: { ...saleResponse, suppliers } },
      { status: 201 }
    )
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to create sale"
    return NextResponse.json({ success: false, error: message }, { status: 400 })
  }
}
