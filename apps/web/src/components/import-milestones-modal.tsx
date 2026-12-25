'use client'

import {
  type ImportDetectedFormat,
  type ImportRowWarningCode,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_MILESTONES,
  MAX_IMPORT_TEXT_LENGTH,
  type ParsedMilestoneRow,
  SAMPLE_SOW_IMPORT_TEXT,
  annotateDuplicateWarnings,
  computeImportPreviewTotal,
  parseMilestoneImportText,
  parseMinorUnitsFromString,
} from '@hex/core/milestone-import'
import { type CurrencyCode, formatMoney, money } from '@hex/core/money'
import { hasControlChars, parseCalendarDateUtc } from '@hex/core/validation'
import { AlertTriangle, FileSpreadsheet, Trash2, Upload, X } from 'lucide-react'
import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'

interface ImportMilestonesModalProps {
  projectId: string
  currency: CurrencyCode
  existingTitles: string[]
  onClose: () => void
  onImported: (result: {
    count: number
    totalMinor: number
    currency: CurrencyCode
  }) => Promise<void>
}

const FORMAT_LABELS: Record<ImportDetectedFormat, string> = {
  empty: '',
  csv: 'CSV',
  tsv: 'TSV',
  markdown_table: 'Markdown table',
  pipe: 'Pipe table',
  sow_lines: 'SOW lines',
}

const AMOUNT_WARNINGS = new Set<ImportRowWarningCode>([
  'missing_amount',
  'invalid_amount',
  'negative_amount',
  'ambiguous_amount',
])

const BLOCKING_WARNINGS = new Set<ImportRowWarningCode>([...AMOUNT_WARNINGS, 'invalid_date'])

function warningLabel(code: ImportRowWarningCode, currency: CurrencyCode): string {
  switch (code) {
    case 'summary_row':
      return 'Summary/tax row — skipped by default'
    case 'duplicate_existing':
      return 'Matches an existing milestone title'
    case 'duplicate_title':
      return 'Duplicate title in this import'
    case 'currency_mismatch':
      return `Currency differs from ${currency} (no FX conversion)`
    case 'missing_amount':
      return 'Enter an amount'
    case 'negative_amount':
      return 'Amount cannot be negative'
    case 'ambiguous_amount':
      return 'Use e.g. 4250.50'
    case 'invalid_amount':
      return 'Invalid amount'
    case 'invalid_date':
      return 'Use YYYY-MM-DD'
  }
}

function getRowValidation(row: ParsedMilestoneRow): {
  hasBlocking: boolean
  titleError: string | null
} {
  const trimmedTitle = row.title.trim()
  let titleError: string | null = null
  if (trimmedTitle.length === 0) titleError = 'Title required'
  else if (trimmedTitle.length > 160) titleError = 'Title max 160 chars'
  else if (hasControlChars(trimmedTitle)) titleError = 'Single line only'

  const hasBlockingWarning = row.warnings.some((code) => BLOCKING_WARNINGS.has(code))
  return {
    hasBlocking: titleError !== null || row.amountMinor === null || hasBlockingWarning,
    titleError,
  }
}

function recalculateRowAmount(
  row: ParsedMilestoneRow,
  amountInput: string,
  currency: CurrencyCode,
): ParsedMilestoneRow {
  const stripped: ImportRowWarningCode[] = row.warnings.filter(
    (code) =>
      code !== 'missing_amount' &&
      code !== 'invalid_amount' &&
      code !== 'negative_amount' &&
      code !== 'ambiguous_amount' &&
      code !== 'currency_mismatch',
  )
  const parsed = parseMinorUnitsFromString(amountInput, currency)
  if (parsed.ok) {
    if (parsed.currencyMismatch) stripped.push('currency_mismatch')
    return {
      ...row,
      amountInput,
      amountMinor: parsed.amountMinor,
      detectedCurrency: parsed.detectedCurrency,
      warnings: stripped,
    }
  }
  stripped.push(parsed.code)
  return {
    ...row,
    amountInput,
    amountMinor: null,
    detectedCurrency: null,
    warnings: stripped,
  }
}

function recalculateRowDate(row: ParsedMilestoneRow, dueDateInput: string): ParsedMilestoneRow {
  const trimmed = dueDateInput.trim()
  const stripped: ImportRowWarningCode[] = row.warnings.filter((code) => code !== 'invalid_date')
  if (trimmed.length > 0 && parseCalendarDateUtc(trimmed) === null) {
    stripped.push('invalid_date')
  }
  return { ...row, dueDateInput, warnings: stripped }
}

