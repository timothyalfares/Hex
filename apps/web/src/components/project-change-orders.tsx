'use client'

import { CHANGE_ORDER_MAX_DAYS_DELTA, hasChangeOrderDelta } from '@hex/core/change-orders'
import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import type { ChangeOrderStatus } from '@hex/core/states'
import { INT4_MAX } from '@hex/core/validation'
import {
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useEffect, useState } from 'react'
import { ConfirmDialog } from './confirm-dialog'
import { DeliverableLinkPill } from './deliverable-link-pill'
import { SendReminderButton } from './send-reminder-button'

export interface SerializedChangeOrder {
  id: string
  title: string
  description: string | null
  deliverableUrl?: string | null
  deliverableLabel?: string | null
  amountDeltaMinor: number
  currency: CurrencyCode
  daysDelta: number
  status: ChangeOrderStatus
  sentAt: string | null
  approvedAt: string | null
  approvedBy: string | null
  declinedAt: string | null
  declinedBy: string | null
  declineNote: string | null
  billedInvoiceId?: string | null
  lastRemindedAt?: string | null
  createdAt: string
  updatedAt: string
}

interface ProjectChangeOrdersProps {
  projectId: string
  currency: CurrencyCode
  changeOrders: SerializedChangeOrder[]
  isReadOnly: boolean
  canManageLifecycle: boolean
  busyKey: string | null
  setBusyKey: (key: string | null) => void
  onRefresh: () => Promise<boolean>
  onError: (message: string) => void
  onNotice: (message: string) => void
  onClearFeedback: () => void
}

const CHANGE_ORDER_STATUS_STYLES: Record<
  ChangeOrderStatus,
  { label: string; badge: string; dot: string }
