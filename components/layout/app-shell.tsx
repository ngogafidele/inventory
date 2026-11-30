// Defines the authenticated header, navigation, and content shell.
import type { ReactNode } from "react"
import Image from "next/image"
import type { AuthSession } from "@/lib/auth/session"
import { Sidebar } from "@/components/layout/sidebar"
import { LoanNotifications } from "@/components/layout/loan-notifications"
import { StoreSwitcher } from "@/components/store-switcher"
import { LogoutButton } from "@/components/auth/logout-button"
import { UserRound } from "lucide-react"

export function AppShell({
  session,
  userName,
  children,
}: {
  session: AuthSession
  userName?: string
  children: ReactNode
}) {
  const currentStore = session.currentStore ?? session.stores[0]
  const displayName = userName ?? session.name ?? session.email

  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-[60] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md focus:ring-2 focus:ring-ring focus:outline-none"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-border bg-card">
        <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 lg:px-6">
          <div className="mr-auto flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-white">
              <Image
                src="/images/logo.png"
                alt="B Ikaze Inventory logo"
                width={36}
                height={36}
                priority
                className="h-full w-full object-contain p-1"
              />
            </div>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold text-foreground sm:text-base">
                B Ikaze Inventory
              </p>
              <h1 className="truncate text-xs font-normal text-muted-foreground">
                Operations Hub
              </h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <LoanNotifications isAdmin={session.isAdmin} />
            {session.isAdmin ? (
              <StoreSwitcher
                currentStore={currentStore}
                availableStores={session.stores}
                isAdmin={session.isAdmin}
              />
            ) : null}
            <div className="flex min-w-0 items-center gap-2.5 sm:border-l sm:border-border sm:pl-3">
              <div
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground"
              >
                <UserRound className="size-4" />
              </div>
              <div className="min-w-0 max-w-56 leading-tight">
                <p className="truncate text-sm font-medium text-foreground">
                  {displayName}
                </p>
                <p
                  className="truncate text-xs text-muted-foreground"
                  title={session.email}
                >
                  <span className="capitalize">{session.role}</span> · {session.email}
                </p>
              </div>
            </div>
            <LogoutButton />
          </div>
        </div>
      </header>
      <div className="flex flex-col md:flex-row">
        <Sidebar session={session} />
        <main
          id="main"
          tabIndex={-1}
          className="min-w-0 flex-1 px-4 py-5 outline-none lg:px-6 lg:py-6"
        >
          <div className="mx-auto w-full max-w-[92rem]">{children}</div>
        </main>
      </div>
    </div>
  )
}
