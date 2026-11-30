// Turns submitted sale lines into stored sale items with unit snapshots.
import type { Types } from "mongoose"
import {
  findUnitOption,
  getBaseUnit,
  roundCost,
  roundMoney,
  toBaseQuantity,
  type PackUnit,
} from "@/lib/utils/units"

export type StockSaleLineInput = {
  source?: "stock"
  productId: string
  unit?: string
  quantity: number
  sellingPrice: number
  costPrice?: number
}

export type SourcedSaleLineInput = {
  source: "sourced"
  name: string
  unit: string
  quantity: number
  sellingPrice: number
  costPrice: number
  supplierName: string
}

export type SaleLineInput = StockSaleLineInput | SourcedSaleLineInput

export function isSourcedInput(
  line: SaleLineInput
): line is SourcedSaleLineInput {
  return line.source === "sourced"
}

// Matches a shop across lines and settlements regardless of case/spacing.
export function supplierKey(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ")
}

// Stored sale lines: a sourced line has no product and moves no stock.
export function isSourcedLine(line: { source?: string | null }) {
  return line.source === "sourced"
}

export function stockLinesOf<T extends object>(lines: T[]) {
  return lines.filter(
    (line) => !isSourcedLine(line as { source?: string | null })
  )
}

// Product ids of the stock lines in a sale payload.
export function stockProductIds(lines: SaleLineInput[]) {
  return lines.flatMap((line) => (isSourcedInput(line) ? [] : [line.productId]))
}

export type SaleLineProduct = {
  _id: Types.ObjectId | { toString(): string }
  name: string
  sku: string
  unit?: string | null
  packUnits?: PackUnit[] | null
  price: number
  costPrice?: number | null
}

export class SaleLineError extends Error {}

// Builds the stored lines and the stock each product needs, in base units.
// Throws SaleLineError with a message safe to show the user.
//
// sellingPrice and costPrice arrive per unit sold. basePrice is stored per unit
// sold too (cost per base unit x the unit's factor) so basePrice x quantity is
// the line's cost of goods, which is what every report multiplies.
export function buildSaleItems(
  lines: SaleLineInput[],
  products: Map<string, SaleLineProduct>,
  options: { allowCostOverride: boolean }
) {
  const baseQuantities = new Map<string, number>()
  let totalAmount = 0

  const items = lines.map((line) => {
    if (isSourcedInput(line)) {
      // Bought in for this sale: its cost is the price paid to the shop, and
      // nothing is taken from stock.
      const lineTotal = roundMoney(line.sellingPrice * line.quantity)
      totalAmount += lineTotal
      return {
        source: "sourced" as const,
        name: line.name.trim(),
        sku: "",
        unit: line.unit.trim(),
        quantity: line.quantity,
        basePrice: roundCost(line.costPrice),
        sellingPrice: line.sellingPrice,
        lineTotal,
        supplierName: line.supplierName.trim(),
      }
    }

    const product = products.get(line.productId)
    if (!product) {
      throw new SaleLineError("One or more products not found")
    }

    const unit = findUnitOption(product, line.unit)
    if (!unit) {
      throw new SaleLineError(
        `${product.name} is not sold by "${line.unit}".`
      )
    }

    const baseQuantity = toBaseQuantity(line.quantity, unit.factor)
    if (baseQuantity === null) {
      const baseUnit = getBaseUnit(product)
      throw new SaleLineError(
        `${line.quantity} ${unit.name} of ${product.name} is not a whole number of ${baseUnit}.`
      )
    }

    const lineTotal = roundMoney(line.sellingPrice * line.quantity)
    totalAmount += lineTotal

    const requestedCostPrice =
      options.allowCostOverride && Number.isFinite(line.costPrice)
        ? line.costPrice
        : undefined
    const baseCost = product.costPrice ?? product.price

    baseQuantities.set(
      line.productId,
      (baseQuantities.get(line.productId) ?? 0) + baseQuantity
    )

    return {
      source: "stock" as const,
      productId: product._id,
      name: product.name,
      sku: product.sku,
      unit: unit.name,
      quantity: line.quantity,
      unitFactor: unit.factor,
      baseQuantity,
      baseUnit: getBaseUnit(product),
      basePrice: requestedCostPrice ?? roundCost(baseCost * unit.factor),
      sellingPrice: line.sellingPrice,
      lineTotal,
    }
  })

  return { items, baseQuantities, totalAmount: roundMoney(totalAmount) }
}
