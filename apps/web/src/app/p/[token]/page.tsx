import { PublicPortalView } from '@/components/public-portal-view'
import { getDb } from '@/server/db'
import { PORTAL_TOKEN_REGEX } from '@hex/core/projects'
import { DrizzlePortalRepository } from '@hex/db'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'

export const dynamic = 'force-dynamic'

const getPublicPortalByToken = cache(async (token: string) => {
  if (!PORTAL_TOKEN_REGEX.test(token)) {
    return null
  }
  return new DrizzlePortalRepository(getDb()).getByToken(token)
})

interface PublicPortalPageProps {
  params: Promise<{ token: string }>
}

export async function generateMetadata({ params }: PublicPortalPageProps): Promise<Metadata> {
  const { token } = await params
  const portal = await getPublicPortalByToken(token)

  return {
    title: portal ? `${portal.project.title} — ${portal.workspace.name}` : 'Client Portal — Hex',
    robots: {
      index: false,
      follow: false,
      nocache: true,
    },
  }
}

export default async function PublicPortalPage({ params }: PublicPortalPageProps) {
  const { token } = await params
  const portal = await getPublicPortalByToken(token)
  if (!portal) {
    notFound()
  }

  return (
    <PublicPortalView
      initialWorkspace={{
        name: portal.workspace.name,
        brandColor: portal.workspace.brandColor,
      }}
      initialProject={{
        title: portal.project.title,
        description: portal.project.description,
        status: portal.project.status,
        currency: portal.project.currency,
      }}
      initialClient={{
        name: portal.client.name,
        company: portal.client.company,
      }}
      initialMilestones={portal.milestones.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
        amountMinor: row.amountMinor,
        currency: row.currency,
        sortOrder: row.sortOrder,
        status: row.status,
        signedOffAt: row.signedOffAt ? row.signedOffAt.toISOString() : null,
        signedOffBy: row.signedOffBy,
        revisionNote: row.revisionNote,
        revisionRequestedAt: row.revisionRequestedAt ? row.revisionRequestedAt.toISOString() : null,
      }))}
      initialSummary={portal.summary}
      initialChangeOrders={portal.changeOrders.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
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
      }))}
      initialChangeOrderSummary={portal.changeOrderSummary}
      initialInvoices={portal.invoices.map((row) => ({
        id: row.id,
        invoiceNumber: row.invoiceNumber,
        status: row.status,
        currency: row.currency,
        subtotalMinor: row.subtotalMinor,
        taxRateBps: row.taxRateBps,
        taxMinor: row.taxMinor,
        totalMinor: row.totalMinor,
        dueDate: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null,
        issuedAt: row.issuedAt ? row.issuedAt.toISOString() : null,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
      }))}
    />
  )
}
