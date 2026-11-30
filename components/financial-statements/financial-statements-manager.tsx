"use client"

// Hosts the income-statement and balance-sheet views behind a two-tab toggle.
import { useState } from "react"
import { FileText, Scale } from "lucide-react"
import { IncomeStatementView } from "@/components/financial-statements/income-statement-view"
import { BalanceSheetView } from "@/components/financial-statements/balance-sheet-view"
import { cn } from "@/lib/utils"

type StatementTab = "income-statement" | "balance-sheet"

const TABS: Array<{
  value: StatementTab
  label: string
  icon: typeof FileText
}> = [
  { value: "income-statement", label: "Income Statement", icon: FileText },
  { value: "balance-sheet", label: "Balance Sheet", icon: Scale },
]

export function FinancialStatementsManager() {
  const [tab, setTab] = useState<StatementTab>("income-statement")

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label="Statement"
        className="inline-flex w-full gap-1 rounded-md border border-border bg-muted p-1 sm:w-auto"
      >
        {TABS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              "flex min-h-9 flex-1 items-center justify-center gap-2 rounded-sm px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 sm:flex-none sm:px-4",
              tab === value
                ? "bg-card text-foreground shadow-xs ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === "income-statement" ? (
        <IncomeStatementView />
      ) : (
        <BalanceSheetView />
      )}
    </div>
  )
}
