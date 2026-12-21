import { ClientsManager } from '@/components/clients-manager'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { hasAdminRole } from '@hex/core/schemas'
import { DrizzleClientRepository } from '@hex/db'

export const dynamic = 'force-dynamic'

export default async function ClientsPage() {
  const { tenant } = await requirePageTenant()
  const repo = new DrizzleClientRepository(getDb())
  const { clients, total } = await repo.list(tenant.organizationId, {
    q: undefined,
    limit: 50,
    offset: 0,
  })

  return (
    <ClientsManager
      initialClients={clients.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        company: row.company,
        phone: row.phone,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }))}
      initialTotal={total}
      canDelete={hasAdminRole(tenant.roles)}
    />
  )
}
