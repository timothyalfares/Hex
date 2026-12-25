'use client'

import { getReadableContrastColor } from '@hex/core/color'
import { formatMoney, money } from '@hex/core/money'
import type { PublicPortalInvoiceDetail } from '@hex/db'
import { ArrowLeft, CreditCard, Printer } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { INVOICE_STATUS_STYLES } from './invoices-list'
import { StudioLogoMark } from './studio-logo-mark'

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

/** ISO strings (serialized from the server component). */
export interface SerializedPortalInvoiceDetail extends Omit<PublicPortalInvoiceDetail, 'invoice'> {
  invoice: Omit<
    PublicPortalInvoiceDetail['invoice'],
    'dueDate' | 'issuedAt' | 'paidAt' | 'voidedAt'
  > & {
    dueDate: string | null
    issuedAt: string | null
    paidAt: string | null
    voidedAt: string | null
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function PortalInvoiceView({
  token,
  detail,
  onBack,
  onSimulatePay,
  demoNotice = false,
}: {
  token: string
  detail: SerializedPortalInvoiceDetail
  /** Optional back callback used by `/demo` instead of linking to `/p/[token]`. */
  onBack?: () => void
  /** Optional simulated payment handler used by `/demo` (never hits Stripe when set). */
  onSimulatePay?: () => void
  demoNotice?: boolean
}) {
  const { invoice, issuer, items, client, workspace } = detail
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const brand = HEX_COLOR_RE.test(workspace.brandColor) ? workspace.brandColor : '#003441'
  const brandFg = getReadableContrastColor(brand)
  const style = INVOICE_STATUS_STYLES[invoice.status]
  const cur = invoice.currency

  async function handlePay() {
    setError(null)
    if (onSimulatePay) {
      onSimulatePay()
      return
    }
    setPaying(true)
    try {
      const res = await fetch(
        `/api/public/portal/${encodeURIComponent(token)}/invoices/${invoice.id}/checkout`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
      )
      const body = (await res.json().catch(() => null)) as {
        checkoutUrl?: string
        error?: { message?: string }
      } | null
      if (!res.ok || !body?.checkoutUrl || !/^https?:\/\//.test(body.checkoutUrl)) {
        setError(body?.error?.message ?? 'Could not start Stripe Checkout.')
        return
      }
      window.location.assign(body.checkoutUrl)
    } catch {
      setError('Failed to start checkout. Please try again.')
    } finally {
      setPaying(false)
    }
  }

  return (
    <div className="min-h-screen bg-surface-low text-on-surface print:bg-white">
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to project
            </button>
          ) : (
            <Link
              href={`/p/${encodeURIComponent(token)}`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to project
            </Link>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface hover:bg-surface"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print / Save PDF
            </button>
            {detail.canPay ? (
              <button
                type="button"
                disabled={paying}
                onClick={handlePay}
                style={{ backgroundColor: brand, color: brandFg }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50 ${
                  demoNotice ? 'ring-2 ring-primary ring-offset-2' : ''
                }`}
              >
                <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                {onSimulatePay ? 'Simulate payment' : paying ? 'Redirecting...' : 'Pay with Stripe'}
              </button>
            ) : null}
          </div>
        </div>

        {demoNotice ? (
          <p className="rounded-lg border border-primary/20 bg-primary-tint px-4 py-2 text-xs font-medium text-primary print:hidden">
            {invoice.status === 'paid'
              ? 'Demo mode — simulated payment recorded. No real card was charged.'
              : 'Demo mode — no real card is charged. Click “Simulate payment” to preview the paid receipt state.'}
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/20 bg-danger-container px-4 py-2.5 text-sm text-on-danger-container print:hidden"
          >
            {error}
          </p>
        ) : null}

        <article className="space-y-6 rounded-xl border border-surface-highest bg-surface-lowest p-6 sm:p-8 print:border-0 print:p-0">
          <div className="flex flex-col justify-between gap-4 border-b border-surface-highest pb-6 sm:flex-row sm:items-start">
            <div className="space-y-2 text-xs text-on-surface-variant">
              <div className="flex flex-wrap items-center gap-3">
                <StudioLogoMark
                  logo={workspace.logo}
                  name={issuer.legalName ?? workspace.name}
                  size="lg"
                />
                <p className="font-headline text-[18px] font-bold text-on-surface">
                  {issuer.legalName ?? workspace.name}
                </p>
              </div>
              {issuer.addressLines.map((line) => (
                <p key={line}>{line}</p>
              ))}
              {issuer.taxId ? (
                <p>
                  {issuer.taxIdLabel}: {issuer.taxId}
                </p>
              ) : null}
            </div>
            <div className="space-y-1 sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                {invoice.taxRateBps > 0 || issuer.taxId ? 'Tax invoice' : 'Invoice'}
              </p>
              <div className="flex flex-wrap items-center gap-2.5 sm:justify-end">
                <h1 className="font-mono text-[22px] font-bold text-primary">
                  {invoice.invoiceNumber}
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.badge}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
                  {style.label}
                </span>
              </div>
              <p className="text-xs text-on-surface-variant">Project: {detail.projectTitle}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
            <div className="col-span-2">
              <p className="font-semibold text-on-surface-variant">Bill to</p>
              <p className="mt-0.5 text-sm font-semibold text-on-surface">{client.name}</p>
              {client.company ? <p className="text-on-surface-variant">{client.company}</p> : null}
            </div>
            <div>
              <p className="font-semibold text-on-surface-variant">Issued</p>
              <p className="mt-0.5 tabular-nums">{formatDate(invoice.issuedAt)}</p>
            </div>
            <div>
              <p className="font-semibold text-on-surface-variant">
                {invoice.status === 'paid' ? 'Paid' : 'Due'}
              </p>
              <p
                className={`mt-0.5 tabular-nums ${invoice.status === 'paid' ? 'font-semibold text-success' : ''}`}
              >
                {invoice.status === 'paid' && invoice.paidAt
                  ? formatDate(invoice.paidAt)
                  : invoice.dueDate
                    ? formatDate(invoice.dueDate)
                    : 'Upon receipt'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-surface-highest text-xs font-semibold text-on-surface-variant">
                  <th className="py-2 pr-4">Description</th>
                  <th className="py-2 pr-4 text-right">Qty</th>
                  <th className="py-2 text-right">Amount ({cur})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-highest">
                {items.map((item, index) => (
                  <tr key={`${index}-${item.description}`}>
                    <td className="py-3 pr-4 font-medium">{item.description}</td>
                    <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums text-on-surface-variant">
                      {item.quantity}
                    </td>
                    <td
                      className={`py-3 text-right font-mono tabular-nums ${
                        item.lineTotalMinor < 0 ? 'text-danger' : ''
                      }`}
                    >
                      {formatMoney(money(item.lineTotalMinor, cur))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <div className="w-full max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between text-on-surface-variant">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums text-on-surface">
                  {formatMoney(money(invoice.subtotalMinor, cur))}
                </span>
              </div>
              <div className="flex justify-between text-on-surface-variant">
                <span>
                  Tax (
                  {invoice.taxRateBps % 100 === 0
                    ? `${Math.floor(invoice.taxRateBps / 100)}%`
                    : `${Math.floor(invoice.taxRateBps / 100)}.${String(invoice.taxRateBps % 100).padStart(2, '0')}%`}
                  )
                </span>
                <span className="font-mono tabular-nums text-on-surface">
                  {formatMoney(money(invoice.taxMinor, cur))}
                </span>
              </div>
              <div className="flex justify-between border-t border-surface-highest pt-2 text-base font-bold">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(money(invoice.totalMinor, cur))}
                </span>
              </div>
              {invoice.status === 'paid' && invoice.paidAt ? (
                <p className="text-right text-xs font-semibold text-success">
                  Paid {formatDate(invoice.paidAt)}
                </p>
              ) : null}
            </div>
          </div>

          {issuer.bankDetails && invoice.status !== 'paid' ? (
            <div className="rounded-lg bg-surface p-4 text-xs text-on-surface-variant">
              <p className="mb-1 font-semibold text-on-surface">Payment details</p>
              <p className="whitespace-pre-wrap">{issuer.bankDetails}</p>
              <p className="mt-2">Please quote {invoice.invoiceNumber} as the payment reference.</p>
            </div>
          ) : null}

          {issuer.invoiceFooter ? (
            <p className="whitespace-pre-wrap border-t border-surface-highest pt-4 text-xs text-on-surface-variant">
              {issuer.invoiceFooter}
            </p>
          ) : null}
        </article>
      </div>
    </div>
  )
}
