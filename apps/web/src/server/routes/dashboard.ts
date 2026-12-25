import { hasAdminRole } from '@hex/core/schemas'
import type { DashboardRepository } from '@hex/db'
import type { ApiHono } from './helpers'

export function registerDashboardRoutes(app: ApiHono, dashboardRepo: () => DashboardRepository) {
  app.get('/v1/dashboard/overview', async (c) => {
    const tenant = c.get('tenant')
    const overview = await dashboardRepo().getOverview(tenant.organizationId, {
      canRemindInvoices: hasAdminRole(tenant.roles),
    })
    return c.json(overview)
  })
}
