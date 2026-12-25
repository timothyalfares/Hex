'use client'

import type { IssuerSnapshot } from '@hex/core/business-profile'
import type { InvoiceItemSourceType, LedgerAccountCode, LedgerEntryType } from '@hex/core/invoices'
import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import type { InvoiceStatus, PaymentStatus } from '@hex/core/states'
import { ArrowLeft, Ban, CheckCircle2, Printer, Send, X } from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useEffect, useState } from 'react'
import { ConfirmDialog } from './confirm-dialog'
import { INVOICE_STATUS_STYLES } from './invoices-list'
import { SendReminderButton } from './send-reminder-button'
import { StudioLogoMark } from './studio-logo-mark'

export interface SerializedInvoiceDetailData {
  invoice: {
    id: string
    invoiceNumber: string
    status: InvoiceStatus
    currency: CurrencyCode
    subtotalMinor: number
    taxRateBps: number
    taxMinor: number
    totalMinor: number
    notes: string | null
    dueDate: string | null
    issuedAt: string | null
    paidAt: string | null
    voidedAt: string | null
    createdAt: string
  }
  client: {
    id: string
    name: string
    email: string
    company: string | null
  }
  project: {
    id: string
    title: string
    portalToken: string
  } | null
  items: Array<{
    id: string
    sourceType: InvoiceItemSourceType
    description: string
    quantity: number
    unitPriceMinor: number
    lineTotalMinor: number
  }>
  payments: Array<{
    id: string
    provider: string
    providerRef: string | null
    amountMinor: number
    currency: CurrencyCode
    status: PaymentStatus
    receivedAt: string | null
  }>
  ledgerEntries: Array<{
    id: string
    journalGroupId: string
    accountCode: LedgerAccountCode
    entryType: LedgerEntryType
    amountMinor: number
    currency: CurrencyCode
    description: string
    recordedAt: string
  }>
  lastRemindedAt?: string | null
}

interface InvoiceDetailProps {
  workspaceName: string
  workspaceLogo?: string | null
  /** Frozen issuer snapshot, or the current business profile for not-yet-issued invoices. */
  issuer: IssuerSnapshot
  canManageBilling: boolean
  initialDetail: SerializedInvoiceDetailData
}

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

function formatShortDate(iso: string): string {
  const normalized = iso.length === 10 ? `${iso}T00:00:00Z` : iso
  return SHORT_DATE_FORMATTER.format(new Date(normalized))
}

function formatBpsPercent(bps: number): string {
  const whole = Math.floor(bps / 100)
  const frac = String(bps % 100).padStart(2, '0')
  return frac === '00' ? `${whole}%` : `${whole}.${frac}%`
}

function formatLineAmount(amountMinor: number, currency: CurrencyCode): string {
  if (amountMinor < 0) {
    return `-${formatMoney(money(Math.abs(amountMinor), currency))}`
  }
  return formatMoney(money(amountMinor, currency))
}

function formatLedgerAccount(code: string): string {
  switch (code) {
    case 'accounts_receivable':
      return 'Accounts Receivable'
    case 'revenue':
      return 'Revenue'
    case 'tax_payable':
      return 'Tax Payable'
    case 'cash':
      return 'Cash'
    default:
      return code
        .split('_')
        .map((part) => (part ? part[0]?.toUpperCase() + part.slice(1) : ''))
        .join(' ')
  }
}

