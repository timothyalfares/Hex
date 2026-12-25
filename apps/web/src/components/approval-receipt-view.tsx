'use client'

import {
  formatReceiptDaysDelta,
  formatReceiptSignedAmount,
  formatReceiptTimestampUtc,
} from '@/lib/approval-receipt'
import { getReadableContrastColor } from '@hex/core/color'
import { inferDeliverableLinkLabel, isSafeDeliverableUrl } from '@hex/core/deliverables'
import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import { ArrowLeft, CheckCircle2, ExternalLink, Printer, XCircle } from 'lucide-react'
import Link from 'next/link'
import { StudioLogoMark } from './studio-logo-mark'

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

export interface ApprovalReceiptData {
  reference: string
  kind: 'milestone' | 'change-order'
  decision: 'signed_off' | 'approved' | 'declined'
  workspace: {
    name: string
    brandColor: string
    logo: string | null
  }
  projectTitle: string
  client: {
    name: string
    company: string | null
  }
  itemTitle: string
  description: string | null
  currency: CurrencyCode
  amountMinor: number
  /** Only populated for change orders. */
  daysDelta?: number | null
  /** Only populated for milestones. */
  dueDate?: string | null
  deliverableUrl?: string | null
  deliverableLabel?: string | null
  signerName: string
  signedAtIso: string
  declineNote?: string | null
}

const DECISION_META = {
  signed_off: {
    heading: 'Milestone Sign-Off Receipt',
    badge: 'Signed off',
    badgeClass: 'bg-success-container text-on-success-container',
    verb: 'Approved & signed off by',
  },
  approved: {
    heading: 'Change Order Approval Receipt',
    badge: 'Approved',
    badgeClass: 'bg-success-container text-on-success-container',
    verb: 'Approved by',
  },
  declined: {
    heading: 'Change Order Decline Record',
    badge: 'Declined',
    badgeClass: 'bg-danger-container text-on-danger-container',
    verb: 'Declined by',
  },
} as const

export function ApprovalReceiptView({
  backHref,
  backLabel = 'Back to project',
  receipt,
}: {
  backHref: string
  backLabel?: string
  receipt: ApprovalReceiptData
}) {
  const brand = HEX_COLOR_RE.test(receipt.workspace.brandColor)
    ? receipt.workspace.brandColor
    : '#003441'
  const brandFg = getReadableContrastColor(brand)
  const meta = DECISION_META[receipt.decision]
  const isDeclined = receipt.decision === 'declined'
  const isChangeOrder = receipt.kind === 'change-order'
  const safeUrl =
    receipt.deliverableUrl && isSafeDeliverableUrl(receipt.deliverableUrl)
      ? receipt.deliverableUrl.trim()
      : null
  const linkLabel = safeUrl
    ? receipt.deliverableLabel?.trim() || inferDeliverableLinkLabel(safeUrl)
    : null

  return (
    <div className="min-h-screen bg-surface-low text-on-surface print:bg-white">
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {backLabel}
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface hover:bg-surface"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print / Save PDF
          </button>
        </div>

        <article className="overflow-hidden rounded-2xl border border-surface-highest bg-surface-lowest shadow-sm print:rounded-none print:border-0 print:shadow-none">
          <header
            style={{ backgroundColor: brand, color: brandFg }}
            className="flex flex-wrap items-center justify-between gap-4 px-6 py-6 sm:px-8"
          >
            <div className="flex items-center gap-3">
              <StudioLogoMark
                logo={receipt.workspace.logo}
                name={receipt.workspace.name}
                size="md"
              />
              <div>
                <p className="text-sm font-bold leading-tight">{receipt.workspace.name}</p>
                <p className="text-xs opacity-80">{meta.heading}</p>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <p className="font-mono text-xs font-semibold tracking-wider opacity-85">
                {receipt.reference}
              </p>
              <span
                className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
              >
                {isDeclined ? (
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {meta.badge}
              </span>
            </div>
          </header>

          <div className="space-y-6 px-6 py-7 sm:px-8">
            <div className="grid grid-cols-1 gap-4 border-b border-surface-highest pb-5 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                  Project
                </p>
                <p className="mt-1 text-sm font-semibold text-on-surface">{receipt.projectTitle}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                  Client
                </p>
                <p className="mt-1 text-sm font-semibold text-on-surface">{receipt.client.name}</p>
                {receipt.client.company ? (
                  <p className="text-xs text-on-surface-variant">{receipt.client.company}</p>
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                {isChangeOrder ? 'Change Order Details' : 'Approved Deliverable'}
              </p>
              <h1 className="font-headline text-[22px] font-bold leading-snug tracking-[-0.3px] text-on-surface">
                {receipt.itemTitle}
              </h1>
              {receipt.description ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-on-surface-variant">
                  {receipt.description}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-surface-highest bg-surface p-4 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                  {isChangeOrder ? 'Price impact' : 'Agreed milestone value'}
                </p>
                <p
                  className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                    isChangeOrder && receipt.amountMinor < 0 ? 'text-danger' : 'text-on-surface'
                  }`}
                >
                  {isChangeOrder
                    ? formatReceiptSignedAmount(receipt.amountMinor, receipt.currency)
                    : formatMoney(money(receipt.amountMinor, receipt.currency))}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                  {isChangeOrder ? 'Schedule impact' : 'Due date'}
                </p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-on-surface">
                  {isChangeOrder
                    ? formatReceiptDaysDelta(receipt.daysDelta ?? 0)
                    : receipt.dueDate
                      ? new Date(receipt.dueDate).toLocaleDateString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          timeZone: 'UTC',
                        })
                      : 'Not specified'}
                </p>
              </div>
            </div>

            {safeUrl && linkLabel ? (
              <div className="rounded-xl border border-surface-highest bg-surface-lowest px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                  Deliverable reference
                </p>
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{linkLabel}</span>
                </a>
                <p className="mt-0.5 break-all font-mono text-[11px] text-on-surface-variant">
                  {safeUrl}
                </p>
              </div>
            ) : null}

            <div
              className={`rounded-xl border p-5 ${
                isDeclined
                  ? 'border-danger/25 bg-danger-container/50'
                  : 'border-success/25 bg-success-container/50'
              }`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                {meta.verb}
              </p>
              <p className="mt-1 font-headline text-xl font-bold text-on-surface">
                {receipt.signerName}
              </p>
              <p className="mt-1 font-mono text-xs tabular-nums text-on-surface-variant">
                {formatReceiptTimestampUtc(receipt.signedAtIso)}
              </p>
              {!isDeclined ? (
                <p className="mt-2 text-xs text-on-surface-variant">
                  Signer confirmed authorization to approve this{' '}
                  {isChangeOrder ? 'scope & price change' : 'deliverable'} and unlock billing.
                </p>
              ) : null}
              {isDeclined && receipt.declineNote ? (
                <div className="mt-3 border-t border-danger/20 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
                    Client note
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-on-surface">
                    {receipt.declineNote}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-highest bg-surface px-6 py-4 text-xs text-on-surface-variant sm:px-8">
            <span>Recorded in Hex immutable audit trail</span>
            <span className="font-mono font-medium">Ref {receipt.reference}</span>
          </footer>
        </article>
      </div>
    </div>
  )
}
