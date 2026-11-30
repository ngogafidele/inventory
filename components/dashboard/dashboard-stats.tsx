"use client"

// Fetches and presents role-aware metrics for the selected store.
import { useEffect, useState } from "react"
import {
  Banknote,
  Boxes,
  Coins,
  Clock,
  HandCoins,
  Landmark,
  Package,
  PackageSearch,
  ReceiptText,
  RotateCcw,
  Smartphone,
  TrendingUp,
  Warehouse,
  Wallet,
} from "lucide-react"
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton"
import { formatCurrency } from "@/lib/utils/format"
import { formatInKigali } from "@/lib/utils/time"
import { cn } from "@/lib/utils"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

type DashboardStatsProps = {
  store: "store1" | "store2"
  isAdmin: boolean
}

type StatsResponse = {
  productCount?: number
  lowStockCount?: number
  salesCount?: number
  revenue?: number
  salesToday: number
  stockValue?: number
  revenueToday: number
  returnsToday: number
  costOfSalesToday?: number
  loansToday: number
  // Still owed to other shops for sourced items (all dates).
  payablesAmount?: number
  grossProfitToday?: number
  expensesToday: number
  profitToday?: number
  lowStockProducts?: Array<{
    _id: string
    name: string
    sku: string
    quantity: number
    unit: string
    lowStockThreshold: number
  }>
  recentSales?: Array<{
    _id: string
    createdAt: string
    totalAmount: number
    quantitySold: number
    units: string[]
  }>
  topMoving?: Array<{
    sku: string
    name: string
    unit: string
    soldQuantity: number
    salesValue: number
  }>
  paymentsByMethod: {
    cash: number
    bank: number
    mobile: number
  }
}

const nonAdminCardLabels = new Set([
  "Sales Today",
  "Revenue Today",
  "Today's Returns",
  "Today's Loans",
  "Owed to Shops",
  "Expenses Today",
  "Cash Payments",
  "Bank Payments",
  "Mobile Payments",
])

