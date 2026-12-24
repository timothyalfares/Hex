import { BillingManager } from '@/components/billing-manager'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { getPlanLimits, getTrialDaysRemaining } from '@hex/core/billing'
import { hasAdminRole } from '@hex/core/schemas'
import { DrizzleBillingRepository } from '@hex/db'
import Link from 'next/link'

export const dynamic = 'force-dynamic'

function isBillingConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY?.trim() &&
      process.env.STRIPE_STUDIO_PRICE_ID?.trim() &&
      process.env.STRIPE_BILLING_WEBHOOK_SECRET?.trim(),
  )
}

export default async function BillingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ upgraded?: string }>
}) {
  const { tenant } = await requirePageTenant()
  const params = await searchParams
  const repo = new DrizzleBillingRepository(getDb())
  const [state, usage] = await Promise.all([
    repo.getBillingState(tenant.organizationId),
    repo.getUsageCounts(tenant.organizationId),
  ])
  const now = new Date()

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link
          href="/dashboard/settings"
          className="inline-block text-sm font-semibold text-on-surface-variant hover:text-on-surface"
        >
          ← Workspace settings
        </Link>
        <div className="space-y-1">
          <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
            Billing
          </h1>
          <p className="text-[15px] text-on-surface-variant">
            Manage the subscription and trial limits for {tenant.organization.name}.
          </p>
        </div>
      </header>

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
        upgradedNotice={params.upgraded === '1'}
      />
    </div>
  )
}
