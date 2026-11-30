// Mirrors the Payables page: header, three stat cards, filters, ledger.
import {
  FilterBarSkeleton,
  PageHeaderSkeleton,
  PageSkeleton,
  StatsGridSkeleton,
  TableSkeleton,
} from "@/components/skeletons/page-skeletons"

export default function Loading() {
  return (
    <PageSkeleton label="Loading payables">
      <PageHeaderSkeleton withDescription action="button" />
      <StatsGridSkeleton count={3} className="md:grid-cols-3" />
      <FilterBarSkeleton fields={2} />
      {/* Bought On, Shop, Items, For Customer, Due, Cost, Paid, Owed, Actions */}
      <TableSkeleton columns={9} rows={6} />
    </PageSkeleton>
  )
}