> = {
  draft: {
    label: 'Draft',
    badge: 'bg-surface-high text-on-surface-variant',
    dot: 'bg-outline',
  },
  sent: {
    label: 'Sent to client',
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

const MAJOR_AMOUNT_RE = /^\d+(?:\.\d{1,2})?$/
const SIGNED_INT_RE = /^-?\d+$/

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

export function formatSignedDelta(amountDeltaMinor: number, currency: CurrencyCode): string {
  if (amountDeltaMinor === 0) {
    return formatMoney(money(0, currency))
  }
  const formatted = formatMoney(money(Math.abs(amountDeltaMinor), currency))
  return amountDeltaMinor > 0 ? `+${formatted}` : `-${formatted}`
}

export function formatDaysDelta(daysDelta: number): string {
  if (daysDelta === 0) return 'No schedule change'
  const abs = Math.abs(daysDelta)
  return `${daysDelta > 0 ? '+' : '-'}${abs} ${abs === 1 ? 'day' : 'days'}`
}

function parseNonNegativeMajorToMinor(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return 0
  }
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

function parseDaysDeltaInput(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return 0
  }
  if (!SIGNED_INT_RE.test(trimmed)) {
    return null
  }
  const days = Number(trimmed)
  if (!Number.isSafeInteger(days) || Math.abs(days) > CHANGE_ORDER_MAX_DAYS_DELTA) {
    return null
  }
  return days === 0 ? 0 : days
}

function minorToAbsInputValue(amountDeltaMinor: number): string {
  const abs = Math.abs(amountDeltaMinor)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  return `${whole}.${frac}`
}

export function ProjectChangeOrders({
  projectId,
  currency,
  changeOrders,
  isReadOnly,
  canManageLifecycle,
  busyKey,
  setBusyKey,
  onRefresh,
  onError,
  onNotice,
  onClearFeedback,
}: ProjectChangeOrdersProps) {
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<SerializedChangeOrder | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [deliverableUrl, setDeliverableUrl] = useState('')
  const [deliverableLabel, setDeliverableLabel] = useState('')
  const [direction, setDirection] = useState<'addon' | 'credit'>('addon')
  const [amountInput, setAmountInput] = useState('')
  const [daysInput, setDaysInput] = useState('0')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<SerializedChangeOrder | null>(null)

  useEffect(() => {
    if (!modalOpen) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving) {
        setModalOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [modalOpen, saving])

  const previewAbsMinor = parseNonNegativeMajorToMinor(amountInput)
  const previewSignedMinor =
    previewAbsMinor === null
      ? null
      : previewAbsMinor === 0
        ? 0
        : direction === 'credit'
          ? -previewAbsMinor
          : previewAbsMinor
  const previewDays = parseDaysDeltaInput(daysInput)
  const previewIsNoOp =
    previewSignedMinor !== null &&
    previewDays !== null &&
    !hasChangeOrderDelta(previewSignedMinor, previewDays)

  function openCreateModal() {
    setEditing(null)
    setTitle('')
    setDescription('')
    setDeliverableUrl('')
    setDeliverableLabel('')
    setDirection('addon')
    setAmountInput('')
    setDaysInput('0')
    setFormError(null)
    setModalOpen(true)
  }

  function openEditModal(co: SerializedChangeOrder) {
    setEditing(co)
    setTitle(co.title)
    setDescription(co.description ?? '')
    setDeliverableUrl(co.deliverableUrl ?? '')
    setDeliverableLabel(co.deliverableLabel ?? '')
    setDirection(co.amountDeltaMinor < 0 ? 'credit' : 'addon')
    setAmountInput(minorToAbsInputValue(co.amountDeltaMinor))
    setDaysInput(String(co.daysDelta))
    setFormError(null)
    setModalOpen(true)
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    onClearFeedback()

    const absMinor = parseNonNegativeMajorToMinor(amountInput)
    if (absMinor === null) {
      setFormError('Enter a valid non-negative amount with up to 2 decimal places.')
      return
    }
    const amountDeltaMinor = absMinor === 0 ? 0 : direction === 'credit' ? -absMinor : absMinor

    if (amountDeltaMinor < 0 && !canManageLifecycle) {
      setFormError('Only workspace owners or admins can create or edit scope credits.')
      return
    }

    const daysDelta = parseDaysDeltaInput(daysInput)
    if (daysDelta === null) {
      setFormError(
        `Timeline impact must be a whole number between -${CHANGE_ORDER_MAX_DAYS_DELTA} and ${CHANGE_ORDER_MAX_DAYS_DELTA} days.`,
      )
      return
    }

    if (!hasChangeOrderDelta(amountDeltaMinor, daysDelta)) {
      setFormError('Change order must include a price or timeline change.')
      return
    }

    const trimmedUrl = deliverableUrl.trim()
    const trimmedLabel = deliverableLabel.trim()
    if (!trimmedUrl && trimmedLabel) {
      setFormError('Provide a deliverable https:// link before adding a link label.')
      return
    }

    setSaving(true)
    try {
      const url = editing
        ? `/api/v1/projects/${projectId}/change-orders/${editing.id}`
        : `/api/v1/projects/${projectId}/change-orders`
      const res = await fetch(url, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          deliverableUrl: trimmedUrl || null,
          deliverableLabel: trimmedUrl ? trimmedLabel || null : null,
          amountDeltaMinor,
          daysDelta,
        }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string }
        } | null
        setFormError(body?.error?.message ?? 'Could not save change order.')
        return
      }
      setModalOpen(false)
      const refreshed = await onRefresh()
      if (refreshed) {
        onNotice(editing ? 'Change order updated.' : 'Change order saved as draft.')
      }
    } catch {
      setFormError('Failed to save change order.')
    } finally {
      setSaving(false)
    }
  }

  async function handleStatus(
    co: SerializedChangeOrder,
    nextStatus: 'draft' | 'sent',
    noticeMessage: string,
  ) {
    setBusyKey(`co:${co.id}:${nextStatus}`)
    onClearFeedback()
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/change-orders/${co.id}/status`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string }
        } | null
        onError(body?.error?.message ?? 'Could not update change order status.')
        return
      }
      const refreshed = await onRefresh()
      if (refreshed) {
        onNotice(noticeMessage)
      }
    } catch {
      onError('Failed to update change order status.')
    } finally {
      setBusyKey(null)
    }
  }

  function handleDelete(co: SerializedChangeOrder) {
    setConfirmDelete(co)
  }

  async function executeDeleteChangeOrder() {
    if (!confirmDelete) return
    const co = confirmDelete
    setBusyKey(`co:${co.id}:delete`)
    onClearFeedback()
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/change-orders/${co.id}`, {
        method: 'DELETE',
      })
      if (res.status === 204) {
        setConfirmDelete(null)
        const refreshed = await onRefresh()
        if (refreshed) {
          onNotice('Change order deleted.')
        }
        return
      }
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string }
      } | null
      setConfirmDelete(null)
      onError(body?.error?.message ?? 'Could not delete change order.')
    } catch {
      setConfirmDelete(null)
      onError('Failed to delete change order.')
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <section aria-label="Change orders" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface">
            Change orders
          </h2>
          <p className="text-sm tabular-nums text-on-surface-variant">
            {changeOrders.length} {changeOrders.length === 1 ? 'change order' : 'change orders'} ·
            drafts stay hidden from the client portal
          </p>
        </div>

        {!isReadOnly ? (
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={openCreateModal}
            className="inline-flex w-fit items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New change order
          </button>
        ) : null}
      </div>

      {changeOrders.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-surface-highest bg-surface-lowest px-6 py-12 text-center">
          <p className="font-headline text-[18px] font-bold text-on-surface">
            No change orders yet
          </p>
          <p className="mt-1 max-w-sm text-sm text-on-surface-variant">
            Log mid-project scope additions, timeline adjustments, or approved credits and send them
            through the existing client portal.
          </p>
          {!isReadOnly ? (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={openCreateModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create first change order
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          {changeOrders.map((co) => {
            const style = CHANGE_ORDER_STATUS_STYLES[co.status]
            const isCredit = co.amountDeltaMinor < 0
            const canMutateThis = !isCredit || canManageLifecycle
            const isItemBusy = busyKey?.startsWith(`co:${co.id}:`) ?? false

            return (
              <article
                key={co.id}
                className="rounded-xl border border-surface-highest bg-surface-lowest p-5 transition-colors duration-150 hover:border-outline-variant"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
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
                      {co.billedInvoiceId ? (
                        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-primary-tint px-2.5 py-0.5 text-xs font-semibold text-primary">
                          Invoiced
                        </span>
                      ) : null}
                    </div>

                    {co.description ? (
                      <p className="text-sm text-on-surface-variant">{co.description}</p>
                    ) : null}

                    {co.deliverableUrl ? (
                      <div className="pt-0.5">
                        <DeliverableLinkPill url={co.deliverableUrl} label={co.deliverableLabel} />
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant">
                      <span
                        className={`font-mono text-[13px] font-medium tabular-nums ${
                          isCredit ? 'text-danger' : 'text-on-surface'
                        }`}
                      >
                        {formatSignedDelta(co.amountDeltaMinor, co.currency)}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {formatDaysDelta(co.daysDelta)}
                      </span>
                      {co.status === 'sent' && co.sentAt ? (
                        <span className="tabular-nums">Sent {formatShortDate(co.sentAt)}</span>
                      ) : null}
                    </div>

                    {co.status === 'approved' && co.approvedAt ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg bg-success-container px-2.5 py-1.5 text-xs font-medium text-on-success-container">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Approved by {co.approvedBy} on {formatShortDate(co.approvedAt)}
                        </span>
                      </div>
                    ) : null}

                    {co.status === 'declined' && co.declinedAt ? (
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
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                    {!isReadOnly && co.status === 'draft' ? (
                      canMutateThis ? (
                        <>
                          <button
                            type="button"
                            disabled={isItemBusy || busyKey !== null}
                            onClick={() =>
                              handleStatus(co, 'sent', 'Change order sent to client portal.')
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-primary-tint px-3 py-1.5 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-secondary-container disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            Send to client
                          </button>
                          <button
                            type="button"
                            disabled={isItemBusy || busyKey !== null}
                            onClick={() => openEditModal(co)}
                            aria-label={`Edit ${co.title}`}
                            className="rounded-lg p-1.5 text-on-surface-variant transition-colors duration-150 hover:bg-primary-tint hover:text-primary disabled:opacity-50"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          {canManageLifecycle ? (
                            <button
                              type="button"
                              disabled={isItemBusy || busyKey !== null}
                              onClick={() => handleDelete(co)}
                              aria-label={`Delete ${co.title}`}
                              className="rounded-lg p-1.5 text-on-surface-variant transition-colors duration-150 hover:bg-danger-container hover:text-on-danger-container disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Admin only (scope credit)
                        </span>
                      )
                    ) : null}

                    {!isReadOnly && co.status === 'sent' ? (
                      <>
                        <SendReminderButton
                          endpoint={`/api/v1/projects/${projectId}/change-orders/${co.id}/remind`}
                          itemLabel={co.title}
                          lastRemindedAt={co.lastRemindedAt ?? null}
                          disabled={isItemBusy || busyKey !== null}
                          onNotice={onNotice}
                          onError={onError}
                          onReminded={() => {
                            void onRefresh()
                          }}
                        />
                        {canMutateThis ? (
                          <button
                            type="button"
                            disabled={isItemBusy || busyKey !== null}
                            onClick={() =>
                              handleStatus(co, 'draft', 'Change order recalled to draft.')
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Recall to draft
                          </button>
                        ) : null}
                        <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Awaiting client
                        </span>
                      </>
                    ) : null}

                    {co.status === 'approved' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/dashboard/projects/${projectId}/receipts/change-order/${co.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-primary/40 hover:bg-primary-tint hover:text-primary"
                        >
                          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                          Receipt
                        </Link>
                        <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Approved &amp; locked
                        </span>
                      </div>
                    ) : null}

                    {co.status === 'declined' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/dashboard/projects/${projectId}/receipts/change-order/${co.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-lowest px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors duration-150 hover:border-primary/40 hover:bg-primary-tint hover:text-primary"
                        >
                          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                          Record
                        </Link>
                        <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Declined &amp; locked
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

      {modalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="change-order-modal-title"
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="change-order-modal-title"
                className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
              >
                {editing ? 'Edit change order' : 'New change order'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label
                  htmlFor="change-order-title"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Title *
                </label>
                <input
                  id="change-order-title"
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Add SSO integration"
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
              </div>

              <fieldset className="space-y-1.5">
                <legend className="text-xs font-semibold text-on-surface-variant">
                  Price adjustment type
                </legend>
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-surface-low p-1">
                  <button
                    type="button"
                    aria-pressed={direction === 'addon'}
                    onClick={() => setDirection('addon')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                      direction === 'addon'
                        ? 'bg-surface-lowest text-primary shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add-on (+)
                  </button>
                  <button
                    type="button"
                    aria-pressed={direction === 'credit'}
                    disabled={!canManageLifecycle}
                    onClick={() => setDirection('credit')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                      direction === 'credit'
                        ? 'bg-danger-container text-on-danger-container shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    Scope credit (-)
                  </button>
                </div>
                {!canManageLifecycle ? (
                  <p className="text-[11px] text-on-surface-variant">
                    Owner/admin only for negative scope credits.
                  </p>
                ) : null}
              </fieldset>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="change-order-amount"
                    className="mb-1 block text-xs font-semibold text-on-surface-variant"
                  >
                    Amount ({currency})
                  </label>
                  <input
                    id="change-order-amount"
                    type="text"
                    inputMode="decimal"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="change-order-days"
                    className="mb-1 block text-xs font-semibold text-on-surface-variant"
                  >
                    Timeline impact (days)
                  </label>
                  <input
                    id="change-order-days"
                    type="number"
                    min={-CHANGE_ORDER_MAX_DAYS_DELTA}
                    max={CHANGE_ORDER_MAX_DAYS_DELTA}
                    step={1}
                    value={daysInput}
                    onChange={(e) => setDaysInput(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 font-mono text-sm tabular-nums text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-surface-highest bg-surface px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-on-surface-variant">Preview</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {previewSignedMinor !== null && previewSignedMinor < 0 ? (
                      <span className="rounded-full bg-danger-container px-2 py-0.5 text-[11px] font-semibold text-on-danger-container">
                        Scope credit
                      </span>
                    ) : null}
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        previewSignedMinor !== null && previewSignedMinor < 0
                          ? 'text-danger'
                          : 'text-on-surface'
                      }`}
                    >
                      {previewSignedMinor === null
                        ? 'Invalid amount'
                        : formatSignedDelta(previewSignedMinor, currency)}
                    </span>
                    <span className="text-outline-variant">·</span>
                    <span className="tabular-nums text-on-surface-variant">
                      {previewDays === null ? 'Invalid days' : formatDaysDelta(previewDays)}
                    </span>
                  </div>
                </div>
                {previewIsNoOp ? (
                  <p className="mt-1 text-[11px] text-warning">
                    Enter a non-zero price or timeline change to continue.
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="change-order-description"
                  className="mb-1 block text-xs font-semibold text-on-surface-variant"
                >
                  Description
                </label>
                <textarea
                  id="change-order-description"
                  rows={3}
                  maxLength={4000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional scope context and acceptance criteria..."
                  className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="change-order-deliverable-url"
                    className="mb-1 block text-xs font-semibold text-on-surface-variant"
                  >
                    Reference link (optional)
                  </label>
                  <input
                    id="change-order-deliverable-url"
                    type="url"
                    maxLength={2048}
                    value={deliverableUrl}
                    onChange={(e) => setDeliverableUrl(e.target.value)}
                    placeholder="https://www.loom.com/share/..."
                    className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="change-order-deliverable-label"
                    className="mb-1 block text-xs font-semibold text-on-surface-variant"
                  >
                    Link label (optional)
                  </label>
                  <input
                    id="change-order-deliverable-label"
                    type="text"
                    maxLength={60}
                    value={deliverableLabel}
                    onChange={(e) => setDeliverableLabel(e.target.value)}
                    placeholder="Auto-detected if blank"
                    className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              {formError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-danger/20 bg-danger-container px-3 py-2 text-xs text-on-danger-container"
                >
                  {formError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editing ? 'Save changes' : 'Save draft'}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete change order?"
        description={`Delete "${confirmDelete?.title ?? 'this change order'}"? Only draft change orders can be deleted.`}
        confirmLabel="Delete change order"
        busy={confirmDelete !== null && busyKey === `co:${confirmDelete.id}:delete`}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          void executeDeleteChangeOrder()
        }}
      />
    </section>
  )
}
