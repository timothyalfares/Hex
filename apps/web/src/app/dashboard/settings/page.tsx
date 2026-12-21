import { WorkspaceSettingsForm } from '@/components/workspace-settings-form'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { WORKSPACE_SETTINGS_DEFAULTS, hasAdminRole } from '@hex/core/schemas'
import { DrizzleWorkspaceRepository } from '@hex/db'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const { tenant } = await requirePageTenant()
  const repo = new DrizzleWorkspaceRepository(getDb())
  const settingsRow = await repo.getSettings(tenant.organizationId)

  const initialSettings = settingsRow
    ? {
        defaultCurrency: settingsRow.defaultCurrency,
        brandColor: settingsRow.brandColor,
        invoicePrefix: settingsRow.invoicePrefix,
        defaultTaxRateBps: settingsRow.defaultTaxRateBps,
      }
    : WORKSPACE_SETTINGS_DEFAULTS

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Workspace settings</h1>
        <p className="text-sm text-slate-500">
          Configure defaults for {tenant.organization.name} ({tenant.organization.slug})
        </p>
      </div>

      <WorkspaceSettingsForm
        initialSettings={initialSettings}
        canEdit={hasAdminRole(tenant.roles)}
      />
    </div>
  )
}
