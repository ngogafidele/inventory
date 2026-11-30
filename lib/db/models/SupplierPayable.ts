// Persists what a branch owes an outside shop for items bought to fill a sale.
//
// When a customer asks for something the branch does not have, staff buy it
// from another shop and sell it on. Those sale lines are "sourced": they never
// enter stock. One payable is kept per shop per sale, holding the cost of the
// items bought there and the payments made to that shop.
import mongoose, { Schema } from "mongoose"

const PayableItemSchema = new Schema(
  {
    name: { type: String, required: true },
    unit: { type: String, required: true, default: "pcs" },
    quantity: { type: Number, required: true, min: 0.001 },
    // Price paid to the shop per unit, matching the sale line's basePrice.
    unitCost: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
)

const PayablePaymentSchema = new Schema(
  {
    amount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ["cash", "bank", "mobile"],
      required: true,
    },
    paidAt: { type: Date, required: true, default: Date.now },
    paidBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    notes: { type: String, default: "" },
  },
  { _id: false }
)

const SupplierPayableSchema = new Schema(
  {
    store: {
      type: String,
      enum: ["store1", "store2"],
      required: true,
    },
    saleId: { type: Schema.Types.ObjectId, ref: "Sale", required: true },
    // The sale's date: the debt arises when the items were bought and sold.
    purchasedAt: { type: Date, required: true },
    supplierName: { type: String, required: true, trim: true },
    supplierPhone: { type: String, default: "", trim: true },
    items: { type: [PayableItemSchema], required: true },
    totalCost: { type: Number, required: true, min: 0 },
    payments: { type: [PayablePaymentSchema], default: [] },
    amountPaid: { type: Number, required: true, default: 0, min: 0 },
    remainingBalance: { type: Number, required: true, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["paid", "unpaid"],
      required: true,
      default: "unpaid",
    },
    // When the branch expects to pay the shop; only meaningful while unpaid.
    dueDate: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Follows its sale: hidden when the sale is deleted, back when restored.
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
)

SupplierPayableSchema.index({ store: 1, deletedAt: 1, status: 1, dueDate: 1 })
SupplierPayableSchema.index({ store: 1, saleId: 1 })

export type SupplierPayableDocument =
  mongoose.InferSchemaType<typeof SupplierPayableSchema>

export const SupplierPayable =
  (mongoose.models.SupplierPayable as mongoose.Model<SupplierPayableDocument>) ||
  mongoose.model<SupplierPayableDocument>(
    "SupplierPayable",
    SupplierPayableSchema
  )
