// Splits one customer payment across that customer's unpaid loans, oldest due
// first. Shared by the Loans screen (to preview the split) and the API (to
// record it), so what the user sees is exactly what gets saved.

export type AllocatableLoan = {
  id: string
  // Expected payment date; loans without one are paid after dated loans.
  dueDate?: Date | string | null
  createdAt?: Date | string | null
  remainingBalance: number
}

export type LoanAllocation = {
  id: string
  amount: number
  remainingBefore: number
  remainingAfter: number
}

export function roundMoney(value: number) {
  return Math.round(value * 100) / 100
}

function toTime(value: Date | string | null | undefined) {
  if (!value) return null
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? null : time
}

// Oldest due date first; undated loans last; then oldest sale; then id, so the
// order is the same every time it is computed.
export function sortLoansOldestFirst<T extends AllocatableLoan>(loans: T[]) {
  return [...loans].sort((a, b) => {
    const dueA = toTime(a.dueDate)
    const dueB = toTime(b.dueDate)
    if (dueA !== dueB) {
      if (dueA === null) return 1
      if (dueB === null) return -1
      return dueA - dueB
    }
    const createdA = toTime(a.createdAt) ?? 0
    const createdB = toTime(b.createdAt) ?? 0
    if (createdA !== createdB) return createdA - createdB
    return a.id.localeCompare(b.id)
  })
}

export function totalOwed(loans: AllocatableLoan[]) {
  return roundMoney(
    loans.reduce((sum, loan) => sum + Math.max(0, loan.remainingBalance), 0)
  )
}

// Returns one entry per loan that receives money, in payment order. The
// amount must be positive and no more than the total owed; callers refuse
// anything else before calling.
export function allocateOldestFirst(
  loans: AllocatableLoan[],
  amount: number
): LoanAllocation[] {
  let left = roundMoney(amount)
  const allocations: LoanAllocation[] = []

  for (const loan of sortLoansOldestFirst(loans)) {
    if (left <= 0) break
    const remainingBefore = roundMoney(Math.max(0, loan.remainingBalance))
    if (remainingBefore <= 0) continue
    const share = roundMoney(Math.min(left, remainingBefore))
    left = roundMoney(left - share)
    allocations.push({
      id: loan.id,
      amount: share,
      remainingBefore,
      remainingAfter: roundMoney(remainingBefore - share),
    })
  }

  return allocations
}

// Groups loans by customer the same way the statement PDF does: the name
// (case and surrounding spaces ignored) plus the phone number as typed.
export function customerKey(name: string | undefined, phone: string | undefined) {
  return `${(name ?? "").trim().toLowerCase()}|${(phone ?? "").trim()}`
}
