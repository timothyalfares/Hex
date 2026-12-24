'use client'

import { authClient } from '@/lib/auth-client'
import type { SubscriptionStatus } from '@hex/core/billing'
import Link from 'next/link'
import { useState } from 'react'

interface WorkspaceBannersProps {
  userEmail: string
  userEmailVerified: boolean
  subscriptionStatus: SubscriptionStatus
  trialDaysRemaining: number | null
  isStudioActive: boolean
  canWrite: boolean
}

export function WorkspaceBanners({
  userEmail,
  userEmailVerified,
  subscriptionStatus,
  trialDaysRemaining,
  isStudioActive,
  canWrite,
}: WorkspaceBannersProps) {
  const [sending, setSending] = useState(false)
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null)
  const [verifyError, setVerifyError] = useState<string | null>(null)

  async function handleResendVerification() {
    setSending(true)
    setVerifyNotice(null)
    setVerifyError(null)
    try {
      const result = await authClient.sendVerificationEmail({
        email: userEmail,
        callbackURL: '/dashboard/settings/billing',
      })
      if (result.error) {
        setVerifyError(result.error.message ?? 'Could not send verification email.')
        return
      }
      setVerifyNotice(`Verification email sent to ${userEmail}.`)
    } catch {
      setVerifyError('Could not send verification email.')
    } finally {
      setSending(false)
    }
  }

  const showEmailBanner = !userEmailVerified
  const showReadOnlyBanner = !isStudioActive && !canWrite
  const showTrialBanner =
    !isStudioActive && canWrite && subscriptionStatus === 'trialing' && trialDaysRemaining !== null

  if (!showEmailBanner && !showReadOnlyBanner && !showTrialBanner) {
    return null
  }

  const readOnlyMessage =
    subscriptionStatus === 'past_due'
      ? 'Your Studio payment failed — this workspace is read-only until payment is updated.'
      : subscriptionStatus === 'canceled'
        ? 'Your Studio subscription is canceled — this workspace is read-only.'
        : 'Your 14-day free trial has ended — this workspace is read-only. Exports and existing client invoice payments still work.'

  const readOnlyAction =
    subscriptionStatus === 'past_due' ? 'Manage billing →' : 'Upgrade to Studio →'

  return (
    <div className="mb-5 space-y-2.5 print:hidden">
      {showReadOnlyBanner ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          <p>{readOnlyMessage}</p>
          <Link
            href="/dashboard/settings/billing"
            className="shrink-0 font-semibold text-amber-950 underline underline-offset-2 hover:text-amber-800"
          >
            {readOnlyAction}
          </Link>
        </div>
      ) : null}

      {showTrialBanner ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-highest bg-surface px-4 py-2.5 text-sm text-on-surface-variant">
          <p>
            <span className="font-semibold text-on-surface">
              Free trial: {trialDaysRemaining} {trialDaysRemaining === 1 ? 'day' : 'days'} remaining
            </span>{' '}
            — upgrade anytime to unlock unlimited projects, invites, and workspaces.
          </p>
          <Link
            href="/dashboard/settings/billing"
            className="shrink-0 font-semibold text-primary hover:underline"
          >
            View billing →
          </Link>
        </div>
      ) : null}

      {showEmailBanner ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/20 bg-primary-tint px-4 py-2.5 text-sm text-on-surface">
          <div className="space-y-0.5">
            <p>
              Verify <span className="font-semibold">{userEmail}</span> to enable outbound team
              invites and client notification emails.
            </p>
            {verifyNotice ? (
              <p className="text-xs font-medium text-primary">{verifyNotice}</p>
            ) : null}
            {verifyError ? <p className="text-xs font-medium text-red-700">{verifyError}</p> : null}
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={handleResendVerification}
            className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {sending ? 'Sending…' : 'Resend verification email'}
          </button>
        </div>
      ) : null}
    </div>
  )
}
