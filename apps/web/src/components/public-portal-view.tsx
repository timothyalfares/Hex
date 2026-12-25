'use client'

import {
  type ChangeOrderSummary,
  computeAdjustedScopeTotal,
  computeChangeOrderSummary,
} from '@hex/core/change-orders'
import { getReadableContrastColor } from '@hex/core/color'
import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import { type MilestoneSummary, computeMilestoneSummary } from '@hex/core/projects'
import type {
  ChangeOrderStatus,
  InvoiceStatus,
  MilestoneStatus,
  ProjectStatus,
} from '@hex/core/states'
import { hasControlChars } from '@hex/core/validation'
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Lock,
  MessageSquare,
  Minus,
  PenLine,
  Printer,
  X,
  XCircle,
} from 'lucide-react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { DeliverableLinkPill } from './deliverable-link-pill'
import { INVOICE_STATUS_STYLES } from './invoices-list'
import { formatDaysDelta, formatSignedDelta } from './project-change-orders'
import { StudioLogoMark } from './studio-logo-mark'

export interface SerializedPortalWorkspace {
  name: string
  brandColor: string
  logo?: string | null
}

export interface SerializedPortalProject {
  title: string
  description: string | null
  status: Exclude<ProjectStatus, 'archived'>
  currency: CurrencyCode
}

export interface SerializedPortalClient {
  name: string
  company: string | null
}

export interface SerializedPortalMilestone {
  id: string
  title: string
  description: string | null
  deliverableUrl?: string | null
  deliverableLabel?: string | null
  dueDate: string | null
  amountMinor: number
  currency: CurrencyCode
  sortOrder: number
  status: MilestoneStatus
  signedOffAt: string | null
  signedOffBy: string | null
  revisionNote: string | null
  revisionRequestedAt: string | null
}

export interface SerializedPortalChangeOrder {
  id: string
  title: string
  description: string | null
  deliverableUrl?: string | null
  deliverableLabel?: string | null
  amountDeltaMinor: number
  currency: CurrencyCode
  daysDelta: number
  status: Exclude<ChangeOrderStatus, 'draft'>
  sentAt: string | null
  approvedAt: string | null
  approvedBy: string | null
  declinedAt: string | null
  declinedBy: string | null
  declineNote: string | null
}

export interface SerializedPortalInvoice {
  id: string
  invoiceNumber: string
  status: Exclude<InvoiceStatus, 'draft'>
  currency: CurrencyCode
  subtotalMinor: number
  taxRateBps: number
  taxMinor: number
  totalMinor: number
  dueDate: string | null
  issuedAt: string | null
  paidAt: string | null
  voidedAt: string | null
}

export interface PortalDemoResult {
  ok: true
}

export interface PortalDemoError {
  ok: false
  error: string
}

export interface PortalDemoActions {
  onSignOffMilestone: (
    milestoneId: string,
    signerName: string,
  ) => PortalDemoResult | PortalDemoError
  onRequestRevision: (
    milestoneId: string,
    signerName: string,
    note: string,
  ) => PortalDemoResult | PortalDemoError
  onApproveChangeOrder: (
    changeOrderId: string,
    signerName: string,
  ) => PortalDemoResult | PortalDemoError
  onDeclineChangeOrder: (
    changeOrderId: string,
    signerName: string,
    note: string | null,
  ) => PortalDemoResult | PortalDemoError
  onOpenInvoice: (invoiceId: string) => void
  onPayInvoice: (invoiceId: string) => PortalDemoResult | PortalDemoError
}

