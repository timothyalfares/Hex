'use client'

import { SendReminderButton } from '@/components/send-reminder-button'
import { formatShortDate } from '@/lib/format'
import type {
  AgingSeverity,
  CurrencyTotal,
  DashboardOverview as DashboardOverviewData,
  OverdueAgingBucket,
} from '@hex/core/dashboard'
import { type CurrencyCode, formatMoney } from '@hex/core/money'
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  FileCheck2,
  Receipt,
  Sparkles,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

interface DashboardOverviewProps {
  overview: DashboardOverviewData
  workspaceName: string
  isAdmin: boolean
}

interface SetupStep {
  id: string
  label: string
  description: string
  done: boolean
  href: string
  cta: string
}

const BUCKET_LABEL: Record<OverdueAgingBucket, string> = {
  days_1_30: '1–30 days',
  days_31_60: '31–60 days',
  days_61_plus: '61+ days',
}

function formatTotalList(totals: readonly CurrencyTotal[], defaultCurrency: CurrencyCode): string {
  if (totals.length === 0) {
    return formatMoney({ amountMinor: 0, currency: defaultCurrency })
  }
  return totals.map((entry) => formatMoney(entry)).join(' · ')
}

function severityPillClass(severity: AgingSeverity): string {
  if (severity === 'critical') {
    return 'bg-danger-container text-on-danger-container'
  }
  if (severity === 'warning') {
    return 'bg-warning-container text-on-warning-container'
  }
  return 'bg-surface-container text-on-surface-variant'
}

function buildSetupSteps(overview: DashboardOverviewData, isAdmin: boolean): SetupStep[] {
  const { onboarding } = overview
  const firstProjectHref = onboarding.firstProjectId
    ? `/dashboard/projects/${encodeURIComponent(onboarding.firstProjectId)}`
    : '/dashboard/projects'

  const steps: SetupStep[] = [
    {
      id: 'client',
      label: 'Add your first client',
      description: 'Store the client contact who receives portal links and sign-off nudges.',
      done: onboarding.clientCount > 0,
      href: '/dashboard/clients',
      cta: 'Add client',
    },
    {
      id: 'project',
      label: 'Create a project & milestone',
      description: 'Break scope into clear deliverable phases with fixed amounts.',
      done: onboarding.projectCount > 0 && onboarding.milestoneCount > 0,
      href: firstProjectHref,
      cta: onboarding.projectCount > 0 ? 'Add milestone' : 'New project',
    },
    {
      id: 'send',
      label: 'Send your first review or change order',
      description: 'Share the zero-login portal link so clients can approve in one click.',
      done: onboarding.hasSentOrApprovedItem,
      href: firstProjectHref,
      cta: 'Open project',
    },
  ]

  if (isAdmin) {
    const profileAndPayoutsDone = onboarding.hasBusinessProfile && onboarding.stripeConnectActive
    steps.push({
      id: 'billing',
      label: 'Studio details & Stripe payouts',
      description: 'Add legal billing details and connect Stripe Express to get paid online.',
      done: profileAndPayoutsDone,
      href: onboarding.hasBusinessProfile ? '/dashboard/settings/billing' : '/dashboard/settings',
      cta: onboarding.hasBusinessProfile ? 'Connect Stripe' : 'Finish profile',
    })
  }

  return steps
}

function CurrencyStack({
  totals,
  defaultCurrency,
}: {
  totals: readonly CurrencyTotal[]
  defaultCurrency: CurrencyCode
}) {
  if (totals.length === 0) {
    return (
      <p className="font-headline text-2xl font-bold tabular-nums text-on-surface">
        {formatMoney({ amountMinor: 0, currency: defaultCurrency })}
      </p>
    )
  }

  const [primary, ...secondary] = totals
  if (!primary) return null
  return (
    <div>
      <p className="font-headline text-2xl font-bold tabular-nums text-on-surface">
        {formatMoney(primary)}
      </p>
      {secondary.length > 0 ? (
        <p className="mt-0.5 text-xs font-medium tabular-nums text-on-surface-variant">
          + {secondary.map((entry) => formatMoney(entry)).join(' · ')}
        </p>
      ) : null}
    </div>
  )
}

