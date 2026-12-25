'use client'

import { INVOICE_STATUS_STYLES } from '@/components/invoices-list'
import { type ChangeOrderSummary, computeAdjustedScopeTotal } from '@hex/core/change-orders'
import { type CurrencyCode, addMoney, formatMoney, money } from '@hex/core/money'
import type { MilestoneSummary } from '@hex/core/projects'
import {
  type InvoiceStatus,
  type MilestoneStatus,
  type ProjectStatus,
  canTransitionProject,
} from '@hex/core/states'
import { INT4_MAX } from '@hex/core/validation'
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Link2,
  Lock,
  Pencil,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useEffect, useState } from 'react'
import { ConfirmDialog } from './confirm-dialog'
import { DeliverableLinkPill } from './deliverable-link-pill'
import { GenerateInvoiceModal } from './generate-invoice-modal'
import { ImportMilestonesModal } from './import-milestones-modal'
import {
  ProjectChangeOrders,
  type SerializedChangeOrder,
  formatSignedDelta,
} from './project-change-orders'
import { SendReminderButton } from './send-reminder-button'

export interface SerializedProjectDetail {
  id: string
  clientId: string
  title: string
  description: string | null
  status: ProjectStatus
  currency: CurrencyCode
  portalToken: string
  createdAt: string
  updatedAt: string
}

export interface SerializedProjectClient {
  id: string
  name: string
  email: string
  company: string | null
}

export interface SerializedMilestone {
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
  billedInvoiceId?: string | null
  lastRemindedAt?: string | null
  createdAt: string
  updatedAt: string
}

export interface SerializedProjectInvoice {
  id: string
  invoiceNumber: string
  status: InvoiceStatus
  currency: CurrencyCode
  totalMinor: number
  dueDate: string | null
  paidAt: string | null
}

interface ProjectDetailProps {
  initialProject: SerializedProjectDetail
  initialClient: SerializedProjectClient
  initialMilestones: SerializedMilestone[]
  initialSummary: MilestoneSummary
  initialChangeOrders: SerializedChangeOrder[]
  initialChangeOrderSummary: ChangeOrderSummary
  initialInvoices: SerializedProjectInvoice[]
  defaultTaxRateBps: number
  canManageLifecycle: boolean
}

