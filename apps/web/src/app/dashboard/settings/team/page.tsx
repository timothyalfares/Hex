import { SettingsTabs } from '@/components/settings-tabs'
import { TeamManager } from '@/components/team-manager'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { canManageTeam } from '@hex/core/roles'
import { DrizzleTeamRepository } from '@hex/db'

export const dynamic = 'force-dynamic'

export default async function TeamSettingsPage() {
  const { tenant } = await requirePageTenant()
  const { members, invitations } = await new DrizzleTeamRepository(getDb()).list(
    tenant.organizationId,
  )

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
          Team
        </h1>
        <p className="text-[15px] text-on-surface-variant">
          Invite teammates and manage roles for {tenant.organization.name}.
        </p>
      </header>

      <SettingsTabs />

      <TeamManager
        currentUserId={tenant.userId}
        canManage={canManageTeam(tenant.roles)}
        initialMembers={members.map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.name,
          email: m.email,
          role: m.role,
        }))}
        initialInvitations={invitations.map((i) => ({
          id: i.id,
          email: i.email,
          role: i.role,
          expiresAt: i.expiresAt.toISOString(),
        }))}
      />
    </div>
  )
}
