import { DashboardNav } from '@/components/dashboard-nav'
import { requirePageTenant } from '@/server/session'

export const dynamic = 'force-dynamic'

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const { tenant, organizations } = await requirePageTenant()

  return (
    <div className="min-h-screen bg-surface-low md:flex">
      <DashboardNav
        activeOrg={{
          id: tenant.organization.id,
          name: tenant.organization.name,
          slug: tenant.organization.slug,
        }}
        organizations={organizations.map((item) => ({
          id: item.organization.id,
          name: item.organization.name,
          slug: item.organization.slug,
        }))}
        userName={tenant.userName}
        userEmail={tenant.userEmail}
      />
      <main className="min-w-0 flex-1 px-5 py-6 sm:px-8 sm:py-7">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  )
}
