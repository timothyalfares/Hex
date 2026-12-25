import { BusinessProfileForm } from '@/components/business-profile-form'
import { SettingsTabs } from '@/components/settings-tabs'
import { StudioLogoUploader } from '@/components/studio-logo-uploader'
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

  const businessProfile = await repo.getBusinessProfile(tenant.organizationId)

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
      <header className="space-y-1">
        <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
          Workspace settings
        </h1>
        <p className="text-[15px] text-on-surface-variant">
          Configure defaults for {tenant.organization.name}{' '}
          <span className="font-mono text-xs text-on-surface">({tenant.organization.slug})</span>
        </p>
      </header>

      <SettingsTabs />

      <StudioLogoUploader
        initialLogo={tenant.organization.logo}
        workspaceName={tenant.organization.name}
        canEdit={hasAdminRole(tenant.roles)}
      />

      <WorkspaceSettingsForm
        initialSettings={initialSettings}
        canEdit={hasAdminRole(tenant.roles)}
      />

      <BusinessProfileForm initialProfile={businessProfile} canEdit={hasAdminRole(tenant.roles)} />
    </div>
  )
}
