import { DashboardOverview } from '@/components/dashboard-overview'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { hasAdminRole } from '@hex/core/schemas'
import { DrizzleDashboardRepository } from '@hex/db'

export const dynamic = 'force-dynamic'

export default async function DashboardIndexPage() {
  const { tenant } = await requirePageTenant()
  const isAdmin = hasAdminRole(tenant.roles)
  const overview = await new DrizzleDashboardRepository(getDb()).getOverview(
    tenant.organizationId,
    { canRemindInvoices: isAdmin },
  )

  return (
    <DashboardOverview
      overview={overview}
      workspaceName={tenant.organization.name}
      isAdmin={isAdmin}
    />
  )
}
