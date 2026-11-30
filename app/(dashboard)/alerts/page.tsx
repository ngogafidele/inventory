// Displays low-stock alerts for the authenticated user's active branch.
import { connectToDatabase } from "@/lib/db/connection"
import { formatStock, type PackUnit } from "@/lib/utils/units"
import { Product } from "@/lib/db/models/Product"
import { getCurrentStore, requireServerSession } from "@/lib/auth/server"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { CircleCheck, CircleX, TriangleAlert } from "lucide-react"

type AlertsPageProduct = {
  _id: { toString(): string }
  name: string
  sku: string
  unit?: string
  packUnits?: PackUnit[]
  quantity: number
  lowStockThreshold?: number
}

export default async function AlertsPage() {
  const session = await requireServerSession()
  const store = getCurrentStore(session)

  await connectToDatabase()
  const lowStockProducts = await Product.find({
    store,
    $expr: { $lte: ["$quantity", { $ifNull: ["$lowStockThreshold", 0] }] },
  })
    .sort({ quantity: 1, name: 1 })
    .lean<AlertsPageProduct[]>()

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          Monitoring
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">Low Stock Alerts</h2>
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead className="text-right">Threshold</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lowStockProducts.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  <CircleCheck
                    aria-hidden="true"
                    className="mx-auto mb-2 size-5 text-success"
                  />
                  No low stock products right now.
                </TableCell>
              </TableRow>
            ) : (
              lowStockProducts.map((product, productIndex) => (
                <TableRow
                  key={product._id.toString()}
                  className={
                    productIndex % 2 === 1
                      ? "bg-muted/30"
                      : undefined
                  }
                >
                  <TableCell className="font-medium">{product.name}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {product.sku}
                  </TableCell>
                  <TableCell className="text-right">
                    {formatStock(product.quantity, product)}
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {formatStock(product.lowStockThreshold ?? 0, product)}
                  </TableCell>
                  <TableCell>
                    {product.quantity === 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive ring-1 ring-destructive/20 ring-inset">
                        <CircleX aria-hidden="true" className="size-3.5" />
                        Out of Stock
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning ring-1 ring-warning/20 ring-inset">
                        <TriangleAlert aria-hidden="true" className="size-3.5" />
                        Low Stock
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
