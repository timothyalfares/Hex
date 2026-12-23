'use client'

import type { BusinessProfileRecord } from '@hex/db'
import { type FormEvent, useState } from 'react'

interface BusinessProfileFormProps {
  initialProfile: BusinessProfileRecord
  canEdit: boolean
}

const INPUT_CLASS =
  'w-full rounded-lg border border-surface-highest bg-surface-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:bg-surface-low disabled:text-on-surface-variant'
const LABEL_CLASS = 'mb-1 block text-xs font-semibold text-on-surface-variant'

type TextField = Exclude<keyof BusinessProfileRecord, 'paymentTermsDays'>

function toForm(profile: BusinessProfileRecord): Record<TextField, string> {
  return {
    legalName: profile.legalName ?? '',
    taxIdLabel: profile.taxIdLabel,
    taxId: profile.taxId ?? '',
    addressLine1: profile.addressLine1 ?? '',
    addressLine2: profile.addressLine2 ?? '',
    city: profile.city ?? '',
    region: profile.region ?? '',
    postalCode: profile.postalCode ?? '',
    country: profile.country ?? '',
    bankDetails: profile.bankDetails ?? '',
    invoiceFooter: profile.invoiceFooter ?? '',
  }
}

export function BusinessProfileForm({ initialProfile, canEdit }: BusinessProfileFormProps) {
  const [fields, setFields] = useState(() => toForm(initialProfile))
  const [terms, setTerms] = useState(initialProfile.paymentTermsDays.toString())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  const set = (key: TextField) => (value: string) =>
    setFields((prev) => ({ ...prev, [key]: value }))

  function input(key: TextField, id: string, label: string, placeholder?: string) {
    return (
      <div>
        <label htmlFor={id} className={LABEL_CLASS}>
          {label}
        </label>
        <input
          id={id}
          type="text"
          disabled={!canEdit}
          value={fields[key]}
          placeholder={placeholder}
          onChange={(e) => set(key)(e.target.value)}
          className={INPUT_CLASS}
        />
      </div>
    )
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit) return

    setSaving(true)
    setError(null)
    setSavedNotice(null)

    const paymentTermsDays = Number(terms)
    if (
      terms.trim() === '' ||
      !Number.isInteger(paymentTermsDays) ||
      paymentTermsDays < 0 ||
      paymentTermsDays > 365
    ) {
      setError('Payment terms must be a whole number of days between 0 and 365.')
      setSaving(false)
      return
    }

    try {
      const res = await fetch('/api/v1/workspace/business-profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...fields, paymentTermsDays }),
      })
      const body = (await res.json().catch(() => null)) as {
        profile?: BusinessProfileRecord
        error?: { message?: string }
      } | null
      if (!res.ok) {
        setError(body?.error?.message ?? 'Could not save business profile.')
        return
      }
      if (body?.profile) {
        setFields(toForm(body.profile))
        setTerms(body.profile.paymentTermsDays.toString())
      }
      setSavedNotice('Business profile saved. It applies to invoices issued from now on.')
    } catch {
      setError('Failed to save business profile.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="max-w-2xl space-y-6 rounded-xl border border-surface-highest bg-surface-lowest p-6 sm:p-7"
    >
      <div className="space-y-1">
        <h2 className="font-headline text-[16px] font-bold text-on-surface">Business profile</h2>
        <p className="text-xs text-on-surface-variant">
          Shown on client invoices. Already-issued invoices keep the details they were issued with.
        </p>
      </div>

      {!canEdit ? (
        <p className="rounded-lg bg-surface-low px-3.5 py-2.5 text-xs font-medium text-on-surface-variant">
          Read-only view. Only workspace owners or admins can update the business profile.
        </p>
      ) : null}

      <section className="space-y-4">
        {input('legalName', 'legal-name', 'Legal business name', 'Acme Studio Pty Ltd')}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {input('taxIdLabel', 'tax-id-label', 'Tax ID label', 'ABN')}
          {input('taxId', 'tax-id', 'Tax ID')}
        </div>
      </section>

      <section className="space-y-4 border-t border-surface-highest pt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
          Address
        </h3>
        {input('addressLine1', 'address-line1', 'Address line 1')}
        {input('addressLine2', 'address-line2', 'Address line 2')}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {input('city', 'city', 'City')}
          {input('region', 'region', 'State / region')}
          {input('postalCode', 'postal-code', 'Postal code')}
        </div>
        {input('country', 'country', 'Country')}
      </section>

      <section className="space-y-4 border-t border-surface-highest pt-5">
        <div>
          <label htmlFor="payment-terms" className={LABEL_CLASS}>
            Payment terms (days)
          </label>
          <input
            id="payment-terms"
            type="number"
            required
            min="0"
            max="365"
            step="1"
            disabled={!canEdit}
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
            className={`${INPUT_CLASS} tabular-nums sm:w-40`}
          />
          <p className="mt-1 text-xs text-on-surface-variant">
            Due date = issue date + terms, unless you set one when creating the invoice.
          </p>
        </div>
        <div>
          <label htmlFor="bank-details" className={LABEL_CLASS}>
            Bank / EFT payment details
          </label>
          <textarea
            id="bank-details"
            rows={3}
            maxLength={500}
            disabled={!canEdit}
            value={fields.bankDetails}
            onChange={(e) => set('bankDetails')(e.target.value)}
            placeholder={'Account name: …\nBSB: …\nAccount number: …'}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label htmlFor="invoice-footer" className={LABEL_CLASS}>
            Invoice footer note
          </label>
          <textarea
            id="invoice-footer"
            rows={2}
            maxLength={500}
            disabled={!canEdit}
            value={fields.invoiceFooter}
            onChange={(e) => set('invoiceFooter')(e.target.value)}
            className={INPUT_CLASS}
          />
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
            {saving ? 'Saving...' : 'Save business profile'}
          </button>
        </div>
      ) : null}
    </form>
  )
}
