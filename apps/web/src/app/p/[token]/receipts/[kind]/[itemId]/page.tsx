import { ApprovalReceiptView } from '@/components/approval-receipt-view'
import {
  canIssueChangeOrderReceipt,
  canIssueMilestoneReceipt,
  formatApprovalReceiptRef,
  parseApprovalReceiptKind,
} from '@/lib/approval-receipt'
import { getDb } from '@/server/db'
import {
  PORTAL_GET_RATE_LIMIT,
  checkRateLimitSafe,
  extractClientIp,
  getRateLimitPort,
} from '@/server/services'
import { PORTAL_TOKEN_REGEX } from '@hex/core/projects'
import { UuidParamSchema } from '@hex/core/schemas'
import { DrizzlePortalRepository } from '@hex/db'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Approval Receipt — Hex',
  robots: { index: false, follow: false, nocache: true },
}

interface PageProps {
  params: Promise<{ token: string; kind: string; itemId: string }>
}

export default async function PortalApprovalReceiptPage({ params }: PageProps) {
  const { token, kind: rawKind, itemId } = await params
  const kind = parseApprovalReceiptKind(rawKind)
  if (!kind || !PORTAL_TOKEN_REGEX.test(token) || !UuidParamSchema.safeParse(itemId).success) {
    notFound()
  }

  const ip = extractClientIp(await headers())
  const limit = await checkRateLimitSafe(
    getRateLimitPort(),
    `portal:ssr:${ip}`,
    PORTAL_GET_RATE_LIMIT.limit,
    PORTAL_GET_RATE_LIMIT.windowSeconds,
  )
  if (!limit.allowed) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 py-16 text-center">
        <h1 className="font-headline text-xl font-bold">Too many requests</h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          Please wait a moment and refresh this page.
        </p>
      </main>
    )
  }

  const portal = await new DrizzlePortalRepository(getDb()).getByToken(token)
  if (!portal) notFound()

  const workspace = {
    name: portal.workspace.name,
    brandColor: portal.workspace.brandColor,
    logo: portal.workspace.logo ?? null,
  }
  const client = {
    name: portal.client.name,
    company: portal.client.company,
  }
  const backHref = `/p/${encodeURIComponent(token)}`

  if (kind === 'milestone') {
    const milestone = portal.milestones.find((m) => m.id === itemId)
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
          projectTitle: portal.project.title,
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

  const co = portal.changeOrders.find((row) => row.id === itemId)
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
        projectTitle: portal.project.title,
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