export function DashboardStats({ store, isAdmin }: DashboardStatsProps) {
  const [stats, setStats] = useState<StatsResponse | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchStats = async () => {
      setLoading(true)
      const response = await fetch(`/api/dashboard/stats?store=${store}`)
      const data = await response.json()
      if (data?.success) {
        setStats(data.data)
      }
      setLoading(false)
    }

    fetchStats()
  }, [store])

  if (loading) {
    return <DashboardSkeleton restricted={!isAdmin} />
  }

  if (!stats) {
    return (
      <p className="rounded-lg border border-dashed border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        No stats available.
      </p>
    )
  }

  const profitToday = stats.profitToday ?? 0
  // Each card is tinted by its group (MASTER.md §5 KPI; colours live in
  // globals.css under data-kpi-tone): primary = inventory and activity,
  // success = money in, info = payments received, brand = cost of goods,
  // destructive = money out or loss, warning = credit.
  const cards: Array<{
    label: string
    value: string | number
    icon: typeof Boxes
    tone: "primary" | "success" | "info" | "brand" | "destructive" | "warning"
    valueClassName?: string
    adminOnly?: boolean
  }> = [
    {
      label: "Products",
      value: stats.productCount ?? 0,
      icon: Boxes,
      tone: "primary",
      adminOnly: true,
    },
    {
      label: "Total Stock Value",
      value: formatCurrency(stats.stockValue ?? 0),
      icon: Warehouse,
      tone: "primary",
      adminOnly: true,
    },
    {
      label: "Sales Today",
      value: stats.salesToday,
      icon: ReceiptText,
      tone: "primary",
    },
    {
      label: "Revenue Today",
      value: formatCurrency(stats.revenueToday),
      icon: Coins,
      tone: "success",
    },
    {
      label: "Today's Returns",
      value: `-${formatCurrency(stats.returnsToday)}`,
      icon: RotateCcw,
      tone: "destructive",
    },
    {
      label: "Today's Loans",
      value: formatCurrency(stats.loansToday),
      icon: Clock,
      tone: "warning",
    },
    {
      label: "Owed to Shops",
      value: formatCurrency(stats.payablesAmount ?? 0),
      icon: HandCoins,
      tone: "warning",
    },
    {
      label: "Cost of Sales",
      value: formatCurrency(stats.costOfSalesToday ?? 0),
      icon: Package,
      tone: "brand",
      adminOnly: true,
    },
    {
      label: "Expenses Today",
      value: formatCurrency(stats.expensesToday),
      icon: Wallet,
      tone: "destructive",
    },
    {
      label: "Profit Today",
      value: formatCurrency(profitToday),
      icon: TrendingUp,
      tone: profitToday >= 0 ? "success" : "destructive",
      valueClassName: profitToday >= 0 ? undefined : "text-destructive",
      adminOnly: true,
    },
    {
      label: "Cash Payments",
      value: formatCurrency(stats.paymentsByMethod.cash),
      icon: Banknote,
      tone: "info",
    },
    {
      label: "Bank Payments",
      value: formatCurrency(stats.paymentsByMethod.bank),
      icon: Landmark,
      tone: "info",
    },
    {
      label: "Mobile Payments",
      value: formatCurrency(stats.paymentsByMethod.mobile),
      icon: Smartphone,
      tone: "info",
    },
  ]
  const visibleCards = isAdmin
    ? cards
    : cards.filter(
        (card) => !card.adminOnly && nonAdminCardLabels.has(card.label)
      )

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visibleCards.map((card) => (
          <div
            key={card.label}
            data-kpi-tone={card.tone}
            className="rounded-lg border p-4 shadow-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm leading-5 text-muted-foreground">
                {card.label}
              </p>
              <span
                aria-hidden="true"
                data-kpi-icon
                className="flex size-8 shrink-0 items-center justify-center rounded-md"
              >
                <card.icon className="size-4" />
              </span>
            </div>
            <p
              className={cn(
                "mt-1 text-2xl font-semibold tracking-tight text-foreground tabular-nums",
                card.valueClassName
              )}
            >
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {isAdmin ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <section
            aria-labelledby="dashboard-recent-sales"
            className="overflow-hidden rounded-lg border border-border bg-card shadow-xs"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div>
                <h3
                  id="dashboard-recent-sales"
                  className="text-base font-semibold"
                >
                  Recent Sales
                </h3>
                <p className="text-xs text-muted-foreground">Sales Activity</p>
              </div>
              <span
                aria-hidden="true"
                className="flex size-8 items-center justify-center rounded-md bg-muted text-muted-foreground"
              >
                <ReceiptText className="size-4" />
              </span>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Date</TableHead>
                  <TableHead className="text-right">Quantity Sold</TableHead>
                  <TableHead className="pr-4 text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(stats.recentSales ?? []).length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={3}
                      className="py-8 text-center text-muted-foreground"
                    >
                      No sales recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  (stats.recentSales ?? []).map((sale) => (
                    <TableRow key={sale._id}>
                      <TableCell className="pl-4">
                        {formatInKigali(sale.createdAt, {
                          year: "numeric",
                          month: "2-digit",
                          day: "2-digit",
                        })}
                      </TableCell>
                      <TableCell className="text-right">
                        {sale.quantitySold} {sale.units.join("/")}
                      </TableCell>
                      <TableCell className="pr-4 text-right font-medium">
                        {formatCurrency(sale.totalAmount)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </section>

          <section
            aria-labelledby="dashboard-top-moving"
            className="overflow-hidden rounded-lg border border-border bg-card shadow-xs"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div>
                <h3 id="dashboard-top-moving" className="text-base font-semibold">
                  Top Moving Products
                </h3>
                <p className="text-xs text-muted-foreground">
                  Product Performance
                </p>
              </div>
              <span
                aria-hidden="true"
                className="flex size-8 items-center justify-center rounded-md bg-muted text-muted-foreground"
              >
                <PackageSearch className="size-4" />
              </span>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Product</TableHead>
                  <TableHead className="text-right">Sold</TableHead>
                  <TableHead className="pr-4 text-right">Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(stats.topMoving ?? []).length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={3}
                      className="py-8 text-center text-muted-foreground"
                    >
                      No movement data yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  (stats.topMoving ?? []).map((item) => (
                    <TableRow key={item.sku}>
                      <TableCell className="pl-4">
                        <p className="font-medium">{item.name}</p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {item.sku}
                        </p>
                      </TableCell>
                      <TableCell className="text-right">
                        {item.soldQuantity} {item.unit}
                      </TableCell>
                      <TableCell className="pr-4 text-right font-medium">
                        {formatCurrency(item.salesValue)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </section>
        </div>
      ) : null}
    </div>
  )
}
