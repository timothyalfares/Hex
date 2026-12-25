'use client'

import { authClient } from '@/lib/auth-client'
import { Hexagon } from 'lucide-react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

interface InvitationView {
  email: string
  role: string
  status: string
  organizationName: string
  inviterEmail: string
}

export default function AcceptInvitePage() {
  const router = useRouter()
  const params = useParams<{ id: string }>()
  const invitationId = params.id
  const { data: session, isPending } = authClient.useSession()
  const [invitation, setInvitation] = useState<InvitationView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const signedIn = Boolean(session?.user)
  const nextPath = `/accept-invite/${encodeURIComponent(invitationId)}`

  useEffect(() => {
    if (isPending) return
    if (!signedIn) {
      setLoading(false)
      return
    }
    let cancelled = false
    authClient.organization
      .getInvitation({ query: { id: invitationId } })
      .then((result) => {
        if (cancelled) return
        if (result.error || !result.data) {
          setError('This invitation is invalid, expired, or was sent to a different email address.')
        } else {
          const data = result.data
          setInvitation({
            email: data.email,
            role: data.role,
            status: data.status,
            organizationName: data.organizationName,
            inviterEmail: data.inviterEmail,
          })
        }
      })
      .catch(() => {
        if (!cancelled) setError('Could not load this invitation.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [invitationId, isPending, signedIn])

  async function handleAccept() {
    setError(null)
    setSubmitting(true)
    try {
      const result = await authClient.organization.acceptInvitation({ invitationId })
      if (result.error) {
        setError(result.error.message ?? 'Could not accept this invitation.')
        return
      }
      const organizationId = result.data?.invitation.organizationId
      if (organizationId) {
        await authClient.organization.setActive({ organizationId })
      }
      router.push('/dashboard/projects')
      router.refresh()
    } catch {
      setError('Something went wrong while accepting the invitation.')
    } finally {
      setSubmitting(false)
    }
  }

  const pending = invitation?.status === 'pending'

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <Link href="/" className="mb-8 flex items-center gap-3 self-start">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-on-primary">
          <Hexagon className="h-5 w-5" />
        </div>
        <p className="font-headline text-lg font-bold leading-none tracking-tight text-on-surface">
          Hex
        </p>
      </Link>

      <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6">
        <h1 className="font-headline text-xl font-bold text-on-surface">Workspace invitation</h1>

        {isPending || loading ? (
          <p className="mt-3 text-sm text-on-surface-variant">Loading invitation...</p>
        ) : !signedIn ? (
          <>
            <p className="mt-1 text-sm text-on-surface-variant">
              Sign in or create an account with the invited email address to join the workspace.
            </p>
            <div className="mt-6 flex gap-3">
              <Link
                href={`/login?next=${encodeURIComponent(nextPath)}`}
                className="flex-1 rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-medium text-on-primary transition hover:bg-primary-container"
              >
                Sign in
              </Link>
              <Link
                href={`/signup?next=${encodeURIComponent(nextPath)}`}
                className="flex-1 rounded-lg border border-outline-variant/60 px-4 py-2.5 text-center text-sm font-medium text-on-surface transition hover:bg-surface-low"
              >
                Create account
              </Link>
            </div>
          </>
        ) : invitation ? (
          <>
            <p className="mt-1 text-sm text-on-surface-variant">
              {invitation.inviterEmail} invited you to join{' '}
              <span className="font-medium text-on-surface">{invitation.organizationName}</span> as{' '}
              <span className="font-medium text-on-surface">{invitation.role}</span>.
            </p>
            {pending ? (
              <button
                type="button"
                onClick={handleAccept}
                disabled={submitting}
                className="mt-6 w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-on-primary transition hover:bg-primary-container disabled:opacity-50"
              >
                {submitting ? 'Joining...' : 'Accept invitation'}
              </button>
            ) : (
              <p className="mt-4 text-sm text-on-surface-variant">
                This invitation is {invitation.status} and can no longer be accepted.
              </p>
            )}
          </>
        ) : null}

        {error ? (
          <div className="mt-4 space-y-2">
            <p className="rounded-lg border border-danger/30 bg-danger-container/60 px-3 py-2 text-xs text-on-danger-container">
              {error}
            </p>
            {signedIn ? (
              <button
                type="button"
                onClick={async () => {
                  await authClient.signOut()
                  router.push(`/login?next=${encodeURIComponent(nextPath)}`)
                  router.refresh()
                }}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Sign out and switch account
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </main>
  )
}
