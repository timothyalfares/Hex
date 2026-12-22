'use client'

import { getReadableContrastColor } from '@hex/core/color'
import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import { type MilestoneSummary, computeMilestoneSummary } from '@hex/core/projects'
import type { MilestoneStatus, ProjectStatus } from '@hex/core/states'
import { hasControlChars } from '@hex/core/validation'
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Lock,
  MessageSquare,
  PenLine,
  X,
} from 'lucide-react'
import { useParams, useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useRef, useState } from 'react'

export interface SerializedPortalWorkspace {
  name: string
  brandColor: string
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

interface PublicPortalViewProps {
  initialWorkspace: SerializedPortalWorkspace
  initialProject: SerializedPortalProject
  initialClient: SerializedPortalClient
  initialMilestones: SerializedPortalMilestone[]
  initialSummary: MilestoneSummary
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

type ActiveModal =
  | { kind: 'sign-off'; milestone: SerializedPortalMilestone }
  | { kind: 'request-changes'; milestone: SerializedPortalMilestone }
  | null

export function PublicPortalView({
  initialWorkspace,
  initialProject,
  initialClient,
  initialMilestones,
  initialSummary,
}: PublicPortalViewProps) {
  const params = useParams<{ token: string }>()
  const router = useRouter()
  const token = typeof params.token === 'string' ? params.token : ''
  const nameInputRef = useRef<HTMLInputElement>(null)

  const [workspace, setWorkspace] = useState<SerializedPortalWorkspace>(initialWorkspace)
  const [project, setProject] = useState<SerializedPortalProject>(initialProject)
  const [client, setClient] = useState<SerializedPortalClient>(initialClient)
  const [milestones, setMilestones] = useState<SerializedPortalMilestone[]>(initialMilestones)
  const [summary, setSummary] = useState<MilestoneSummary>(initialSummary)

  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [activeModal, setActiveModal] = useState<ActiveModal>(null)
  const [signerName, setSignerName] = useState('')
  const [revisionNote, setRevisionNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  const safeBrandColor = HEX_COLOR_RE.test(workspace.brandColor) ? workspace.brandColor : '#003441'
  const brandFg = getReadableContrastColor(safeBrandColor)
  const isLightText = brandFg === '#ffffff'
  const headerChipClass = isLightText ? 'bg-white/15 text-white' : 'bg-slate-900/10 text-slate-900'
  const headerMutedClass = isLightText ? 'text-white/80' : 'text-slate-900/75'

  const canActOnMilestones = project.status === 'active'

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
      } | null
      if (!body?.workspace || !body.project || !body.client || !body.milestones || !body.summary) {
        return
      }
      setWorkspace(body.workspace)
      setProject(body.project)
      setClient(body.client)
      setMilestones(body.milestones.map(normalizeMilestone))
      setSummary(body.summary)
    } catch {
      // Keep current rendered state if background refresh fails
    }
  }

  function openSignOffModal(milestone: SerializedPortalMilestone) {
    setError(null)
    setNotice(null)
    setModalError(null)
    setSignerName('')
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

    setSubmitting(true)
    setModalError(null)
    try {
      const url = `/api/public/portal/${encodeURIComponent(token)}/milestones/${activeModal.milestone.id}/sign-off`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signerName: signerName.trim() }),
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

  return (
    <div className="flex min-h-screen flex-col bg-surface-low text-on-surface">
      {/* Contrast-safe branded portal header */}
      <header style={{ backgroundColor: safeBrandColor, color: brandFg }}>
        <div className="mx-auto max-w-4xl space-y-4 px-5 py-8 sm:px-8 sm:py-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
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
                ? 'This project is completed and read-only. You can review all milestones and sign-offs below.'
                : 'This project is not currently accepting milestone sign-offs.'}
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

        {/* Unified 3-column financial & approval summary */}
        <section
          aria-label="Project summary"
          className="grid grid-cols-1 divide-y divide-surface-highest rounded-xl border border-surface-highest bg-surface-lowest sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        >
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <span className="text-xs font-semibold text-on-surface-variant">Total value</span>
            <span className="font-mono text-[18px] font-medium tabular-nums text-on-surface">
              {formatMoney(money(summary.totalMinor, summary.currency))}
            </span>
          </div>

          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <span className="text-xs font-semibold text-on-surface-variant">Signed off</span>
            <span className="font-mono text-[18px] font-medium tabular-nums text-success">
              {formatMoney(money(summary.signedOffMinor, summary.currency))}
            </span>
          </div>

          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <span className="text-xs font-semibold text-on-surface-variant">
              Milestones approved
            </span>
            <span className="font-headline text-[22px] font-bold tabular-nums text-on-surface">
              {summary.signedOffCount} / {summary.totalCount}
            </span>
          </div>
        </section>

        {/* Deliverable Milestones */}
        <section aria-label="Deliverable milestones" className="space-y-4">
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
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-success-container px-3 py-2 text-xs font-medium text-on-success-container">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>
                            Signed off by {milestone.signedOffBy} on{' '}
                            {formatShortDate(milestone.signedOffAt)}
                          </span>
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
                            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-opacity duration-150 hover:opacity-90"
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
      </main>

      <footer className="border-t border-surface-highest bg-surface py-5 text-center text-xs text-on-surface-variant">
        Powered by Hex &middot; Zero-login client portal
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
    </div>
  )
}
