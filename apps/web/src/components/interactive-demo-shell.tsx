'use client'

import {
  type DemoPortalAction,
  applyDemoPortalAction,
  createInitialDemoPortalState,
  getDemoInvoiceDetail,
  getDemoStepStatus,
  getDemoSummaries,
  getUnbilledApprovedItems,
} from '@/lib/demo-portal'
import { formatMoney, money } from '@hex/core/money'
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Link2,
  Plus,
  Receipt,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useState } from 'react'
import { PortalInvoiceView } from './portal-invoice-view'
import { type PortalDemoActions, PublicPortalView } from './public-portal-view'

type DemoTab = 'client' | 'agency'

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
  const [activeTab, setActiveTab] = useState<DemoTab>('client')
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null)
  const [copiedDemoLink, setCopiedDemoLink] = useState(false)

  // Quick change-order composer on the Agency tab
  const [coTitle, setCoTitle] = useState('')
  const [coDescription, setCoDescription] = useState('')
  const [coDollars, setCoDollars] = useState('1500')
  const [coDays, setCoDays] = useState('2')
  const [coError, setCoError] = useState<string | null>(null)
  const [coNotice, setCoNotice] = useState<string | null>(null)
  const [invoiceNotice, setInvoiceNotice] = useState<string | null>(null)

  const summaries = getDemoSummaries(state)
  const steps = getDemoStepStatus(state)
  const unbilled = getUnbilledApprovedItems(state)
  const currency = state.project.currency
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
    setActiveTab('client')
    setCoTitle('')
    setCoDescription('')
    setCoDollars('1500')
    setCoDays('2')
    setCoError(null)
    setCoNotice(null)
    setInvoiceNotice(null)
  }

  function switchTab(next: DemoTab) {
    setActiveTab(next)
    if (next === 'agency') {
      setActiveInvoiceId(null)
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function jumpToSection(sectionId: string) {
    setActiveTab('client')
    if (activeInvoiceId) {
      setActiveInvoiceId(null)
    }
    window.setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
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

  function handleCreateChangeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCoError(null)
    setCoNotice(null)

    const parsedDollars = Number(coDollars)
    if (!Number.isFinite(parsedDollars) || parsedDollars === 0) {
      setCoError('Enter a non-zero price adjustment in dollars.')
      return
    }
    const parsedDays = Number(coDays)
    if (!Number.isInteger(parsedDays)) {
      setCoError('Enter whole days for timeline impact.')
      return
    }

    const result = dispatch({
      type: 'CREATE_CHANGE_ORDER',
      title: coTitle,
      description: coDescription,
      amountDeltaMinor: Math.round(parsedDollars * 100),
      daysDelta: parsedDays,
    })
    if (!result.ok) {
      setCoError(result.error)
      return
    }

    setCoNotice(`Sent "${coTitle.trim()}" to the Client tab.`)
    setCoTitle('')
    setCoDescription('')
  }

  function handleIssueTriggeredInvoice() {
    setInvoiceNotice(null)
    const count = unbilled.milestones.length + unbilled.changeOrders.length
    const result = dispatch({ type: 'ISSUE_TRIGGERED_INVOICE' })
    if (result.ok) {
      setInvoiceNotice(
        `Issued a new invoice from ${count} approved ${count === 1 ? 'item' : 'items'} — it's now live on the Client tab.`,
      )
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
    <div className="min-h-screen overflow-x-clip bg-surface-low text-on-surface">
      {/* Persistent 2-tab demo switcher bar (hidden when printing invoice PDF) */}
      <div className="sticky top-0 z-40 border-b border-outline-variant/60 bg-surface-lowest/95 backdrop-blur-md print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary transition hover:bg-primary/15"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Hex demo
            </Link>

            <div
              role="tablist"
              aria-label="Demo perspective"
              className="inline-flex items-center rounded-lg border border-surface-highest bg-surface-low p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'agency'}
                onClick={() => switchTab('agency')}
                className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition-colors sm:px-3 sm:py-1.5 ${
                  activeTab === 'agency'
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                Agency tab
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'client'}
                onClick={() => switchTab('client')}
                className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition-colors sm:px-3 sm:py-1.5 ${
                  activeTab === 'client'
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Client tab
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden text-xs font-medium text-on-surface-variant lg:inline">
              $49/mo flat &middot; 0% fee
            </span>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-2.5 py-1 text-xs font-semibold text-on-surface-variant transition hover:bg-surface hover:text-on-surface sm:px-3 sm:py-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>

            <Link
              href="/signup"
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-on-primary transition hover:bg-primary-container sm:px-3.5 sm:py-1.5"
            >
              Start free trial
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {/* Contextual sub-bar explaining the active tab + 3-step checklist on Client tab */}
      <div className="border-b border-outline-variant/40 bg-surface px-4 py-2 print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
          {activeTab === 'client' ? (
            <>
              <p>
                <strong className="font-semibold text-on-surface">What your client sees</strong> via
                a zero-login link sent from Hex &middot;{' '}
                <span className="font-medium text-on-surface">$49/mo flat, 0% fee</span>
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <StepPill
                  index={1}
                  label="Approve CO"
                  done={steps.changeOrderDone}
                  active={steps.nextHighlight === 'change-order'}
                  onClick={() => jumpToSection('portal-change-orders')}
                />
                <StepPill
                  index={2}
                  label="Sign off"
                  done={steps.milestoneDone}
                  active={steps.nextHighlight === 'milestone'}
                  onClick={() => jumpToSection('portal-milestones')}
                />
                <StepPill
                  index={3}
                  label="Pay invoice"
                  done={steps.invoiceDone}
                  active={steps.nextHighlight === 'invoice'}
                  onClick={() => jumpToSection('portal-invoices')}
                />
              </div>
            </>
          ) : (
            <p>
              <strong className="font-semibold text-on-surface">
                Your agency studio workspace
              </strong>{' '}
              &mdash; send change orders and trigger invoices from approved items; everything syncs
              live with the Client tab.
            </p>
          )}
        </div>
      </div>

      {/* Completion banner */}
      {steps.allDone ? (
        <div className="border-b border-success/20 bg-success-container px-4 py-3 print:hidden">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-sm text-on-success-container lg:flex-nowrap">
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                All 3 steps complete &mdash; check the <strong>Agency tab</strong> to issue an
                invoice from approved items and inspect the audit trail.
              </span>
            </p>
            <Link
              href="/signup"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary transition hover:bg-primary-container"
            >
              Start free 14-day trial
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : null}

      {/* Main Content: Agency Tab OR Client Portal Tab */}
      {activeTab === 'agency' ? (
        <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-7 sm:px-6 sm:py-8">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                {state.workspace.name} &middot; Studio Dashboard
              </p>
              <h1 className="font-headline text-[26px] font-bold leading-tight tracking-[-0.5px] text-on-surface sm:text-[34px]">
                {state.project.title}
              </h1>
              <p className="text-sm text-on-surface-variant">
                Client: <span className="font-medium text-on-surface">{state.client.name}</span> (
                {state.client.company}) &middot; Demo sandbox (no DB or real charges)
              </p>
            </div>

            <button
              type="button"
              onClick={handleCopyDemoLink}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface transition hover:bg-surface"
            >
              {copiedDemoLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  Copied link
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy demo link
                </>
              )}
            </button>
          </header>

          {/* Agency KPI Bar (unified naming with Client tab) */}
          <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-surface-highest bg-surface-highest lg:grid-cols-4">
            <div className="flex min-w-0 flex-col gap-1 bg-surface-lowest px-4 py-4 sm:px-5">
              <span className="text-xs font-semibold text-on-surface-variant">Project total</span>
              <span className="truncate font-mono text-[18px] font-semibold tabular-nums text-on-surface sm:text-[20px]">
                {formatMoney(money(summaries.adjustedScopeMinor, currency))}
              </span>
              <span className="truncate font-mono text-[11px] tabular-nums text-on-surface-variant">
                Base {formatMoney(money(summaries.milestoneSummary.totalMinor, currency))}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 bg-surface-lowest px-4 py-4 sm:px-5">
              <span className="text-xs font-semibold text-on-surface-variant">Approved value</span>
              <span className="truncate font-mono text-[18px] font-semibold tabular-nums text-success sm:text-[20px]">
                {formatMoney(money(summaries.approvedValueMinor, currency))}
              </span>
              <span className="truncate text-[11px] text-on-surface-variant">
                Signed milestones &amp; COs
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 bg-surface-lowest px-4 py-4 sm:px-5">
              <span className="text-xs font-semibold text-on-surface-variant">Milestones</span>
              <span className="font-headline text-[20px] font-bold tabular-nums text-on-surface sm:text-[22px]">
                {summaries.milestoneSummary.signedOffCount} /{' '}
                {summaries.milestoneSummary.totalCount}
              </span>
              <span className="truncate text-[11px] text-on-surface-variant">
                Signed off by client
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 bg-surface-lowest px-4 py-4 sm:px-5">
              <span className="text-xs font-semibold text-on-surface-variant">
                Unbilled approved
              </span>
              <span className="truncate font-mono text-[18px] font-semibold tabular-nums text-primary sm:text-[20px]">
                {formatMoney(money(unbilled.totalMinor, currency))}
              </span>
              <span className="truncate text-[11px] text-on-surface-variant">Ready to invoice</span>
            </div>
          </section>

          <div className="grid min-w-0 gap-6 lg:grid-cols-12">
            {/* Left column: Client link + Triggered Invoice + Change Order form + Live Status */}
            <div className="min-w-0 space-y-6 lg:col-span-7">
              <section className="rounded-xl border border-primary/20 bg-primary-tint/50 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                  <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Client portal link shared from Hex
                </p>
                <p className="mt-0.5 break-all font-mono text-xs text-on-surface-variant">
                  hex.app/p/northstar-meridian
                </p>
                <p className="mt-1.5 text-xs text-on-surface-variant">
                  256-bit unguessable token &middot; rotate in 1 click if forwarded.
                </p>
              </section>

              {/* Triggered invoicing from approved items (zero double-billing) */}
              <section className="rounded-xl border border-surface-highest bg-surface-lowest p-5">
                <div className="mb-2 flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h2 className="font-headline text-base font-bold text-on-surface">
                    Triggered invoicing (zero double-billing)
                  </h2>
                </div>
                <p className="text-xs text-on-surface-variant">
                  Only signed-off milestones and approved change orders that have not been billed
                  yet can be invoiced.
                </p>

                {unbilled.totalMinor > 0 ? (
                  <div className="mt-3 space-y-3">
                    <ul className="divide-y divide-surface-highest rounded-lg border border-surface-highest bg-surface px-3 text-xs">
                      {unbilled.milestones.map((ms) => (
                        <li key={ms.id} className="flex items-center justify-between gap-2 py-2">
                          <span className="truncate font-medium text-on-surface">{ms.title}</span>
                          <span className="shrink-0 font-mono tabular-nums text-on-surface">
                            {formatMoney(money(ms.amountMinor, ms.currency))}
                          </span>
                        </li>
                      ))}
                      {unbilled.changeOrders.map((co) => (
                        <li key={co.id} className="flex items-center justify-between gap-2 py-2">
                          <span className="truncate font-medium text-on-surface">{co.title}</span>
                          <span className="shrink-0 font-mono tabular-nums text-on-surface">
                            +{formatMoney(money(co.amountDeltaMinor, co.currency))}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={handleIssueTriggeredInvoice}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition hover:bg-primary-container"
                    >
                      <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                      Issue invoice for {formatMoney(money(unbilled.totalMinor, currency))}
                    </button>
                  </div>
                ) : (
                  <p className="mt-3 rounded-lg bg-surface-low px-3 py-2 text-xs text-on-surface-variant">
                    All currently approved work is already invoiced. Approve the CO or sign off
                    Milestone #2 on the Client tab to unlock a new invoice here.
                  </p>
                )}

                {invoiceNotice ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-success-container px-3 py-2 text-xs font-medium text-on-success-container">
                    <span>{invoiceNotice}</span>
                    <button
                      type="button"
                      onClick={() => jumpToSection('portal-invoices')}
                      className="shrink-0 font-semibold underline"
                    >
                      Pay on Client tab →
                    </button>
                  </div>
                ) : null}
              </section>

              {/* Interactive 30-sec Change Order creator */}
              <section className="rounded-xl border border-surface-highest bg-surface-lowest p-5">
                <div className="mb-2 flex items-center gap-2">
                  <Plus className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h2 className="font-headline text-base font-bold text-on-surface">
                    Try sending a change order
                  </h2>
                </div>
                <p className="mb-4 text-xs text-on-surface-variant">
                  Draft a scope change here and it immediately appears on the{' '}
                  <strong>Client tab</strong> for approval.
                </p>

                <form onSubmit={handleCreateChangeOrder} className="space-y-3">
                  <div>
                    <label
                      htmlFor="demo-co-title"
                      className="mb-1 block text-xs font-semibold text-on-surface-variant"
                    >
                      Scope request title
                    </label>
                    <input
                      id="demo-co-title"
                      type="text"
                      value={coTitle}
                      onChange={(e) => setCoTitle(e.target.value)}
                      placeholder="e.g., Add Spanish language landing page"
                      className="w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="demo-co-description"
                      className="mb-1 block text-xs font-semibold text-on-surface-variant"
                    >
                      Scope details (optional)
                    </label>
                    <textarea
                      id="demo-co-description"
                      rows={2}
                      value={coDescription}
                      onChange={(e) => setCoDescription(e.target.value)}
                      placeholder="Paste context from Slack or explain what's included..."
                      className="w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="demo-co-dollars"
                        className="mb-1 block text-xs font-semibold text-on-surface-variant"
                      >
                        Price delta (USD)
                      </label>
                      <input
                        id="demo-co-dollars"
                        type="number"
                        step="50"
                        value={coDollars}
                        onChange={(e) => setCoDollars(e.target.value)}
                        className="w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="demo-co-days"
                        className="mb-1 block text-xs font-semibold text-on-surface-variant"
                      >
                        Timeline (days)
                      </label>
                      <input
                        id="demo-co-days"
                        type="number"
                        step="1"
                        value={coDays}
                        onChange={(e) => setCoDays(e.target.value)}
                        className="w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  {coError ? (
                    <p
                      role="alert"
                      className="rounded-lg bg-danger-container px-3 py-2 text-xs font-medium text-on-danger-container"
                    >
                      {coError}
                    </p>
                  ) : null}

                  {coNotice ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-success-container px-3 py-2 text-xs font-medium text-on-success-container">
                      <span>{coNotice}</span>
                      <button
                        type="button"
                        onClick={() => jumpToSection('portal-change-orders')}
                        className="shrink-0 font-semibold underline"
                      >
                        Review on Client tab →
                      </button>
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition hover:bg-primary-container"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    Send to Client tab
                  </button>
                </form>
              </section>

              {/* Live status snapshot (Milestones + Change Orders + Invoices) */}
              <section className="rounded-xl border border-surface-highest bg-surface-lowest p-5">
                <h2 className="mb-3 font-headline text-base font-bold text-on-surface">
                  Live project status
                </h2>
                <div className="space-y-4 text-xs">
                  <div>
                    <p className="mb-1.5 font-semibold uppercase tracking-wide text-on-surface-variant">
                      Milestones
                    </p>
                    <ul className="divide-y divide-surface-highest">
                      {state.milestones.map((ms) => (
                        <li key={ms.id} className="flex items-center justify-between gap-2 py-2">
                          <span className="min-w-0 truncate font-medium text-on-surface">
                            {ms.title}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="font-mono tabular-nums text-on-surface-variant">
                              {formatMoney(money(ms.amountMinor, ms.currency))}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold capitalize ${
                                ms.status === 'signed_off'
                                  ? 'bg-success-container text-on-success-container'
                                  : 'bg-surface-container text-on-surface-variant'
                              }`}
                            >
                              {ms.status.replaceAll('_', ' ')}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <p className="mb-1.5 font-semibold uppercase tracking-wide text-on-surface-variant">
                      Change orders
                    </p>
                    <ul className="divide-y divide-surface-highest">
                      {state.changeOrders.map((co) => (
                        <li key={co.id} className="py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0 truncate font-medium text-on-surface">
                              {co.title}
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span className="font-mono tabular-nums text-on-surface-variant">
                                {co.amountDeltaMinor >= 0 ? '+' : ''}
                                {formatMoney(money(co.amountDeltaMinor, co.currency))}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 font-semibold capitalize ${
                                  co.status === 'approved'
                                    ? 'bg-success-container text-on-success-container'
                                    : co.status === 'declined'
                                      ? 'bg-danger-container text-on-danger-container'
                                      : 'bg-surface-container text-on-surface-variant'
                                }`}
                              >
                                {co.status === 'sent' ? 'Pending' : co.status}
                              </span>
                            </span>
                          </div>
                          {co.status === 'declined' && co.declineNote ? (
                            <p className="mt-1 break-words text-[11px] text-danger">
                              Reason: &ldquo;{co.declineNote}&rdquo;
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <p className="mb-1.5 font-semibold uppercase tracking-wide text-on-surface-variant">
                      Invoices
                    </p>
                    <ul className="divide-y divide-surface-highest">
                      {state.invoices.map((inv) => (
                        <li key={inv.id} className="flex items-center justify-between gap-2 py-2">
                          <span className="font-mono font-semibold text-on-surface">
                            {inv.invoiceNumber}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="font-mono tabular-nums text-on-surface-variant">
                              {formatMoney(money(inv.totalMinor, inv.currency))}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold capitalize ${
                                inv.status === 'paid'
                                  ? 'bg-success-container text-on-success-container'
                                  : 'bg-surface-container text-on-surface-variant'
                              }`}
                            >
                              {inv.status}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
            </div>

            {/* Right column: Immutable Audit Trail */}
            <section className="h-fit min-w-0 rounded-xl border border-surface-highest bg-surface-lowest p-5 lg:col-span-5">
              <h2 className="font-headline text-base font-bold text-on-surface">
                Immutable audit log ({state.auditLog.length})
              </h2>
              <p className="mt-0.5 text-xs text-on-surface-variant">
                Every action taken on either tab is recorded here with timestamps and notes.
              </p>

              <ol className="mt-4 space-y-2.5">
                {state.auditLog.map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-xl border border-surface-highest bg-surface p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 break-words text-xs font-semibold text-on-surface">
                        {entry.label}
                      </p>
                      {entry.amountMinor !== undefined ? (
                        <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-primary">
                          {formatMoney(money(entry.amountMinor, currency))}
                        </span>
                      ) : null}
                    </div>
                    {entry.detailNote ? (
                      <p className="mt-1 break-words rounded-md bg-surface-low px-2 py-1 text-[11px] text-on-surface-variant">
                        &ldquo;{entry.detailNote}&rdquo;
                      </p>
                    ) : null}
                    <p className="mt-1 text-[11px] text-on-surface-variant">
                      {entry.actorName} &middot; {formatAuditTimestamp(entry.timestamp)}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </main>
      ) : activeInvoiceDetail ? (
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
    </div>
  )
}
