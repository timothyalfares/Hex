'use client'

import { PasswordInput } from '@/components/password-input'
import { authClient } from '@/lib/auth-client'
import { readAuthQuery } from '@/lib/safe-next'
import { Hexagon } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useState } from 'react'

export default function SignupPage() {
  const router = useRouter()
  const [name, setName] = useState('')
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
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Please enter your name.')
      return
    }
    setError(null)
    setSubmitting(true)

    try {
      const result = await authClient.signUp.email({
        name: trimmedName,
        email: email.trim().toLowerCase(),
        password,
      })
      if (result.error) {
        setError(result.error.message ?? 'Could not create your account.')
        return
      }
      router.push(next ?? '/onboarding')
      router.refresh()
    } catch {
      setError('Something went wrong while creating your account.')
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
          <p className="mt-1 text-xs text-outline">Start your agency client hub</p>
        </div>
      </Link>

      <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6">
        <h1 className="font-headline text-xl font-bold text-on-surface">Create your account</h1>
        <p className="mt-1 text-sm text-on-surface-variant">
          Set up your studio workspace in under two minutes.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="name"
              className="mb-1.5 block text-xs font-medium text-on-surface-variant"
            >
              Full name
            </label>
            <input
              id="name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (error) setError(null)
              }}
              placeholder="Alex Rivera"
              className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 text-sm text-on-surface transition placeholder:text-outline focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
          </div>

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
              onChange={(e) => {
                setEmail(e.target.value)
                if (error) setError(null)
              }}
              placeholder="alex@studio.com"
              className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 text-sm text-on-surface transition placeholder:text-outline focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-xs font-medium text-on-surface-variant"
            >
              Password
            </label>
            <PasswordInput
              id="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                if (error) setError(null)
              }}
              className="w-full rounded-lg border border-outline-variant/60 bg-surface-lowest px-3 py-2 text-sm text-on-surface transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
            />
            <p className="mt-1 text-xs text-outline">Minimum 8 characters.</p>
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
            {submitting ? 'Creating account...' : 'Create account'}
          </button>

          <p className="text-center text-xs leading-relaxed text-outline">
            By creating an account, you agree to our{' '}
            <Link href="/terms" className="text-on-surface-variant underline underline-offset-2">
              Terms
            </Link>{' '}
            and{' '}
            <Link
              href="/privacy"
              className="whitespace-nowrap text-on-surface-variant underline underline-offset-2"
            >
              Privacy Policy
            </Link>
            .
          </p>
        </form>
      </div>

      <p className="mt-5 text-center text-sm text-on-surface-variant">
        Already have an account?{' '}
        <Link
          href={
            next
              ? `/login?next=${encodeURIComponent(next)}&email=${encodeURIComponent(email)}`
              : '/login'
          }
          className="font-medium text-primary underline underline-offset-4"
        >
          Sign in
        </Link>
      </p>
    </main>
  )
}
