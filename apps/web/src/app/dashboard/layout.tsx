import { DashboardNav } from '@/components/dashboard-nav'
import { WorkspaceBanners } from '@/components/workspace-banners'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { canWriteWorkspace, getTrialDaysRemaining, isStudioActive } from '@hex/core/billing'
import { DrizzleBillingRepository } from '@hex/db'

export const dynamic = 'force-dynamic'

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const { tenant, organizations } = await requirePageTenant()
  const billingState = await new DrizzleBillingRepository(getDb()).getBillingState(
    tenant.organizationId,
  )
  const now = new Date()

  return (
    <div className="min-h-screen bg-surface-low md:flex print:bg-white">
      <DashboardNav
        activeOrg={{
          id: tenant.organization.id,
          name: tenant.organization.name,
          slug: tenant.organization.slug,
          logo: tenant.organization.logo,
        }}
        organizations={organizations.map((item) => ({
          id: item.organization.id,
          name: item.organization.name,
          slug: item.organization.slug,
          logo: item.organization.logo,
        }))}
        userName={tenant.userName}
        userEmail={tenant.userEmail}
      />
      <main className="min-w-0 flex-1 px-5 py-6 sm:px-8 sm:py-7 print:p-0">
        <div className="mx-auto max-w-6xl">
          <WorkspaceBanners
            userEmail={tenant.userEmail}
            userEmailVerified={tenant.userEmailVerified}
            subscriptionStatus={billingState.subscriptionStatus}
            trialDaysRemaining={getTrialDaysRemaining(billingState, now)}
            isStudioActive={isStudioActive(billingState)}
            canWrite={canWriteWorkspace(billingState, now)}
          />
          {children}
        </div>
      </main>
    </div>
  )
}