export function InvoiceDetail({
  workspaceName,
  workspaceLogo,
  issuer,
  canManageBilling,
  initialDetail,
}: InvoiceDetailProps) {
  const [detail, setDetail] = useState<SerializedInvoiceDetailData>(initialDetail)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [payModalOpen, setPayModalOpen] = useState(false)
  const [confirmVoidOpen, setConfirmVoidOpen] = useState(false)
  const [paymentRef, setPaymentRef] = useState('')
  const [modalError, setModalError] = useState<string | null>(null)

  const { invoice, client, project, items, payments, ledgerEntries } = detail
  const style = INVOICE_STATUS_STYLES[invoice.status]

  useEffect(() => {
    if (!payModalOpen) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && busy === null) {
        setPayModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [payModalOpen, busy])

  async function refreshDetail(): Promise<boolean> {
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.id}`, { cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as
        | (SerializedInvoiceDetailData & { error?: { message?: string } })
        | null
      if (!res.ok || !body?.invoice) {
        setNotice(null)
        setError(body?.error?.message ?? 'Could not refresh invoice.')
        return false
      }
      setDetail({
        invoice: {
          ...body.invoice,
          dueDate: body.invoice.dueDate ? body.invoice.dueDate.slice(0, 10) : null,
        },
        client: body.client,
        project: body.project,
        items: body.items,
        payments: body.payments,
        ledgerEntries: body.ledgerEntries,
        lastRemindedAt: body.lastRemindedAt ?? null,
      })
      return true
    } catch {
      setNotice(null)
      setError('Failed to refresh invoice.')
      return false
    }
  }

  async function handleIssue() {
    setBusy('issue')
    setError(null)
    setNotice(null)
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.id}/issue`, { method: 'POST' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
        setError(body?.error?.message ?? 'Could not issue invoice.')
        return
      }
      const refreshed = await refreshDetail()
      if (refreshed) {
        setNotice(
          invoice.totalMinor === 0
            ? 'Zero-value invoice marked as paid.'
            : 'Invoice issued and posted to ledger.',
        )
      }
    } catch {
      setError('Failed to issue invoice.')
    } finally {
      setBusy(null)
    }
  }

  async function handleMarkPaid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy('mark-paid')
    setModalError(null)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.id}/mark-paid`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reference: paymentRef.trim() || null }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
        setModalError(body?.error?.message ?? 'Could not mark invoice as paid.')
        return
      }
      setPayModalOpen(false)
      setPaymentRef('')
      const refreshed = await refreshDetail()
      if (refreshed) {
        setNotice('Invoice marked as paid and ledger updated.')
      }
    } catch {
      setModalError('Failed to record payment.')
    } finally {
      setBusy(null)
    }
  }

  function handleVoid() {
    setConfirmVoidOpen(true)
  }

  async function executeVoid() {
    setBusy('void')
    setError(null)
    setNotice(null)
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.id}/void`, { method: 'POST' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
        setError(body?.error?.message ?? 'Could not void invoice.')
        return
      }
      const refreshed = await refreshDetail()
      if (refreshed) {
        setNotice('Invoice voided and linked items released.')
      }
    } catch {
      setError('Failed to void invoice.')
    } finally {
      setBusy(null)
      setConfirmVoidOpen(false)
    }
  }

  const canVoid =
    canManageBilling &&
    (invoice.status === 'draft' || invoice.status === 'sent' || invoice.status === 'overdue')

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <Link
          href="/dashboard/invoices"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to invoices
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print / Save PDF
          </button>

          {canManageBilling && invoice.status === 'draft' ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleIssue}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Issue invoice
            </button>
          ) : null}

          {canManageBilling &&
          (invoice.status === 'sent' || invoice.status === 'overdue') &&
          project?.portalToken ? (
            <SendReminderButton
              endpoint={`/api/v1/invoices/${invoice.id}/remind`}
              itemLabel={`Invoice ${invoice.invoiceNumber}`}
              lastRemindedAt={detail.lastRemindedAt ?? null}
              disabled={busy !== null}
              variant="default"
              onReminded={(sentAtIso) => {
                setDetail((prev) => ({ ...prev, lastRemindedAt: sentAtIso }))
              }}
              onNotice={(message) => {
                setError(null)
                setNotice(message)
              }}
              onError={(message) => {
                setNotice(null)
                setError(message)
              }}
            />
          ) : null}

          {canManageBilling && (invoice.status === 'sent' || invoice.status === 'overdue') ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                setModalError(null)
                setPayModalOpen(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-success px-3.5 py-2 text-xs font-semibold text-on-primary transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Mark paid
            </button>
          ) : null}

          {canVoid ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleVoid}
              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:bg-danger-container hover:text-on-danger-container disabled:opacity-50"
            >
              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
              Void
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/20 bg-danger-container px-4 py-2.5 text-sm text-on-danger-container print:hidden"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <output className="block rounded-lg border border-success/20 bg-success-container px-4 py-2.5 text-sm text-on-success-container print:hidden">
          {notice}
        </output>
      ) : null}

      {/* Printable Invoice Document */}
      <article className="space-y-6 rounded-xl border border-surface-highest bg-surface-lowest p-6 sm:p-8 print:border-0 print:p-0">
        <div className="flex flex-col justify-between gap-4 border-b border-surface-highest pb-6 sm:flex-row sm:items-start">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <StudioLogoMark
                logo={workspaceLogo}
                name={issuer.legalName ?? workspaceName}
                size="lg"
              />
              <p className="font-headline text-[18px] font-bold text-on-surface">
                {issuer.legalName ?? workspaceName}
              </p>
            </div>
            {issuer.addressLines.map((line) => (
              <p key={line} className="text-xs text-on-surface-variant">
                {line}
              </p>
            ))}
            {issuer.taxId ? (
              <p className="text-xs text-on-surface-variant">
                {issuer.taxIdLabel}: {issuer.taxId}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-[24px] font-bold text-primary">
                {invoice.invoiceNumber}
              </h1>
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.badge}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
                {style.label}
              </span>
            </div>
            {project ? (
              <p className="text-xs text-on-surface-variant">
                Project:{' '}
                <Link
                  href={`/dashboard/projects/${project.id}`}
                  className="font-semibold text-on-surface underline-offset-2 hover:underline print:no-underline"
                >
                  {project.title}
                </Link>
              </p>
            ) : null}
          </div>

          <div className="space-y-1 text-left text-xs text-on-surface-variant sm:text-right">
            <p className="font-semibold uppercase tracking-wide text-on-surface">Bill to</p>
            <p className="text-sm font-semibold text-on-surface">{client.name}</p>
            {client.company ? <p>{client.company}</p> : null}
            <p>{client.email}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
          <div>
            <p className="font-semibold text-on-surface-variant">Created</p>
            <p className="mt-0.5 tabular-nums text-on-surface">
              {formatShortDate(invoice.createdAt)}
            </p>
          </div>
          <div>
            <p className="font-semibold text-on-surface-variant">Issued</p>
            <p className="mt-0.5 tabular-nums text-on-surface">
              {invoice.issuedAt ? formatShortDate(invoice.issuedAt) : '—'}
            </p>
          </div>
          <div>
            <p className="font-semibold text-on-surface-variant">Due date</p>
            <p className="mt-0.5 tabular-nums text-on-surface">
              {invoice.dueDate ? formatShortDate(invoice.dueDate) : 'Upon receipt'}
            </p>
          </div>
          <div>
            <p className="font-semibold text-on-surface-variant">Paid</p>
            <p className="mt-0.5 tabular-nums text-on-surface">
              {invoice.paidAt ? formatShortDate(invoice.paidAt) : '—'}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-surface-highest text-xs font-semibold text-on-surface-variant">
                <th className="py-2 pr-4">Description</th>
                <th className="py-2 pr-4">Type</th>
                <th className="py-2 pr-4 text-right">Qty</th>
                <th className="py-2 text-right">Amount ({invoice.currency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-highest">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-4 font-medium text-on-surface">{item.description}</td>
                  <td className="py-3 pr-4 text-xs capitalize text-on-surface-variant">
                    {item.sourceType.replace('_', ' ')}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums text-on-surface-variant">
                    {item.quantity}
                  </td>
                  <td
                    className={`py-3 text-right font-mono text-sm tabular-nums ${
                      item.lineTotalMinor < 0 ? 'text-danger' : 'text-on-surface'
                    }`}
                  >
                    {formatLineAmount(item.lineTotalMinor, invoice.currency)}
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
                {formatMoney(money(invoice.subtotalMinor, invoice.currency))}
              </span>
            </div>
            <div className="flex justify-between text-on-surface-variant">
              <span>Tax ({formatBpsPercent(invoice.taxRateBps)})</span>
              <span className="font-mono tabular-nums text-on-surface">
                {formatMoney(money(invoice.taxMinor, invoice.currency))}
              </span>
            </div>
            <div className="flex justify-between border-t border-surface-highest pt-2 text-base font-bold text-on-surface">
              <span>Total</span>
              <span className="font-mono tabular-nums">
                {formatMoney(money(invoice.totalMinor, invoice.currency))}
              </span>
            </div>
          </div>
        </div>

        {issuer.bankDetails && invoice.status !== 'paid' ? (
          <div className="rounded-lg bg-surface p-4 text-xs text-on-surface-variant">
            <p className="mb-1 font-semibold text-on-surface">Payment details</p>
            <p className="whitespace-pre-wrap">{issuer.bankDetails}</p>
          </div>
        ) : null}

        {invoice.notes ? (
          <div className="rounded-lg bg-surface p-4 text-xs text-on-surface-variant">
            <p className="mb-1 font-semibold text-on-surface">Notes</p>
            <p className="whitespace-pre-wrap">{invoice.notes}</p>
          </div>
        ) : null}
        {issuer.invoiceFooter ? (
          <p className="whitespace-pre-wrap border-t border-surface-highest pt-4 text-xs text-on-surface-variant">
            {issuer.invoiceFooter}
          </p>
        ) : null}
      </article>

      {/* Payments & Double-Entry Ledger (hidden in print view) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 print:hidden">
        <section
          aria-label="Payments"
          className="space-y-3 rounded-xl border border-surface-highest bg-surface-lowest p-5"
        >
          <h2 className="font-headline text-[16px] font-bold text-on-surface">Payments</h2>
          {payments.length === 0 ? (
            <p className="text-xs text-on-surface-variant">No payments recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-lg bg-surface px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold capitalize text-on-surface">
                      {p.provider} · {p.status}
                    </p>
                    <p className="truncate font-mono text-[11px] text-on-surface-variant">
                      {p.providerRef ?? 'No reference'}
                      {p.receivedAt ? ` · ${formatShortDate(p.receivedAt)}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono font-semibold tabular-nums text-success">
                    {formatMoney(money(p.amountMinor, p.currency))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section
          aria-label="Ledger entries"
          className="space-y-3 rounded-xl border border-surface-highest bg-surface-lowest p-5 print:hidden"
        >
          <h2 className="font-headline text-[16px] font-bold text-on-surface">
            Double-entry ledger
          </h2>
          {ledgerEntries.length === 0 ? (
            <p className="text-xs text-on-surface-variant">
              Journal entries post automatically when an invoice is issued or paid.
            </p>
          ) : (
            <div className="space-y-2">
              {ledgerEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-3 rounded-lg bg-surface px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-semibold text-on-surface">
                      {entry.entryType.toUpperCase()} · {formatLedgerAccount(entry.accountCode)}
                    </p>
                    <p className="truncate text-[11px] text-on-surface-variant">
                      {entry.description}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono font-medium tabular-nums text-on-surface">
                    {formatMoney(money(entry.amountMinor, entry.currency))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Mark Paid Modal */}
      {payModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px] print:hidden">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="mark-paid-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="mark-paid-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                Mark invoice paid
              </h2>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setPayModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleMarkPaid} className="space-y-4">
              <p className="text-xs text-on-surface-variant">
                Records a manual payment of{' '}
                <span className="font-mono font-semibold text-on-surface">
                  {formatMoney(money(invoice.totalMinor, invoice.currency))}
                </span>{' '}
                and posts balanced cash/receivable entries to the ledger.
              </p>

              <div>
                <label
                  htmlFor="payment-reference"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Payment reference (optional)
                </label>
                <input
                  id="payment-reference"
                  type="text"
                  maxLength={120}
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="e.g. Wire #4921 or EFT receipt"
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              {modalError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-danger/20 bg-danger-container px-3 py-2 text-xs text-on-danger-container"
                >
                  {modalError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setPayModalOpen(false)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="rounded-lg bg-success px-4 py-2 text-sm font-semibold text-on-primary transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
                >
                  {busy === 'mark-paid' ? 'Recording...' : 'Confirm payment'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmVoidOpen}
        title={`Void ${invoice.invoiceNumber}?`}
        description="Linked milestones and change orders will become unbilled so they can be re-invoiced."
        confirmLabel="Void invoice"
        busy={busy === 'void'}
        onCancel={() => setConfirmVoidOpen(false)}
        onConfirm={() => {
          void executeVoid()
        }}
      />
    </div>
  )
}