export function ImportMilestonesModal({
  projectId,
  currency,
  existingTitles,
  onClose,
  onImported,
}: ImportMilestonesModalProps) {
  const textareaId = useId()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [rawText, setRawText] = useState('')
  const [format, setFormat] = useState<ImportDetectedFormat>('empty')
  const [rows, setRows] = useState<ParsedMilestoneRow[]>([])
  const [totalDetectedRows, setTotalDetectedRows] = useState(0)
  const [truncatedCount, setTruncatedCount] = useState(0)
  const [parseError, setParseError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, saving])

  function applyParsedText(nextText: string) {
    setRawText(nextText)
    setFormError(null)
    const parsed = parseMilestoneImportText(nextText, currency, existingTitles)
    setFormat(parsed.format)
    setRows(parsed.rows)
    setTotalDetectedRows(parsed.totalDetectedRows)
    setTruncatedCount(parsed.truncatedCount)
    setParseError(parsed.error)
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setFormError(null)
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setFormError('File is too large. Please upload a .csv, .tsv, or .txt file under 100 KB.')
      return
    }
    try {
      const text = await file.text()
      if (text.includes('\0')) {
        setFormError(
          'This file appears to be binary (e.g., PDF or Excel). Export it as CSV/TXT or copy-paste the fee table directly.',
        )
        return
      }
      applyParsedText(text)
    } catch {
      setFormError('Could not read the selected file.')
    }
  }

  function updateRows(updater: (prev: ParsedMilestoneRow[]) => ParsedMilestoneRow[]) {
    setFormError(null)
    setRows((prev) => annotateDuplicateWarnings(updater(prev), existingTitles))
  }

  const previewStats = useMemo(() => computeImportPreviewTotal(rows, currency), [rows, currency])
  const includedRows = useMemo(() => rows.filter((row) => row.included), [rows])
  const blockingCount = useMemo(
    () => includedRows.filter((row) => getRowValidation(row).hasBlocking).length,
    [includedRows],
  )
  const canSubmit =
    !saving &&
    !parseError &&
    includedRows.length > 0 &&
    includedRows.length <= MAX_IMPORT_MILESTONES &&
    blockingCount === 0

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return

    setFormError(null)
    setSaving(true)
    try {
      const payload = {
        items: includedRows.map((row) => ({
          title: row.title.trim(),
          amountMinor: row.amountMinor as number,
          ...(row.dueDateInput.trim().length > 0 ? { dueDate: row.dueDateInput.trim() } : {}),
          ...(row.description.trim().length > 0 ? { description: row.description.trim() } : {}),
        })),
      }

      const res = await fetch(`/api/v1/projects/${projectId}/milestones/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = (await res.json().catch(() => null)) as {
        count?: number
        totalMinor?: number
        currency?: CurrencyCode
        error?: { message?: string }
      } | null

      if (!res.ok) {
        setFormError(body?.error?.message ?? 'Could not import milestones. Please review rows.')
        return
      }

      await onImported({
        count: body?.count ?? payload.items.length,
        totalMinor: body?.totalMinor ?? previewStats.totalMinor,
        currency: body?.currency ?? currency,
      })
    } catch {
      setFormError('Network error while importing milestones.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/40 p-3 backdrop-blur-[1px] sm:p-6">
      <dialog
        open
        aria-modal="true"
        aria-labelledby="import-milestones-modal-title"
        className="relative m-0 flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-surface-highest bg-surface-lowest text-left shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-surface-highest px-5 py-4 sm:px-6">
          <div>
            <h2
              id="import-milestones-modal-title"
              className="flex items-center gap-2 font-headline text-[20px] font-bold tracking-[-0.2px] text-on-surface"
            >
              <FileSpreadsheet className="h-5 w-5 text-primary" aria-hidden="true" />
              Import milestones from SOW
            </h2>
            <p className="mt-0.5 text-sm text-on-surface-variant">
              Paste from Google Docs, Notion, PandaDoc, PDF, or CSV — or load a local file.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close import modal"
            className="rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => applyParsedText(SAMPLE_SOW_IMPORT_TEXT)}
                  className="rounded-lg border border-surface-highest bg-surface-low px-3 py-1.5 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container disabled:opacity-50"
                >
                  Insert example
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-surface-highest bg-surface-low px-3 py-1.5 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Load .csv / .tsv / .txt
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                  onChange={(e) => {
                    void handleFileSelect(e)
                  }}
                  className="sr-only"
                />
                {rawText.length > 0 ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => applyParsedText('')}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
              <span className="text-[11px] text-on-surface-variant">
                Parsed locally in your browser. Appends as pending.
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-on-surface-variant">
                <label htmlFor={textareaId} className="font-medium text-on-surface">
                  SOW text or table
                </label>
                <span className="tabular-nums">
                  {format !== 'empty' ? (
                    <span className="mr-2 rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-semibold text-primary">
                      {FORMAT_LABELS[format]}
                    </span>
                  ) : null}
                  {rawText.length.toLocaleString()} / {MAX_IMPORT_TEXT_LENGTH.toLocaleString()}
                </span>
              </div>
              <textarea
                id={textareaId}
                rows={5}
                value={rawText}
                disabled={saving}
                onChange={(e) => applyParsedText(e.target.value)}
                placeholder={[
                  '- Discovery & Audit — $4,000 (due 2027-01-15)',
                  '- UI Design & Prototype — $6,500',
                  'Or copy a fee table directly from Google Docs, Notion, PandaDoc, PDF, or Sheets.',
                ].join('\n')}
                className="w-full rounded-xl border border-surface-highest bg-surface-low px-3.5 py-2.5 font-mono text-xs text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
              />
            </div>

            {parseError ? (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-error/25 bg-error-container px-3.5 py-2.5 text-xs font-medium text-error"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {parseError}
              </div>
            ) : null}

            {truncatedCount > 0 ? (
              <div className="flex items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                Showing the first {MAX_IMPORT_MILESTONES} of {totalDetectedRows} detected rows (
                {truncatedCount} omitted — import in a second batch if needed).
              </div>
            ) : null}

            {rows.length > 0 ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-on-surface">
                    Review before importing ({includedRows.length} of {rows.length} selected)
                  </span>
                  <span className="text-on-surface-variant">
                    Currency locked to <strong className="text-on-surface">{currency}</strong>
                  </span>
                </div>

                <div className="overflow-hidden rounded-xl border border-surface-highest">
                  <div className="hidden grid-cols-[2.5rem_1fr_9rem_9rem_2.5rem] items-center gap-2 bg-surface-container/70 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant md:grid">
                    <span className="text-center">Use</span>
                    <span>Milestone title</span>
                    <span>Amount ({currency})</span>
                    <span>Due date</span>
                    <span className="sr-only">Remove</span>
                  </div>
                  <div className="divide-y divide-surface-highest bg-surface-lowest">
                    {rows.map((row) => {
                      const validation = getRowValidation(row)
                      const metaWarnings = row.warnings.filter(
                        (code) => !AMOUNT_WARNINGS.has(code) && code !== 'invalid_date',
                      )
                      const amountWarnings = row.warnings.filter((code) =>
                        AMOUNT_WARNINGS.has(code),
                      )
                      const hasDateWarning = row.warnings.includes('invalid_date')

                      return (
                        <div
                          key={row.id}
                          className={`grid grid-cols-[auto_1fr_auto] items-start gap-2.5 px-3 py-3 md:grid-cols-[2.5rem_1fr_9rem_9rem_2.5rem] md:gap-2 md:py-2.5 ${
                            row.included ? '' : 'bg-surface-low/70 opacity-70'
                          }`}
                        >
                          <div className="flex justify-center pt-1.5">
                            <input
                              type="checkbox"
                              checked={row.included}
                              disabled={saving}
                              aria-label={`Include ${row.title || 'row'}`}
                              onChange={(e) =>
                                updateRows((prev) =>
                                  prev.map((item) =>
                                    item.id === row.id
                                      ? { ...item, included: e.target.checked }
                                      : item,
                                  ),
                                )
                              }
                              className="h-4 w-4 rounded border-surface-highest accent-primary"
                            />
                          </div>

                          <div className="min-w-0">
                            <input
                              type="text"
                              value={row.title}
                              disabled={saving}
                              maxLength={160}
                              aria-label="Milestone title"
                              onChange={(e) =>
                                updateRows((prev) =>
                                  prev.map((item) =>
                                    item.id === row.id ? { ...item, title: e.target.value } : item,
                                  ),
                                )
                              }
                              className={`w-full rounded-lg border bg-surface-lowest px-2.5 py-1.5 text-xs font-medium text-on-surface focus:border-primary focus:outline-none ${
                                row.included && validation.titleError
                                  ? 'border-error'
                                  : 'border-surface-highest'
                              }`}
                            />
                            <input
                              type="text"
                              value={row.description}
                              disabled={saving}
                              maxLength={4000}
                              placeholder="Optional notes..."
                              aria-label="Milestone description"
                              onChange={(e) =>
                                updateRows((prev) =>
                                  prev.map((item) =>
                                    item.id === row.id
                                      ? { ...item, description: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                              className="mt-1 w-full rounded-md border border-transparent bg-transparent px-2.5 py-0.5 text-[11px] text-on-surface-variant placeholder:text-on-surface-variant/60 hover:border-surface-highest focus:border-primary focus:bg-surface-lowest focus:outline-none"
                            />
                            {validation.titleError || metaWarnings.length > 0 ? (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {validation.titleError ? (
                                  <span className="rounded-full bg-error-container px-2 py-0.5 text-[10px] font-semibold text-error">
                                    {validation.titleError}
                                  </span>
                                ) : null}
                                {metaWarnings.map((code) => (
                                  <span
                                    key={code}
                                    className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900"
                                  >
                                    {warningLabel(code, currency)}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>

                          <div className="flex justify-end md:col-start-5 md:row-start-1">
                            <button
                              type="button"
                              disabled={saving}
                              aria-label={`Remove ${row.title || 'row'}`}
                              onClick={() =>
                                updateRows((prev) => prev.filter((item) => item.id !== row.id))
                              }
                              className="mt-0.5 rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-error-container hover:text-error disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          <div className="col-span-3 grid grid-cols-2 gap-2 pl-6 md:contents">
                            <div className="min-w-0 md:col-start-3 md:row-start-1">
                              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-on-surface-variant md:hidden">
                                Amount ({currency})
                              </span>
                              <input
                                type="text"
                                value={row.amountInput}
                                disabled={saving}
                                placeholder="4000.00"
                                aria-label="Milestone amount"
                                onChange={(e) =>
                                  updateRows((prev) =>
                                    prev.map((item) =>
                                      item.id === row.id
                                        ? recalculateRowAmount(item, e.target.value, currency)
                                        : item,
                                    ),
                                  )
                                }
                                className={`w-full rounded-lg border bg-surface-lowest px-2.5 py-1.5 font-mono text-xs tabular-nums text-on-surface focus:border-primary focus:outline-none ${
                                  row.included && row.amountMinor === null
                                    ? 'border-error'
                                    : 'border-surface-highest'
                                }`}
                              />
                              {amountWarnings.map((code) => (
                                <p
                                  key={code}
                                  className={`mt-1 text-[10px] font-semibold leading-tight ${
                                    row.included ? 'text-error' : 'text-amber-800'
                                  }`}
                                >
                                  {warningLabel(code, currency)}
                                </p>
                              ))}
                            </div>

                            <div className="min-w-0 md:col-start-4 md:row-start-1">
                              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-on-surface-variant md:hidden">
                                Due date
                              </span>
                              <input
                                type="text"
                                value={row.dueDateInput}
                                disabled={saving}
                                placeholder="YYYY-MM-DD"
                                aria-label="Milestone due date"
                                onChange={(e) =>
                                  updateRows((prev) =>
                                    prev.map((item) =>
                                      item.id === row.id
                                        ? recalculateRowDate(item, e.target.value)
                                        : item,
                                    ),
                                  )
                                }
                                className={`w-full rounded-lg border bg-surface-lowest px-2.5 py-1.5 font-mono text-xs tabular-nums text-on-surface focus:border-primary focus:outline-none ${
                                  row.included && hasDateWarning
                                    ? 'border-error'
                                    : 'border-surface-highest'
                                }`}
                              />
                              {hasDateWarning ? (
                                <p
                                  className={`mt-1 text-[10px] font-semibold leading-tight ${
                                    row.included ? 'text-error' : 'text-amber-800'
                                  }`}
                                >
                                  {warningLabel('invalid_date', currency)}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {formError ? (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-error/25 bg-error-container px-3.5 py-2.5 text-xs font-medium text-error"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {formError}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 border-t border-surface-highest bg-surface-low px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="text-xs text-on-surface-variant">
              {includedRows.length > 0 ? (
                <span>
                  Selected total:{' '}
                  <strong className="font-mono text-sm tabular-nums text-on-surface">
                    {formatMoney(money(previewStats.totalMinor, currency))}
                  </strong>
                  {blockingCount > 0 ? (
                    <span className="ml-2 font-semibold text-error">
                      · Fix {blockingCount} {blockingCount === 1 ? 'row' : 'rows'} before importing
                    </span>
                  ) : null}
                </span>
              ) : (
                <span>Paste SOW text or load a file to preview milestones.</span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmit}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-container disabled:opacity-50"
              >
                {saving
                  ? 'Importing…'
                  : `Import ${includedRows.length} ${includedRows.length === 1 ? 'milestone' : 'milestones'}`}
              </button>
            </div>
          </div>
        </form>
      </dialog>
    </div>
  )
}
