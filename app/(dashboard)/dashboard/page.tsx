// Renders the branch overview with role-aware metric visibility.
import { DashboardStats } from "@/components/dashboard/dashboard-stats"
import { IdleGuard } from "@/components/auth/idle-guard"
import { getCurrentStore, requireServerSession } from "@/lib/auth/server"

export default async function DashboardPage() {
  const session = await requireServerSession()
  const store = getCurrentStore(session)

  return (
    <div className="space-y-6">
      {session.isAdmin ? <IdleGuard /> : null}
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          Store Overview
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">Dashboard</h2>
      </div>
      <DashboardStats store={store} isAdmin={session.isAdmin} />
    </div>
  )
}
