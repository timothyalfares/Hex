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
    if (
      taxRatePercent.trim() === '' ||
      !Number.isFinite(numericPercent) ||
      numericPercent < 0 ||
      numericPercent > 100
    ) {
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

  const trimmedBrandColor = brandColor.trim()

  return (
    <form
      onSubmit={handleSubmit}
      className="max-w-2xl space-y-6 rounded-xl border border-surface-highest bg-surface-lowest p-6 sm:p-7"
    >
      {!canEdit ? (
        <p className="rounded-lg bg-surface-low px-3.5 py-2.5 text-xs font-medium text-on-surface-variant">
          Read-only view. Only workspace owners or admins can update these settings.
        </p>
      ) : null}

      <section className="space-y-4">
        <h2 className="font-headline text-[16px] font-bold text-on-surface">Billing defaults</h2>

        <div>
          <label
            htmlFor="default-currency"
            className="mb-1 block text-xs font-semibold text-on-surface-variant"
          >
            Default currency
          </label>
          <select
            id="default-currency"
            disabled={!canEdit}
            value={defaultCurrency}
            onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
            className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:bg-surface-low disabled:text-on-surface-variant"
          >
            {CurrencyCodeSchema.options.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="invoice-prefix"
              className="mb-1 block text-xs font-semibold text-on-surface-variant"
            >
              Invoice number prefix
            </label>
            <input
              id="invoice-prefix"
              type="text"
              disabled={!canEdit}
              value={invoicePrefix}
              onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
              placeholder="INV"
              className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none disabled:bg-surface-low disabled:text-on-surface-variant"
            />
            <p className="mt-1 text-xs text-on-surface-variant">
              1–12 uppercase letters, numbers, or hyphens.
            </p>
          </div>

          <div>
            <label
              htmlFor="tax-rate"
              className="mb-1 block text-xs font-semibold text-on-surface-variant"
            >
              Default tax rate (%)
            </label>
            <input
              id="tax-rate"
              type="number"
              required
              step="0.01"
              min="0"
              max="100"
              disabled={!canEdit}
              value={taxRatePercent}
              onChange={(e) => setTaxRatePercent(e.target.value)}
              className="w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm tabular-nums text-on-surface focus:border-primary focus:outline-none disabled:bg-surface-low disabled:text-on-surface-variant"
            />
            <p className="mt-1 text-xs text-on-surface-variant">
              Stored server-side in integer basis points (e.g. 10.00% = 1000 bps).
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-4 border-t border-surface-highest pt-5">
        <h2 className="font-headline text-[16px] font-bold text-on-surface">
          Client portal branding
        </h2>

        <div>
          <label
            htmlFor="brand-color"
            className="mb-1 block text-xs font-semibold text-on-surface-variant"
          >
            Brand color (hex)
          </label>
          <div className="flex items-center gap-3">
            <input
              id="brand-color"
              type="text"
              disabled={!canEdit}
              value={brandColor}
              onChange={(e) => setBrandColor(e.target.value)}
              placeholder="#003441"
              className="flex-1 rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none disabled:bg-surface-low disabled:text-on-surface-variant"
            />
            <span
              aria-hidden="true"
              className="h-10 w-10 shrink-0 rounded-lg border border-surface-highest"
              style={{
                backgroundColor: /^#[0-9a-fA-F]{6}$/.test(trimmedBrandColor)
                  ? trimmedBrandColor
                  : '#003441',
              }}
            />
          </div>
        </div>
      </section>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/20 bg-danger-container px-3.5 py-2.5 text-xs text-on-danger-container"
        >
          {error}
        </p>
      ) : null}

      {savedNotice ? (
        <output className="block rounded-lg border border-success/20 bg-success-container px-3.5 py-2.5 text-xs text-on-success-container">
          {savedNotice}
        </output>
      ) : null}

      {canEdit ? (
        <div className="pt-1">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>
      ) : null}
    </form>
  )
}
