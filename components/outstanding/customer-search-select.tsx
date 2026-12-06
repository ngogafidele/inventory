"use client"

// Searchable picker for a customer with unpaid loans: type part of a name or
// a phone number, then pick from the matches.
import { useId, useMemo, useState } from "react"
import { Input } from "@/components/ui/input"
import { formatCurrency } from "@/lib/utils/format"

export type CustomerSearchOption = {
  key: string
  name: string
  phone: string
  owed: number
  loanCount: number
}

// Same matching as the Loans page search: "0788 123 456", "0788-123-456" and
// "0788123456" all find the same number, and case is ignored for names.
function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

function formatCustomerLabel(customer: CustomerSearchOption) {
  return customer.phone ? `${customer.name} · ${customer.phone}` : customer.name
}

export function CustomerSearchSelect({
  id,
  customers,
  value,
  onValueChange,
  invalid,
  describedBy,
}: {
  id?: string
  customers: CustomerSearchOption[]
  value: string
  onValueChange: (value: string) => void
  invalid?: boolean
  describedBy?: string
}) {
  const listId = useId()
  const [search, setSearch] = useState("")
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const selectedCustomer = useMemo(
    () => customers.find((customer) => customer.key === value) ?? null,
    [customers, value]
  )

  const matches = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return customers
    const normalizedQuery = normalizeSearchText(query)
    return customers.filter((customer) => {
      const name = customer.name.toLowerCase()
      const phone = customer.phone.toLowerCase()
      return (
        name.includes(query) ||
        phone.includes(query) ||
        (normalizedQuery !== "" &&
          (normalizeSearchText(name).includes(normalizedQuery) ||
            normalizeSearchText(phone).includes(normalizedQuery)))
      )
    })
  }, [customers, search])

  // While closed, the input shows the chosen customer.
  const selectedLabel = selectedCustomer ? formatCustomerLabel(selectedCustomer) : ""
  const inputValue = open ? search : selectedLabel
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, matches.length - 1))

  const choose = (customer: CustomerSearchOption) => {
    onValueChange(customer.key)
    setSearch(formatCustomerLabel(customer))
    setOpen(false)
  }

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && matches.length > 0
            ? `${listId}-${safeActiveIndex}`
            : undefined
        }
        aria-required="true"
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        placeholder="Type a customer name or phone number"
        value={inputValue}
        onFocus={(event) => {
          setSearch(selectedLabel)
          setActiveIndex(0)
          setOpen(true)
          event.currentTarget.select()
        }}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 120)
        }}
        onChange={(event) => {
          setSearch(event.target.value)
          setActiveIndex(0)
          setOpen(true)
          if (selectedCustomer) onValueChange("")
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            setOpen(true)
            setActiveIndex((index) =>
              Math.min(index + 1, Math.max(0, matches.length - 1))
            )
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            setActiveIndex((index) => Math.max(0, index - 1))
          } else if (event.key === "Enter") {
            if (open && matches[safeActiveIndex]) {
              event.preventDefault()
              choose(matches[safeActiveIndex])
            }
          } else if (event.key === "Escape" && open) {
            // Close the list without closing the dialog around it.
            event.preventDefault()
            event.stopPropagation()
            setOpen(false)
          }
        }}
      />
      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Matching customers"
          className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {matches.length === 0 ? (
            <div className="px-2 py-2 text-sm text-muted-foreground">
              No customer with unpaid loans matches.
            </div>
          ) : (
            matches.map((customer, index) => (
              <div
                key={customer.key}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === safeActiveIndex}
                className={`flex w-full cursor-pointer items-start justify-between gap-3 rounded-md px-2 py-2 text-left text-sm ${
                  index === safeActiveIndex
                    ? "bg-accent text-accent-foreground"
                    : "hover:bg-accent hover:text-accent-foreground"
                }`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(customer)}
              >
                <span className="grid">
                  <span className="font-medium">{customer.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {customer.phone || "No phone number"}
                  </span>
                </span>
                <span className="grid shrink-0 text-right">
                  <span className="font-medium tabular-nums">
                    {formatCurrency(customer.owed)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {customer.loanCount}{" "}
                    {customer.loanCount === 1 ? "loan" : "loans"}
                  </span>
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
