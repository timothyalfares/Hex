import { PublicPortalView } from '@/components/public-portal-view'
import { getDb } from '@/server/db'
import {
  PORTAL_GET_RATE_LIMIT,
  checkRateLimitSafe,
  extractClientIp,
  getRateLimitPort,
  isPaymentsConfigured,
} from '@/server/services'
import { PORTAL_TOKEN_REGEX } from '@hex/core/projects'
import { DrizzlePortalRepository } from '@hex/db'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { cache } from 'react'

export const dynamic = 'force-dynamic'

const getPublicPortalByToken = cache(async (token: string) => {
  if (!PORTAL_TOKEN_REGEX.test(token)) {
    return { status: 'not_found' as const }
  }
  const reqHeaders = await headers()
  const ip = extractClientIp(reqHeaders)
  const limitResult = await checkRateLimitSafe(
    getRateLimitPort(),
    `portal:ssr:${ip}`,
    PORTAL_GET_RATE_LIMIT.limit,
    PORTAL_GET_RATE_LIMIT.windowSeconds,
  )
  if (!limitResult.allowed) {
    return { status: 'rate_limited' as const }
  }
  const portal = await new DrizzlePortalRepository(getDb()).getByToken(token)
  if (!portal) {
    return { status: 'not_found' as const }
  }
  return { status: 'ok' as const, portal }
})

interface PublicPortalPageProps {
  params: Promise<{ token: string }>
}

export async function generateMetadata({ params }: PublicPortalPageProps): Promise<Metadata> {
  const { token } = await params
  const result = await getPublicPortalByToken(token)
  const portal = result.status === 'ok' ? result.portal : null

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
  const result = await getPublicPortalByToken(token)
  if (result.status === 'rate_limited') {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 py-16 text-center">
        <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-8">
          <h1 className="font-headline text-xl font-bold text-on-surface">Too many requests</h1>
          <p className="mt-2 text-sm text-on-surface-variant">
            Please wait a moment and refresh this page.
          </p>
        </div>
      </main>
    )
  }
  if (result.status !== 'ok') {
    notFound()
  }
  const portal = result.portal

  return (
    <PublicPortalView
      initialWorkspace={{
        name: portal.workspace.name,
        brandColor: portal.workspace.brandColor,
        logo: portal.workspace.logo,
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
      onlinePaymentsEnabled={isPaymentsConfigured() && Boolean(portal.onlinePaymentsReady)}
      initialMilestones={portal.milestones.map((row) => ({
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
      }))}
      initialSummary={portal.summary}
      initialChangeOrders={portal.changeOrders.map((row) => ({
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
      }))}
      initialChangeOrderSummary={portal.changeOrderSummary}
      initialInvoices={portal.invoices.map((row) => {
        const dueDate = row.dueDate ? row.dueDate.toISOString().slice(0, 10) : null
        const todayUtcIso = new Date().toISOString().slice(0, 10)
        const effectiveStatus =
          row.status === 'sent' && dueDate && dueDate < todayUtcIso ? 'overdue' : row.status
        return {
          id: row.id,
          invoiceNumber: row.invoiceNumber,
          status: effectiveStatus,
          currency: row.currency,
          subtotalMinor: row.subtotalMinor,
          taxRateBps: row.taxRateBps,
          taxMinor: row.taxMinor,
          totalMinor: row.totalMinor,
          dueDate,
          issuedAt: row.issuedAt ? row.issuedAt.toISOString() : null,
          paidAt: row.paidAt ? row.paidAt.toISOString() : null,
          voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
        }
      })}
    />
  )
}
