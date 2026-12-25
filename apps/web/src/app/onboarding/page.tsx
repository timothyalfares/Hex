'use client'

import { authClient } from '@/lib/auth-client'
import { type CurrencyCode, CurrencyCodeSchema } from '@hex/core/money'
import { normalizeOrgSlug, validateOrgSlug } from '@hex/core/schemas'
import { Hexagon } from 'lucide-react'
import Link from 'next/link'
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
          router.push('/dashboard/projects')
          router.refresh()
        }
        return
      }

      const trimmedName = name.trim()
      if (!trimmedName) {
        setError('Please enter a workspace name.')
        return
      }

      const check = validateOrgSlug(slug)
      if (!check.valid) {
        setError(check.reason)
        return
      }

      const orgResult = await authClient.organization.create({
        name: trimmedName,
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

      router.push('/dashboard/projects')
      router.refresh()
    } catch {
      setError('Something went wrong while setting up your workspace.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <Link href="/" className="mb-8 flex items-center gap-3 self-start">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-on-primary">
          <Hexagon className="h-5 w-5" />
        </div>
        <div>
          <p className="font-headline text-lg font-bold leading-none tracking-tight text-on-surface">
            Hex
          </p>
          <p className="mt-1 text-xs text-outline">Workspace onboarding</p>
        </div>
      </Link>

      <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6">
        <h1 className="font-headline text-xl font-bold text-on-surface">
          {createdOrgId ? 'Finish workspace setup' : 'Create your workspace'}
        </h1>
        <p className="mt-1 text-sm text-on-surface-variant">
          {createdOrgId
            ? 'Your workspace exists — retry saving your default currency.'
            : 'Configure your studio name, URL slug, and billing currency.'}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="org-name"
              className="mb-1.5 block text-xs font-medium text-on-surface-variant"
            >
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
              className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 text-sm text-on-surface transition placeholder:text-outline focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:bg-surface-low disabled:text-outline"
            />
          </div>

          <div>
            <label
              htmlFor="org-slug"
              className="mb-1.5 block text-xs font-medium text-on-surface-variant"
            >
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
              className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 font-mono text-sm text-on-surface transition placeholder:text-outline focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:bg-surface-low disabled:text-outline"
            />
            <p className="mt-1 text-xs text-outline">Used for your workspace identity and links.</p>
          </div>

          <div>
            <label
              htmlFor="currency"
              className="mb-1.5 block text-xs font-medium text-on-surface-variant"
            >
              Default currency
            </label>
            <select
              id="currency"
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
              className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 text-sm text-on-surface transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            >
              {CurrencyCodeSchema.options.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>

          {error ? (
            <p className="rounded-lg border border-danger/30 bg-danger-container/60 px-3 py-2 text-xs text-on-danger-container">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-on-primary transition hover:bg-primary-container disabled:opacity-50"
          >
            {submitting ? 'Saving...' : createdOrgId ? 'Retry saving currency' : 'Create workspace'}
          </button>
        </form>
        <div className="mt-4 border-t border-outline-variant/40 pt-3 text-center">
          <button
            type="button"
            onClick={async () => {
              await authClient.signOut()
              router.push('/login')
              router.refresh()
            }}
            className="text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:underline"
          >
            Sign out and switch account
          </button>
        </div>
      </div>
    </main>
  )
}
