// Produces administrator reporting views from branch-scoped operational data.
import { redirect } from "next/navigation"
import { baseQuantityExpr, baseUnitExpr } from "@/lib/db/quantity-expr"
import { connection } from "next/server"
import { getCurrentStore, requireServerSession } from "@/lib/auth/server"
import { connectToDatabase } from "@/lib/db/connection"
import { Invoice } from "@/lib/db/models/Invoice"
import { Product } from "@/lib/db/models/Product"
import { ReturnModel } from "@/lib/db/models/Return"
import { Sale } from "@/lib/db/models/Sale"
import { StockAdjustment } from "@/lib/db/models/StockAdjustment"
import { Expense } from "@/lib/db/models/Expense"
import { SupplierPayable } from "@/lib/db/models/SupplierPayable"
import { getPaymentMethodTotals } from "@/lib/db/payments"
import { STORE_LABELS } from "@/lib/utils/constants"
import { formatCurrency } from "@/lib/utils/format"
import {
  KIGALI_TIME_ZONE,
  formatInKigali,
  formatKigaliDateInput,
  getKigaliDateParts,
  parseKigaliDateInput,
} from "@/lib/utils/time"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { IdleGuard } from "@/components/auth/idle-guard"
import { ReportPrintButton } from "@/components/reports/report-print-button"
import {
  DailyTrendChart,
  ProfitBridgeChart,
  TopProductsChart,
  type DailyTrendPoint,
} from "@/components/reports/report-charts"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

type StoreKey = "store1" | "store2"

type StoreReport = {
  store: StoreKey
  products: number
  inventoryCost: number
  inventoryRetail: number
  sales: number
  revenue: number
  costOfSales: number
  expenses: number
  profit: number
  invoices: number
  unpaidInvoices: number
  outstanding: number
  // Still owed to other shops for items bought in this period.
  payables: number
  adjustments: number
}

type SaleTotals = {
  _id: StoreKey
  sales: number
  revenue: number
  grossProfit: number
  unitsSold: number
}

type ReturnTotals = {
  _id: StoreKey
  revenue: number
  grossProfit: number
}

type ProductTotals = {
  _id: StoreKey
  products: number
  inventoryCost: number
  inventoryRetail: number
}

type InvoiceTotals = {
  _id: StoreKey
  invoices: number
  unpaidInvoices: number
  outstanding: number
}

type AdjustmentTotals = {
  _id: StoreKey
  adjustments: number
}

type ExpenseTotals = {
  _id: StoreKey
  expenses: number
}

type OutstandingSaleTotals = {
  _id: StoreKey
  outstanding: number
}

type DailySaleTotals = {
  _id: string
  revenue: number
  grossProfit: number
}

type DailyReturnTotals = {
  _id: string
  revenue: number
  grossProfit: number
}

type DailyExpenseTotals = {
  _id: string
  expenses: number
}

type SearchParams = Promise<{
  from?: string | string[]
  to?: string | string[]
}>

type TopMovingProduct = {
  sku: string
  name: string
  unit: string
  soldQuantity: number
  revenue: number
  grossProfit: number
}

type ReturnedProductTotals = {
  sku: string
  name: string
  unit: string
  returnedQuantity: number
  revenue: number
  grossProfit: number
}

type RecentSale = {
  _id: string
  store: StoreKey
  createdAt?: Date
  totalAmount: number
  items: Array<{
    name: string
    sku: string
    unit: string
    quantity: number
  }>
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value)
}