function EmptyQueueCard({ message }: { message: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-surface-highest bg-surface px-4 py-4 text-sm text-on-surface-variant">
      <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span>{message}</span>
    </div>
  )
}

export function DashboardOverview({ overview, workspaceName, isAdmin }: DashboardOverviewProps) {
  const router = useRouter()
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const setupSteps = buildSetupSteps(overview, isAdmin)
  const completedSteps = setupSteps.filter((step) => step.done).length
  const nextStep = setupSteps.find((step) => !step.done) ?? null
  const progressPct = Math.round((completedSteps / Math.max(1, setupSteps.length)) * 100)

  const oldestSignOffDays = overview.queues.awaitingSignOff[0]?.ageDays ?? 0
  const hasOverdue = overview.counts.overdueInvoices > 0

  function handleReminded() {
    setError(null)
    router.refresh()
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-headline text-[28px] font-bold tracking-[-0.4px] text-on-surface">
            Overview
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            {workspaceName} · {overview.counts.activeProjects}{' '}
            {overview.counts.activeProjects === 1 ? 'active project' : 'active projects'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/invoices"
            className="rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container"
          >
            Invoices
          </Link>
          <Link
            href="/dashboard/projects"
            className="rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-container"
          >
            Projects
          </Link>
        </div>
      </div>

      {notice ? (
        <output className="flex items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary-tint px-4 py-2.5 text-sm font-medium text-primary">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold underline underline-offset-2"
          >
            Dismiss
          </button>
        </output>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-container px-4 py-2.5 text-sm font-medium text-on-danger-container"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Brand-new workspace onboarding checklist */}
      {overview.onboarding.isBrandNew ? (
        <section
          aria-labelledby="setup-heading"
          className="rounded-2xl border border-surface-highest bg-surface-lowest p-6 sm:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-primary-tint px-2.5 py-1 text-xs font-semibold text-primary">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Quick setup
              </div>
              <h2
                id="setup-heading"
                className="font-headline text-xl font-bold tracking-[-0.2px] text-on-surface"
              >
                Get your studio ready
              </h2>
              <p className="max-w-xl text-sm text-on-surface-variant">
                Complete these steps to start capturing milestone sign-offs, approved change orders,
                and triggered invoices. Progress updates automatically.
              </p>
            </div>
            <Link
              href="/demo"
              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container"
            >
              Preview interactive demo
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-on-surface-variant">
              <span>
                {completedSteps} of {setupSteps.length} complete
              </span>
              <span className="tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-container">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <ul className="mt-5 divide-y divide-surface-highest rounded-xl border border-surface-highest">
            {setupSteps.map((step) => (
              <li
                key={step.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="flex min-w-0 items-start gap-3">
                  {step.done ? (
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className="mt-0.5 h-5 w-5 shrink-0 text-on-surface-variant/50"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-semibold ${
                        step.done ? 'text-on-surface-variant line-through' : 'text-on-surface'
                      }`}
                    >
                      {step.label}
                    </p>
                    <p className="text-xs text-on-surface-variant">{step.description}</p>
                  </div>
                </div>
                {step.done ? (
                  <span className="text-xs font-semibold text-primary">Done</span>
                ) : (
                  <Link
                    href={step.href}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary-tint px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-secondary-container"
                  >
                    {step.cta}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          {/* Compact setup bar when active workspace still has unfinished setup */}
          {nextStep ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-highest bg-surface-lowest px-4 py-2.5 text-xs sm:text-sm">
              <div className="flex items-center gap-2.5">
                <span className="rounded-full bg-primary-tint px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                  Setup {completedSteps}/{setupSteps.length}
                </span>
                <span className="text-on-surface-variant">
                  Next: <span className="font-semibold text-on-surface">{nextStep.label}</span>
                </span>
              </div>
              <Link
                href={nextStep.href}
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline"
              >
                {nextStep.cta}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : null}

          {/* 4-Card KPI Grid */}
          <section
            aria-label="Scope and cash summary"
            className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
          >
            <a
              href="#awaiting-sign-off"
              className="group rounded-2xl border border-surface-highest bg-surface-lowest p-5 transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Awaiting sign-off
                </span>
                <Clock className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
              </div>
              <div className="mt-2.5">
                <CurrencyStack
                  totals={overview.totals.awaitingSignOffByCurrency}
                  defaultCurrency={overview.defaultCurrency}
                />
              </div>
              <p className="mt-2 text-xs text-on-surface-variant">
                {overview.counts.awaitingSignOff}{' '}
                {overview.counts.awaitingSignOff === 1 ? 'item' : 'items'}
                {oldestSignOffDays > 0 ? ` · oldest ${oldestSignOffDays}d` : ''}
              </p>
            </a>

            <a
              href="#unbilled-approved"
              className="group rounded-2xl border border-surface-highest bg-surface-lowest p-5 transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Unbilled approved
                </span>
                <FileCheck2 className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
              </div>
              <div className="mt-2.5">
                <CurrencyStack
                  totals={overview.totals.unbilledApprovedByCurrency}
                  defaultCurrency={overview.defaultCurrency}
                />
              </div>
              <p className="mt-2 text-xs text-on-surface-variant">
                {overview.counts.unbilledApproved}{' '}
                {overview.counts.unbilledApproved === 1 ? 'item ready' : 'items ready'}
                {overview.counts.draftInvoices > 0
                  ? ` · ${overview.counts.draftInvoices} draft`
                  : ''}
              </p>
            </a>

            <a
              href="#overdue-invoices"
              className={`group rounded-2xl border p-5 transition-colors ${
                hasOverdue
                  ? 'border-danger/30 bg-danger-container/25 hover:border-danger/50'
                  : 'border-surface-highest bg-surface-lowest hover:border-primary/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Overdue AR
                </span>
                <AlertCircle
                  className={`h-4 w-4 ${
                    hasOverdue ? 'text-on-danger-container' : 'text-on-surface-variant'
                  }`}
                  aria-hidden="true"
                />
              </div>
              <div className="mt-2.5">
                <CurrencyStack
                  totals={overview.totals.overdueInvoicesByCurrency}
                  defaultCurrency={overview.defaultCurrency}
                />
              </div>
              <p className="mt-2 text-xs text-on-surface-variant">
                {overview.counts.overdueInvoices}{' '}
                {overview.counts.overdueInvoices === 1 ? 'invoice' : 'invoices'}
                {overview.totals.outstandingInvoicesByCurrency.length > 0
                  ? ` · ${formatTotalList(overview.totals.outstandingInvoicesByCurrency, overview.defaultCurrency)} open`
                  : ''}
              </p>
            </a>

            <Link
              href="/dashboard/invoices"
              className="group rounded-2xl border border-surface-highest bg-surface-lowest p-5 transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Collected (30d)
                </span>
                <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
              </div>
              <div className="mt-2.5">
                <CurrencyStack
                  totals={overview.totals.collectedLast30DaysByCurrency}
                  defaultCurrency={overview.defaultCurrency}
                />
              </div>
              <p className="mt-2 text-xs text-on-surface-variant">
                Net COs captured:{' '}
                <span className="font-medium tabular-nums text-on-surface">
                  {formatTotalList(
                    overview.totals.approvedChangeOrdersByCurrency,
                    overview.defaultCurrency,
                  )}
                </span>
              </p>
            </Link>
          </section>

          {/* Draft invoices nudge & AR aging strip */}
          {(isAdmin && overview.counts.draftInvoices > 0) || hasOverdue ? (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
              {isAdmin && overview.counts.draftInvoices > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-container/40 px-4 py-3 text-sm text-on-warning-container">
                  <p>
                    <span className="font-semibold tabular-nums">
                      {overview.counts.draftInvoices}{' '}
                      {overview.counts.draftInvoices === 1 ? 'draft invoice' : 'draft invoices'}
                    </span>{' '}
                    (
                    {formatTotalList(
                      overview.totals.draftInvoicesByCurrency,
                      overview.defaultCurrency,
                    )}
                    ) waiting to be sent.
                  </p>
                  <Link
                    href="/dashboard/invoices?status=draft"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold underline underline-offset-2"
                  >
                    Review drafts
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              ) : null}

              {hasOverdue ? (
                <div
                  className={`rounded-xl border border-surface-highest bg-surface-lowest px-4 py-3 ${
                    isAdmin && overview.counts.draftInvoices > 0 ? '' : 'lg:col-span-2'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                      AR aging
                    </span>
                    <div className="flex flex-wrap items-center gap-4">
                      {overview.overdueAging.map((bucket) => (
                        <div key={bucket.bucket} className="flex items-center gap-1.5 text-xs">
                          <span className="text-on-surface-variant">
                            {BUCKET_LABEL[bucket.bucket]}:
                          </span>
                          <span
                            className={`font-semibold tabular-nums ${
                              bucket.count > 0 && bucket.bucket !== 'days_1_30'
                                ? 'text-on-danger-container'
                                : 'text-on-surface'
                            }`}
                          >
                            {bucket.count > 0
                              ? `${formatTotalList(bucket.totalsByCurrency, overview.defaultCurrency)} (${bucket.count})`
                              : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Action Queue 1: Awaiting Client Sign-Off */}
          <section id="awaiting-sign-off" className="scroll-mt-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-lg font-bold text-on-surface">
                  Awaiting client sign-off
                </h2>
                <p className="text-xs text-on-surface-variant">
                  Oldest milestones and change orders blocking delivery or billing.
                </p>
              </div>
              {overview.counts.awaitingSignOff > overview.queues.awaitingSignOff.length ? (
                <span className="text-xs font-medium text-on-surface-variant">
                  Showing {overview.queues.awaitingSignOff.length} of{' '}
                  {overview.counts.awaitingSignOff}
                </span>
              ) : null}
            </div>

            {overview.queues.awaitingSignOff.length === 0 ? (
              <EmptyQueueCard message="Nothing awaiting client sign-off right now." />
            ) : (
              <div className="divide-y divide-surface-highest overflow-hidden rounded-2xl border border-surface-highest bg-surface-lowest">
                {overview.queues.awaitingSignOff.map((item) => (
                  <div
                    key={`${item.kind}-${item.id}`}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-surface-container px-2 py-0.5 text-[11px] font-semibold text-on-surface-variant">
                          {item.kind === 'milestone' ? 'Milestone' : 'Change order'}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${severityPillClass(
                            item.severity,
                          )}`}
                        >
                          {item.ageDays === 0 ? 'Today' : `${item.ageDays}d waiting`}
                        </span>
                      </div>
                      <Link
                        href={`/dashboard/projects/${encodeURIComponent(item.projectId)}`}
                        className="mt-1 block truncate text-sm font-semibold text-on-surface hover:text-primary hover:underline"
                      >
                        {item.title}
                      </Link>
                      <p className="truncate text-xs text-on-surface-variant">
                        {item.projectTitle} · {item.clientName}
                        {item.daysDelta !== null && item.daysDelta !== 0
                          ? ` · ${item.daysDelta > 0 ? `+${item.daysDelta}` : item.daysDelta}d schedule`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-semibold tabular-nums text-on-surface">
                        {formatMoney({ amountMinor: item.amountMinor, currency: item.currency })}
                      </span>
                      {item.canRemind ? (
                        <SendReminderButton
                          endpoint={
                            item.kind === 'milestone'
                              ? `/api/v1/projects/${encodeURIComponent(item.projectId)}/milestones/${encodeURIComponent(item.id)}/remind`
                              : `/api/v1/projects/${encodeURIComponent(item.projectId)}/change-orders/${encodeURIComponent(item.id)}/remind`
                          }
                          itemLabel={item.title}
                          lastRemindedAt={item.lastRemindedAt}
                          onReminded={handleReminded}
                          onNotice={setNotice}
                          onError={setError}
                        />
                      ) : null}
                      <Link
                        href={`/dashboard/projects/${encodeURIComponent(item.projectId)}`}
                        className="rounded-lg border border-surface-highest px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                      >
                        View
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Action Queue 2: Approved & Unbilled Scope */}
          <section id="unbilled-approved" className="scroll-mt-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-lg font-bold text-on-surface">
                  Approved &amp; unbilled scope
                </h2>
                <p className="text-xs text-on-surface-variant">
                  Signed-off deliverables and approved change orders ready to convert into invoices.
                </p>
              </div>
              {overview.counts.unbilledApproved > overview.queues.unbilledApproved.length ? (
                <span className="text-xs font-medium text-on-surface-variant">
                  Showing {overview.queues.unbilledApproved.length} of{' '}
                  {overview.counts.unbilledApproved}
                </span>
              ) : null}
            </div>

            {overview.queues.unbilledApproved.length === 0 ? (
              <EmptyQueueCard message="All approved scope has been billed." />
            ) : (
              <div className="divide-y divide-surface-highest overflow-hidden rounded-2xl border border-surface-highest bg-surface-lowest">
                {overview.queues.unbilledApproved.map((item) => (
                  <div
                    key={`${item.kind}-${item.id}`}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-surface-container px-2 py-0.5 text-[11px] font-semibold text-on-surface-variant">
                          {item.kind === 'milestone' ? 'Milestone' : 'Change order'}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${severityPillClass(
                            item.severity,
                          )}`}
                        >
                          {item.ageDays === 0 ? 'Approved today' : `${item.ageDays}d unbilled`}
                        </span>
                      </div>
                      <Link
                        href={`/dashboard/projects/${encodeURIComponent(item.projectId)}`}
                        className="mt-1 block truncate text-sm font-semibold text-on-surface hover:text-primary hover:underline"
                      >
                        {item.title}
                      </Link>
                      <p className="truncate text-xs text-on-surface-variant">
                        {item.projectTitle} · {item.clientName} · Approved{' '}
                        {formatShortDate(item.approvedAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-semibold tabular-nums text-on-surface">
                        {formatMoney({ amountMinor: item.amountMinor, currency: item.currency })}
                      </span>
                      <Link
                        href={item.receiptHref}
                        className="rounded-lg border border-surface-highest px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                      >
                        Receipt
                      </Link>
                      <Link
                        href={`/dashboard/projects/${encodeURIComponent(item.projectId)}`}
                        className="rounded-lg bg-primary-tint px-3 py-1.5 text-xs font-semibold text-primary hover:bg-secondary-container"
                      >
                        Invoice
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Action Queue 3: Overdue Invoices */}
          <section id="overdue-invoices" className="scroll-mt-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-lg font-bold text-on-surface">
                  Overdue invoices
                </h2>
                <p className="text-xs text-on-surface-variant">
                  Sent invoices past their UTC due date, ordered oldest first.
                </p>
              </div>
              {overview.counts.overdueInvoices > overview.queues.overdueInvoices.length ? (
                <span className="text-xs font-medium text-on-surface-variant">
                  Showing {overview.queues.overdueInvoices.length} of{' '}
                  {overview.counts.overdueInvoices}
                </span>
              ) : null}
            </div>

            {overview.queues.overdueInvoices.length === 0 ? (
              <EmptyQueueCard message="No overdue invoices. Nice work staying on top of cash." />
            ) : (
              <div className="divide-y divide-surface-highest overflow-hidden rounded-2xl border border-surface-highest bg-surface-lowest">
                {overview.queues.overdueInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${severityPillClass(
                            inv.severity,
                          )}`}
                        >
                          {inv.daysOverdue > 0 ? `${inv.daysOverdue}d overdue` : 'Overdue'}
                        </span>
                        <span className="text-[11px] font-medium text-on-surface-variant">
                          {BUCKET_LABEL[inv.agingBucket]}
                        </span>
                      </div>
                      <Link
                        href={`/dashboard/invoices/${encodeURIComponent(inv.id)}`}
                        className="mt-1 block truncate text-sm font-semibold text-on-surface hover:text-primary hover:underline"
                      >
                        {inv.invoiceNumber} · {inv.clientName}
                      </Link>
                      <p className="truncate text-xs text-on-surface-variant">
                        {inv.projectTitle ?? 'Standalone invoice'}
                        {inv.dueDate ? ` · Due ${formatShortDate(inv.dueDate)}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-semibold tabular-nums text-on-surface">
                        {formatMoney({ amountMinor: inv.totalMinor, currency: inv.currency })}
                      </span>
                      {inv.canRemind ? (
                        <SendReminderButton
                          endpoint={`/api/v1/invoices/${encodeURIComponent(inv.id)}/remind`}
                          itemLabel={inv.invoiceNumber}
                          lastRemindedAt={inv.lastRemindedAt}
                          onReminded={handleReminded}
                          onNotice={setNotice}
                          onError={setError}
                        />
                      ) : null}
                      <Link
                        href={`/dashboard/invoices/${encodeURIComponent(inv.id)}`}
                        className="rounded-lg border border-surface-highest px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                      >
                        View
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
