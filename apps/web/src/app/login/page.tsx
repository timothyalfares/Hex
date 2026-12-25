'use client'

import { PasswordInput } from '@/components/password-input'
import { authClient } from '@/lib/auth-client'
import { readAuthQuery } from '@/lib/safe-next'
import { Hexagon } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useState } from 'react'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [next, setNext] = useState<string | null>(null)

  useEffect(() => {
    const query = readAuthQuery()
    setNext(query.next)
    if (query.email) setEmail(query.email)
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      const signInResult = await authClient.signIn.email({
        email: email.trim().toLowerCase(),
        password,
      })
      if (signInResult.error) {
        setError(signInResult.error.message ?? 'Invalid email or password.')
        return
      }

      if (next) {
        router.push(next)
        router.refresh()
        return
      }

      const orgsResult = await authClient.organization.list()
      const orgs = orgsResult.data ?? []
      if (orgs.length === 0) {
        router.push('/onboarding')
        router.refresh()
        return
      }

      const firstOrg = orgs[0]
      if (firstOrg) {
        await authClient.organization.setActive({ organizationId: firstOrg.id })
      }
      router.push('/dashboard/projects')
      router.refresh()
    } catch {
      setError('Something went wrong while signing in.')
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
          <p className="mt-1 text-xs text-outline">Sign in to your studio workspace</p>
        </div>
      </Link>

      <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6">
        <h1 className="font-headline text-xl font-bold text-on-surface">Welcome back</h1>
        <p className="mt-1 text-sm text-on-surface-variant">
          Access your projects, milestones, change orders, and invoices.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-xs font-medium text-on-surface-variant"
            >
              Work email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@studio.com"
              className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 text-sm text-on-surface transition placeholder:text-outline focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="password" className="text-xs font-medium text-on-surface-variant">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-primary transition hover:underline underline-offset-4"
              >
                Forgot password?
              </Link>
            </div>
            <PasswordInput
              id="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 text-sm text-on-surface transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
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
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
      </div>

      <p className="mt-5 text-center text-sm text-on-surface-variant">
        New to Hex?{' '}
        <Link
          href={
            next
              ? `/signup?next=${encodeURIComponent(next)}&email=${encodeURIComponent(email)}`
              : '/signup'
          }
          className="font-medium text-primary underline underline-offset-4"
        >
          Create an account
        </Link>
      </p>

      <div className="mt-4 flex items-center justify-center gap-4 text-xs text-outline">
        <Link href="/terms" className="transition hover:text-on-surface">
          Terms
        </Link>
        <Link href="/privacy" className="transition hover:text-on-surface">
          Privacy
        </Link>
      </div>
    </main>
  )
}
