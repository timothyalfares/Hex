import { InvoicesList } from '@/components/invoices-list'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { hasAdminRole } from '@hex/core/schemas'
import { type InvoiceStatus, InvoiceStatusSchema } from '@hex/core/states'
import { DrizzleInvoiceRepository } from '@hex/db'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 25

function parseStatusParam(raw: string | undefined): InvoiceStatus | undefined {
  if (!raw) return undefined
  const parsed = InvoiceStatusSchema.safeParse(raw)
  return parsed.success ? parsed.data : undefined
}

function parsePageParam(raw: string | undefined): number {
  if (!raw) return 1
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed >= 1 ? Math.min(parsed, 4000) : 1
}

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>
}) {
  const { tenant } = await requirePageTenant()
  const params = await searchParams
  const activeStatus = parseStatusParam(params.status)
  const requestedPage = parsePageParam(params.page)
  const repo = new DrizzleInvoiceRepository(getDb())

  let currentPage = requestedPage
  let { invoices, totalCount } = await repo.list(tenant.organizationId, {
    ...(activeStatus ? { status: activeStatus } : {}),
    limit: PAGE_SIZE,
    offset: (currentPage - 1) * PAGE_SIZE,
  })
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  if (totalCount > 0 && currentPage > totalPages) {
    currentPage = totalPages
    const clamped = await repo.list(tenant.organizationId, {
      ...(activeStatus ? { status: activeStatus } : {}),
      limit: PAGE_SIZE,
      offset: (currentPage - 1) * PAGE_SIZE,
    })
    invoices = clamped.invoices
    totalCount = clamped.totalCount
  }

  const todayUtcIso = new Date().toISOString().slice(0, 10)

  return (
    <InvoicesList
      initialInvoices={invoices.map((row) => {
        const dueDate = row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null
        const effectiveStatus: InvoiceStatus =
          row.status === 'sent' && dueDate && dueDate < todayUtcIso ? 'overdue' : row.status
        return {
          id: row.id,
          invoiceNumber: row.invoiceNumber,
          status: effectiveStatus,
          currency: row.currency,
          totalMinor: row.totalMinor,
          clientName: row.clientName,
          clientCompany: row.clientCompany,
          projectTitle: row.projectTitle,
          dueDate,
          issuedAt: row.issuedAt ? row.issuedAt.toISOString() : null,
          paidAt: row.paidAt ? row.paidAt.toISOString() : null,
          createdAt: row.createdAt.toISOString(),
        }
      })}
      totalCount={totalCount}
      currentPage={currentPage}
      pageSize={PAGE_SIZE}
      activeStatus={activeStatus ?? 'all'}
      canManageBilling={hasAdminRole(tenant.roles)}
    />
  )
}
