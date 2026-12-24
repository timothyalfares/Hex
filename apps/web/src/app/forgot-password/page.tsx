'use client'

import { authClient } from '@/lib/auth-client'
import { Hexagon } from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useState } from 'react'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      const result = await authClient.requestPasswordReset({
        email: email.trim().toLowerCase(),
      })
      if (result.error) {
        if (result.error.status === 429) {
          setError('Too many requests. Please wait a minute and try again.')
          return
        }
        setError('Unable to process your request right now. Please try again.')
        return
      }
      setSubmitted(true)
    } catch {
      setError('Something went wrong. Please try again.')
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
          <p className="mt-1 text-xs text-outline">Recover access to your workspace</p>
        </div>
      </Link>

      <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6">
        <h1 className="font-headline text-xl font-bold text-on-surface">Forgot password?</h1>

        {submitted ? (
          <div className="mt-4 space-y-4">
            <p className="rounded-lg border border-outline-variant/60 bg-surface-low px-3.5 py-3 text-sm leading-relaxed text-on-surface-variant">
              If an account exists for that email, we&apos;ve sent a password reset link. Check your
              inbox (and spam folder) — the link expires in 60 minutes.
            </p>
            <Link
              href="/login"
              className="block w-full rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-medium text-on-primary transition hover:bg-primary-container"
            >
              Back to sign in
            </Link>
          </div>
        ) : (
          <>
            <p className="mt-1 text-sm text-on-surface-variant">
              Enter your work email and we&apos;ll send you a link to reset your password.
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
                {submitting ? 'Sending reset link...' : 'Send reset link'}
              </button>
            </form>
          </>
        )}
      </div>

      <p className="mt-5 text-center text-sm text-on-surface-variant">
        Remembered your password?{' '}
        <Link href="/login" className="font-medium text-primary underline underline-offset-4">
          Sign in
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