interface PublicPortalViewProps {
  initialWorkspace: SerializedPortalWorkspace
  initialProject: SerializedPortalProject
  initialClient: SerializedPortalClient
  onlinePaymentsEnabled?: boolean
  initialMilestones: SerializedPortalMilestone[]
  initialSummary: MilestoneSummary
  initialChangeOrders: SerializedPortalChangeOrder[]
  initialChangeOrderSummary: ChangeOrderSummary
  initialInvoices: SerializedPortalInvoice[]
  /** Optional in-browser callbacks used by `/demo` (never hits `/api/*` or Stripe when set). */
  demoActions?: PortalDemoActions
  /** Subtle focus ring nudging the next guided step in `/demo`. */
  highlightedTarget?: 'change-order' | 'milestone' | 'invoice' | null
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

const PROJECT_STATUS_LABELS: Record<Exclude<ProjectStatus, 'archived'>, string> = {
  inquiry: 'Inquiry',
  proposal: 'Proposal',
  active: 'Active',
  completed: 'Completed',
}

const MILESTONE_STATUS_STYLES: Record<
  MilestoneStatus,
  { label: string; badge: string; dot: string }
> = {
  pending: {
    label: 'Pending',
    badge: 'bg-surface-high text-on-surface-variant',
    dot: 'bg-outline',
  },
  in_progress: {
    label: 'In progress',
    badge: 'bg-primary-tint text-primary',
    dot: 'bg-primary',
  },
  ready_for_review: {
    label: 'Ready for review',
    badge: 'bg-warning-container text-on-warning-container',
    dot: 'bg-warning',
  },
  signed_off: {
    label: 'Signed off',
    badge: 'bg-success-container text-on-success-container',
    dot: 'bg-success',
  },
}

const CHANGE_ORDER_STATUS_STYLES: Record<
  Exclude<ChangeOrderStatus, 'draft'>,
  { label: string; badge: string; dot: string }
> = {
  sent: {
    label: 'Awaiting approval',
    badge: 'bg-warning-container text-on-warning-container',
    dot: 'bg-warning',
  },
  approved: {
    label: 'Approved',
    badge: 'bg-success-container text-on-success-container',
    dot: 'bg-success',
  },
  declined: {
    label: 'Declined',
    badge: 'bg-danger-container text-on-danger-container',
    dot: 'bg-danger',
  },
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

function normalizeMilestone(item: SerializedPortalMilestone): SerializedPortalMilestone {
  return {
    ...item,
    dueDate: item.dueDate ? item.dueDate.slice(0, 10) : null,
  }
}

function normalizeInvoice(item: SerializedPortalInvoice): SerializedPortalInvoice {
  return {
    ...item,
    dueDate: item.dueDate ? item.dueDate.slice(0, 10) : null,
  }
}

type ActiveModal =
  | { kind: 'sign-off'; milestone: SerializedPortalMilestone }
  | { kind: 'request-changes'; milestone: SerializedPortalMilestone }
  | { kind: 'approve-co'; changeOrder: SerializedPortalChangeOrder }
  | { kind: 'decline-co'; changeOrder: SerializedPortalChangeOrder }
  | null

export function PublicPortalView({
  initialWorkspace,
  initialProject,
  initialClient,
  onlinePaymentsEnabled = false,
  initialMilestones,
  initialSummary,
  initialChangeOrders,
  initialChangeOrderSummary,
  initialInvoices,
  demoActions,
  highlightedTarget = null,
}: PublicPortalViewProps) {
  const params = useParams<{ token: string }>()
  const router = useRouter()
  const token = typeof params.token === 'string' ? params.token : ''
  const nameInputRef = useRef<HTMLInputElement>(null)

  const [workspaceState, setWorkspace] = useState<SerializedPortalWorkspace>(initialWorkspace)
  const [projectState, setProject] = useState<SerializedPortalProject>(initialProject)
  const [clientState, setClient] = useState<SerializedPortalClient>(initialClient)
  const [milestonesState, setMilestones] = useState<SerializedPortalMilestone[]>(initialMilestones)
  const [summaryState, setSummary] = useState<MilestoneSummary>(initialSummary)
  const [changeOrdersState, setChangeOrders] =
    useState<SerializedPortalChangeOrder[]>(initialChangeOrders)
  const [changeOrderSummaryState, setChangeOrderSummary] =
    useState<ChangeOrderSummary>(initialChangeOrderSummary)
  const [invoicesState, setInvoices] = useState<SerializedPortalInvoice[]>(initialInvoices)

  const workspace = demoActions ? initialWorkspace : workspaceState
  const project = demoActions ? initialProject : projectState
  const client = demoActions ? initialClient : clientState
  const milestones = demoActions ? initialMilestones : milestonesState
  const summary = demoActions ? initialSummary : summaryState
  const changeOrders = demoActions ? initialChangeOrders : changeOrdersState
  const changeOrderSummary = demoActions ? initialChangeOrderSummary : changeOrderSummaryState
  const invoices = demoActions ? initialInvoices : invoicesState
  const [payingInvoiceId, setPayingInvoiceId] = useState<string | null>(null)

  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [activeModal, setActiveModal] = useState<ActiveModal>(null)
  const [signerName, setSignerName] = useState('')
  const [authorizedChecked, setAuthorizedChecked] = useState(false)
  const [revisionNote, setRevisionNote] = useState('')
  const [declineNote, setDeclineNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  const safeBrandColor = HEX_COLOR_RE.test(workspace.brandColor) ? workspace.brandColor : '#003441'
  const brandFg = getReadableContrastColor(safeBrandColor)
  const isLightText = brandFg === '#ffffff'
  const headerChipClass = isLightText ? 'bg-white/15 text-white' : 'bg-slate-900/10 text-slate-900'
  const headerMutedClass = isLightText ? 'text-white/80' : 'text-slate-900/75'

  const canActOnMilestones = project.status === 'active'

  useEffect(() => {
    const paymentParam = new URLSearchParams(window.location.search).get('payment')
    if (paymentParam === 'success') {
      setNotice('Payment submitted. Your invoice status updates automatically once confirmed.')
    } else if (paymentParam === 'cancelled') {
      setNotice('Checkout was cancelled. You can complete payment anytime below.')
    }
  }, [])

  useEffect(() => {
    if (!activeModal) return

    nameInputRef.current?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !submitting) {
        setActiveModal(null)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeModal, submitting])

  async function refreshPortal() {
    if (!token) return
    try {
      const res = await fetch(`/api/public/portal/${encodeURIComponent(token)}`, {
        cache: 'no-store',
      })
      if (res.status === 404) {
        router.refresh()
        return
      }
      if (!res.ok) return
      const body = (await res.json().catch(() => null)) as {
        workspace?: SerializedPortalWorkspace
        project?: SerializedPortalProject
        client?: SerializedPortalClient
        milestones?: SerializedPortalMilestone[]
        summary?: MilestoneSummary
        changeOrders?: SerializedPortalChangeOrder[]
        changeOrderSummary?: ChangeOrderSummary
        invoices?: SerializedPortalInvoice[]
      } | null
      if (
        !body?.workspace ||
        !body.project ||
        !body.client ||
        !body.milestones ||
        !body.summary ||
        !body.changeOrders ||
        !body.changeOrderSummary ||
        !body.invoices
      ) {
        return
      }
      setWorkspace(body.workspace)
      setProject(body.project)
      setClient(body.client)
      setMilestones(body.milestones.map(normalizeMilestone))
      setSummary(body.summary)
      setChangeOrders(body.changeOrders)
      setChangeOrderSummary(body.changeOrderSummary)
      setInvoices(body.invoices.map(normalizeInvoice))
    } catch {
      // Keep current rendered state if background refresh fails
    }
  }

  function openSignOffModal(milestone: SerializedPortalMilestone) {
    setError(null)
    setNotice(null)
    setModalError(null)
    setSignerName('')
    setAuthorizedChecked(false)
    setActiveModal({ kind: 'sign-off', milestone })
  }

  function openRequestChangesModal(milestone: SerializedPortalMilestone) {
    setError(null)
    setNotice(null)
    setModalError(null)
    setSignerName('')
    setRevisionNote('')
    setActiveModal({ kind: 'request-changes', milestone })
  }

  function openApproveChangeOrderModal(changeOrder: SerializedPortalChangeOrder) {
    setError(null)
    setNotice(null)
    setModalError(null)
    setSignerName('')
    setAuthorizedChecked(false)
    setActiveModal({ kind: 'approve-co', changeOrder })
  }

  function openDeclineChangeOrderModal(changeOrder: SerializedPortalChangeOrder) {
    setError(null)
    setNotice(null)
    setModalError(null)
    setSignerName('')
    setDeclineNote('')
    setActiveModal({ kind: 'decline-co', changeOrder })
  }

  function validateSignerName(raw: string): string | null {
    const trimmed = raw.trim()
    if (trimmed.length < 2 || trimmed.length > 120) {
      return 'Full name must be between 2 and 120 characters.'
    }
    if (hasControlChars(trimmed)) {
      return 'Full name must be a single line without control characters.'
    }
    return null
  }

  async function handleSignOffSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!activeModal || activeModal.kind !== 'sign-off') return

    const nameErr = validateSignerName(signerName)
    if (nameErr) {
      setModalError(nameErr)
      return
    }
    if (!authorizedChecked) {
      setModalError('Please confirm you are authorized to approve.')
      return
    }

    if (demoActions) {
      const result = demoActions.onSignOffMilestone(activeModal.milestone.id, signerName.trim())
      if (!result.ok) {
        setModalError(result.error)
        return
      }
      setActiveModal(null)
      setNotice(`"${activeModal.milestone.title}" has been approved and signed off.`)
      return
    }

    setSubmitting(true)
    setModalError(null)
    try {
      const url = `/api/public/portal/${encodeURIComponent(token)}/milestones/${activeModal.milestone.id}/sign-off`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signerName: signerName.trim(), authorized: true }),
      })
      const body = (await res.json().catch(() => null)) as {
        milestone?: SerializedPortalMilestone
        error?: { message?: string }
      } | null

      if (!res.ok || !body?.milestone) {
        if (res.status === 404) {
          setActiveModal(null)
          setError(body?.error?.message ?? 'This client portal link is no longer active.')
          router.refresh()
          return
        }
        setModalError(body?.error?.message ?? 'Could not sign off this milestone.')
        if (res.status === 409) {
          await refreshPortal()
        }
        return
      }

      const updated = normalizeMilestone(body.milestone)
      const nextMilestones = milestones.map((item) => (item.id === updated.id ? updated : item))
      setMilestones(nextMilestones)
      setSummary(computeMilestoneSummary(nextMilestones, project.currency))
      setActiveModal(null)
      setNotice(`"${updated.title}" has been approved and signed off.`)
    } catch {
      setModalError('Failed to submit sign-off. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRequestChangesSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!activeModal || activeModal.kind !== 'request-changes') return

    const nameErr = validateSignerName(signerName)
    if (nameErr) {
      setModalError(nameErr)
      return
    }

    const trimmedNote = revisionNote.trim()
    if (trimmedNote.length < 5 || trimmedNote.length > 1000) {
      setModalError('Revision notes must be between 5 and 1000 characters.')
      return
    }

    if (demoActions) {
      const result = demoActions.onRequestRevision(
        activeModal.milestone.id,
        signerName.trim(),
        trimmedNote,
      )
      if (!result.ok) {
        setModalError(result.error)
        return
      }
      setActiveModal(null)
      setNotice(`Change request sent for "${activeModal.milestone.title}".`)
      return
    }

    setSubmitting(true)
    setModalError(null)
    try {
      const url = `/api/public/portal/${encodeURIComponent(token)}/milestones/${activeModal.milestone.id}/request-changes`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          signerName: signerName.trim(),
          note: trimmedNote,
        }),
      })
      const body = (await res.json().catch(() => null)) as {
        milestone?: SerializedPortalMilestone
        error?: { message?: string }
      } | null

      if (!res.ok || !body?.milestone) {
        if (res.status === 404) {
          setActiveModal(null)
          setError(body?.error?.message ?? 'This client portal link is no longer active.')
          router.refresh()
          return
        }
        setModalError(body?.error?.message ?? 'Could not submit change request.')
        if (res.status === 409) {
          await refreshPortal()
        }
        return
      }

      const updated = normalizeMilestone(body.milestone)
      const nextMilestones = milestones.map((item) => (item.id === updated.id ? updated : item))
      setMilestones(nextMilestones)
      setSummary(computeMilestoneSummary(nextMilestones, project.currency))
      setActiveModal(null)
      setNotice(`Change request sent for "${updated.title}".`)
    } catch {
      setModalError('Failed to submit change request. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleApproveChangeOrderSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!activeModal || activeModal.kind !== 'approve-co') return

    const nameErr = validateSignerName(signerName)
    if (nameErr) {
      setModalError(nameErr)
      return
    }
    if (!authorizedChecked) {
      setModalError('Please confirm you are authorized to approve.')
      return
    }

    if (demoActions) {
      const result = demoActions.onApproveChangeOrder(activeModal.changeOrder.id, signerName.trim())
      if (!result.ok) {
        setModalError(result.error)
        return
      }
      setActiveModal(null)
      setNotice(`Change order "${activeModal.changeOrder.title}" has been approved.`)
      return
    }

    setSubmitting(true)
    setModalError(null)
    try {
      const url = `/api/public/portal/${encodeURIComponent(token)}/change-orders/${activeModal.changeOrder.id}/approve`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signerName: signerName.trim(), authorized: true }),
      })
      const body = (await res.json().catch(() => null)) as {
        changeOrder?: SerializedPortalChangeOrder
        error?: { message?: string }
      } | null

      if (!res.ok || !body?.changeOrder) {
        if (res.status === 404) {
          setActiveModal(null)
          setError(body?.error?.message ?? 'This change order is no longer available.')
          await refreshPortal()
          return
        }
        setModalError(body?.error?.message ?? 'Could not approve this change order.')
        if (res.status === 409) {
          await refreshPortal()
        }
        return
      }

      const updated = body.changeOrder
      const nextChangeOrders = changeOrders.map((item) => (item.id === updated.id ? updated : item))
      setChangeOrders(nextChangeOrders)
      setChangeOrderSummary(computeChangeOrderSummary(nextChangeOrders, project.currency))
      setActiveModal(null)
      setNotice(`Change order "${updated.title}" has been approved.`)
    } catch {
      setModalError('Failed to submit approval. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDeclineChangeOrderSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!activeModal || activeModal.kind !== 'decline-co') return

    const nameErr = validateSignerName(signerName)
    if (nameErr) {
      setModalError(nameErr)
      return
    }

    const trimmedNote = declineNote.trim()
    if (trimmedNote.length > 1000) {
      setModalError('Decline notes must be at most 1000 characters.')
      return
    }

    if (demoActions) {
      const result = demoActions.onDeclineChangeOrder(
        activeModal.changeOrder.id,
        signerName.trim(),
        trimmedNote || null,
      )
      if (!result.ok) {
        setModalError(result.error)
        return
      }
      setActiveModal(null)
      setNotice(`Change order "${activeModal.changeOrder.title}" has been declined.`)
      return
    }

    setSubmitting(true)
    setModalError(null)
    try {
      const url = `/api/public/portal/${encodeURIComponent(token)}/change-orders/${activeModal.changeOrder.id}/decline`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          signerName: signerName.trim(),
          note: trimmedNote || null,
        }),
      })
      const body = (await res.json().catch(() => null)) as {
        changeOrder?: SerializedPortalChangeOrder
        error?: { message?: string }
      } | null

      if (!res.ok || !body?.changeOrder) {
        if (res.status === 404) {
          setActiveModal(null)
          setError(body?.error?.message ?? 'This change order is no longer available.')
          await refreshPortal()
          return
        }
        setModalError(body?.error?.message ?? 'Could not decline this change order.')
        if (res.status === 409) {
          await refreshPortal()
        }
        return
      }

      const updated = body.changeOrder
      const nextChangeOrders = changeOrders.map((item) => (item.id === updated.id ? updated : item))
      setChangeOrders(nextChangeOrders)
      setChangeOrderSummary(computeChangeOrderSummary(nextChangeOrders, project.currency))
      setActiveModal(null)
      setNotice(`Change order "${updated.title}" has been declined.`)
    } catch {
      setModalError('Failed to submit decline. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handlePayInvoice(inv: SerializedPortalInvoice) {
    setError(null)
    setNotice(null)
    if (demoActions) {
      const result = demoActions.onPayInvoice(inv.id)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setNotice(`Simulated payment recorded for ${inv.invoiceNumber}.`)
      return
    }
    setPayingInvoiceId(inv.id)
    try {
      const res = await fetch(
        `/api/public/portal/${encodeURIComponent(token)}/invoices/${inv.id}/checkout`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        },
      )
      const body = (await res.json().catch(() => null)) as {
        checkoutUrl?: string
        error?: { message?: string }
      } | null
      if (!res.ok || !body?.checkoutUrl) {
        setError(body?.error?.message ?? 'Could not start Stripe Checkout.')
        if (res.status === 404 || res.status === 409) {
          await refreshPortal()
        }
        return
      }
      if (!/^https?:\/\//.test(body.checkoutUrl)) {
        setError('Received an invalid checkout redirect URL.')
        return
      }
      window.location.assign(body.checkoutUrl)
    } catch {
      setError('Failed to start checkout. Please try again.')
    } finally {
      setPayingInvoiceId(null)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface-low text-on-surface">
      {/* Contrast-safe branded portal header */}
      <header style={{ backgroundColor: safeBrandColor, color: brandFg }}>
        <div className="mx-auto max-w-4xl space-y-4 px-5 py-8 sm:px-8 sm:py-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <StudioLogoMark logo={workspace.logo} name={workspace.name} size="md" />
              <span className="font-headline text-[18px] font-bold tracking-[-0.15px]">
                {workspace.name}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${headerChipClass}`}
              >
                Client portal
              </span>
            </div>

            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${headerChipClass}`}>
              {PROJECT_STATUS_LABELS[project.status]}
            </span>
          </div>

          <div className="space-y-2">
            <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] sm:text-[36px]">
              {project.title}
            </h1>
            <p className={`text-sm ${headerMutedClass}`}>
              Prepared for <span className="font-semibold">{client.name}</span>
              {client.company ? ` · ${client.company}` : ''}
            </p>
            {project.description ? (
              <p className={`max-w-2xl text-sm ${headerMutedClass}`}>{project.description}</p>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-5 py-8 sm:px-8">
        {!canActOnMilestones ? (
          <div className="flex items-center gap-2 rounded-xl border border-surface-highest bg-surface px-4 py-3 text-xs font-medium text-on-surface-variant">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {project.status === 'completed'
                ? 'This project is completed and read-only. You can review all milestones, change orders, and approvals below.'
                : 'This project is not currently accepting milestone sign-offs or change-order approvals.'}
            </span>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/20 bg-danger-container px-4 py-2.5 text-sm text-on-danger-container"
          >
            {error}
          </p>
        ) : null}

        {notice ? (
          <output className="block rounded-lg border border-success/20 bg-success-container px-4 py-2.5 text-sm text-on-success-container">
            {notice}
          </output>
        ) : null}

        {/* Action-first summary strip when the client has pending items */}
        {(() => {
          const pendingMilestones = milestones.filter((m) => m.status === 'ready_for_review').length
          const pendingChangeOrders = changeOrders.filter((co) => co.status === 'sent').length
          const unpaidInvoices = invoices.filter(
            (inv) => (inv.status === 'sent' || inv.status === 'overdue') && inv.totalMinor > 0,
          ).length
          if (pendingMilestones === 0 && pendingChangeOrders === 0 && unpaidInvoices === 0) {
            return null
          }
          return (
            <section
              aria-label="Needs your attention"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary-tint px-4 py-3.5 sm:px-5"
            >
              <p className="text-sm font-semibold text-on-surface">Needs your attention</p>
              <div className="flex flex-wrap items-center gap-2">
                {pendingMilestones > 0 ? (
                  <a
                    href="#portal-milestones"
                    className="inline-flex min-h-9 items-center rounded-lg bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface"
                  >
                    {pendingMilestones}{' '}
                    {pendingMilestones === 1 ? 'milestone to review' : 'milestones to review'} →
                  </a>
                ) : null}
                {pendingChangeOrders > 0 ? (
                  <a
                    href="#portal-change-orders"
                    className="inline-flex min-h-9 items-center rounded-lg bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface"
                  >
                    {pendingChangeOrders}{' '}
                    {pendingChangeOrders === 1 ? 'change order' : 'change orders'} to review →
                  </a>
                ) : null}
                {unpaidInvoices > 0 ? (
                  <a
                    href="#portal-invoices"
                    className="inline-flex min-h-9 items-center rounded-lg px-3 py-1.5 text-xs font-semibold"
                    style={{ backgroundColor: safeBrandColor, color: brandFg }}
                  >
                    {unpaidInvoices} {unpaidInvoices === 1 ? 'invoice due' : 'invoices due'} →
                  </a>
                ) : null}
              </div>
            </section>
          )
        })()}

        {/* Unified 4-column financial, milestone & change-order summary */}
        <section
          aria-label="Project summary"
          className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-surface-highest bg-surface-highest lg:grid-cols-4"
        >
          <div className="flex flex-col justify-between gap-1.5 bg-surface-lowest px-4 py-3.5 sm:px-5 sm:py-4">
            <span className="whitespace-nowrap text-xs font-semibold text-on-surface-variant">
              Project total
            </span>
            <span className="whitespace-nowrap font-mono text-[18px] font-semibold leading-7 tabular-nums text-on-surface sm:text-[20px]">
              {formatMoney(
                computeAdjustedScopeTotal(
                  summary.totalMinor,
                  changeOrderSummary.approvedDeltaMinor,
                  summary.currency,
                ),
              )}
            </span>
            <p className="font-mono text-[11px] leading-snug tabular-nums text-on-surface-variant">
              {changeOrderSummary.approvedDeltaMinor !== 0 ? (
                <>
                  <span className="whitespace-nowrap">
                    Base {formatMoney(money(summary.totalMinor, summary.currency))}
                  </span>
                  {' · '}
                  <span className="whitespace-nowrap">
                    CO{' '}
                    {formatSignedDelta(
                      changeOrderSummary.approvedDeltaMinor,
                      changeOrderSummary.currency,
                    )}
                  </span>
                </>
              ) : (
                'No approved change orders'
              )}
            </p>
          </div>

          <div className="flex flex-col justify-between gap-1.5 bg-surface-lowest px-4 py-3.5 sm:px-5 sm:py-4">
            <span className="whitespace-nowrap text-xs font-semibold text-on-surface-variant">
              Approved value
            </span>
            <span className="whitespace-nowrap font-mono text-[18px] font-semibold leading-7 tabular-nums text-success sm:text-[20px]">
              {formatMoney(
                money(
                  summary.signedOffMinor + changeOrderSummary.approvedDeltaMinor,
                  summary.currency,
                ),
              )}
            </span>
            <p className="text-[11px] leading-snug text-on-surface-variant">
              Signed off milestones &amp; COs
            </p>
          </div>

          <div className="flex flex-col justify-between gap-1.5 bg-surface-lowest px-5 py-4">
            <span className="whitespace-nowrap text-xs font-semibold text-on-surface-variant">
              Milestones
            </span>
            <span className="whitespace-nowrap font-headline text-[22px] font-bold leading-7 tabular-nums text-on-surface">
              {summary.signedOffCount} / {summary.totalCount}
            </span>
            <p className="truncate text-[11px] text-on-surface-variant">Signed off by client</p>
          </div>

          <div className="flex flex-col justify-between gap-1.5 bg-surface-lowest px-5 py-4">
            <span className="whitespace-nowrap text-xs font-semibold text-on-surface-variant">
              Change orders
            </span>
            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="font-headline text-[22px] font-bold leading-7 tabular-nums text-on-surface">
                {changeOrderSummary.approvedCount}
              </span>
              <span className="text-xs font-medium text-on-surface-variant">approved</span>
            </div>
            <p className="truncate text-[11px] tabular-nums text-on-surface-variant">
              {changeOrderSummary.sentCount} pending · {changeOrderSummary.totalCount} total
            </p>
          </div>
        </section>

        {/* Deliverable Milestones */}
        <section
          id="portal-milestones"
          aria-label="Deliverable milestones"
          className="scroll-mt-24 space-y-4"
        >
          <div>
            <h2 className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface">
              Deliverable milestones
            </h2>
            <p className="text-sm tabular-nums text-on-surface-variant">
              {milestones.length} {milestones.length === 1 ? 'milestone' : 'milestones'}
            </p>
          </div>

          {milestones.length === 0 ? (
            <div className="rounded-xl border border-surface-highest bg-surface-lowest px-6 py-12 text-center">
              <p className="font-headline text-[18px] font-bold text-on-surface">
                No milestones published yet
              </p>
              <p className="mt-1 text-sm text-on-surface-variant">
                Your studio will share priced deliverable milestones here when they are ready for
                review.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {milestones.map((milestone, index) => {
                const style = MILESTONE_STATUS_STYLES[milestone.status]
                const showActions = canActOnMilestones && milestone.status === 'ready_for_review'

                return (
                  <article
                    key={milestone.id}
                    className="rounded-xl border border-surface-highest bg-surface-lowest p-5 sm:p-6"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-surface-container px-1.5 font-mono text-xs font-medium text-on-surface-variant">
                              #{index + 1}
                            </span>
                            <h3 className="font-headline text-[18px] font-bold leading-6 tracking-[-0.15px] text-on-surface">
                              {milestone.title}
                            </h3>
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

                          {milestone.description ? (
                            <p className="text-sm text-on-surface-variant">
                              {milestone.description}
                            </p>
                          ) : null}

                          {milestone.deliverableUrl ? (
                            <div className="pt-1">
                              <DeliverableLinkPill
                                url={milestone.deliverableUrl}
                                label={milestone.deliverableLabel}
                                variant="portal"
                              />
                            </div>
                          ) : null}
                        </div>

                        <div className="shrink-0 text-left sm:text-right">
                          <p className="font-mono text-[18px] font-medium tabular-nums text-on-surface">
                            {formatMoney(money(milestone.amountMinor, milestone.currency))}
                          </p>
                          {milestone.dueDate ? (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-xs tabular-nums text-on-surface-variant">
                              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                              Due {formatShortDate(milestone.dueDate)}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      {milestone.status === 'signed_off' && milestone.signedOffAt ? (
                        <div className="flex flex-wrap items-center gap-2.5">
                          <div className="inline-flex items-center gap-1.5 rounded-lg bg-success-container px-3 py-2 text-xs font-medium text-on-success-container">
                            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>
                              Signed off by {milestone.signedOffBy} on{' '}
                              {formatShortDate(milestone.signedOffAt)}
                            </span>
                          </div>
                          {!demoActions ? (
                            <Link
                              href={`/p/${encodeURIComponent(token)}/receipts/milestone/${milestone.id}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-2.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-primary/40 hover:bg-primary-tint hover:text-primary"
                            >
                              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                              Receipt PDF
                            </Link>
                          ) : null}
                        </div>
                      ) : null}

                      {milestone.status !== 'signed_off' && milestone.revisionNote ? (
                        <div className="space-y-1 rounded-lg bg-warning-container px-3 py-2.5 text-xs text-on-warning-container">
                          <p className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              Changes requested
                              {milestone.revisionRequestedAt
                                ? ` · ${formatShortDate(milestone.revisionRequestedAt)}`
                                : ''}
                            </span>
                          </p>
                          <p className="whitespace-pre-wrap">{milestone.revisionNote}</p>
                        </div>
                      ) : null}

                      {showActions ? (
                        <div className="flex flex-wrap items-center gap-2.5 pt-2">
                          <button
                            type="button"
                            onClick={() => openSignOffModal(milestone)}
                            style={{ backgroundColor: safeBrandColor, color: brandFg }}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-opacity duration-150 hover:opacity-90 ${
                              highlightedTarget === 'milestone'
                                ? 'ring-2 ring-primary ring-offset-2'
                                : ''
                            }`}
                          >
                            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                            Approve &amp; Sign Off
                          </button>

                          <button
                            type="button"
                            onClick={() => openRequestChangesModal(milestone)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface"
                          >
                            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                            Request Changes
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {/* Change Orders */}
        {changeOrders.length > 0 ? (
          <section
            id="portal-change-orders"
            aria-label="Change orders"
            className="scroll-mt-24 space-y-4"
          >
            <div>
              <h2 className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface">
                Change orders
              </h2>
              <p className="text-sm tabular-nums text-on-surface-variant">
                {changeOrders.length} {changeOrders.length === 1 ? 'change order' : 'change orders'}
              </p>
            </div>

            {changeOrders.length === 0 ? (
              <div className="rounded-xl border border-surface-highest bg-surface-lowest px-6 py-12 text-center">
                <p className="font-headline text-[18px] font-bold text-on-surface">
                  No change orders published yet
                </p>
                <p className="mt-1 text-sm text-on-surface-variant">
                  Any scope additions, timeline updates, or credits shared by your studio will
                  appear here for review.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {changeOrders.map((co) => {
                  const style = CHANGE_ORDER_STATUS_STYLES[co.status]
                  const isCredit = co.amountDeltaMinor < 0
                  const showActions = canActOnMilestones && co.status === 'sent'

                  return (
                    <article
                      key={co.id}
                      className="rounded-xl border border-surface-highest bg-surface-lowest p-5 sm:p-6"
                    >
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <h3 className="font-headline text-[18px] font-bold leading-6 tracking-[-0.15px] text-on-surface">
                                {co.title}
                              </h3>
                              <span
                                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.badge}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${style.dot}`}
                                  aria-hidden="true"
                                />
                                {style.label}
                              </span>
                              {isCredit ? (
                                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-success-container px-2.5 py-0.5 text-xs font-semibold text-on-success-container">
                                  <Minus className="h-3 w-3" aria-hidden="true" />
                                  Scope credit
                                </span>
                              ) : null}
                            </div>

                            {co.description ? (
                              <p className="text-sm text-on-surface-variant">{co.description}</p>
                            ) : null}

                            {co.deliverableUrl ? (
                              <div className="pt-1">
                                <DeliverableLinkPill
                                  url={co.deliverableUrl}
                                  label={co.deliverableLabel}
                                  variant="portal"
                                />
                              </div>
                            ) : null}
                          </div>

                          <div className="shrink-0 text-left sm:text-right">
                            <p
                              className={`font-mono text-[18px] font-medium tabular-nums ${
                                isCredit ? 'text-danger' : 'text-on-surface'
                              }`}
                            >
                              {formatSignedDelta(co.amountDeltaMinor, co.currency)}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs tabular-nums text-on-surface-variant sm:justify-end">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                {formatDaysDelta(co.daysDelta)}
                              </span>
                              {co.status === 'sent' && co.sentAt ? (
                                <span>Sent {formatShortDate(co.sentAt)}</span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        {co.status === 'approved' && co.approvedAt ? (
                          <div className="flex flex-wrap items-center gap-2.5">
                            <div className="inline-flex items-center gap-1.5 rounded-lg bg-success-container px-3 py-2 text-xs font-medium text-on-success-container">
                              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>
                                Approved by {co.approvedBy} on {formatShortDate(co.approvedAt)}
                              </span>
                            </div>
                            {!demoActions ? (
                              <Link
                                href={`/p/${encodeURIComponent(token)}/receipts/change-order/${co.id}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-2.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-primary/40 hover:bg-primary-tint hover:text-primary"
                              >
                                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                                Receipt PDF
                              </Link>
                            ) : null}
                          </div>
                        ) : null}

                        {co.status === 'declined' && co.declinedAt ? (
                          <div className="space-y-1.5">
                            <div className="space-y-1 rounded-lg bg-danger-container px-3 py-2.5 text-xs text-on-danger-container">
                              <p className="flex items-center gap-1.5 font-semibold">
                                <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                  Declined by {co.declinedBy} on {formatShortDate(co.declinedAt)}
                                </span>
                              </p>
                              {co.declineNote ? (
                                <p className="whitespace-pre-wrap">{co.declineNote}</p>
                              ) : null}
                            </div>
                            {!demoActions ? (
                              <Link
                                href={`/p/${encodeURIComponent(token)}/receipts/change-order/${co.id}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-primary/40 hover:bg-primary-tint hover:text-primary"
                              >
                                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                                Record PDF
                              </Link>
                            ) : null}
                          </div>
                        ) : null}

                        {showActions ? (
                          <div className="flex flex-wrap items-center gap-2.5 pt-2">
                            <button
                              type="button"
                              onClick={() => openApproveChangeOrderModal(co)}
                              style={{ backgroundColor: safeBrandColor, color: brandFg }}
                              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-opacity duration-150 hover:opacity-90 ${
                                highlightedTarget === 'change-order'
                                  ? 'ring-2 ring-primary ring-offset-2'
                                  : ''
                              }`}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Approve
                            </button>

                            <button
                              type="button"
                              onClick={() => openDeclineChangeOrderModal(co)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Decline
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* Invoices */}
        {invoices.length > 0 ? (
          <section id="portal-invoices" aria-label="Invoices" className="scroll-mt-24 space-y-4">
            <div>
              <h2 className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface">
                Invoices
              </h2>
              <p className="text-sm tabular-nums text-on-surface-variant">
                {invoices.length} {invoices.length === 1 ? 'invoice' : 'invoices'}
              </p>
            </div>

            {invoices.length === 0 ? (
              <div className="rounded-xl border border-surface-highest bg-surface-lowest px-6 py-12 text-center">
                <p className="font-headline text-[18px] font-bold text-on-surface">
                  No invoices published yet
                </p>
                <p className="mt-1 text-sm text-on-surface-variant">
                  Issued invoices from your studio will appear here with secure online payment.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {invoices.map((inv) => {
                  const style = INVOICE_STATUS_STYLES[inv.status]
                  const canPay =
                    onlinePaymentsEnabled &&
                    (inv.status === 'sent' || inv.status === 'overdue') &&
                    inv.totalMinor > 0
                  const isPaying = payingInvoiceId === inv.id

                  return (
                    <article
                      key={inv.id}
                      className="rounded-xl border border-surface-highest bg-surface-lowest p-5 sm:p-6"
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h3 className="font-mono text-[16px] font-bold text-primary">
                              {inv.invoiceNumber}
                            </h3>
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
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-on-surface-variant">
                            {inv.issuedAt ? (
                              <span>Issued {formatShortDate(inv.issuedAt)}</span>
                            ) : null}
                            {inv.status !== 'paid' && inv.dueDate ? (
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                Due {formatShortDate(inv.dueDate)}
                              </span>
                            ) : null}
                            {inv.status === 'paid' && inv.paidAt ? (
                              <span className="font-medium text-success">
                                Paid {formatShortDate(inv.paidAt)}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex flex-col items-start gap-2.5 sm:items-end">
                          <div className="sm:text-right">
                            <p className="font-mono text-[18px] font-semibold tabular-nums text-on-surface">
                              {formatMoney(money(inv.totalMinor, inv.currency))}
                            </p>
                            {inv.taxMinor > 0 ? (
                              <p className="font-mono text-[11px] tabular-nums text-on-surface-variant">
                                Subtotal {formatMoney(money(inv.subtotalMinor, inv.currency))} · Tax{' '}
                                {formatMoney(money(inv.taxMinor, inv.currency))}
                              </p>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {demoActions ? (
                              <button
                                type="button"
                                onClick={() => demoActions.onOpenInvoice(inv.id)}
                                className="inline-flex min-h-10 items-center justify-center rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container"
                              >
                                View invoice
                              </button>
                            ) : (
                              <Link
                                href={`/p/${encodeURIComponent(token)}/invoices/${inv.id}`}
                                className="inline-flex min-h-10 items-center justify-center rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container"
                              >
                                View invoice
                              </Link>
                            )}

                            {canPay ? (
                              <button
                                type="button"
                                disabled={payingInvoiceId !== null}
                                onClick={() => handlePayInvoice(inv)}
                                style={{ backgroundColor: safeBrandColor, color: brandFg }}
                                className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-opacity duration-150 hover:opacity-90 disabled:opacity-50 ${
                                  highlightedTarget === 'invoice'
                                    ? 'ring-2 ring-primary ring-offset-2'
                                    : ''
                                }`}
                              >
                                <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                                {demoActions
                                  ? 'Simulate payment'
                                  : isPaying
                                    ? 'Redirecting...'
                                    : 'Pay with Stripe'}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        ) : null}
      </main>

      <footer className="border-t border-surface-highest bg-surface py-5 text-center text-xs text-on-surface-variant">
        Powered by Hex &middot; Secure client workspace
      </footer>

      {/* Approve & Sign Off modal */}
      {activeModal?.kind === 'sign-off' ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="sign-off-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="sign-off-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                Approve &amp; Sign Off
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setActiveModal(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mb-4 rounded-lg bg-surface-low px-3.5 py-2.5">
              <p className="text-sm font-semibold text-on-surface">{activeModal.milestone.title}</p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-on-surface-variant">
                {formatMoney(
                  money(activeModal.milestone.amountMinor, activeModal.milestone.currency),
                )}
              </p>
            </div>

            <form onSubmit={handleSignOffSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="sign-off-name"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Full name *
                </label>
                <input
                  ref={nameInputRef}
                  id="sign-off-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Enter your full name to sign off"
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
                <p className="mt-1 text-xs text-on-surface-variant">
                  This records an immutable, timestamped client approval.
                </p>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-surface-highest bg-surface-low px-3 py-2.5 text-xs text-on-surface">
                <input
                  type="checkbox"
                  checked={authorizedChecked}
                  disabled={submitting}
                  onChange={(e) => setAuthorizedChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-surface-highest accent-primary"
                />
                <span>
                  I am authorized to approve this deliverable and understand this sign-off unlocks
                  billing.
                </span>
              </label>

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
                  disabled={submitting}
                  onClick={() => setActiveModal(null)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !authorizedChecked}
                  style={{ backgroundColor: safeBrandColor, color: brandFg }}
                  className="rounded-lg px-4 py-2 text-sm font-semibold transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
                >
                  {submitting ? 'Signing off...' : 'Confirm sign-off'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}

      {/* Request Changes modal */}
      {activeModal?.kind === 'request-changes' ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="request-changes-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="request-changes-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                Request Changes
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setActiveModal(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mb-4 rounded-lg bg-surface-low px-3.5 py-2.5">
              <p className="text-sm font-semibold text-on-surface">{activeModal.milestone.title}</p>
            </div>

            <form onSubmit={handleRequestChangesSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="changes-name"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Full name *
                </label>
                <input
                  ref={nameInputRef}
                  id="changes-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="changes-note"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Revision notes *
                </label>
                <textarea
                  id="changes-note"
                  rows={4}
                  required
                  minLength={5}
                  maxLength={1000}
                  value={revisionNote}
                  onChange={(e) => setRevisionNote(e.target.value)}
                  placeholder="Describe what needs to be updated before approval..."
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
                <p className="mt-1 text-xs text-on-surface-variant">5 to 1,000 characters.</p>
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
                  disabled={submitting}
                  onClick={() => setActiveModal(null)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Send feedback'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}
      {/* Approve Change Order modal */}
      {activeModal?.kind === 'approve-co' ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="approve-co-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="approve-co-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                Approve Change Order
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setActiveModal(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mb-4 space-y-1.5 rounded-lg bg-surface-low px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-on-surface">
                  {activeModal.changeOrder.title}
                </p>
                {activeModal.changeOrder.amountDeltaMinor < 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2 py-0.5 text-[11px] font-semibold text-on-success-container">
                    <Minus className="h-3 w-3" aria-hidden="true" />
                    Scope credit
                  </span>
                ) : null}
              </div>
              <p className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                <span
                  className={`font-mono font-medium tabular-nums ${
                    activeModal.changeOrder.amountDeltaMinor < 0
                      ? 'text-success'
                      : 'text-on-surface'
                  }`}
                >
                  {formatSignedDelta(
                    activeModal.changeOrder.amountDeltaMinor,
                    activeModal.changeOrder.currency,
                  )}
                </span>
                <span className="text-outline-variant">·</span>
                <span className="tabular-nums">
                  {formatDaysDelta(activeModal.changeOrder.daysDelta)}
                </span>
              </p>
              <p className="border-t border-surface-highest/60 pt-1.5 font-mono text-[11px] tabular-nums text-on-surface-variant">
                Project total:{' '}
                {formatMoney(
                  computeAdjustedScopeTotal(
                    summary.totalMinor,
                    changeOrderSummary.approvedDeltaMinor,
                    summary.currency,
                  ),
                )}{' '}
                →{' '}
                <span className="font-semibold text-on-surface">
                  {formatMoney(
                    computeAdjustedScopeTotal(
                      summary.totalMinor,
                      changeOrderSummary.approvedDeltaMinor +
                        activeModal.changeOrder.amountDeltaMinor,
                      summary.currency,
                    ),
                  )}
                </span>
              </p>
            </div>

            <form onSubmit={handleApproveChangeOrderSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="approve-co-name"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Full name *
                </label>
                <input
                  ref={nameInputRef}
                  id="approve-co-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Enter your full name to approve"
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
                <p className="mt-1 text-xs text-on-surface-variant">
                  This records an immutable, timestamped change-order approval.
                </p>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-surface-highest bg-surface-low px-3 py-2.5 text-xs text-on-surface">
                <input
                  type="checkbox"
                  checked={authorizedChecked}
                  disabled={submitting}
                  onChange={(e) => setAuthorizedChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-surface-highest accent-primary"
                />
                <span>
                  I am authorized to approve this scope &amp; price change and understand this
                  approval unlocks billing.
                </span>
              </label>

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
                  disabled={submitting}
                  onClick={() => setActiveModal(null)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !authorizedChecked}
                  style={{ backgroundColor: safeBrandColor, color: brandFg }}
                  className="rounded-lg px-4 py-2 text-sm font-semibold transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
                >
                  {submitting ? 'Approving...' : 'Confirm approval'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}

      {/* Decline Change Order modal */}
      {activeModal?.kind === 'decline-co' ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="decline-co-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="decline-co-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                Decline Change Order
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setActiveModal(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mb-4 space-y-1.5 rounded-lg bg-surface-low px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-on-surface">
                  {activeModal.changeOrder.title}
                </p>
                {activeModal.changeOrder.amountDeltaMinor < 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success-container px-2 py-0.5 text-[11px] font-semibold text-on-success-container">
                    <Minus className="h-3 w-3" aria-hidden="true" />
                    Scope credit
                  </span>
                ) : null}
              </div>
              <p className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                <span
                  className={`font-mono font-medium tabular-nums ${
                    activeModal.changeOrder.amountDeltaMinor < 0
                      ? 'text-success'
                      : 'text-on-surface'
                  }`}
                >
                  {formatSignedDelta(
                    activeModal.changeOrder.amountDeltaMinor,
                    activeModal.changeOrder.currency,
                  )}
                </span>
                <span className="text-outline-variant">·</span>
                <span className="tabular-nums">
                  {formatDaysDelta(activeModal.changeOrder.daysDelta)}
                </span>
              </p>
              <p className="border-t border-surface-highest/60 pt-1.5 font-mono text-[11px] tabular-nums text-on-surface-variant">
                Project total unchanged:{' '}
                <span className="font-semibold text-on-surface">
                  {formatMoney(
                    computeAdjustedScopeTotal(
                      summary.totalMinor,
                      changeOrderSummary.approvedDeltaMinor,
                      summary.currency,
                    ),
                  )}
                </span>
              </p>
            </div>

            <form onSubmit={handleDeclineChangeOrderSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="decline-co-name"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Full name *
                </label>
                <input
                  ref={nameInputRef}
                  id="decline-co-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="decline-co-note"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Reason (optional)
                </label>
                <textarea
                  id="decline-co-note"
                  rows={3}
                  maxLength={1000}
                  value={declineNote}
                  onChange={(e) => setDeclineNote(e.target.value)}
                  placeholder="Optional note explaining why this change order is declined..."
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
                <p className="mt-1 text-xs text-on-surface-variant">Up to 1,000 characters.</p>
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
                  disabled={submitting}
                  onClick={() => setActiveModal(null)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-on-primary transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
                >
                  {submitting ? 'Declining...' : 'Confirm decline'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}
    </div>
  )
}
