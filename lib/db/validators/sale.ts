// Validates sales, payments, and customer receivable details.
import { z } from "zod"
import {
  objectIdSchema,
  quantitySchema,
  unitNameSchema,
} from "@/lib/db/validators/shared"
import { supplierKey } from "@/lib/db/sale-items"

export const StockSaleItemSchema = z
  .object({
    source: z.literal("stock").optional(),
    productId: objectIdSchema,
    unit: unitNameSchema,
    quantity: quantitySchema,
    // Per unit sold, like costPrice.
    sellingPrice: z.number().min(0),
    costPrice: z.number().min(0).optional(),
  })
  .strict()

// An item bought from an outside shop for this sale. It is not a product and
// does not touch stock; costPrice is what was paid to the shop per unit.
export const SourcedSaleItemSchema = z
  .object({
    source: z.literal("sourced"),
    name: z.string().trim().min(1).max(120),
    unit: z.string().trim().min(1).max(40),
    quantity: quantitySchema,
    sellingPrice: z.number().min(0),
    costPrice: z.number().min(0),
    supplierName: z.string().trim().min(1).max(120),
  })
  .strict()

// Chosen by `source`, so a bad line reports its own field errors instead of a
// generic "matches neither" error. A line without `source` is a stock line.
export const SaleItemSchema = z.preprocess(
  (value) =>
    value && typeof value === "object" && !("source" in value)
      ? { ...value, source: "stock" }
      : value,
  z.discriminatedUnion("source", [
    StockSaleItemSchema.extend({ source: z.literal("stock") }),
    SourcedSaleItemSchema,
  ])
)

// How the branch pays each shop it sourced items from on this sale: now
// (fully, with a method) or later (optionally by a due date).
const SupplierSettlementSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().max(40).optional(),
    paymentStatus: z.enum(["paid", "unpaid"]),
    paymentMethod: z.enum(["cash", "bank", "mobile"]).optional(),
    dueDate: z.string().optional(),
  })
  .strict()

const OutstandingSchema = z
  .object({
    customerName: z.string().min(1),
    customerPhone: z.string().min(1),
    paymentDate: z.string().min(1),
  })
  .strict()

const CustomerSchema = z
  .object({
    name: z.string().optional(),
    phone: z.string().optional(),
  })
  .strict()

const SalePayloadSchema = z
  .object({
    items: z.array(SaleItemSchema).min(1),
    notes: z.string().optional(),
    paymentStatus: z.enum(["paid", "unpaid"]).optional(),
    paymentMethod: z.enum(["cash", "bank", "mobile"]).optional(),
    customer: CustomerSchema.optional(),
    outstanding: OutstandingSchema.optional(),
    suppliers: z.array(SupplierSettlementSchema).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Every shop on a sourced line needs one settlement entry.
    const settlements = new Map<string, z.infer<typeof SupplierSettlementSchema>>()
    ;(value.suppliers ?? []).forEach((supplier, index) => {
      const key = supplierKey(supplier.name)
      if (settlements.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${supplier.name} is listed more than once.`,
          path: ["suppliers", index, "name"],
        })
      }
      settlements.set(key, supplier)
      if (supplier.paymentStatus === "paid" && !supplier.paymentMethod) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Choose how ${supplier.name} was paid.`,
          path: ["suppliers", index, "paymentMethod"],
        })
      }
    })
    value.items.forEach((item, index) => {
      if (item.source !== "sourced") return
      if (!settlements.has(supplierKey(item.supplierName))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Say how ${item.supplierName} is being paid.`,
          path: ["items", index, "supplierName"],
        })
      }
    })

    const status = value.paymentStatus ?? "paid"

    if (status === "paid") {
      if (!value.paymentMethod) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Payment method is required for paid sales.",
          path: ["paymentMethod"],
        })
      }
      return
    }

    if (!value.outstanding) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Outstanding customer details are required for unpaid sales.",
        path: ["outstanding"],
      })
    }

    if (value.paymentMethod) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Payment method should be omitted for unpaid sales.",
        path: ["paymentMethod"],
      })
    }
  })

export const CreateSaleSchema = SalePayloadSchema
export const UpdateSaleSchema = SalePayloadSchema
