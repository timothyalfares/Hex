import { ProjectDetail } from '@/components/project-detail'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { UuidParamSchema, hasAdminRole } from '@hex/core/schemas'
import {
  DrizzleInvoiceRepository,
  DrizzleProjectRepository,
  DrizzleWorkspaceRepository,
} from '@hex/db'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

interface ProjectDetailPageProps {
  params: Promise<{ id: string }>
}

export default async function ProjectDetailPage({ params }: ProjectDetailPageProps) {
  const { tenant } = await requirePageTenant()
  const { id } = await params

  const parsedId = UuidParamSchema.safeParse(id)
  if (!parsedId.success) {
    notFound()
  }

  const db = getDb()
  const [detail, settings, invoiceResult] = await Promise.all([
    new DrizzleProjectRepository(db).findDetailById(tenant.organizationId, parsedId.data),
    new DrizzleWorkspaceRepository(db).getSettings(tenant.organizationId),
    new DrizzleInvoiceRepository(db).list(tenant.organizationId, {
      projectId: parsedId.data,
      limit: 50,
      offset: 0,
    }),
  ])
  if (!detail) {
    notFound()
  }
  const todayUtcIso = new Date().toISOString().slice(0, 10)

  return (
    <ProjectDetail
      initialProject={{
        id: detail.project.id,
        clientId: detail.project.clientId,
        title: detail.project.title,
        description: detail.project.description,
        status: detail.project.status,
        currency: detail.project.currency,
        portalToken: detail.project.portalToken,
        createdAt: detail.project.createdAt.toISOString(),
        updatedAt: detail.project.updatedAt.toISOString(),
      }}
      initialClient={detail.client}
      initialMilestones={detail.milestones.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        deliverableUrl: row.deliverableUrl ?? null,
        deliverableLabel: row.deliverableLabel ?? null,
        dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
        amountMinor: row.amountMinor,
        currency: row.currency,
        sortOrder: row.sortOrder,
        status: row.status,
        signedOffAt: row.signedOffAt ? row.signedOffAt.toISOString() : null,
        signedOffBy: row.signedOffBy,
        revisionNote: row.revisionNote,
        revisionRequestedAt: row.revisionRequestedAt ? row.revisionRequestedAt.toISOString() : null,
        billedInvoiceId: row.billedInvoiceId ?? null,
        lastRemindedAt: row.lastRemindedAt ? row.lastRemindedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }))}
      initialSummary={detail.summary}
      initialChangeOrders={detail.changeOrders.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        deliverableUrl: row.deliverableUrl ?? null,
        deliverableLabel: row.deliverableLabel ?? null,
        amountDeltaMinor: row.amountDeltaMinor,
        currency: row.currency,
        daysDelta: row.daysDelta,
        status: row.status,
        sentAt: row.sentAt ? row.sentAt.toISOString() : null,
        approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
        approvedBy: row.approvedBy,
        declinedAt: row.declinedAt ? row.declinedAt.toISOString() : null,
        declinedBy: row.declinedBy,
        declineNote: row.declineNote,
        billedInvoiceId: row.billedInvoiceId ?? null,
        lastRemindedAt: row.lastRemindedAt ? row.lastRemindedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }))}
      initialChangeOrderSummary={detail.changeOrderSummary}
      initialInvoices={invoiceResult.invoices.map((row) => {
        const dueDate = row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null
        const effectiveStatus =
          row.status === 'sent' && dueDate && dueDate < todayUtcIso ? 'overdue' : row.status
        return {
          id: row.id,
          invoiceNumber: row.invoiceNumber,
          status: effectiveStatus,
          currency: row.currency,
          totalMinor: row.totalMinor,
          dueDate,
          paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        }
      })}
      defaultTaxRateBps={settings?.defaultTaxRateBps ?? 0}
      canManageLifecycle={hasAdminRole(tenant.roles)}
    />
  )
}
