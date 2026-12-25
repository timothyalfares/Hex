'use client'

import { getReminderCooldownState } from '@hex/core/reminders'
import { Bell, Clock, Loader2, Send, X } from 'lucide-react'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'

const MAX_NOTE_LENGTH = 500

export interface SendReminderButtonProps {
  endpoint: string
  itemLabel: string
  lastRemindedAt?: string | null
  disabled?: boolean
  onReminded?: (sentAtIso: string) => void
  onError?: (message: string) => void
  onNotice?: (message: string) => void
  variant?: 'compact' | 'default'
}

function formatRelativeAgo(iso: string, nowMs: number): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return 'recently'
  const diffSeconds = Math.max(0, Math.floor((nowMs - parsed) / 1000))
  if (diffSeconds < 60) return 'just now'
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) return `${diffMinutes}m ago`
  const diffHours = Math.floor(diffMinutes / 60)
  return `${diffHours}h ago`
}

function formatCooldownRemaining(retryAfterSeconds: number): string {
  const hours = Math.floor(retryAfterSeconds / 3600)
  const minutes = Math.ceil((retryAfterSeconds % 3600) / 60)
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${Math.max(1, minutes)}m`
}

export function SendReminderButton({
  endpoint,
  itemLabel,
  lastRemindedAt = null,
  disabled = false,
  onReminded,
  onError,
  onNotice,
  variant = 'compact',
}: SendReminderButtonProps) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [localLastRemindedAt, setLocalLastRemindedAt] = useState<string | null>(lastRemindedAt)
  const [nowMs, setNowMs] = useState<number | null>(null)

  const titleId = useId()
  const descriptionId = useId()
  const noteId = useId()
  const noteInputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setLocalLastRemindedAt(lastRemindedAt)
  }, [lastRemindedAt])

  useEffect(() => {
    setNowMs(Date.now())
  }, [])

  useEffect(() => {
    if (!open) return
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    noteInputRef.current?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      previouslyFocused?.focus()
    }
  }, [open, busy])

  const effectiveLastRemindedAt = localLastRemindedAt
  const parsedLastReminded = effectiveLastRemindedAt ? new Date(effectiveLastRemindedAt) : null
  const validLastReminded =
    parsedLastReminded && !Number.isNaN(parsedLastReminded.getTime()) ? parsedLastReminded : null

  const cooldown =
    nowMs !== null
      ? getReminderCooldownState(validLastReminded, new Date(nowMs))
      : {
          eligible: true,
          lastRemindedAt: validLastReminded,
          nextEligibleAt: null,
          retryAfterSeconds: 0,
        }

  const isCoolingDown = nowMs !== null && !cooldown.eligible

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setModalError(null)

    const trimmedNote = note.trim()
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(trimmedNote.length > 0 ? { note: trimmedNote } : {}),
      })
      const payload = (await response.json().catch(() => null)) as {
        sentAt?: string
        error?: { message?: string }
      } | null

      if (!response.ok) {
        const message = payload?.error?.message ?? 'Unable to send reminder right now.'
        setModalError(message)
        onError?.(message)
        return
      }

      const sentAtIso = payload?.sentAt ?? new Date().toISOString()
      setLocalLastRemindedAt(sentAtIso)
      setNowMs(Date.now())
      setNote('')
      setOpen(false)
      onReminded?.(sentAtIso)
      onNotice?.(`Reminder sent for "${itemLabel}".`)
    } catch {
      const message = 'Network error while sending reminder. Please try again.'
      setModalError(message)
      onError?.(message)
    } finally {
      setBusy(false)
    }
  }

  const buttonClass =
    variant === 'default'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-lowest px-3.5 py-2 text-sm font-semibold text-on-surface transition-colors duration-150 hover:border-primary/40 hover:bg-primary-tint hover:text-primary disabled:opacity-50'
      : 'inline-flex items-center gap-1 rounded-lg bg-primary-tint px-3 py-1.5 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-secondary-container disabled:opacity-50'

  const cooldownClass =
    variant === 'default'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-container px-3.5 py-2 text-sm font-medium text-on-surface-variant'
      : 'inline-flex items-center gap-1 rounded-lg border border-surface-highest bg-surface-container px-2.5 py-1.5 text-xs font-medium text-on-surface-variant'

  return (
    <>
      {isCoolingDown && effectiveLastRemindedAt && nowMs !== null ? (
        <span
          title={`Next reminder available in ${formatCooldownRemaining(cooldown.retryAfterSeconds)}`}
          className={cooldownClass}
        >
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          Reminded {formatRelativeAgo(effectiveLastRemindedAt, nowMs)}
        </span>
      ) : (
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => {
            setModalError(null)
            setOpen(true)
          }}
          className={buttonClass}
        >
          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          Send reminder
        </button>
      )}

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
          <dialog
            open
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            className="relative m-0 w-full max-w-md rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
          >
            <div className="mb-3 flex items-start justify-between gap-4">
              <h2
                id={titleId}
                className="font-headline text-[20px] font-bold leading-snug tracking-[-0.25px] text-on-surface"
              >
                Send client reminder
              </h2>
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
                aria-label="Close reminder dialog"
                className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p id={descriptionId} className="text-sm leading-relaxed text-on-surface-variant">
              Email your client a friendly nudge for{' '}
              <span className="font-semibold text-on-surface">{itemLabel}</span> with a direct link
              to their portal. Reminders have a 24-hour cooldown per item.
            </p>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor={noteId} className="text-xs font-semibold text-on-surface">
                    Optional note
                  </label>
                  <span className="text-xs tabular-nums text-on-surface-variant">
                    {note.length}/{MAX_NOTE_LENGTH}
                  </span>
                </div>
                <textarea
                  ref={noteInputRef}
                  id={noteId}
                  rows={3}
                  maxLength={MAX_NOTE_LENGTH}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={busy}
                  placeholder="Quick bump before Friday's sprint review..."
                  className="w-full resize-none rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                />
              </div>

              {modalError ? (
                <p
                  role="alert"
                  className="rounded-lg bg-danger-container px-3 py-2 text-xs font-medium text-on-danger-container"
                >
                  {modalError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" aria-hidden="true" />
                      Send reminder
                    </>
                  )}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      ) : null}
    </>
  )
}
