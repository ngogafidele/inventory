"use client"

// Renders role-aware navigation for authenticated operations.
import Link from "next/link"
import { usePathname } from "next/navigation"
import type { AuthSession } from "@/lib/auth/session"
import {
  Bell,
  ChartColumn,
  ClipboardList,
  Clock,
  HandCoins,
  RotateCcw,
  Wallet,
  LayoutDashboard,
  PackageSearch,
  ReceiptText,
  Scale,
  Users,
  Wrench,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { requiresReauth } from "@/lib/auth/reauth"

const dashboardNavItem = {
  href: "/dashboard",
  label: "Dashboard",
  icon: LayoutDashboard,
}

const adminOnlyNavItems = [
  { href: "/users", label: "Users", icon: Users },
]

const commonNavItems = [
  { href: "/products", label: "Products", icon: PackageSearch },
  { href: "/sales", label: "Sales", icon: ReceiptText },
  { href: "/customers-suppliers", label: "Customers/Suppliers", icon: Users },
  { href: "/returns", label: "Returns", icon: RotateCcw },
  { href: "/invoices", label: "Invoices/DN", icon: ClipboardList },
  { href: "/expenses", label: "Expenses", icon: Wallet },
  { href: "/outstanding", label: "Loans", icon: Clock },
  { href: "/payables", label: "Payables", icon: HandCoins },
  { href: "/alerts", label: "Low Stock Alerts", icon: Bell },
]

const stockAdjustmentsNavItem = {
  href: "/stock-adjustments",
  label: "Stock Adjustments",
  icon: Wrench,
}

const bottomNavItems = [
  { href: "/reports", label: "Visual Reports", icon: ChartColumn },
  { href: "/financial-statements", label: "Financial Reports", icon: Scale },
]

export function Sidebar({ session }: { session: AuthSession }) {
  const pathname = usePathname()
  // Everyone gets the main menu; admins also get an "Admin" section with the
  // pages only they can open.
  const sections = [
    { title: "Menu", items: [dashboardNavItem, ...commonNavItems] },
    ...(session.isAdmin
      ? [
          {
            title: "Admin",
            items: [
              ...adminOnlyNavItems,
              stockAdjustmentsNavItem,
              ...bottomNavItems,
            ],
          },
        ]
      : []),
  ]

  return (
    // Desktop: full-height column under the header. Mobile: a horizontally
    // scrolling strip, so the page content starts right below it.
    // Sticky only from lg: between md and lg the header can wrap to two rows.
    <aside className="w-full shrink-0 border-b border-sidebar-border bg-sidebar text-sidebar-foreground scheme-dark md:w-60 md:border-r md:border-b-0 lg:sticky lg:top-14 lg:h-[calc(100dvh-3.5rem)] lg:overflow-y-auto">
      <nav
        aria-label="Main"
        className="flex gap-1 overflow-x-auto px-3 py-2 md:flex-col md:overflow-visible md:py-4"
      >
        {sections.map((section, sectionIndex) => (
          <div
            key={section.title}
            role="group"
            aria-labelledby={`nav-section-${section.title.toLowerCase()}`}
            className={cn(
              "flex shrink-0 gap-1 md:flex-col",
              sectionIndex > 0 &&
                "ml-1 border-l border-sidebar-border pl-2 md:mt-4 md:ml-0 md:border-t md:border-l-0 md:pt-4 md:pl-0"
            )}
          >
            <p
              id={`nav-section-${section.title.toLowerCase()}`}
              className="sr-only px-3 pb-2 text-xs font-medium text-sidebar-muted-foreground md:not-sr-only"
            >
              {section.title}
            </p>
            {section.items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                // Gated routes answer a prefetch with a redirect to /verify, which
                // the router would then cache and replay after the password had
                // already been accepted. Not prefetching avoids the whole race.
                prefetch={requiresReauth(item.href) ? false : undefined}
                aria-current={pathname === item.href ? "page" : undefined}
                className={cn(
                  "relative flex h-9 shrink-0 items-center gap-2.5 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring pointer-coarse:h-11",
                  "before:absolute before:rounded-full before:bg-sidebar-ring before:opacity-0 before:transition-opacity",
                  "before:inset-x-3 before:bottom-0 before:h-0.5 md:before:inset-x-auto md:before:top-2 md:before:bottom-2 md:before:-left-3 md:before:h-auto md:before:w-[3px]",
                  pathname === item.href
                    ? "bg-sidebar-accent text-sidebar-accent-foreground before:opacity-100"
                    : "text-sidebar-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
                )}
              >
                <item.icon aria-hidden="true" className="size-4 shrink-0" />
                {item.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  )
}