const PROJECT_STATUS_STYLES: Record<ProjectStatus, { label: string; badge: string; dot: string }> =
  {
    active: {
      label: 'Active',
      badge: 'bg-success-container text-on-success-container',
      dot: 'bg-success',
    },
    completed: {
      label: 'Completed',
      badge: 'bg-secondary-container text-on-secondary-container',
      dot: 'bg-secondary',
    },
    archived: {
      label: 'Archived',
      badge: 'bg-surface-high text-on-surface-variant',
      dot: 'bg-outline',
    },
    proposal: {
      label: 'Proposal',
      badge: 'bg-warning-container text-on-warning-container',
      dot: 'bg-warning',
    },
    inquiry: {
      label: 'Inquiry',
      badge: 'bg-primary-tint text-primary',
      dot: 'bg-primary',
    },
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

const MAJOR_AMOUNT_RE = /^\d+(?:\.\d{1,2})?$/

function parseMajorToMinor(raw: string): number | null {
  const trimmed = raw.trim()
  if (!MAJOR_AMOUNT_RE.test(trimmed)) {
    return null
  }
  const [whole = '0', frac = ''] = trimmed.split('.')
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  if (!Number.isSafeInteger(minor) || minor < 0 || minor > INT4_MAX) {
    return null
  }
  return minor
}

function minorToInputValue(amountMinor: number): string {
  const whole = Math.floor(amountMinor / 100)
  const frac = String(amountMinor % 100).padStart(2, '0')
  return `${whole}.${frac}`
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

function normalizeMilestoneDate(raw: string | null): string | null {
  if (!raw) return null
  return raw.slice(0, 10)
}

export function ProjectDetail({
  initialProject,
  initialClient,
  initialMilestones,
  initialSummary,
  initialChangeOrders,
  initialChangeOrderSummary,
  initialInvoices,
  defaultTaxRateBps,
  canManageLifecycle,
}: ProjectDetailProps) {
  const [projectInvoices, setProjectInvoices] =
    useState<SerializedProjectInvoice[]>(initialInvoices)
  const [project, setProject] = useState<SerializedProjectDetail>(initialProject)
  const [client, setClient] = useState<SerializedProjectClient>(initialClient)
  const [milestones, setMilestones] = useState<SerializedMilestone[]>(initialMilestones)
  const [summary, setSummary] = useState<MilestoneSummary>(initialSummary)
  const [changeOrders, setChangeOrders] = useState<SerializedChangeOrder[]>(initialChangeOrders)
  const [changeOrderSummary, setChangeOrderSummary] =
    useState<ChangeOrderSummary>(initialChangeOrderSummary)

  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'status'; nextStatus: 'completed' | 'archived' }
    | { kind: 'rotate-token' }
    | { kind: 'delete-milestone'; milestone: SerializedMilestone }
    | null
  >(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [lastCreatedInvoice, setLastCreatedInvoice] = useState<{
    id: string
    invoiceNumber: string
  } | null>(null)
  const [copied, setCopied] = useState(false)

  // Edit project modal state
  const [editProjectOpen, setEditProjectOpen] = useState(false)
  const [projTitle, setProjTitle] = useState(initialProject.title)
  const [projDescription, setProjDescription] = useState(initialProject.description ?? '')
  const [projSaving, setProjSaving] = useState(false)
  const [projFormError, setProjFormError] = useState<string | null>(null)

  // Create / edit milestone modal state
  const [milestoneModalOpen, setMilestoneModalOpen] = useState(false)
  const [editingMilestone, setEditingMilestone] = useState<SerializedMilestone | null>(null)
  const [msTitle, setMsTitle] = useState('')
  const [msAmount, setMsAmount] = useState('')
  const [msDueDate, setMsDueDate] = useState('')
  const [msSortOrder, setMsSortOrder] = useState('')
  const [msDescription, setMsDescription] = useState('')
  const [msDeliverableUrl, setMsDeliverableUrl] = useState('')
  const [msDeliverableLabel, setMsDeliverableLabel] = useState('')
  const [msSaving, setMsSaving] = useState(false)
  const [msFormError, setMsFormError] = useState<string | null>(null)
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false)
  const [portalOrigin, setPortalOrigin] = useState('')

  const isReadOnly = project.status === 'completed' || project.status === 'archived'
  const isArchived = project.status === 'archived'
  const projectStatusStyle = PROJECT_STATUS_STYLES[project.status]
  const billableMilestones = milestones.filter(
    (m) => m.status === 'signed_off' && !m.billedInvoiceId,
  )
  const billableChangeOrders = changeOrders.filter(
    (co) => co.status === 'approved' && !co.billedInvoiceId,
  )
  const canGenerateInvoice =
    canManageLifecycle &&
    !isArchived &&
    (billableMilestones.length > 0 || billableChangeOrders.length > 0)

  useEffect(() => {
    setPortalOrigin(window.location.origin)
    const params = new URLSearchParams(window.location.search)
    if (params.get('action') === 'invoice' && canGenerateInvoice) {
      setInvoiceModalOpen(true)
    }
  }, [canGenerateInvoice])

  useEffect(() => {
    if (!editProjectOpen && !milestoneModalOpen) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (milestoneModalOpen && !msSaving) {
        setMilestoneModalOpen(false)
      } else if (editProjectOpen && !projSaving) {
        setEditProjectOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [editProjectOpen, milestoneModalOpen, msSaving, projSaving])

  async function refreshDetail(): Promise<boolean> {
    try {
      const res = await fetch(`/api/v1/projects/${project.id}`, { cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as {
        project?: SerializedProjectDetail
        client?: SerializedProjectClient
        milestones?: SerializedMilestone[]
        summary?: MilestoneSummary
        changeOrders?: SerializedChangeOrder[]
        changeOrderSummary?: ChangeOrderSummary
        error?: { message?: string }
      } | null
      if (
        !res.ok ||
        !body?.project ||
        !body.client ||
        !body.milestones ||
        !body.summary ||
        !body.changeOrders ||
        !body.changeOrderSummary
      ) {
        setNotice(null)
        setError(body?.error?.message ?? 'Could not refresh project details.')
        return false
      }
      setProject(body.project)
      setClient(body.client)
      setMilestones(
        body.milestones.map((item) => ({
          ...item,
          dueDate: normalizeMilestoneDate(item.dueDate),
        })),
      )
      setSummary(body.summary)
      setChangeOrders(body.changeOrders)
      setChangeOrderSummary(body.changeOrderSummary)
      return true
    } catch {
      setNotice(null)
      setError('Failed to refresh project details.')
      return false
    }
  }

  function clearFeedback() {
    setError(null)
    setNotice(null)
  }

  function openEditProjectModal() {
    setProjTitle(project.title)
    setProjDescription(project.description ?? '')
    setProjFormError(null)
    setEditProjectOpen(true)
  }

  async function handleSaveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setProjSaving(true)
    setProjFormError(null)
    clearFeedback()

    try {
      const res = await fetch(`/api/v1/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: projTitle.trim(),
          description: projDescription.trim() || null,
        }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string }
        } | null
        setProjFormError(body?.error?.message ?? 'Could not update project.')
        return
      }
      setEditProjectOpen(false)
      const refreshed = await refreshDetail()
      if (refreshed) {
        setNotice('Project details updated.')
      }
    } catch {
      setProjFormError('Failed to update project.')
    } finally {
      setProjSaving(false)
    }
  }

  function handleProjectStatus(nextStatus: ProjectStatus) {
    if (nextStatus === 'completed' || nextStatus === 'archived') {
      setConfirmAction({ kind: 'status', nextStatus })
      return
    }
    void executeProjectStatus(nextStatus)
  }

  async function executeProjectStatus(nextStatus: ProjectStatus) {
    setBusyKey(`project:${nextStatus}`)
    clearFeedback()
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/status`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string }
        } | null
        setError(body?.error?.message ?? 'Could not update project status.')
        return
      }
      const refreshed = await refreshDetail()
      if (refreshed) {
        setNotice(`Project marked as ${PROJECT_STATUS_STYLES[nextStatus].label.toLowerCase()}.`)
      }
    } catch {
      setError('Failed to update project status.')
    } finally {
      setBusyKey(null)
      setConfirmAction(null)
    }
  }

  async function handleCopyPortalLink() {
    clearFeedback()
    try {
      const url = `${window.location.origin}/p/${project.portalToken}`
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setNotice('Portal link copied.')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Could not copy portal link to clipboard.')
    }
  }

  function handleRotatePortalLink() {
    setConfirmAction({ kind: 'rotate-token' })
  }

  async function executeRotatePortalLink() {
    setBusyKey('rotate-token')
    clearFeedback()
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/rotate-portal-token`, {
        method: 'POST',
      })
      const body = (await res.json().catch(() => null)) as {
        portalToken?: string
        error?: { message?: string }
      } | null
      if (!res.ok || !body?.portalToken) {
        setError(body?.error?.message ?? 'Could not rotate portal link.')
        return
      }
      setProject((prev) => ({ ...prev, portalToken: body.portalToken as string }))
      setCopied(false)
      setNotice('Portal link rotated. The previous link is now invalid.')
    } catch {
      setError('Failed to rotate portal link.')
    } finally {
      setBusyKey(null)
      setConfirmAction(null)
    }
  }

  function openCreateMilestoneModal() {
    setEditingMilestone(null)
    setMsTitle('')
    setMsAmount('')
    setMsDueDate('')
    setMsSortOrder('')
    setMsDescription('')
    setMsDeliverableUrl('')
    setMsDeliverableLabel('')
    setMsFormError(null)
    setMilestoneModalOpen(true)
  }

  function openEditMilestoneModal(milestone: SerializedMilestone) {
    setEditingMilestone(milestone)
    setMsTitle(milestone.title)
    setMsAmount(minorToInputValue(milestone.amountMinor))
    setMsDueDate(milestone.dueDate ?? '')
    setMsSortOrder(String(milestone.sortOrder))
    setMsDescription(milestone.description ?? '')
    setMsDeliverableUrl(milestone.deliverableUrl ?? '')
    setMsDeliverableLabel(milestone.deliverableLabel ?? '')
    setMsFormError(null)
    setMilestoneModalOpen(true)
  }

  async function handleSaveMilestone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMsFormError(null)
    clearFeedback()

    const amountMinor = parseMajorToMinor(msAmount)
    if (amountMinor === null) {
      setMsFormError('Enter a valid non-negative amount with up to 2 decimal places.')
      return
    }

    const trimmedSort = msSortOrder.trim()
    let parsedSortOrder: number | undefined
    if (trimmedSort.length > 0) {
      const numericSort = Number(trimmedSort)
      if (!Number.isInteger(numericSort) || numericSort < 0 || numericSort > INT4_MAX) {
        setMsFormError(`Sort order must be a whole number between 0 and ${INT4_MAX}.`)
        return
      }
      parsedSortOrder = numericSort
    }

    const trimmedUrl = msDeliverableUrl.trim()
    const trimmedLabel = msDeliverableLabel.trim()
    if (!trimmedUrl && trimmedLabel) {
      setMsFormError('Provide a deliverable https:// link before adding a link label.')
      return
    }

    const payload: Record<string, unknown> = {
      title: msTitle.trim(),
      amountMinor,
      description: msDescription.trim() || null,
      deliverableUrl: trimmedUrl || null,
      deliverableLabel: trimmedUrl ? trimmedLabel || null : null,
      dueDate: msDueDate.trim() || null,
    }
    if (parsedSortOrder !== undefined) {
      payload.sortOrder = parsedSortOrder
    }

    setMsSaving(true)
    try {
      const url = editingMilestone
        ? `/api/v1/projects/${project.id}/milestones/${editingMilestone.id}`
        : `/api/v1/projects/${project.id}/milestones`
      const res = await fetch(url, {
        method: editingMilestone ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string }
        } | null
        setMsFormError(body?.error?.message ?? 'Could not save milestone.')
        return
      }
      setMilestoneModalOpen(false)
      const refreshed = await refreshDetail()
      if (refreshed) {
        setNotice(editingMilestone ? 'Milestone updated.' : 'Milestone added.')
      }
    } catch {
      setMsFormError('Failed to save milestone.')
    } finally {
      setMsSaving(false)
    }
  }

  async function handleMilestoneStatus(
    milestone: SerializedMilestone,
    nextStatus: 'in_progress' | 'ready_for_review',
    label: string,
  ) {
    setBusyKey(`ms:${milestone.id}:${nextStatus}`)
    clearFeedback()
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/milestones/${milestone.id}/status`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string }
        } | null
        setError(body?.error?.message ?? 'Could not update milestone status.')
        return
      }
      const refreshed = await refreshDetail()
      if (refreshed) {
        setNotice(label)
      }
    } catch {
      setError('Failed to update milestone status.')
    } finally {
      setBusyKey(null)
    }
  }

  function handleDeleteMilestone(milestone: SerializedMilestone) {
    setConfirmAction({ kind: 'delete-milestone', milestone })
  }

  async function executeDeleteMilestone(milestone: SerializedMilestone) {
    setBusyKey(`ms:${milestone.id}:delete`)
    clearFeedback()
    try {
      const res = await fetch(`/api/v1/projects/${project.id}/milestones/${milestone.id}`, {
        method: 'DELETE',
      })
      if (res.status === 204) {
        const refreshed = await refreshDetail()
        if (refreshed) {
          setNotice('Milestone deleted.')
        }
        return
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string }
      } | null
      setError(body?.error?.message ?? 'Could not delete milestone.')
    } catch {
      setError('Failed to delete milestone.')
    } finally {
      setBusyKey(null)
      setConfirmAction(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Project Header */}
      <div className="space-y-3">
        <Link
          href="/dashboard/projects"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to projects
        </Link>

        <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-headline text-[28px] font-bold leading-[1.2] tracking-[-0.5px] text-on-surface sm:text-[36px]">
                {project.title}
              </h1>
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${projectStatusStyle.badge}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${projectStatusStyle.dot}`}
                  aria-hidden="true"
                />
                {projectStatusStyle.label}
              </span>
              <span className="font-mono text-xs font-medium text-on-surface-variant">
                {project.currency}
              </span>
            </div>

            <p className="text-[14px] text-on-surface-variant">
              <span className="font-semibold text-on-surface">{client.name}</span>
              {client.company ? ` · ${client.company}` : ''}
              <span className="text-outline-variant"> · </span>
              <span>{client.email}</span>
            </p>

            {project.description ? (
              <p className="max-w-3xl text-sm text-on-surface-variant">{project.description}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canGenerateInvoice ? (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => {
                  clearFeedback()
                  setInvoiceModalOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
              >
                <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                Generate invoice
              </button>
            ) : null}

            {!isReadOnly ? (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={openEditProjectModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit project
              </button>
            ) : null}

            {canTransitionProject(project.status, 'active') ? (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => handleProjectStatus('active')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Activate
              </button>
            ) : null}

            {canManageLifecycle && canTransitionProject(project.status, 'completed') ? (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => handleProjectStatus('completed')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Mark completed
              </button>
            ) : null}

            {canManageLifecycle && canTransitionProject(project.status, 'archived') ? (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => handleProjectStatus('archived')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:bg-danger-container hover:text-on-danger-container disabled:opacity-50"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                Archive
              </button>
            ) : null}
          </div>
        </header>
      </div>

      {/* Feedback banners */}
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/20 bg-danger-container px-4 py-2.5 text-sm text-on-danger-container"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <output className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/20 bg-success-container px-4 py-2.5 text-sm text-on-success-container">
          <span>{notice}</span>
          {lastCreatedInvoice && notice.includes(lastCreatedInvoice.invoiceNumber) ? (
            <Link
              href={`/dashboard/invoices/${lastCreatedInvoice.id}`}
              className="shrink-0 font-semibold underline underline-offset-2"
            >
              Open {lastCreatedInvoice.invoiceNumber} →
            </Link>
          ) : null}
        </output>
      ) : null}

      {isReadOnly ? (
        <div className="flex items-center gap-2 rounded-xl border border-surface-highest bg-surface px-4 py-3 text-xs font-medium text-on-surface-variant">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {isArchived
              ? 'This project is archived and read-only. The client portal link is disabled.'
              : 'This project is completed and read-only. Existing milestones and sign-offs remain visible in the portal.'}
          </span>
        </div>
      ) : null}

      {/* Unified quiet 4-column financial, milestone & change-order KPI bar */}
      <section
        aria-label="Project financial summary"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-surface-highest bg-surface-highest lg:grid-cols-4"
      >
        <div className="flex flex-col justify-between gap-1 bg-surface-lowest px-4 py-3.5 sm:px-5 sm:py-4">
          <span className="whitespace-nowrap text-xs font-semibold text-on-surface-variant">
            Adjusted scope
          </span>
          <span className="whitespace-nowrap font-mono text-[20px] font-semibold leading-7 tabular-nums text-on-surface">
            {formatMoney(
              computeAdjustedScopeTotal(
                summary.totalMinor,
                changeOrderSummary.approvedDeltaMinor,
                summary.currency,
              ),
            )}
          </span>
          <p className="truncate font-mono text-[11px] tabular-nums text-on-surface-variant">
            {changeOrderSummary.approvedDeltaMinor !== 0
              ? `Base ${formatMoney(money(summary.totalMinor, summary.currency))} · CO ${formatSignedDelta(
                  changeOrderSummary.approvedDeltaMinor,
                  changeOrderSummary.currency,
                )}`
              : 'No approved change orders'}
          </p>
        </div>

        <div className="flex flex-col justify-between gap-1.5 bg-surface-lowest px-5 py-4">
          <span className="whitespace-nowrap text-xs font-semibold text-on-surface-variant">
            Approved value
          </span>
          <span className="whitespace-nowrap font-mono text-[20px] font-semibold leading-7 tabular-nums text-success">
            {formatMoney(
              addMoney(
                money(summary.signedOffMinor, summary.currency),
                money(changeOrderSummary.approvedDeltaMinor, changeOrderSummary.currency),
              ),
            )}
          </span>
          <p className="font-mono text-[11px] leading-snug tabular-nums text-on-surface-variant">
            {changeOrderSummary.approvedDeltaMinor !== 0
              ? `Milestones ${formatMoney(money(summary.signedOffMinor, summary.currency))} · CO ${formatSignedDelta(
                  changeOrderSummary.approvedDeltaMinor,
                  changeOrderSummary.currency,
                )}`
              : 'Signed off milestones & COs'}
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

      {/* Zero-login client portal link bar */}
      <section
        aria-label="Client portal"
        className="rounded-xl border border-surface-highest bg-surface-lowest p-4 sm:p-5"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2 className="font-headline text-[16px] font-bold text-on-surface">
                Client portal link
              </h2>
            </div>
            {isArchived ? (
              <p className="text-xs text-on-surface-variant">
                Client portal link is disabled for archived projects.
              </p>
            ) : (
              <p className="break-all rounded-lg bg-surface-low px-2.5 py-1.5 font-mono text-xs text-on-surface sm:truncate sm:break-normal">
                {portalOrigin
                  ? `${portalOrigin}/p/${project.portalToken}`
                  : `/p/${project.portalToken}`}
              </p>
            )}
          </div>

          {!isArchived ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyPortalLink}
                className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copied ? 'Copied' : 'Copy link'}
              </button>

              <a
                href={`/p/${project.portalToken}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary-tint px-3 py-2 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-secondary-container"
              >
                Open portal
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>

              {canManageLifecycle ? (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={handleRotatePortalLink}
                  className="inline-flex items-center gap-1.5 rounded-lg border-l border-surface-highest px-3 py-2 text-xs font-medium text-on-surface-variant transition-colors duration-150 hover:border-transparent hover:bg-danger-container hover:text-on-danger-container disabled:opacity-50 sm:ml-1"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Rotate link
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* Deliverable Milestones */}
      <section aria-label="Deliverable milestones" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface">
              Deliverable milestones
            </h2>
            <p className="text-sm tabular-nums text-on-surface-variant">
              {milestones.length} {milestones.length === 1 ? 'milestone' : 'milestones'} ordered by
              sequence
            </p>
          </div>

          {!isReadOnly ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => {
                  clearFeedback()
                  setImportModalOpen(true)
                }}
                className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-sm font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
              >
                <FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden="true" />
                Import from SOW / CSV
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={openCreateMilestoneModal}
                className={`inline-flex w-fit items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 ${
                  canGenerateInvoice
                    ? 'border border-surface-highest bg-surface-lowest text-on-surface hover:bg-surface-container'
                    : 'bg-primary text-on-primary hover:bg-primary-container'
                }`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add milestone
              </button>
            </div>
          ) : null}
        </div>

        {milestones.length === 0 ? (
          <div className="flex flex-col items-center rounded-xl border border-surface-highest bg-surface-lowest px-6 py-12 text-center">
            <p className="font-headline text-[18px] font-bold text-on-surface">No milestones yet</p>
            <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
              Add priced deliverable milestones so your client can review and sign off through the
              portal.
            </p>
            {!isReadOnly ? (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={openCreateMilestoneModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add first milestone
                </button>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => {
                    clearFeedback()
                    setImportModalOpen(true)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden="true" />
                  Import from SOW / CSV
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            {milestones.map((milestone, index) => {
              const style = MILESTONE_STATUS_STYLES[milestone.status]
              const isMilestoneBusy = busyKey?.startsWith(`ms:${milestone.id}:`) ?? false

              return (
                <article
                  key={milestone.id}
                  className="rounded-xl border border-surface-highest bg-surface-lowest p-5 transition-colors duration-150 hover:border-outline-variant"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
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
                        {milestone.billedInvoiceId ? (
                          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-primary-tint px-2.5 py-0.5 text-xs font-semibold text-primary">
                            Invoiced
                          </span>
                        ) : null}
                      </div>

                      {milestone.description ? (
                        <p className="text-sm text-on-surface-variant">{milestone.description}</p>
                      ) : null}

                      {milestone.deliverableUrl ? (
                        <div className="pt-0.5">
                          <DeliverableLinkPill
                            url={milestone.deliverableUrl}
                            label={milestone.deliverableLabel}
                          />
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant">
                        <span className="font-mono text-[13px] font-medium tabular-nums text-on-surface">
                          {formatMoney(money(milestone.amountMinor, milestone.currency))}
                        </span>
                        {milestone.dueDate ? (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                            Due {formatShortDate(milestone.dueDate)}
                          </span>
                        ) : null}
                      </div>

                      {milestone.status === 'signed_off' && milestone.signedOffAt ? (
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-success-container px-2.5 py-1.5 text-xs font-medium text-on-success-container">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            Signed off by {milestone.signedOffBy} on{' '}
                            {formatShortDate(milestone.signedOffAt)}
                          </span>
                        </div>
                      ) : null}

                      {milestone.revisionNote ? (
                        <div className="space-y-1 rounded-lg bg-warning-container px-3 py-2.5 text-xs text-on-warning-container">
                          <p className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              Client requested changes
                              {milestone.revisionRequestedAt
                                ? ` · ${formatShortDate(milestone.revisionRequestedAt)}`
                                : ''}
                            </span>
                          </p>
                          <p className="whitespace-pre-wrap">{milestone.revisionNote}</p>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                      {!isReadOnly && milestone.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            disabled={isMilestoneBusy || busyKey !== null}
                            onClick={() =>
                              handleMilestoneStatus(
                                milestone,
                                'in_progress',
                                'Milestone moved to in progress.',
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            Start
                          </button>
                          <button
                            type="button"
                            disabled={isMilestoneBusy || busyKey !== null}
                            onClick={() =>
                              handleMilestoneStatus(
                                milestone,
                                'ready_for_review',
                                'Milestone sent for client review.',
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-primary-tint px-3 py-1.5 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-secondary-container disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            Send for review
                          </button>
                          <button
                            type="button"
                            disabled={isMilestoneBusy || busyKey !== null}
                            onClick={() => openEditMilestoneModal(milestone)}
                            aria-label={`Edit ${milestone.title}`}
                            className="rounded-lg p-1.5 text-on-surface-variant transition-colors duration-150 hover:bg-primary-tint hover:text-primary disabled:opacity-50"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          {canManageLifecycle ? (
                            <button
                              type="button"
                              disabled={isMilestoneBusy || busyKey !== null}
                              onClick={() => handleDeleteMilestone(milestone)}
                              aria-label={`Delete ${milestone.title}`}
                              className="rounded-lg p-1.5 text-on-surface-variant transition-colors duration-150 hover:bg-danger-container hover:text-on-danger-container disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          ) : null}
                        </>
                      ) : null}

                      {!isReadOnly && milestone.status === 'in_progress' ? (
                        <>
                          <button
                            type="button"
                            disabled={isMilestoneBusy || busyKey !== null}
                            onClick={() =>
                              handleMilestoneStatus(
                                milestone,
                                'ready_for_review',
                                'Milestone sent for client review.',
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-primary-tint px-3 py-1.5 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-secondary-container disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            Send for review
                          </button>
                          <button
                            type="button"
                            disabled={isMilestoneBusy || busyKey !== null}
                            onClick={() => openEditMilestoneModal(milestone)}
                            aria-label={`Edit ${milestone.title}`}
                            className="rounded-lg p-1.5 text-on-surface-variant transition-colors duration-150 hover:bg-primary-tint hover:text-primary disabled:opacity-50"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </>
                      ) : null}

                      {!isReadOnly && milestone.status === 'ready_for_review' ? (
                        <>
                          <SendReminderButton
                            endpoint={`/api/v1/projects/${project.id}/milestones/${milestone.id}/remind`}
                            itemLabel={milestone.title}
                            lastRemindedAt={milestone.lastRemindedAt ?? null}
                            disabled={isMilestoneBusy || busyKey !== null}
                            onReminded={(sentAtIso) => {
                              setMilestones((prev) =>
                                prev.map((item) =>
                                  item.id === milestone.id
                                    ? { ...item, lastRemindedAt: sentAtIso }
                                    : item,
                                ),
                              )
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
                          <button
                            type="button"
                            disabled={isMilestoneBusy || busyKey !== null}
                            onClick={() =>
                              handleMilestoneStatus(
                                milestone,
                                'in_progress',
                                'Milestone recalled to in progress.',
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Recall to in progress
                          </button>
                          <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant">
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            Locked for review
                          </span>
                        </>
                      ) : null}

                      {milestone.status === 'signed_off' ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/dashboard/projects/${project.id}/receipts/milestone/${milestone.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-primary/40 hover:bg-primary-tint hover:text-primary"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            Receipt
                          </Link>
                          <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant">
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            Signed off &amp; locked
                          </span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      <ProjectChangeOrders
        projectId={project.id}
        currency={project.currency}
        changeOrders={changeOrders}
        isReadOnly={isReadOnly}
        canManageLifecycle={canManageLifecycle}
        busyKey={busyKey}
        setBusyKey={setBusyKey}
        onRefresh={refreshDetail}
        onError={(message) => {
          setNotice(null)
          setError(message)
        }}
        onNotice={(message) => {
          setError(null)
          setNotice(message)
        }}
        onClearFeedback={clearFeedback}
      />

      {projectInvoices.length > 0 ? (
        <section aria-label="Project invoices" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[20px] font-bold tracking-[-0.2px] text-on-surface">
                Invoices
              </h2>
              <p className="text-xs tabular-nums text-on-surface-variant">
                {projectInvoices.length} {projectInvoices.length === 1 ? 'invoice' : 'invoices'} for
                this project
              </p>
            </div>
          </div>
          <div className="space-y-2.5">
            {projectInvoices.map((inv) => {
              const style = INVOICE_STATUS_STYLES[inv.status]
              return (
                <Link
                  key={inv.id}
                  href={`/dashboard/invoices/${inv.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-highest bg-surface-lowest px-5 py-3.5 transition-colors hover:border-outline-variant"
                >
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
                  <div className="text-right">
                    <p className="font-mono text-sm font-semibold tabular-nums text-on-surface">
                      {formatMoney(money(inv.totalMinor, inv.currency))}
                    </p>
                    <p className="text-[11px] tabular-nums text-on-surface-variant">
                      {inv.status === 'paid' && inv.paidAt
                        ? `Paid ${formatShortDate(inv.paidAt)}`
                        : inv.dueDate
                          ? `Due ${formatShortDate(inv.dueDate)}`
                          : 'View details'}
                    </p>
                  </div>
                </Link>
              )
            })}
          </div>
        </section>
      ) : null}

      {/* Edit project modal */}
      {editProjectOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="edit-project-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="edit-project-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                Edit project
              </h2>
              <button
                type="button"
                onClick={() => setEditProjectOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveProject} className="space-y-4">
              <div>
                <label
                  htmlFor="edit-project-title"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Project title *
                </label>
                <input
                  id="edit-project-title"
                  type="text"
                  required
                  maxLength={160}
                  value={projTitle}
                  onChange={(e) => setProjTitle(e.target.value)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-project-description"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Description
                </label>
                <textarea
                  id="edit-project-description"
                  rows={3}
                  maxLength={4000}
                  value={projDescription}
                  onChange={(e) => setProjDescription(e.target.value)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              {projFormError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-danger/20 bg-danger-container px-3 py-2 text-xs text-on-danger-container"
                >
                  {projFormError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditProjectOpen(false)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={projSaving}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
                >
                  {projSaving ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}

      {/* Create / edit milestone modal */}
      {milestoneModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="milestone-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="milestone-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                {editingMilestone ? 'Edit milestone' : 'Add milestone'}
              </h2>
              <button
                type="button"
                onClick={() => setMilestoneModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveMilestone} className="space-y-4">
              <div>
                <label
                  htmlFor="milestone-title"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Title *
                </label>
                <input
                  id="milestone-title"
                  type="text"
                  required
                  maxLength={160}
                  value={msTitle}
                  onChange={(e) => setMsTitle(e.target.value)}
                  placeholder="e.g. Discovery & Architecture"
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="milestone-amount"
                    className="mb-1 block text-xs font-semibold text-on-surface-variant"
                  >
                    Amount ({project.currency}) *
                  </label>
                  <input
                    id="milestone-amount"
                    type="text"
                    inputMode="decimal"
                    required
                    value={msAmount}
                    onChange={(e) => setMsAmount(e.target.value)}
                    placeholder="1500.00"
                    className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="milestone-sort"
                    className="mb-1 block text-xs font-semibold text-on-surface-variant"
                  >
                    Sort order
                  </label>
                  <input
                    id="milestone-sort"
                    type="number"
                    min={0}
                    max={INT4_MAX}
                    step={1}
                    value={msSortOrder}
                    onChange={(e) => setMsSortOrder(e.target.value)}
                    placeholder="Auto"
                    className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="milestone-due-date"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Due date
                </label>
                <input
                  id="milestone-due-date"
                  type="date"
                  value={msDueDate}
                  onChange={(e) => setMsDueDate(e.target.value)}
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="milestone-description"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Description
                </label>
                <textarea
                  id="milestone-description"
                  rows={3}
                  maxLength={4000}
                  value={msDescription}
                  onChange={(e) => setMsDescription(e.target.value)}
                  placeholder="Optional deliverable scope and acceptance criteria..."
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="milestone-deliverable-url"
                    className="mb-1 block text-xs font-semibold text-on-surface-variant"
                  >
                    Deliverable link (optional)
                  </label>
                  <input
                    id="milestone-deliverable-url"
                    type="url"
                    maxLength={2048}
                    value={msDeliverableUrl}
                    onChange={(e) => setMsDeliverableUrl(e.target.value)}
                    placeholder="https://www.figma.com/file/..."
                    className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="milestone-deliverable-label"
                    className="mb-1 block text-xs font-semibold text-on-surface-variant"
                  >
                    Link label (optional)
                  </label>
                  <input
                    id="milestone-deliverable-label"
                    type="text"
                    maxLength={60}
                    value={msDeliverableLabel}
                    onChange={(e) => setMsDeliverableLabel(e.target.value)}
                    placeholder="Auto-detected if blank"
                    className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              {msFormError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-danger/20 bg-danger-container px-3 py-2 text-xs text-on-danger-container"
                >
                  {msFormError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMilestoneModalOpen(false)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={msSaving}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
                >
                  {msSaving ? 'Saving...' : editingMilestone ? 'Save changes' : 'Add milestone'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}
      {invoiceModalOpen ? (
        <GenerateInvoiceModal
          projectId={project.id}
          currency={project.currency}
          defaultTaxRateBps={defaultTaxRateBps}
          milestones={billableMilestones}
          changeOrders={billableChangeOrders}
          onClose={() => setInvoiceModalOpen(false)}
          onCreated={async (created) => {
            setInvoiceModalOpen(false)
            await refreshDetail()
            try {
              const res = await fetch(
                `/api/v1/invoices?projectId=${encodeURIComponent(project.id)}&limit=50&offset=0`,
              )
              if (res.ok) {
                const data = (await res.json()) as {
                  invoices?: Array<{
                    id: string
                    invoiceNumber: string
                    status: InvoiceStatus
                    currency: CurrencyCode
                    totalMinor: number
                    dueDate: string | null
                    paidAt: string | null
                  }>
                }
                if (data.invoices) {
                  setProjectInvoices(
                    data.invoices.map((row) => ({
                      id: row.id,
                      invoiceNumber: row.invoiceNumber,
                      status: row.status,
                      currency: row.currency,
                      totalMinor: row.totalMinor,
                      dueDate: row.dueDate ? row.dueDate.slice(0, 10) : null,
                      paidAt: row.paidAt,
                    })),
                  )
                }
              }
            } catch {
              // Link in notice banner still lets the user open the new draft invoice.
            }
            setLastCreatedInvoice({ id: created.id, invoiceNumber: created.invoiceNumber })
            setNotice(`Draft invoice ${created.invoiceNumber} created.`)
          }}
        />
      ) : null}

      {importModalOpen ? (
        <ImportMilestonesModal
          projectId={project.id}
          currency={project.currency}
          existingTitles={milestones.map((m) => m.title)}
          onClose={() => setImportModalOpen(false)}
          onImported={async (result) => {
            setImportModalOpen(false)
            setError(null)
            const refreshed = await refreshDetail()
            setNotice(
              refreshed
                ? `Imported ${result.count} ${result.count === 1 ? 'milestone' : 'milestones'} (${formatMoney(money(result.totalMinor, result.currency))}).`
                : `Imported ${result.count} ${result.count === 1 ? 'milestone' : 'milestones'} — refresh to view latest list.`,
            )
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'status'
            ? confirmAction.nextStatus === 'completed'
              ? 'Mark project completed?'
              : 'Archive project?'
            : confirmAction?.kind === 'rotate-token'
              ? 'Rotate portal link?'
              : 'Delete milestone?'
        }
        description={
          confirmAction?.kind === 'status'
            ? confirmAction.nextStatus === 'completed'
              ? 'Milestones become read-only and the client portal switches to view-only.'
              : 'The client portal link will stop working and no further edits will be allowed.'
            : confirmAction?.kind === 'rotate-token'
              ? 'The current portal URL will stop working immediately.'
              : `Delete "${confirmAction?.milestone.title ?? 'this milestone'}"? Only pending milestones can be deleted.`
        }
        confirmLabel={
          confirmAction?.kind === 'status'
            ? confirmAction.nextStatus === 'completed'
              ? 'Mark completed'
              : 'Archive project'
            : confirmAction?.kind === 'rotate-token'
              ? 'Rotate link'
              : 'Delete milestone'
        }
        tone={
          confirmAction?.kind === 'status' && confirmAction.nextStatus === 'completed'
            ? 'primary'
            : 'danger'
        }
        busy={busyKey !== null}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return
          if (confirmAction.kind === 'status') {
            void executeProjectStatus(confirmAction.nextStatus)
          } else if (confirmAction.kind === 'rotate-token') {
            void executeRotatePortalLink()
          } else {
            void executeDeleteMilestone(confirmAction.milestone)
          }
        }}
      />
    </div>
  )
}
