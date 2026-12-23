'use client'

import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import type { InvoiceStatus } from '@hex/core/states'
import { Calendar, Download, Receipt } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

export interface SerializedInvoiceListItem {
  id: string
  invoiceNumber: string
  status: InvoiceStatus
  currency: CurrencyCode
  totalMinor: number
  clientName: string
  clientCompany: string | null
  projectTitle: string | null
  dueDate: string | null
  issuedAt: string | null
  paidAt: string | null
  createdAt: string
}

export const INVOICE_STATUS_STYLES: Record<
  InvoiceStatus,
  { label: string; badge: string; dot: string }
> = {
  draft: {
    label: 'Draft',
    badge: 'bg-surface-high text-on-surface-variant',
    dot: 'bg-outline',
  },
  sent: {
    label: 'Sent',
    badge: 'bg-warning-container text-on-warning-container',
    dot: 'bg-warning',
  },
  paid: {
    label: 'Paid',
    badge: 'bg-success-container text-on-success-container',
    dot: 'bg-success',
  },
  overdue: {
    label: 'Overdue',
    badge: 'bg-danger-container text-on-danger-container',
    dot: 'bg-danger',
  },
  void: {
    label: 'Void',
    badge: 'bg-surface-container text-on-surface-variant',
    dot: 'bg-outline',
  },
}

const FILTER_OPTIONS: Array<{ value: InvoiceStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Sent' },
  { value: 'paid', label: 'Paid' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'void', label: 'Void' },
]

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

interface InvoicesListProps {
  initialInvoices: SerializedInvoiceListItem[]
  canManageBilling: boolean
}

export function InvoicesList({ initialInvoices, canManageBilling }: InvoicesListProps) {
  const [filter, setFilter] = useState<InvoiceStatus | 'all'>('all')

  const filtered =
    filter === 'all' ? initialInvoices : initialInvoices.filter((inv) => inv.status === filter)

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
            Invoices
          </h1>
          <p className="text-sm tabular-nums text-on-surface-variant">
            {initialInvoices.length} {initialInvoices.length === 1 ? 'invoice' : 'invoices'} across
            this workspace
          </p>
        </div>

        {canManageBilling ? (
          <a
            href="/api/v1/invoices/export.csv"
            className="inline-flex w-fit items-center gap-2 rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2.5 text-sm font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </a>
        ) : null}
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {FILTER_OPTIONS.map((option) => {
          const active = filter === option.value
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(option.value)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                active
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-lowest text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
              }`}
            >
              {option.label}
            </button>
          )
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-surface-highest bg-surface-lowest px-6 py-12 text-center">
          <Receipt className="mb-3 h-7 w-7 text-on-surface-variant" aria-hidden="true" />
          <p className="font-headline text-[18px] font-bold text-on-surface">
            {filter === 'all' ? 'No invoices yet' : `No ${filter} invoices`}
          </p>
          <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
            {filter === 'all'
              ? 'Open any project with signed-off milestones or approved change orders and click Generate invoice.'
              : 'Try switching status filters to view other invoices.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((inv) => {
            const style = INVOICE_STATUS_STYLES[inv.status]
            return (
              <Link
                key={inv.id}
                href={`/dashboard/invoices/${inv.id}`}
                className="flex flex-col gap-3 rounded-xl border border-surface-highest bg-surface-lowest p-5 transition-colors duration-150 hover:border-outline-variant sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm font-semibold text-primary">
                      {inv.invoiceNumber}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.badge}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${style.dot}`}
                        aria-hidden="true"
                      />
                      {style.label}
                    </span>
                  </div>
                  <p className="truncate text-sm font-medium text-on-surface">
                    {inv.clientName}
                    {inv.clientCompany ? ` · ${inv.clientCompany}` : ''}
                    {inv.projectTitle ? (
                      <span className="font-normal text-on-surface-variant">
                        {' '}
                        — {inv.projectTitle}
                      </span>
                    ) : null}
                  </p>
                  {inv.dueDate ? (
                    <p className="inline-flex items-center gap-1 text-xs tabular-nums text-on-surface-variant">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      Due {formatShortDate(inv.dueDate)}
                    </p>
                  ) : null}
                </div>

                <div className="shrink-0 text-left sm:text-right">
                  <p className="font-mono text-[18px] font-semibold tabular-nums text-on-surface">
                    {formatMoney(money(inv.totalMinor, inv.currency))}
                  </p>
                  <p className="text-[11px] tabular-nums text-on-surface-variant">
                    {inv.paidAt
                      ? `Paid ${formatShortDate(inv.paidAt)}`
                      : inv.issuedAt
                        ? `Issued ${formatShortDate(inv.issuedAt)}`
                        : `Created ${formatShortDate(inv.createdAt)}`}
                  </p>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
