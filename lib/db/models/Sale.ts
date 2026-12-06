// Persists paid and credit sales together with their item value snapshots.
import mongoose, { Schema } from "mongoose"

// A sourced line was bought from an outside shop to fill this sale. It has no
// product and never touches stock; basePrice is what was paid to the shop, and
// what is owed lives in SupplierPayable. Lines without a source are stock lines.
function isStockLine(this: { source?: string }) {
  return this.source !== "sourced"
}

const SaleItemSchema = new Schema(
  {
    source: { type: String, enum: ["stock", "sourced"], default: "stock" },
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: isStockLine,
    },
    name: { type: String, required: true },
    sku: { type: String, required: isStockLine, default: "" },
    // Sourced lines only: the shop the item was bought from.
    supplierName: { type: String },
    unit: { type: String, required: true, default: "pcs" },
    quantity: { type: Number, required: true, min: 0.001 },
    // Package-unit snapshot, fixed when the line is saved so a later change to
    // the product's units never rewrites history. Absent on older lines, which
    // were always in the base unit (see lineBaseQuantity).
    unitFactor: { type: Number, min: 1 },
    baseQuantity: { type: Number, min: 1 },
    baseUnit: { type: String },
    // Per unit sold (cost per base unit x unitFactor), so basePrice x quantity
    // stays the line's cost of goods.
    basePrice: { type: Number, required: true, min: 0 },
    sellingPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
)

// An outstanding record means goods have been issued but payment is pending.
const OutstandingSchema = new Schema(
  {
    customerName: { type: String, required: true },
    customerPhone: { type: String },
    paymentDate: { type: Date },
  },
  { _id: false }
)

const CustomerSchema = new Schema(
  {
    name: { type: String },
    phone: { type: String },
  },
  { _id: false }
)

const LoanPaymentSchema = new Schema(
  {
    amount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ["cash", "bank", "mobile"],
      required: true,
    },
    paidAt: { type: Date, required: true, default: Date.now },
    receivedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    notes: { type: String, default: "" },
    // Set when one customer payment was split across several loan sales; every
    // piece of that payment carries the same id.
    batchId: { type: String },
  },
  { _id: false }
)

const SaleSchema = new Schema(
  {
    store: {
      type: String,
      enum: ["store1", "store2"],
      required: true,
    },
    items: { type: [SaleItemSchema], required: true },
    totalAmount: { type: Number, required: true, min: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    paymentStatus: {
      type: String,
      enum: ["paid", "unpaid"],
      default: "paid",
    },
    wasLoan: { type: Boolean, required: true, default: false },
    paymentMethod: {
      type: String,
      enum: ["cash", "bank", "mobile"],
      default: undefined,
    },
    customer: { type: CustomerSchema, default: undefined },
    outstanding: { type: OutstandingSchema, default: undefined },
    payments: { type: [LoanPaymentSchema], default: [] },
    amountPaid: { type: Number, required: true, default: 0, min: 0 },
    remainingBalance: { type: Number, required: true, default: 0, min: 0 },
    notes: { type: String, default: "" },
    // A deleted sale is retained for audit but excluded from every business number.
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
)

SaleSchema.index({ store: 1 })
// Supports the loan queue ordered by expected collection date.
SaleSchema.index({ store: 1, paymentStatus: 1, "outstanding.paymentDate": 1 })
// Separates active records from the retained (soft-deleted) set.
SaleSchema.index({ store: 1, deletedAt: 1 })

export type SaleDocument = mongoose.InferSchemaType<typeof SaleSchema>

export const Sale =
  (mongoose.models.Sale as mongoose.Model<SaleDocument>) ||
  mongoose.model<SaleDocument>("Sale", SaleSchema)
