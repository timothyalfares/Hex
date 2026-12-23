import { InvoicesList } from '@/components/invoices-list'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { hasAdminRole } from '@hex/core/schemas'
import { DrizzleInvoiceRepository } from '@hex/db'

export const dynamic = 'force-dynamic'

export default async function InvoicesPage() {
  const { tenant } = await requirePageTenant()
  const { invoices } = await new DrizzleInvoiceRepository(getDb()).list(tenant.organizationId, {
    limit: 100,
    offset: 0,
  })

  return (
    <InvoicesList
      initialInvoices={invoices.map((row) => ({
        id: row.id,
        invoiceNumber: row.invoiceNumber,
        status: row.status,
        currency: row.currency,
        totalMinor: row.totalMinor,
        clientName: row.clientName,
        clientCompany: row.clientCompany,
        projectTitle: row.projectTitle,
        dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
        issuedAt: row.issuedAt ? row.issuedAt.toISOString() : null,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      }))}
      canManageBilling={hasAdminRole(tenant.roles)}
    />
  )
}
