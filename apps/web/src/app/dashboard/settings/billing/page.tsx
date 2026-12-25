import { BillingManager } from '@/components/billing-manager'
import { SettingsTabs } from '@/components/settings-tabs'
import { getDb } from '@/server/db'
import { isBillingConfigured, isPaymentsConfigured } from '@/server/services'
import { requirePageTenant } from '@/server/session'
import { getPlanLimits, getTrialDaysRemaining } from '@hex/core/billing'
import { hasAdminRole } from '@hex/core/schemas'
import { DrizzleBillingRepository } from '@hex/db'

export const dynamic = 'force-dynamic'

export default async function BillingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ upgraded?: string; connect?: string }>
}) {
  const { tenant } = await requirePageTenant()
  const params = await searchParams
  const repo = new DrizzleBillingRepository(getDb())
  const [state, usage, connectState] = await Promise.all([
    repo.getBillingState(tenant.organizationId),
    repo.getUsageCounts(tenant.organizationId),
    repo.getConnectState(tenant.organizationId),
  ])
  const now = new Date()

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
          Billing
        </h1>
        <p className="text-[15px] text-on-surface-variant">
          Manage the subscription and trial limits for {tenant.organization.name}.
        </p>
      </header>

      <SettingsTabs />

      <BillingManager
        plan={state.plan}
        subscriptionStatus={state.subscriptionStatus}
        trialEndsAt={state.trialEndsAt ? state.trialEndsAt.toISOString() : null}
        currentPeriodEnd={state.currentPeriodEnd ? state.currentPeriodEnd.toISOString() : null}
        trialDaysRemaining={getTrialDaysRemaining(state, now)}
        activeProjectCount={usage.activeProjectCount}
        pendingInviteCount={usage.pendingInviteCount}
        limits={getPlanLimits(state)}
        billingEnabled={isBillingConfigured()}
        hasCustomer={Boolean(state.stripeCustomerId)}
        canManage={hasAdminRole(tenant.roles)}
        isOwner={tenant.roles.includes('owner')}
        upgradedNotice={params.upgraded === '1'}
        connect={{
          configured: isPaymentsConfigured(),
          accountId: connectState.accountId,
          status: connectState.status,
          chargesEnabled: connectState.chargesEnabled,
          payoutsEnabled: connectState.payoutsEnabled,
        }}
        connectNotice={
          params.connect === 'return' || params.connect === 'refresh' ? params.connect : null
        }
      />
    </div>
  )
}
