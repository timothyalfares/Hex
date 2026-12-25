'use client'

import { PasswordInput } from '@/components/password-input'
import { authClient } from '@/lib/auth-client'
import { Hexagon } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useState } from 'react'

export default function ResetPasswordPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [tokenInvalid, setTokenInvalid] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const errorParam = params.get('error')
    const tokenParam = params.get('token')?.trim() ?? ''
    if (tokenParam && !errorParam) {
      setToken(tokenParam)
      setTokenInvalid(false)
      // Remove token from browser URL/history after capturing in state.
      window.history.replaceState(null, '', '/reset-password')
    } else if (errorParam) {
      setTokenInvalid(true)
    } else {
      // Preserve an already-captured token across React StrictMode double-mount effects.
      setToken((current) => {
        if (!current) setTokenInvalid(true)
        return current
      })
    }
    setReady(true)
  }, [])

  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => {
      router.push('/login')
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [done, router])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) return
    setError(null)

    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    try {
      const result = await authClient.resetPassword({
        newPassword: password,
        token,
      })
      if (result.error) {
        if (result.error.status === 429) {
          setError('Too many requests. Please wait a minute and try again.')
          return
        }
        if (result.error.code === 'INVALID_TOKEN') {
          setTokenInvalid(true)
          return
        }
        setError(result.error.message ?? 'Could not reset your password. Please try again.')
        return
      }
      setDone(true)
    } catch {
      setError('Something went wrong while resetting your password.')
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
          <p className="mt-1 text-xs text-outline">Set a new password</p>
        </div>
      </Link>

      <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6">
        {done ? (
          <div className="space-y-4">
            <h1 className="font-headline text-xl font-bold text-on-surface">Password updated</h1>
            <p className="rounded-lg border border-outline-variant/60 bg-surface-low px-3.5 py-3 text-sm leading-relaxed text-on-surface-variant">
              Your password has been reset and existing sessions were signed out. Redirecting you to
              sign in...
            </p>
            <Link
              href="/login"
              className="block w-full rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-medium text-on-primary transition hover:bg-primary-container"
            >
              Sign in now
            </Link>
          </div>
        ) : !ready ? (
          <p className="text-sm text-on-surface-variant">Checking reset link...</p>
        ) : tokenInvalid ? (
          <div className="space-y-4">
            <h1 className="font-headline text-xl font-bold text-on-surface">
              Reset link invalid or expired
            </h1>
            <p className="text-sm leading-relaxed text-on-surface-variant">
              This password reset link is missing, expired, or has already been used. Request a new
              link to continue.
            </p>
            <Link
              href="/forgot-password"
              className="block w-full rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-medium text-on-primary transition hover:bg-primary-container"
            >
              Request a new reset link
            </Link>
          </div>
        ) : (
          <>
            <h1 className="font-headline text-xl font-bold text-on-surface">
              Choose a new password
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              Enter a new password for your Hex account.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-xs font-medium text-on-surface-variant"
                >
                  New password
                </label>
                <PasswordInput
                  id="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 text-sm text-on-surface transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
                <p className="mt-1 text-xs text-outline">Minimum 8 characters.</p>
              </div>

              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-1.5 block text-xs font-medium text-on-surface-variant"
                >
                  Confirm new password
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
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
                {submitting ? 'Updating password...' : 'Reset password'}
              </button>
            </form>
          </>
        )}
      </div>

      <p className="mt-5 text-center text-sm text-on-surface-variant">
        Back to{' '}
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
