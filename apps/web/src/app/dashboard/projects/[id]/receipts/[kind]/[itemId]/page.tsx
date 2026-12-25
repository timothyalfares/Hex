import { ApprovalReceiptView } from '@/components/approval-receipt-view'
import {
  canIssueChangeOrderReceipt,
  canIssueMilestoneReceipt,
  formatApprovalReceiptRef,
  parseApprovalReceiptKind,
} from '@/lib/approval-receipt'
import { getDb } from '@/server/db'
import { requirePageTenant } from '@/server/session'
import { UuidParamSchema } from '@hex/core/schemas'
import { DrizzleProjectRepository, DrizzleWorkspaceRepository } from '@hex/db'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Approval Receipt — Hex',
}

interface PageProps {
  params: Promise<{ id: string; kind: string; itemId: string }>
}

export default async function DashboardApprovalReceiptPage({ params }: PageProps) {
  const { tenant } = await requirePageTenant()
  const { id, kind: rawKind, itemId } = await params

  const kind = parseApprovalReceiptKind(rawKind)
  if (
    !kind ||
    !UuidParamSchema.safeParse(id).success ||
    !UuidParamSchema.safeParse(itemId).success
  ) {
    notFound()
  }

  const db = getDb()
  const [detail, settings] = await Promise.all([
    new DrizzleProjectRepository(db).findDetailById(tenant.organizationId, id),
    new DrizzleWorkspaceRepository(db).getSettings(tenant.organizationId),
  ])
  if (!detail) notFound()

  const workspace = {
    name: tenant.organization.name,
    brandColor: settings?.brandColor ?? '#003441',
    logo: tenant.organization.logo ?? null,
  }
  const client = {
    name: detail.client.name,
    company: detail.client.company,
  }
  const backHref = `/dashboard/projects/${detail.project.id}`

  if (kind === 'milestone') {
    const milestone = detail.milestones.find((m) => m.id === itemId)
    if (
      !milestone ||
      !milestone.signedOffAt ||
      !milestone.signedOffBy ||
      !canIssueMilestoneReceipt(milestone.status, milestone.signedOffAt, milestone.signedOffBy)
    ) {
      notFound()
    }

    return (
      <ApprovalReceiptView
        backHref={backHref}
        receipt={{
          reference: formatApprovalReceiptRef('milestone', milestone.id),
          kind: 'milestone',
          decision: 'signed_off',
          workspace,
          projectTitle: detail.project.title,
          client,
          itemTitle: milestone.title,
          description: milestone.description,
          currency: milestone.currency,
          amountMinor: milestone.amountMinor,
          dueDate: milestone.dueDate ? milestone.dueDate.toISOString() : null,
          deliverableUrl: milestone.deliverableUrl ?? null,
          deliverableLabel: milestone.deliverableLabel ?? null,
          signerName: milestone.signedOffBy,
          signedAtIso: milestone.signedOffAt.toISOString(),
        }}
      />
    )
  }

  const co = detail.changeOrders.find((row) => row.id === itemId)
  if (!co) notFound()

  const isApproved = co.status === 'approved'
  const actedAt = isApproved ? co.approvedAt : co.declinedAt
  const actedBy = isApproved ? co.approvedBy : co.declinedBy
  if (!actedAt || !actedBy || !canIssueChangeOrderReceipt(co.status, actedAt, actedBy)) {
    notFound()
  }

  return (
    <ApprovalReceiptView
      backHref={backHref}
      receipt={{
        reference: formatApprovalReceiptRef('change-order', co.id),
        kind: 'change-order',
        decision: isApproved ? 'approved' : 'declined',
        workspace,
        projectTitle: detail.project.title,
        client,
        itemTitle: co.title,
        description: co.description,
        currency: co.currency,
        amountMinor: co.amountDeltaMinor,
        daysDelta: co.daysDelta,
        deliverableUrl: co.deliverableUrl ?? null,
        deliverableLabel: co.deliverableLabel ?? null,
        signerName: actedBy,
        signedAtIso: actedAt.toISOString(),
        declineNote: isApproved ? null : co.declineNote,
      }}
    />
  )
}