function formatDateTime(date: Date | undefined) {
  if (!date) return "-"

  return formatInKigali(date, {
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function getSingleParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function formatDateInput(date: Date) {
  return formatKigaliDateInput(date)
}

function parseDateInput(value: string | undefined) {
  return parseKigaliDateInput(value)
}

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setUTCDate(next.getUTCDate() + days)
  return next
}

function getReportRange(params: Awaited<SearchParams>) {
  const now = new Date()
  const nowParts = getKigaliDateParts(now)
  const todayInput = `${nowParts.year}-${String(nowParts.month).padStart(2, "0")}-${String(
    nowParts.day
  ).padStart(2, "0")}`
  const monthStartInput = `${nowParts.year}-${String(nowParts.month).padStart(2, "0")}-01`
  const today = parseKigaliDateInput(todayInput) ?? now
  const monthStart = parseKigaliDateInput(monthStartInput) ?? today

  const rawFrom = getSingleParam(params.from)
  const rawTo = getSingleParam(params.to)
  const parsedFrom = parseDateInput(rawFrom)
  const parsedTo = parseDateInput(rawTo)

  let from = parsedFrom ?? monthStart
  let to = parsedTo ?? today

  if (from > to) {
    const earlierDate = to
    to = from
    from = earlierDate
  }

  return {
    from,
    to,
    endExclusive: addDays(to, 1),
    fromInput: formatDateInput(from),
    toInput: formatDateInput(to),
  }
}

function formatDateOnly(date: Date) {
  return formatInKigali(date, {
    month: "short",
    day: "2-digit",
    year: "numeric",
  })
}

function sumReports(reports: StoreReport[]) {
  return reports.reduce(
    (total, report) => ({
      products: total.products + report.products,
      inventoryCost: total.inventoryCost + report.inventoryCost,
      inventoryRetail: total.inventoryRetail + report.inventoryRetail,
      sales: total.sales + report.sales,
      revenue: total.revenue + report.revenue,
      costOfSales: total.costOfSales + report.costOfSales,
      expenses: total.expenses + report.expenses,
      profit: total.profit + report.profit,
      invoices: total.invoices + report.invoices,
      unpaidInvoices: total.unpaidInvoices + report.unpaidInvoices,
      outstanding: total.outstanding + report.outstanding,
      payables: total.payables + report.payables,
      adjustments: total.adjustments + report.adjustments,
    }),
    {
      products: 0,
      inventoryCost: 0,
      inventoryRetail: 0,
      sales: 0,
      revenue: 0,
      costOfSales: 0,
      expenses: 0,
      profit: 0,
      invoices: 0,
      unpaidInvoices: 0,
      outstanding: 0,
      payables: 0,
      adjustments: 0,
    }
  )
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  await connection()
  const session = await requireServerSession()
  if (!session.isAdmin) {
    redirect("/sales")
  }

  const currentStore = getCurrentStore(session)
  const range = getReportRange(await searchParams)
  const periodFilter = {
    $gte: range.from,
    $lt: range.endExclusive,
  }

  await connectToDatabase()

  const [
    productTotals,
    saleTotals,
    returnTotals,
    invoiceTotals,
    adjustmentTotals,
    expenseTotals,
    outstandingSalesTotals,
    topMovingProducts,
    returnedProductTotals,
    recentSales,
    dailySaleTotals,
    dailyReturnTotals,
    dailyExpenseTotals,
  ] = await Promise.all([
    Product.aggregate<ProductTotals>([
      { $match: { store: currentStore } },
      {
        $group: {
          _id: "$store",
          products: { $sum: 1 },
          inventoryCost: {
            $sum: { $multiply: ["$quantity", "$costPrice"] },
          },
          inventoryRetail: {
            $sum: { $multiply: ["$quantity", "$price"] },
          },
        },
      },
    ]),
    Sale.aggregate<SaleTotals>([
      { $match: { store: currentStore, deletedAt: null, createdAt: periodFilter } },
      { $unwind: { path: "$items", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: "$store",
          saleIds: { $addToSet: "$_id" },
          revenue: { $sum: "$items.lineTotal" },
          unitsSold: { $sum: baseQuantityExpr("$items") },
          grossProfit: {
            $sum: {
              $subtract: [
                "$items.lineTotal",
                { $multiply: ["$items.basePrice", "$items.quantity"] },
              ],
            },
          },
        },
      },
      {
        $project: {
          sales: { $size: "$saleIds" },
          revenue: 1,
          grossProfit: 1,
          unitsSold: 1,
        },
      },
    ]),
    ReturnModel.aggregate<ReturnTotals>([
      { $match: { store: currentStore } },
      { $addFields: { effectiveDate: { $ifNull: ["$saleDate", "$createdAt"] } } },
      { $match: { effectiveDate: periodFilter } },
      { $unwind: "$returnItems" },
      {
        $lookup: {
          from: "products",
          localField: "returnItems.productId",
          foreignField: "_id",
          as: "product",
        },
      },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: "$store",
          revenue: { $sum: "$returnItems.lineTotal" },
          grossProfit: {
            $sum: {
              $subtract: [
                "$returnItems.lineTotal",
                {
                  $multiply: [
                    {
                      $ifNull: [
                        "$returnItems.basePrice",
                        { $ifNull: ["$product.costPrice", 0] },
                      ],
                    },
                    "$returnItems.quantity",
                  ],
                },
              ],
            },
          },
        },
      },
    ]),
    Invoice.aggregate<InvoiceTotals>([
      { $match: { store: currentStore, deletedAt: null, issuedAt: periodFilter } },
      {
        $group: {
          _id: "$store",
          invoices: { $sum: 1 },
          unpaidInvoices: {
            $sum: { $cond: [{ $eq: ["$status", "unpaid"] }, 1, 0] },
          },
          outstanding: {
            $sum: {
              $cond: [{ $eq: ["$status", "unpaid"] }, "$totalAmount", 0],
            },
          },
        },
      },
    ]),
    StockAdjustment.aggregate<AdjustmentTotals>([
      { $match: { store: currentStore, createdAt: periodFilter } },
      {
        $group: {
          _id: "$store",
          adjustments: { $sum: 1 },
        },
      },
    ]),
    Expense.aggregate<ExpenseTotals>([
      { $match: { store: currentStore, date: periodFilter } },
      {
        $group: {
          _id: "$store",
          expenses: { $sum: "$amount" },
        },
      },
    ]),
    Sale.aggregate<OutstandingSaleTotals>([
      {
        $match: {
          store: currentStore,
          deletedAt: null,
          createdAt: periodFilter,
          paymentStatus: "unpaid",
        },
      },
        {
          $group: {
            _id: "$store",
            outstanding: {
              $sum: { $ifNull: ["$remainingBalance", "$totalAmount"] },
            },
          },
        },
    ]),
    Sale.aggregate<TopMovingProduct>([
      { $match: { store: currentStore, deletedAt: null, createdAt: periodFilter } },
      { $unwind: "$items" },
      {
        $group: {
          _id: {
            sku: "$items.sku",
            name: "$items.name",
            unit: baseUnitExpr("$items"),
          },
          soldQuantity: { $sum: baseQuantityExpr("$items") },
          revenue: { $sum: "$items.lineTotal" },
          grossProfit: {
            $sum: {
              $subtract: [
                "$items.lineTotal",
                { $multiply: ["$items.basePrice", "$items.quantity"] },
              ],
            },
          },
        },
      },
      { $sort: { revenue: -1 } },
      {
        $project: {
          _id: 0,
          sku: "$_id.sku",
          name: "$_id.name",
          unit: "$_id.unit",
          soldQuantity: 1,
          revenue: 1,
          grossProfit: 1,
        },
      },
    ]),
    ReturnModel.aggregate<ReturnedProductTotals>([
      { $match: { store: currentStore } },
      { $addFields: { effectiveDate: { $ifNull: ["$saleDate", "$createdAt"] } } },
      { $match: { effectiveDate: periodFilter } },
      { $unwind: "$returnItems" },
      {
        $lookup: {
          from: "products",
          localField: "returnItems.productId",
          foreignField: "_id",
          as: "product",
        },
      },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: {
            sku: "$returnItems.sku",
            name: "$returnItems.name",
            unit: baseUnitExpr("$returnItems"),
          },
          returnedQuantity: { $sum: baseQuantityExpr("$returnItems") },
          revenue: { $sum: "$returnItems.lineTotal" },
          grossProfit: {
            $sum: {
              $subtract: [
                "$returnItems.lineTotal",
                {
                  $multiply: [
                    {
                      $ifNull: [
                        "$returnItems.basePrice",
                        { $ifNull: ["$product.costPrice", 0] },
                      ],
                    },
                    "$returnItems.quantity",
                  ],
                },
              ],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          sku: "$_id.sku",
          name: "$_id.name",
          unit: "$_id.unit",
          returnedQuantity: 1,
          revenue: 1,
          grossProfit: 1,
        },
      },
    ]),
    Sale.find({ store: currentStore, deletedAt: null, createdAt: periodFilter })
      .select("store items totalAmount createdAt")
      .sort({ createdAt: -1 })
      .limit(8)
      .lean<RecentSale[]>(),
    Sale.aggregate<DailySaleTotals>([
      { $match: { store: currentStore, deletedAt: null, createdAt: periodFilter } },
      { $unwind: "$items" },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$createdAt",
              timezone: KIGALI_TIME_ZONE,
            },
          },
          revenue: { $sum: "$items.lineTotal" },
          grossProfit: {
            $sum: {
              $subtract: [
                "$items.lineTotal",
                { $multiply: ["$items.basePrice", "$items.quantity"] },
              ],
            },
          },
        },
      },
    ]),
    ReturnModel.aggregate<DailyReturnTotals>([
      { $match: { store: currentStore } },
      { $addFields: { effectiveDate: { $ifNull: ["$saleDate", "$createdAt"] } } },
      { $match: { effectiveDate: periodFilter } },
      { $unwind: "$returnItems" },
      {
        $lookup: {
          from: "products",
          localField: "returnItems.productId",
          foreignField: "_id",
          as: "product",
        },
      },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$effectiveDate",
              timezone: KIGALI_TIME_ZONE,
            },
          },
          revenue: { $sum: "$returnItems.lineTotal" },
          grossProfit: {
            $sum: {
              $subtract: [
                "$returnItems.lineTotal",
                {
                  $multiply: [
                    {
                      $ifNull: [
                        "$returnItems.basePrice",
                        { $ifNull: ["$product.costPrice", 0] },
                      ],
                    },
                    "$returnItems.quantity",
                  ],
                },
              ],
            },
          },
        },
      },
    ]),
    Expense.aggregate<DailyExpenseTotals>([
      { $match: { store: currentStore, date: periodFilter } },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$date",
              timezone: KIGALI_TIME_ZONE,
            },
          },
          expenses: { $sum: "$amount" },
        },
      },
    ]),
  ])

  const productMap = new Map(productTotals.map((item) => [item._id, item]))
  const saleMap = new Map(saleTotals.map((item) => [item._id, item]))
  const returnMap = new Map(returnTotals.map((item) => [item._id, item]))
  const invoiceMap = new Map(invoiceTotals.map((item) => [item._id, item]))
  const adjustmentMap = new Map(
    adjustmentTotals.map((item) => [item._id, item])
  )
  const expenseMap = new Map(expenseTotals.map((item) => [item._id, item]))
  const outstandingSalesMap = new Map(
    outstandingSalesTotals.map((item) => [item._id, item])
  )
  // Mirrors Loans: what is still unpaid on items bought from other shops for
  // sales made in the period.
  const payableTotals = await SupplierPayable.aggregate<{
    _id: StoreKey
    payables: number
  }>([
    {
      $match: {
        store: currentStore,
        deletedAt: null,
        status: "unpaid",
        purchasedAt: periodFilter,
      },
    },
    { $group: { _id: "$store", payables: { $sum: "$remainingBalance" } } },
  ])
  const payableMap = new Map(payableTotals.map((item) => [item._id, item]))

  const storeReports = [currentStore].map((store) => {
    const products = productMap.get(store)
    const sales = saleMap.get(store)
    const returns = returnMap.get(store)
    const invoices = invoiceMap.get(store)
    const adjustments = adjustmentMap.get(store)
    const expenses = expenseMap.get(store)
    const outstandingSales = outstandingSalesMap.get(store)

    const grossProfit = (sales?.grossProfit ?? 0) - (returns?.grossProfit ?? 0)
    const netRevenue = (sales?.revenue ?? 0) - (returns?.revenue ?? 0)
    const costOfSales = netRevenue - grossProfit
    const expenseTotal = expenses?.expenses ?? 0

    return {
      store,
      products: products?.products ?? 0,
      inventoryCost: products?.inventoryCost ?? 0,
      inventoryRetail: products?.inventoryRetail ?? 0,
      sales: sales?.sales ?? 0,
      revenue: netRevenue,
      costOfSales,
      expenses: expenseTotal,
      profit: grossProfit - expenseTotal,
      invoices: invoices?.invoices ?? 0,
      unpaidInvoices: invoices?.unpaidInvoices ?? 0,
      outstanding: outstandingSales?.outstanding ?? 0,
      payables: payableMap.get(store)?.payables ?? 0,
      adjustments: adjustments?.adjustments ?? 0,
    } satisfies StoreReport
  })

  const totals = sumReports(storeReports)
  const topMovingMap = new Map(
    topMovingProducts.map((product) => [product.sku, { ...product }])
  )
  returnedProductTotals.forEach((returnedProduct) => {
    const current = topMovingMap.get(returnedProduct.sku)
    if (current) {
      current.soldQuantity -= returnedProduct.returnedQuantity
      current.revenue -= returnedProduct.revenue
      current.grossProfit -= returnedProduct.grossProfit
      return
    }

    topMovingMap.set(returnedProduct.sku, {
      sku: returnedProduct.sku,
      name: returnedProduct.name,
      unit: returnedProduct.unit,
      soldQuantity: -returnedProduct.returnedQuantity,
      revenue: -returnedProduct.revenue,
      grossProfit: -returnedProduct.grossProfit,
    })
  })
  const netTopMovingProducts = Array.from(topMovingMap.values())
    .filter((product) => product.soldQuantity !== 0 || product.revenue !== 0)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8)
  const dailySaleMap = new Map(dailySaleTotals.map((item) => [item._id, item]))
  const dailyReturnMap = new Map(
    dailyReturnTotals.map((item) => [item._id, item])
  )
  const dailyExpenseMap = new Map(
    dailyExpenseTotals.map((item) => [item._id, item])
  )
  const dailyTrend: DailyTrendPoint[] = []
  for (let day = range.from; day < range.endExclusive; day = addDays(day, 1)) {
    const key = formatKigaliDateInput(day)
    const daySales = dailySaleMap.get(key)
    const dayReturns = dailyReturnMap.get(key)
    const dayExpenses = dailyExpenseMap.get(key)
    const revenue = (daySales?.revenue ?? 0) - (dayReturns?.revenue ?? 0)
    const grossProfit =
      (daySales?.grossProfit ?? 0) - (dayReturns?.grossProfit ?? 0)

    dailyTrend.push({
      date: key,
      label: formatInKigali(day, { month: "short", day: "2-digit" }),
      revenue,
      costOfSales: revenue - grossProfit,
      profit: grossProfit - (dayExpenses?.expenses ?? 0),
    })
  }
  const fromLabel = formatDateOnly(range.from)
  const toLabel = formatDateOnly(range.to)
  const paymentTotals = await getPaymentMethodTotals(currentStore, periodFilter)
  // Tinted by group (MASTER.md §5 KPI; colours in globals.css data-kpi-tone).
  const cards = [
    {
      label: "Total Revenue",
      value: formatCurrency(totals.revenue),
      tone: "success",
      className: "",
    },
    {
      label: "Cost of Sales",
      value: formatCurrency(totals.costOfSales),
      tone: "brand",
      className: "",
    },
    {
      label: "Expenses",
      value: formatCurrency(totals.expenses),
      tone: "destructive",
      className: "",
    },
    {
      label: "Profit",
      value: formatCurrency(totals.profit),
      tone: totals.profit >= 0 ? "success" : "destructive",
      className:
        totals.profit >= 0 ? "" : "text-destructive",
    },
    {
      label: "Inventory Cost",
      value: formatCurrency(totals.inventoryCost),
      tone: "primary",
      className: "",
    },
    {
      label: "Inventory Retail",
      value: formatCurrency(totals.inventoryRetail),
      tone: "primary",
      className: "",
    },
    {
      label: "Sales Records",
      value: formatNumber(totals.sales),
      tone: "primary",
      className: "",
    },
    {
      label: "Products",
      value: formatNumber(totals.products),
      tone: "primary",
      className: "",
    },
    {
      label: "Loans",
      value: formatCurrency(totals.outstanding),
      tone: "warning",
      className:
        totals.outstanding > 0 ? "text-warning" : "",
    },
    {
      label: "Owed to Shops",
      value: formatCurrency(totals.payables),
      tone: "warning",
      className: totals.payables > 0 ? "text-warning" : "",
    },
    {
      label: "Cash Payments",
      value: formatCurrency(paymentTotals.cash),
      tone: "info",
      className: "",
    },
    {
      label: "Bank Payments",
      value: formatCurrency(paymentTotals.bank),
      tone: "info",
      className: "",
    },
    {
      label: "Mobile Money Payments",
      value: formatCurrency(paymentTotals.mobile),
      tone: "info",
      className: "",
    },
  ]

  return (
    <div className="space-y-6">
      <IdleGuard />
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          {STORE_LABELS[currentStore]} Overview
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">Reports</h2>
        <p className="text-sm text-muted-foreground">
          Reports for {STORE_LABELS[currentStore]} from {fromLabel} to{" "}
          {toLabel}.
        </p>
      </div>

      <form
        action="/reports"
        className="grid gap-3 rounded-lg border border-border bg-card p-4 shadow-xs md:grid-cols-[1fr_1fr_auto_auto]"
      >
        <label className="grid gap-1.5 text-sm font-medium text-foreground">
          From
          <Input name="from" type="date" defaultValue={range.fromInput} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium text-foreground">
          To
          <Input name="to" type="date" defaultValue={range.toInput} />
        </label>
        <div className="flex items-end">
          <Button type="submit" className="w-full md:w-auto">
            Produce Report
          </Button>
        </div>
        <div className="flex items-end">
          <ReportPrintButton />
        </div>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {cards.map((card) => (
          <div
            key={card.label}
            data-kpi-tone={card.tone}
            className="rounded-lg border p-4 shadow-xs"
          >
            <p className="text-sm text-muted-foreground">
              {card.label}
            </p>
            <p
              className={`mt-1 text-2xl font-semibold tracking-tight text-foreground tabular-nums ${card.className}`}
            >
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <section className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-xs">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Daily Trend
          </p>
          <h3 className="text-base font-semibold">
            Revenue, Cost &amp; Profit by Day
          </h3>
        </div>
        <DailyTrendChart data={dailyTrend} />
        <details className="text-sm">
          <summary className="text-xs text-muted-foreground">
            View daily figures as a table
          </summary>
          <div className="mt-2 max-h-72 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Revenue</TableHead>
                  <TableHead>Cost of Sales</TableHead>
                  <TableHead>Profit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dailyTrend.map((point) => (
                  <TableRow key={point.date}>
                    <TableCell>{point.label}</TableCell>
                    <TableCell>{formatCurrency(point.revenue)}</TableCell>
                    <TableCell>{formatCurrency(point.costOfSales)}</TableCell>
                    <TableCell>{formatCurrency(point.profit)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </details>
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-xs">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Financial Breakdown
            </p>
            <h3 className="text-base font-semibold">From Revenue to Profit</h3>
          </div>
          <ProfitBridgeChart
            totals={{
              revenue: totals.revenue,
              costOfSales: totals.costOfSales,
              expenses: totals.expenses,
              profit: totals.profit,
            }}
          />
        </section>

        <section className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-xs">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Product Performance
            </p>
            <h3 className="text-base font-semibold">Top Products by Revenue</h3>
          </div>
          <TopProductsChart
            data={netTopMovingProducts.map((product) => ({
              sku: product.sku,
              name: product.name,
              revenue: product.revenue,
            }))}
          />
        </section>
      </div>

      <section className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-xs">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Store Summary
          </p>
          <h3 className="text-base font-semibold">
            {STORE_LABELS[currentStore]} Performance
          </h3>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Store</TableHead>
              <TableHead>Revenue</TableHead>
              <TableHead>Expenses</TableHead>
              <TableHead>Profit</TableHead>
              <TableHead>Sales</TableHead>
              <TableHead>Products</TableHead>
              <TableHead>Loans</TableHead>
              <TableHead>Owed to Shops</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {storeReports.map((report, reportIndex) => (
              <TableRow
                key={report.store}
                className={
                  reportIndex % 2 === 1
                    ? "bg-muted/30"
                    : undefined
                }
              >
                <TableCell>{STORE_LABELS[report.store]}</TableCell>
                <TableCell>{formatCurrency(report.revenue)}</TableCell>
                <TableCell>{formatCurrency(report.expenses)}</TableCell>
                <TableCell>{formatCurrency(report.profit)}</TableCell>
                <TableCell>{formatNumber(report.sales)}</TableCell>
                <TableCell>{formatNumber(report.products)}</TableCell>
                <TableCell>{formatCurrency(report.outstanding)}</TableCell>
                <TableCell>{formatCurrency(report.payables)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-xs">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Product Performance
            </p>
            <h3 className="text-base font-semibold">Top Moving Products</h3>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Sold</TableHead>
                <TableHead>Revenue</TableHead>
                <TableHead>Profit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {netTopMovingProducts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                    No sales movement yet.
                  </TableCell>
                </TableRow>
              ) : (
                netTopMovingProducts.map((product, productIndex) => (
                  <TableRow
                    key={product.sku}
                    className={
                      productIndex % 2 === 1
                        ? "bg-muted/30"
                        : undefined
                    }
                  >
                    <TableCell>
                      <p className="font-medium">{product.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {product.sku}
                      </p>
                    </TableCell>
                    <TableCell>
                      {formatNumber(product.soldQuantity)}{" "}
                      {product.unit ?? "pcs"}
                    </TableCell>
                    <TableCell>{formatCurrency(product.revenue)}</TableCell>
                    <TableCell>{formatCurrency(product.grossProfit)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>

        <section className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-xs">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Sales Activity
            </p>
            <h3 className="text-base font-semibold">Recent Sales</h3>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Store</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recentSales.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                    No sales recorded yet.
                  </TableCell>
                </TableRow>
              ) : (
                recentSales.map((sale, saleIndex) => (
                  <TableRow
                    key={sale._id.toString()}
                    className={
                      saleIndex % 2 === 1
                        ? "bg-muted/30"
                        : undefined
                    }
                  >
                    <TableCell>{formatDateTime(sale.createdAt)}</TableCell>
                    <TableCell>{STORE_LABELS[sale.store]}</TableCell>
                    <TableCell>
                      <span className="whitespace-normal break-words">
                        {sale.items
                          .map((item) => item.name || item.sku)
                          .join(", ")}
                      </span>
                    </TableCell>
                    <TableCell>{formatCurrency(sale.totalAmount)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>
      </div>
    </div>
  )
}
