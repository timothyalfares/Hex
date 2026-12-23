'use client'

import { NegativeInvoiceTotalError, buildInvoiceTotals } from '@hex/core/invoices'
import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import { Minus, Receipt, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { type SerializedChangeOrder, formatSignedDelta } from './project-change-orders'
import type { SerializedMilestone } from './project-detail'

interface GenerateInvoiceModalProps {
  projectId: string
  currency: CurrencyCode
  defaultTaxRateBps: number
  milestones: SerializedMilestone[]
  changeOrders: SerializedChangeOrder[]
  onClose: () => void
  onCreated: (invoice: { id: string; invoiceNumber: string }) => Promise<void>
}

const PERCENT_RE = /^\d+(?:\.\d{1,2})?$/

function bpsToPercentInput(bps: number): string {
  if (bps === 0) return '0'
  const whole = Math.floor(bps / 100)
  const frac = String(bps % 100).padStart(2, '0')
  return frac === '00' ? String(whole) : `${whole}.${frac}`
}

function parsePercentToBps(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return 0
  if (!PERCENT_RE.test(trimmed)) return null
  const [whole = '0', frac = ''] = trimmed.split('.')
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10_000) return null
  return bps
}

export function GenerateInvoiceModal({
  projectId,
  currency,
  defaultTaxRateBps,
  milestones,
  changeOrders,
  onClose,
  onCreated,
}: GenerateInvoiceModalProps) {
  const [selectedMilestoneIds, setSelectedMilestoneIds] = useState<string[]>(() =>
    milestones.map((m) => m.id),
  )
  const [selectedChangeOrderIds, setSelectedChangeOrderIds] = useState<string[]>(() =>
    changeOrders.map((co) => co.id),
  )
  const [taxInput, setTaxInput] = useState(() => bpsToPercentInput(defaultTaxRateBps))
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, saving])

  const parsedTaxBps = parsePercentToBps(taxInput)
  const selectedLines = [
    ...milestones
      .filter((m) => selectedMilestoneIds.includes(m.id))
      .map((m) => ({ lineTotalMinor: m.amountMinor, currency: m.currency })),
    ...changeOrders
      .filter((co) => selectedChangeOrderIds.includes(co.id))
      .map((co) => ({ lineTotalMinor: co.amountDeltaMinor, currency: co.currency })),
  ]

  let previewTotals: ReturnType<typeof buildInvoiceTotals> | null = null
  let previewError: string | null = null
  if (parsedTaxBps === null) {
    previewError = 'Tax rate must be between 0% and 100% (up to 2 decimals).'
  } else if (selectedLines.length > 0) {
    try {
      previewTotals = buildInvoiceTotals(selectedLines, parsedTaxBps, currency)
    } catch (error) {
      if (error instanceof NegativeInvoiceTotalError) {
        previewError = error.message
      } else {
        previewError = 'Unable to calculate invoice totals.'
      }
    }
  }

  function toggleId(current: string[], id: string, setter: (next: string[]) => void) {
    setter(current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)

    if (selectedMilestoneIds.length === 0 && selectedChangeOrderIds.length === 0) {
      setFormError('Select at least one signed-off milestone or approved change order.')
      return
    }
    if (parsedTaxBps === null) {
      setFormError('Tax rate must be between 0% and 100% (up to 2 decimals).')
      return
    }
    if (previewError) {
      setFormError(previewError)
      return
    }

    setSaving(true)
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/invoices`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          milestoneIds: selectedMilestoneIds,
          changeOrderIds: selectedChangeOrderIds,
          dueDate: dueDate.trim() || null,
          taxRateBps: parsedTaxBps,
          notes: notes.trim() || null,
        }),
      })
      const body = (await res.json().catch(() => null)) as {
        invoice?: { id: string; invoiceNumber: string }
        error?: { message?: string }
      } | null
      if (!res.ok || !body?.invoice) {
        setFormError(body?.error?.message ?? 'Could not create draft invoice.')
        return
      }
      await onCreated(body.invoice)
    } catch {
      setFormError('Failed to create draft invoice.')
    } finally {
      setSaving(false)
    }
  }

  const canSubmit =
    !saving &&
    selectedLines.length > 0 &&
    parsedTaxBps !== null &&
    previewError === null &&
    previewTotals !== null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-4 backdrop-blur-[1px]">
      <dialog
        open
        aria-modal="true"
        aria-labelledby="generate-invoice-modal-title"
        className="relative m-0 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-surface-highest bg-surface-lowest p-6 text-left shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2
              id="generate-invoice-modal-title"
              className="font-headline text-[22px] font-bold tracking-[-0.25px] text-on-surface"
            >
              Generate invoice
            </h2>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {milestones.length > 0 ? (
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-on-surface-variant">
                Signed-off milestones
              </legend>
              <div className="space-y-1.5">
                {milestones.map((m) => (
                  <label
                    key={m.id}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-surface-highest bg-surface px-3 py-2 text-sm hover:border-outline-variant"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedMilestoneIds.includes(m.id)}
                        onChange={() =>
                          toggleId(selectedMilestoneIds, m.id, setSelectedMilestoneIds)
                        }
                        className="h-4 w-4 rounded border-outline-variant accent-primary"
                      />
                      <span className="truncate font-medium text-on-surface">{m.title}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-on-surface">
                      {formatMoney(money(m.amountMinor, m.currency))}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          {changeOrders.length > 0 ? (
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-on-surface-variant">
                Approved change orders
              </legend>
              <div className="space-y-1.5">
                {changeOrders.map((co) => {
                  const isCredit = co.amountDeltaMinor < 0
                  return (
                    <label
                      key={co.id}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-surface-highest bg-surface px-3 py-2 text-sm hover:border-outline-variant"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={selectedChangeOrderIds.includes(co.id)}
                          onChange={() =>
                            toggleId(selectedChangeOrderIds, co.id, setSelectedChangeOrderIds)
                          }
                          className="h-4 w-4 rounded border-outline-variant accent-primary"
                        />
                        <span className="truncate font-medium text-on-surface">{co.title}</span>
                        {isCredit ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-danger-container px-2 py-0.5 text-[10px] font-semibold text-on-danger-container">
                            <Minus className="h-2.5 w-2.5" aria-hidden="true" />
                            Credit
                          </span>
                        ) : null}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-xs font-medium tabular-nums ${
                          isCredit ? 'text-danger' : 'text-on-surface'
                        }`}
                      >
                        {formatSignedDelta(co.amountDeltaMinor, co.currency)}
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="invoice-tax-rate"
                className="mb-1 block text-xs font-semibold text-on-surface-variant"
              >
                Tax rate (%)
              </label>
              <input
                id="invoice-tax-rate"
                type="text"
                inputMode="decimal"
                value={taxInput}
                onChange={(e) => setTaxInput(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 font-mono text-sm tabular-nums text-on-surface focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="invoice-due-date"
                className="mb-1 block text-xs font-semibold text-on-surface-variant"
              >
                Due date
              </label>
              <input
                id="invoice-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="invoice-notes"
              className="mb-1 block text-xs font-semibold text-on-surface-variant"
            >
              Notes
            </label>
            <textarea
              id="invoice-notes"
              rows={2}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional payment terms or bank transfer instructions..."
              className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
            />
          </div>

          <div className="space-y-1.5 rounded-xl border border-surface-highest bg-surface px-4 py-3 text-xs">
            <div className="flex justify-between text-on-surface-variant">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums text-on-surface">
                {previewTotals ? formatMoney(money(previewTotals.subtotalMinor, currency)) : '—'}
              </span>
            </div>
            <div className="flex justify-between text-on-surface-variant">
              <span>Tax ({taxInput.trim() || '0'}%)</span>
              <span className="font-mono tabular-nums text-on-surface">
                {previewTotals ? formatMoney(money(previewTotals.taxMinor, currency)) : '—'}
              </span>
            </div>
            <div className="flex justify-between border-t border-surface-highest pt-1.5 text-sm font-semibold text-on-surface">
              <span>Total</span>
              <span className="font-mono tabular-nums">
                {previewTotals ? formatMoney(money(previewTotals.totalMinor, currency)) : '—'}
              </span>
            </div>
          </div>

          {previewError ? (
            <p
              role="alert"
              className="rounded-lg border border-danger/20 bg-danger-container px-3 py-2 text-xs text-on-danger-container"
            >
              {previewError}
            </p>
          ) : null}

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
              disabled={saving}
              onClick={onClose}
              className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface-variant hover:border-outline-variant hover:text-on-surface disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container disabled:opacity-50"
            >
              {saving ? 'Creating...' : 'Create draft'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  )
}
