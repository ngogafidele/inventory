// Describes a due-date reminder: money a customer owes the branch (a loan) or
// money the branch owes an outside shop for sourced items (a payable). For a
// payable, customerName/customerPhone hold the shop's name and phone.
export type LoanNotification = {
  id: string
  kind?: "loan" | "payable"
  customerName: string
  customerPhone?: string
  amount: number
  paymentDateLabel: string
  status: "due" | "overdue"
}
