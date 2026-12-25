import { InvoiceDetail } from '@/components/invoice-detail'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { buildIssuerSnapshot } from '@hex/core/business-profile'
import { UuidParamSchema, hasAdminRole } from '@hex/core/schemas'
import { DrizzleInvoiceRepository, DrizzleWorkspaceRepository } from '@hex/db'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

interface InvoiceDetailPageProps {
  params: Promise<{ id: string }>
}

export default async function InvoiceDetailPage({ params }: InvoiceDetailPageProps) {
  const { tenant } = await requirePageTenant()
  const { id } = await params

  const parsedId = UuidParamSchema.safeParse(id)
  if (!parsedId.success) {
    notFound()
  }

  const detail = await new DrizzleInvoiceRepository(getDb()).findDetailById(
    tenant.organizationId,
    parsedId.data,
  )
  if (!detail) {
    notFound()
  }

  const issuer =
    detail.invoice.issuerSnapshot ??
    buildIssuerSnapshot(
      await new DrizzleWorkspaceRepository(getDb()).getBusinessProfile(tenant.organizationId),
    )

  const dueDate = detail.invoice.dueDate ? detail.invoice.dueDate.toISOString().slice(0, 10) : null
  const todayUtcIso = new Date().toISOString().slice(0, 10)
  const effectiveStatus =
    detail.invoice.status === 'sent' && dueDate && dueDate < todayUtcIso
      ? 'overdue'
      : detail.invoice.status

  return (
    <InvoiceDetail
      workspaceName={tenant.organization.name}
      workspaceLogo={tenant.organization.logo}
      issuer={issuer}
      canManageBilling={hasAdminRole(tenant.roles)}
      initialDetail={{
        invoice: {
          id: detail.invoice.id,
          invoiceNumber: detail.invoice.invoiceNumber,
          status: effectiveStatus,
          currency: detail.invoice.currency,
          subtotalMinor: detail.invoice.subtotalMinor,
          taxRateBps: detail.invoice.taxRateBps,
          taxMinor: detail.invoice.taxMinor,
          totalMinor: detail.invoice.totalMinor,
          notes: detail.invoice.notes,
          dueDate,
          issuedAt: detail.invoice.issuedAt ? detail.invoice.issuedAt.toISOString() : null,
          paidAt: detail.invoice.paidAt ? detail.invoice.paidAt.toISOString() : null,
          voidedAt: detail.invoice.voidedAt ? detail.invoice.voidedAt.toISOString() : null,
          createdAt: detail.invoice.createdAt.toISOString(),
        },
        client: detail.client,
        project: detail.project,
        items: detail.items.map((item) => ({
          id: item.id,
          sourceType: item.sourceType,
          description: item.description,
          quantity: item.quantity,
          unitPriceMinor: item.unitPriceMinor,
          lineTotalMinor: item.lineTotalMinor,
        })),
        payments: detail.payments.map((p) => ({
          id: p.id,
          provider: p.provider,
          providerRef: p.providerRef,
          amountMinor: p.amountMinor,
          currency: p.currency,
          status: p.status,
          receivedAt: p.receivedAt ? p.receivedAt.toISOString() : null,
        })),
        ledgerEntries: detail.ledgerEntries.map((e) => ({
          id: e.id,
          journalGroupId: e.journalGroupId,
          accountCode: e.accountCode,
          entryType: e.entryType,
          amountMinor: e.amountMinor,
          currency: e.currency,
          description: e.description,
          recordedAt: e.recordedAt.toISOString(),
        })),
        lastRemindedAt: detail.lastRemindedAt ? detail.lastRemindedAt.toISOString() : null,
      }}
    />
  )
}
