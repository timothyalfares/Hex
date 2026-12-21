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
    <div className="min-h-screen bg-slate-50">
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
        userEmail={tenant.userEmail}
      />
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  )
}
