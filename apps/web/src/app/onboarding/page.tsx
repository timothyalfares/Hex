'use client'

import { authClient } from '@/lib/auth-client'
import { type CurrencyCode, CurrencyCodeSchema } from '@hex/core/money'
import { normalizeOrgSlug, validateOrgSlug } from '@hex/core/schemas'
import { Hexagon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'

export default function OnboardingPage() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>('USD')
  const [createdOrgId, setCreatedOrgId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  function handleNameChange(value: string) {
    setName(value)
    if (!slugTouched) {
      setSlug(normalizeOrgSlug(value))
    }
  }

  async function saveCurrencyPreference(): Promise<boolean> {
    const res = await fetch('/api/v1/workspace/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ defaultCurrency }),
    })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
      setError(
        body?.error?.message ??
          'Workspace was created, but saving your default currency failed. Please retry.',
      )
      return false
    }
    return true
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      // Recovery path: if the org was already created and only settings failed, retry PATCH only.
      if (createdOrgId) {
        const saved = await saveCurrencyPreference()
        if (saved) {
          router.push('/dashboard/clients')
          router.refresh()
        }
        return
      }

      const check = validateOrgSlug(slug)
      if (!check.valid) {
        setError(check.reason)
        return
      }

      const orgResult = await authClient.organization.create({
        name: name.trim(),
        slug: check.slug,
      })
      if (orgResult.error || !orgResult.data) {
        setError(orgResult.error?.message ?? 'Could not create workspace.')
        return
      }

      setCreatedOrgId(orgResult.data.id)
      await authClient.organization.setActive({ organizationId: orgResult.data.id })

      const saved = await saveCurrencyPreference()
      if (!saved) {
        return
      }

      router.push('/dashboard/clients')
      router.refresh()
    } catch {
      setError('Something went wrong while setting up your workspace.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
          <Hexagon className="h-5 w-5" />
        </div>
        <div>
          <p className="text-lg font-semibold tracking-tight text-slate-900">
            {createdOrgId ? 'Finish workspace setup' : 'Create your workspace'}
          </p>
          <p className="text-xs text-slate-500">
            {createdOrgId
              ? 'Your workspace exists — retry saving your default currency.'
              : 'Set up your studio or agency hub'}
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <div>
          <label htmlFor="org-name" className="mb-1 block text-xs font-medium text-slate-700">
            Workspace name
          </label>
          <input
            id="org-name"
            type="text"
            required
            disabled={Boolean(createdOrgId)}
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Acme Studio"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
          />
        </div>

        <div>
          <label htmlFor="org-slug" className="mb-1 block text-xs font-medium text-slate-700">
            Workspace URL slug
          </label>
          <input
            id="org-slug"
            type="text"
            required
            disabled={Boolean(createdOrgId)}
            value={slug}
            onChange={(e) => {
              setSlugTouched(true)
              setSlug(e.target.value.toLowerCase())
            }}
            placeholder="acme-studio"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
          />
          <p className="mt-1 text-xs text-slate-500">Used later for public booking links.</p>
        </div>

        <div>
          <label htmlFor="currency" className="mb-1 block text-xs font-medium text-slate-700">
            Default currency
          </label>
          <select
            id="currency"
            value={defaultCurrency}
            onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          >
            {CurrencyCodeSchema.options.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>

        {error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
        >
          {submitting ? 'Saving...' : createdOrgId ? 'Retry saving currency' : 'Create workspace'}
        </button>
      </form>
    </main>
  )
}
