'use client'

import {
  type DemoPortalAction,
  applyDemoPortalAction,
  createInitialDemoPortalState,
  getDemoInvoiceDetail,
  getDemoStepStatus,
  getDemoSummaries,
} from '@/lib/demo-portal'
import { formatMoney, money } from '@hex/core/money'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Link2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { PortalInvoiceView } from './portal-invoice-view'
import { type PortalDemoActions, PublicPortalView } from './public-portal-view'

const AUDIT_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
})

function formatAuditTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${AUDIT_TIME_FORMATTER.format(date)} UTC`
}

function StepPill({
  index,
  label,
  done,
  active,
  onClick,
}: {
  index: number
  label: string
  done: boolean
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
        done
          ? 'bg-success-container text-on-success-container hover:opacity-90'
          : active
            ? 'bg-primary-tint font-semibold text-primary ring-1 ring-primary/25 hover:bg-primary-tint/80'
            : 'bg-surface-container text-on-surface-variant hover:bg-surface-highest hover:text-on-surface'
      }`}
    >
      {done ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
            active ? 'bg-primary text-on-primary' : 'bg-surface-highest text-on-surface-variant'
          }`}
        >
          {index}
        </span>
      )}
      {label}
    </button>
  )
}

export function InteractiveDemoShell() {
  const [state, setState] = useState(createInitialDemoPortalState)
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null)
  const [agencyOpen, setAgencyOpen] = useState(false)
  const [copiedDemoLink, setCopiedDemoLink] = useState(false)

  const summaries = getDemoSummaries(state)
  const steps = getDemoStepStatus(state)
  const paidInvoicesCount = state.invoices.filter((inv) => inv.status === 'paid').length
  const activeInvoiceDetail = activeInvoiceId ? getDemoInvoiceDetail(state, activeInvoiceId) : null

  function dispatch(action: DemoPortalAction): { ok: true } | { ok: false; error: string } {
    const result = applyDemoPortalAction(state, action)
    if (!result.ok) {
      return result
    }
    setState(result.state)
    return { ok: true }
  }

  function handleReset() {
    setState(createInitialDemoPortalState())
    setActiveInvoiceId(null)
    setAgencyOpen(false)
  }

  function jumpToSection(sectionId: string) {
    if (activeInvoiceId) {
      setActiveInvoiceId(null)
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 60)
      return
    }
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function handleCopyDemoLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopiedDemoLink(true)
      window.setTimeout(() => setCopiedDemoLink(false), 2000)
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  const demoActions: PortalDemoActions = {
    onSignOffMilestone: (milestoneId, signerName) =>
      dispatch({ type: 'SIGN_OFF_MILESTONE', milestoneId, signerName }),
    onRequestRevision: (milestoneId, signerName, note) =>
      dispatch({ type: 'REQUEST_MILESTONE_REVISION', milestoneId, signerName, note }),
    onApproveChangeOrder: (changeOrderId, signerName) =>
      dispatch({ type: 'APPROVE_CHANGE_ORDER', changeOrderId, signerName }),
    onDeclineChangeOrder: (changeOrderId, signerName, note) =>
      dispatch({ type: 'DECLINE_CHANGE_ORDER', changeOrderId, signerName, note }),
    onOpenInvoice: (invoiceId) => {
      setActiveInvoiceId(invoiceId)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    onPayInvoice: (invoiceId) => dispatch({ type: 'PAY_INVOICE', invoiceId }),
  }

  return (
    <div className="min-h-screen bg-surface-low text-on-surface">
      {/* Persistent guided demo bar (hidden when printing invoice PDF) */}
      <div className="sticky top-0 z-40 border-b border-outline-variant/60 bg-surface-lowest/95 backdrop-blur-md print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-on-primary transition hover:bg-primary-container"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Interactive demo
            </Link>

            <div className="hidden items-center gap-1.5 md:flex">
              <StepPill
                index={1}
                label="Approve change order"
                done={steps.changeOrderDone}
                active={steps.nextHighlight === 'change-order'}
                onClick={() => jumpToSection('portal-change-orders')}
              />
              <StepPill
                index={2}
                label="Sign off milestone"
                done={steps.milestoneDone}
                active={steps.nextHighlight === 'milestone'}
                onClick={() => jumpToSection('portal-milestones')}
              />
              <StepPill
                index={3}
                label="Simulate payment"
                done={steps.invoiceDone}
                active={steps.nextHighlight === 'invoice'}
                onClick={() => jumpToSection('portal-invoices')}
              />
            </div>

            <span className="text-xs font-medium text-on-surface-variant md:hidden">
              {steps.completedCount}/3 steps done
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAgencyOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-on-surface transition hover:bg-surface"
            >
              <ClipboardList className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Agency view ({state.auditLog.length})
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-on-surface-variant transition hover:bg-surface hover:text-on-surface"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>

            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary transition hover:bg-primary-container"
            >
              Start free trial
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {/* Clear framing strip explaining agency workspace -> client portal link */}
      <div className="border-b border-outline-variant/40 bg-surface px-4 py-2 print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
          <p>
            <strong className="font-semibold text-on-surface">
              Previewing what your client sees.
            </strong>{' '}
            Your studio manages projects, milestones, change orders, and invoices inside Hex, then
            shares this one zero-login link.
          </p>
          <button
            type="button"
            onClick={() => setAgencyOpen(true)}
            className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary transition hover:underline"
          >
            See agency view
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Completion banner */}
      {steps.allDone ? (
        <div className="border-b border-success/20 bg-success-container px-4 py-3 print:hidden">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-sm text-on-success-container lg:flex-nowrap">
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                All 3 steps complete — your studio dashboard records a timestamped audit trail for
                every approval, scope change, and payment.
              </span>
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAgencyOpen(true)}
                className="whitespace-nowrap rounded-lg border border-success/30 bg-white/70 px-3 py-1.5 text-xs font-semibold text-on-success-container transition hover:bg-white"
              >
                See agency view
              </button>
              <Link
                href="/signup"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary transition hover:bg-primary-container"
              >
                Start free 14-day trial
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main real Hex portal / invoice UI */}
      {activeInvoiceDetail ? (
        <PortalInvoiceView
          token="demo"
          detail={activeInvoiceDetail}
          demoNotice
          onBack={() => setActiveInvoiceId(null)}
          onSimulatePay={() => {
            dispatch({ type: 'PAY_INVOICE', invoiceId: activeInvoiceDetail.invoice.id })
          }}
        />
      ) : (
        <PublicPortalView
          initialWorkspace={state.workspace}
          initialProject={state.project}
          initialClient={state.client}
          onlinePaymentsEnabled
          initialMilestones={state.milestones}
          initialSummary={summaries.milestoneSummary}
          initialChangeOrders={state.changeOrders}
          initialChangeOrderSummary={summaries.changeOrderSummary}
          initialInvoices={state.invoices}
          demoActions={demoActions}
          highlightedTarget={steps.nextHighlight}
        />
      )}

      {/* Agency View & Live Audit Log Slide-Over Drawer */}
      {agencyOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-on-surface/40 backdrop-blur-[1px] print:hidden">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="demo-agency-drawer-title"
            className="m-0 ml-auto flex h-full w-full max-w-md flex-col border-0 border-l border-surface-highest bg-surface-lowest p-0 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-surface-highest px-5 py-4">
              <div>
                <h2
                  id="demo-agency-drawer-title"
                  className="font-headline text-base font-bold text-on-surface"
                >
                  Northstar Studio &mdash; Agency view
                </h2>
                <p className="mt-0.5 text-xs text-on-surface-variant">
                  Inside your Hex workspace, every client action updates your totals and immutable
                  audit trail automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAgencyOpen(false)}
                aria-label="Close agency view"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {/* Live Studio KPI Snapshot */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-surface-highest bg-surface p-3">
                  <p className="text-[11px] font-medium text-on-surface-variant">Project total</p>
                  <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-on-surface">
                    {formatMoney(money(summaries.adjustedScopeMinor, state.project.currency))}
                  </p>
                </div>
                <div className="rounded-xl border border-surface-highest bg-surface p-3">
                  <p className="text-[11px] font-medium text-on-surface-variant">Approved value</p>
                  <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-success">
                    {formatMoney(money(summaries.approvedValueMinor, state.project.currency))}
                  </p>
                </div>
                <div className="rounded-xl border border-surface-highest bg-surface p-3">
                  <p className="text-[11px] font-medium text-on-surface-variant">Milestones</p>
                  <p className="mt-0.5 font-headline text-base font-bold tabular-nums text-on-surface">
                    {summaries.milestoneSummary.signedOffCount} /{' '}
                    {summaries.milestoneSummary.totalCount} signed
                  </p>
                </div>
                <div className="rounded-xl border border-surface-highest bg-surface p-3">
                  <p className="text-[11px] font-medium text-on-surface-variant">Invoices paid</p>
                  <p className="mt-0.5 font-headline text-base font-bold tabular-nums text-on-surface">
                    {paidInvoicesCount} / {state.invoices.length}
                  </p>
                </div>
              </div>

              {/* Generated client link explanation */}
              <div className="rounded-xl border border-primary/20 bg-primary-tint/50 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Client portal link shared from Hex
                </p>
                <p className="mt-1 font-mono text-[11px] text-on-surface-variant">
                  hex.app/p/northstar-meridian
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-on-surface-variant">
                  Your studio sets up milestones, sends change orders, and triggers Stripe invoices
                  &mdash; then sends this single link to your client.
                </p>
              </div>

              {/* Immutable audit trail */}
              <div>
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  Immutable audit log ({state.auditLog.length})
                </h3>
                <ol className="space-y-2.5">
                  {state.auditLog.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-xl border border-surface-highest bg-surface p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-on-surface">{entry.label}</p>
                        {entry.amountMinor !== undefined ? (
                          <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-primary">
                            {formatMoney(money(entry.amountMinor, state.project.currency))}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[11px] text-on-surface-variant">
                        {entry.actorName} &middot; {formatAuditTimestamp(entry.timestamp)}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-surface-highest bg-surface p-4">
              <Link
                href="/signup"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary transition hover:bg-primary-container"
              >
                Create your studio workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={handleCopyDemoLink}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-xs font-semibold text-on-surface-variant transition hover:bg-surface-container hover:text-on-surface"
              >
                {copiedDemoLink ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                    Copied demo link
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy demo link to share
                  </>
                )}
              </button>
            </div>
          </dialog>
        </div>
      ) : null}
    </div>
  )
}
