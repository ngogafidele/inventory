import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const require = createRequire(import.meta.url)
const testDirectory = path.dirname(fileURLToPath(import.meta.url))

// Same loader as product-edit-requests.test.mjs: real modules, mocked models.
function load(relative, mocks = {}, cache = new Map()) {
  const filename = path.resolve(testDirectory, "..", relative)
  if (cache.has(filename)) return cache.get(filename).exports
  const module = { exports: {} }
  cache.set(filename, module)
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const localRequire = (name) => {
    if (name in mocks) return mocks[name]
    if (name.startsWith("@/")) return load(`${name.slice(2)}.ts`, mocks, cache)
    return require(name)
  }
  new Function("require", "module", "exports", code)(localRequire, module, module.exports)
  return module.exports
}

const { buildSaleItems, stockLinesOf } = load("lib/db/sale-items.ts")
const { CreateSaleSchema } = load("lib/db/validators/sale.ts")
const { getSoldLines } = load("lib/db/return-lines.ts")

const productId = "507f1f77bcf86cd799439011"
const product = { _id: productId, name: "Soda", sku: "SODA", unit: "bottle", packUnits: [], price: 500, costPrice: 300 }
const sourcedLine = {
  source: "sourced",
  name: "Blue chair",
  unit: "pcs",
  quantity: 2,
  sellingPrice: 15000,
  costPrice: 11000,
  supplierName: "Mama Shop",
}

test("sourced lines cost what was paid and take nothing from stock", () => {
  const { items, baseQuantities, totalAmount } = buildSaleItems(
    [{ productId, quantity: 3, sellingPrice: 500 }, sourcedLine],
    new Map([[productId, product]]),
    { allowCostOverride: false }
  )
  assert.equal(totalAmount, 3 * 500 + 2 * 15000)
  assert.deepEqual([...baseQuantities.entries()], [[productId, 3]])
  const sourced = items.find((item) => item.source === "sourced")
  assert.equal(sourced.basePrice, 11000)
  assert.equal(sourced.lineTotal, 30000)
  assert.equal(sourced.productId, undefined)
  assert.equal(sourced.supplierName, "Mama Shop")
  assert.equal(stockLinesOf(items).length, 1)
})

test("a sourced line needs a settlement for its shop", () => {
  const base = { items: [sourcedLine], paymentStatus: "paid", paymentMethod: "cash" }
  assert.equal(CreateSaleSchema.safeParse(base).success, false)
  assert.equal(
    CreateSaleSchema.safeParse({ ...base, suppliers: [{ name: "mama  shop", paymentStatus: "paid" }] }).success,
    false,
    "paid now needs a method"
  )
  assert.equal(
    CreateSaleSchema.safeParse({ ...base, suppliers: [{ name: "Mama Shop", paymentStatus: "unpaid" }] }).success,
    true,
    "pay later does not need a due date"
  )
  assert.equal(
    CreateSaleSchema.safeParse({
      ...base,
      // Matched regardless of case and spacing.
      suppliers: [{ name: "mama  shop", paymentStatus: "unpaid", dueDate: "2026-12-10" }],
    }).success,
    true
  )
  assert.equal(
    CreateSaleSchema.safeParse({ items: [{ productId, quantity: 1, sellingPrice: 500 }], paymentStatus: "paid", paymentMethod: "cash" }).success,
    true,
    "stock-only sales are unchanged"
  )
})

test("sourced lines cannot be returned", () => {
  const sold = getSoldLines([
    { productId, name: "Soda", sku: "SODA", unit: "bottle", quantity: 3, basePrice: 300 },
    { source: "sourced", name: "Blue chair", sku: "", unit: "pcs", quantity: 2, basePrice: 11000 },
  ])
  assert.equal(sold.size, 1)
})

function payablesFixture(existing = []) {
  const calls = { created: [], updated: [], deleted: [] }
  const SupplierPayable = {
    find: () => ({ session: async () => existing }),
    create: async (docs) => calls.created.push(...docs),
    updateOne: async (filter, update) => calls.updated.push({ filter, update }),
    deleteOne: async (filter) => calls.deleted.push(filter),
  }
  const mod = load("lib/db/supplier-payables.ts", {
    "@/lib/db/models/SupplierPayable": { SupplierPayable },
  })
  return { ...mod, calls }
}

const storedSourced = { source: "sourced", name: "Blue chair", unit: "pcs", quantity: 2, basePrice: 11000, supplierName: "Mama Shop" }
const syncArgs = {
  store: "store1",
  saleId: "sale1",
  saleDate: new Date("2026-11-30T08:00:00Z"),
  items: [storedSourced],
  userId: "user1",
  session: {},
}

test("paying a shop now records the full payment", async () => {
  const { syncSalePayables, calls } = payablesFixture()
  await syncSalePayables({
    ...syncArgs,
    suppliers: [{ name: "Mama Shop", paymentStatus: "paid", paymentMethod: "mobile" }],
  })
  assert.equal(calls.created.length, 1)
  const payable = calls.created[0]
  assert.equal(payable.totalCost, 22000)
  assert.equal(payable.status, "paid")
  assert.equal(payable.remainingBalance, 0)
  assert.equal(payable.payments.length, 1)
  assert.equal(payable.payments[0].amount, 22000)
  assert.equal(payable.payments[0].paymentMethod, "mobile")
})

