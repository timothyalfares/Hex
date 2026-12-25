import { PortalInvoiceView } from '@/components/portal-invoice-view'
import { getDb } from '@/server/db'
import {
  PORTAL_GET_RATE_LIMIT,
  checkRateLimitSafe,
  extractClientIp,
  getRateLimitPort,
} from '@/server/services'
import { PORTAL_TOKEN_REGEX } from '@hex/core/projects'
import { DrizzlePortalRepository, RepoError } from '@hex/db'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Invoice — Hex',
  robots: { index: false, follow: false, nocache: true },
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PageProps {
  params: Promise<{ token: string; invoiceId: string }>
}

export default async function PortalInvoicePage({ params }: PageProps) {
  const { token, invoiceId } = await params
  if (!PORTAL_TOKEN_REGEX.test(token) || !UUID_RE.test(invoiceId)) {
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

  let detail: Awaited<ReturnType<DrizzlePortalRepository['getInvoiceDetail']>>
  try {
    detail = await new DrizzlePortalRepository(getDb()).getInvoiceDetail(token, invoiceId)
  } catch (err) {
    if (err instanceof RepoError && err.status === 404) notFound()
    throw err
  }

  const iso = (d: Date | null) => (d ? d.toISOString() : null)
  const dueDateIso = detail.invoice.dueDate
    ? detail.invoice.dueDate.toISOString().slice(0, 10)
    : null
  const todayUtcIso = new Date().toISOString().slice(0, 10)
  const effectiveStatus =
    detail.invoice.status === 'sent' && dueDateIso && dueDateIso < todayUtcIso
      ? 'overdue'
      : detail.invoice.status

  return (
    <PortalInvoiceView
      token={token}
      detail={{
        ...detail,
        invoice: {
          ...detail.invoice,
          status: effectiveStatus,
          dueDate: iso(detail.invoice.dueDate),
          issuedAt: iso(detail.invoice.issuedAt),
          paidAt: iso(detail.invoice.paidAt),
          voidedAt: iso(detail.invoice.voidedAt),
        },
      }}
    />
  )
}
