'use client'

import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import type { InvoiceStatus } from '@hex/core/states'
import { Calendar, Download, Receipt } from 'lucide-react'
import Link from 'next/link'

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

function buildInvoicesHref(status: InvoiceStatus | 'all', page = 1): string {
  const params = new URLSearchParams()
  if (status !== 'all') params.set('status', status)
  if (page > 1) params.set('page', String(page))
  const qs = params.toString()
  return qs ? `/dashboard/invoices?${qs}` : '/dashboard/invoices'
}

interface InvoicesListProps {
  initialInvoices: SerializedInvoiceListItem[]
  totalCount: number
  currentPage: number
  pageSize: number
  activeStatus: InvoiceStatus | 'all'
  canManageBilling: boolean
}

export function InvoicesList({
  initialInvoices,
  totalCount,
  currentPage,
  pageSize,
  activeStatus,
  canManageBilling,
}: InvoicesListProps) {
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const startIndex = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const endIndex = Math.min(totalCount, currentPage * pageSize)

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
            Invoices
          </h1>
          <p className="text-sm tabular-nums text-on-surface-variant">
            {totalCount} {activeStatus !== 'all' ? `${activeStatus} ` : ''}
            {totalCount === 1 ? 'invoice' : 'invoices'}
            {activeStatus === 'all' ? ' across this workspace' : ''}
          </p>
          <p className="text-xs text-on-surface-variant">
            Invoices are created from signed-off milestones or approved change orders inside a{' '}
            <Link href="/dashboard/projects" className="font-semibold text-primary hover:underline">
              project
            </Link>
            .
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

      <nav aria-label="Invoice status filters" className="flex flex-wrap items-center gap-2">
        {FILTER_OPTIONS.map((option) => {
          const active = activeStatus === option.value
          return (
            <Link
              key={option.value}
              href={buildInvoicesHref(option.value, 1)}
              aria-current={active ? 'true' : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                active
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-lowest text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
              }`}
            >
              {option.label}
            </Link>
          )
        })}
      </nav>

      {initialInvoices.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-surface-highest bg-surface-lowest px-6 py-12 text-center">
          <Receipt className="mb-3 h-7 w-7 text-on-surface-variant" aria-hidden="true" />
          <p className="font-headline text-[18px] font-bold text-on-surface">
            {activeStatus === 'all' ? 'No invoices yet' : `No ${activeStatus} invoices`}
          </p>
          <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
            {activeStatus === 'all'
              ? 'Open any project with signed-off milestones or approved change orders and click Generate invoice.'
              : 'Try switching status filters to view other invoices.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            {initialInvoices.map((inv) => {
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
                    {inv.status !== 'paid' && inv.dueDate ? (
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

          {totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-highest pt-4 text-sm">
              <p className="tabular-nums text-on-surface-variant">
                Showing {startIndex}–{endIndex} of {totalCount}
              </p>
              <div className="flex items-center gap-2">
                {currentPage > 1 ? (
                  <Link
                    href={buildInvoicesHref(activeStatus, currentPage - 1)}
                    className="rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 font-semibold text-on-surface hover:bg-surface-container"
                  >
                    Previous
                  </Link>
                ) : (
                  <span className="rounded-lg border border-surface-highest bg-surface-low px-3 py-1.5 font-semibold text-on-surface-variant/60">
                    Previous
                  </span>
                )}
                <span className="px-2 tabular-nums text-on-surface-variant">
                  Page {currentPage} of {totalPages}
                </span>
                {currentPage < totalPages ? (
                  <Link
                    href={buildInvoicesHref(activeStatus, currentPage + 1)}
                    className="rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 font-semibold text-on-surface hover:bg-surface-container"
                  >
                    Next
                  </Link>
                ) : (
                  <span className="rounded-lg border border-surface-highest bg-surface-low px-3 py-1.5 font-semibold text-on-surface-variant/60">
                    Next
                  </span>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