test("paying a shop later records what is owed and when", async () => {
  const { syncSalePayables, calls } = payablesFixture()
  await syncSalePayables({
    ...syncArgs,
    suppliers: [{ name: "Mama Shop", phone: "0788", paymentStatus: "unpaid", dueDate: "2026-12-10" }],
  })
  const payable = calls.created[0]
  assert.equal(payable.status, "unpaid")
  assert.equal(payable.remainingBalance, 22000)
  assert.equal(payable.payments.length, 0)
  assert.ok(payable.dueDate instanceof Date)
  assert.equal(payable.supplierPhone, "0788")
})

test("a shop can be owed with no date to pay", async () => {
  const { syncSalePayables, calls } = payablesFixture()
  await syncSalePayables({
    ...syncArgs,
    suppliers: [{ name: "Mama Shop", paymentStatus: "unpaid" }],
  })
  const payable = calls.created[0]
  assert.equal(payable.status, "unpaid")
  assert.equal(payable.remainingBalance, 22000)
  assert.equal(payable.dueDate, null)
})

test("an edit keeps payments already made to a shop", async () => {
  const existing = [{
    _id: "p1",
    supplierName: "Mama Shop",
    payments: [{ amount: 5000, paymentMethod: "cash", paidAt: new Date(), paidBy: "user1", notes: "" }],
  }]
  const { syncSalePayables, calls } = payablesFixture(existing)
  await syncSalePayables({
    ...syncArgs,
    suppliers: [{ name: "Mama Shop", paymentStatus: "unpaid", dueDate: "2026-12-10" }],
  })
  const fields = calls.updated[0].update.$set
  assert.equal(fields.amountPaid, 5000)
  assert.equal(fields.remainingBalance, 17000)
  assert.equal(fields.payments.length, 1)

  // Lowering the cost below what was paid, or dropping the shop, is refused.
  const cheap = { ...storedSourced, basePrice: 1000 }
  await assert.rejects(
    payablesFixture(existing).syncSalePayables({
      ...syncArgs,
      items: [cheap],
      suppliers: [{ name: "Mama Shop", paymentStatus: "unpaid", dueDate: "2026-12-10" }],
    }),
    /already been paid more than the new cost/
  )
  await assert.rejects(
    payablesFixture(existing).syncSalePayables({ ...syncArgs, items: [], suppliers: [] }),
    /already recorded/
  )
})

test("a bad line reports its own field, not a generic union error", () => {
  const result = CreateSaleSchema.safeParse({
    items: [{ productId, quantity: 0, sellingPrice: 5 }],
    paymentStatus: "paid",
    paymentMethod: "cash",
  })
  assert.equal(result.success, false)
  assert.ok(
    result.error.issues.some((issue) => issue.path.join(".") === "items.0.quantity"),
    JSON.stringify(result.error.issues)
  )
})

test("payable cost matches cost of goods exactly, without rounding", () => {
  const { groupSourcedLines } = payablesFixture()
  const groups = groupSourcedLines([{ ...storedSourced, quantity: 3, basePrice: 3.333 }])
  const group = [...groups.values()][0]
  // Reports compute cost of goods as basePrice x quantity.
  assert.equal(group.totalCost, 3.333 * 3)
})

test("marking a shop paid on edit uses the method chosen, never a silent cash default", async () => {
  const existing = [{
    _id: "p1",
    supplierName: "Mama Shop",
    payments: [{ amount: 20000, paymentMethod: "bank", paidAt: new Date(), paidBy: "user1", notes: "" }],
  }]
  const { syncSalePayables, calls } = payablesFixture(existing)
  await syncSalePayables({
    ...syncArgs,
    suppliers: [{ name: "Mama Shop", paymentStatus: "paid", paymentMethod: "bank" }],
  })
  const payments = calls.updated[0].update.$set.payments
  assert.equal(payments.length, 2)
  assert.equal(payments[1].amount, 2000)
  assert.equal(payments[1].paymentMethod, "bank")

  await assert.rejects(
    payablesFixture(existing).syncSalePayables({
      ...syncArgs,
      suppliers: [{ name: "Mama Shop", paymentStatus: "paid" }],
    }),
    /Choose how Mama Shop was paid/
  )
})

test("the sales screen gets each shop's latest payment method", () => {
  const { toSaleSupplier } = payablesFixture()
  const supplier = toSaleSupplier({
    supplierName: "Mama Shop",
    status: "paid",
    amountPaid: 22000,
    remainingBalance: 0,
    payments: [{ paymentMethod: "cash" }, { paymentMethod: "mobile" }],
  })
  assert.equal(supplier.paymentMethod, "mobile")
  assert.equal(supplier.dueDate, "")
})
