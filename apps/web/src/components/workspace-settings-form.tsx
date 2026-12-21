'use client'

import { type CurrencyCode, CurrencyCodeSchema } from '@hex/core/money'
import type { WorkspaceSettingsValues } from '@hex/core/schemas'
import { type FormEvent, useState } from 'react'

interface WorkspaceSettingsFormProps {
  initialSettings: WorkspaceSettingsValues
  canEdit: boolean
}

export function WorkspaceSettingsForm({ initialSettings, canEdit }: WorkspaceSettingsFormProps) {
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    initialSettings.defaultCurrency,
  )
  const [brandColor, setBrandColor] = useState(initialSettings.brandColor)
  const [invoicePrefix, setInvoicePrefix] = useState(initialSettings.invoicePrefix)
  const [taxRatePercent, setTaxRatePercent] = useState(
    (initialSettings.defaultTaxRateBps / 100).toString(),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit) return

    setSaving(true)
    setError(null)
    setSavedNotice(null)

    const numericPercent = Number(taxRatePercent)
    if (!Number.isFinite(numericPercent) || numericPercent < 0 || numericPercent > 100) {
      setError('Tax rate must be between 0% and 100%.')
      setSaving(false)
      return
    }

    const defaultTaxRateBps = Math.round(numericPercent * 100)

    try {
      const res = await fetch('/api/v1/workspace/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          defaultCurrency,
          brandColor: brandColor.trim(),
          invoicePrefix: invoicePrefix.trim().toUpperCase(),
          defaultTaxRateBps,
        }),
      })
      const body = (await res.json().catch(() => null)) as {
        settings?: WorkspaceSettingsValues
        error?: { message?: string }
      } | null
      if (!res.ok) {
        setError(body?.error?.message ?? 'Could not save settings.')
        return
      }
      if (body?.settings) {
        setDefaultCurrency(body.settings.defaultCurrency)
        setBrandColor(body.settings.brandColor)
        setInvoicePrefix(body.settings.invoicePrefix)
        setTaxRatePercent((body.settings.defaultTaxRateBps / 100).toString())
      }
      setSavedNotice('Workspace settings saved.')
    } catch {
      setError('Failed to save workspace settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6"
    >
      {!canEdit ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Read-only view. Only workspace owners or admins can update these settings.
        </p>
      ) : null}

      <div>
        <label htmlFor="default-currency" className="mb-1 block text-xs font-medium text-slate-700">
          Default currency
        </label>
        <select
          id="default-currency"
          disabled={!canEdit}
          value={defaultCurrency}
          onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
        >
          {CurrencyCodeSchema.options.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="brand-color" className="mb-1 block text-xs font-medium text-slate-700">
          Brand color (hex)
        </label>
        <div className="flex items-center gap-3">
          <input
            id="brand-color"
            type="text"
            disabled={!canEdit}
            value={brandColor}
            onChange={(e) => setBrandColor(e.target.value)}
            placeholder="#0f172a"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
          />
          <span
            className="h-9 w-9 rounded-lg border border-slate-200"
            style={{
              backgroundColor: /^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : '#0f172a',
            }}
          />
        </div>
      </div>

      <div>
        <label htmlFor="invoice-prefix" className="mb-1 block text-xs font-medium text-slate-700">
          Invoice number prefix
        </label>
        <input
          id="invoice-prefix"
          type="text"
          disabled={!canEdit}
          value={invoicePrefix}
          onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
          placeholder="INV"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
        />
        <p className="mt-1 text-xs text-slate-500">1–12 uppercase letters, numbers, or hyphens.</p>
      </div>

      <div>
        <label htmlFor="tax-rate" className="mb-1 block text-xs font-medium text-slate-700">
          Default tax rate (%)
        </label>
        <input
          id="tax-rate"
          type="number"
          step="0.01"
          min="0"
          max="100"
          disabled={!canEdit}
          value={taxRatePercent}
          onChange={(e) => setTaxRatePercent(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
        />
        <p className="mt-1 text-xs text-slate-500">
          Stored server-side in integer basis points (e.g. 10.00% = 1000 bps).
        </p>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      {savedNotice ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {savedNotice}
        </p>
      ) : null}

      {canEdit ? (
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save settings'}
        </button>
      ) : null}
    </form>
  )
}
