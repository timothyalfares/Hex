import { ProjectsManager } from '@/components/projects-manager'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { WORKSPACE_SETTINGS_DEFAULTS } from '@hex/core/schemas'
import {
  DrizzleClientRepository,
  DrizzleProjectRepository,
  DrizzleWorkspaceRepository,
} from '@hex/db'

export const dynamic = 'force-dynamic'

export default async function ProjectsPage() {
  const { tenant } = await requirePageTenant()
  const db = getDb()
  const projectRepo = new DrizzleProjectRepository(db)
  const clientRepo = new DrizzleClientRepository(db)
  const workspaceRepo = new DrizzleWorkspaceRepository(db)

  const [{ projects, total }, activeResult, completedResult, { clients }, settingsRow] =
    await Promise.all([
      projectRepo.list(tenant.organizationId, { limit: 50, offset: 0 }),
      projectRepo.list(tenant.organizationId, { status: 'active', limit: 1, offset: 0 }),
      projectRepo.list(tenant.organizationId, { status: 'completed', limit: 1, offset: 0 }),
      clientRepo.list(tenant.organizationId, { q: undefined, limit: 100, offset: 0 }),
      workspaceRepo.getSettings(tenant.organizationId),
    ])

  const defaultCurrency =
    settingsRow?.defaultCurrency ?? WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency

  return (
    <ProjectsManager
      initialProjects={projects.map((row) => ({
        id: row.id,
        clientId: row.clientId,
        clientName: row.clientName,
        clientCompany: row.clientCompany,
        title: row.title,
        description: row.description,
        status: row.status,
        currency: row.currency,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }))}
      initialTotal={total}
      initialSummary={{
        active: activeResult.total,
        completed: completedResult.total,
        total,
      }}
      clients={clients.map((row) => ({
        id: row.id,
        name: row.name,
        company: row.company,
      }))}
      defaultCurrency={defaultCurrency}
    />
  )
}
