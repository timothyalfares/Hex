'use client'

import { authClient } from '@/lib/auth-client'
import type { SubscriptionStatus } from '@hex/core/billing'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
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

  const pathname = usePathname()
  const onBillingPage = pathname === '/dashboard/settings/billing'
  const showEmailBanner = !userEmailVerified
  const showReadOnlyBanner = !isStudioActive && !canWrite
  const showTrialBanner =
    !onBillingPage &&
    !isStudioActive &&
    canWrite &&
    subscriptionStatus === 'trialing' &&
    trialDaysRemaining !== null

  if (!showEmailBanner && !showReadOnlyBanner && !showTrialBanner) {
    return null
  }

  const readOnlyMessage =
    subscriptionStatus === 'past_due'
      ? 'Payment failed — workspace is read-only until payment is updated.'
      : subscriptionStatus === 'canceled'
        ? 'Subscription canceled — workspace is read-only.'
        : 'Your 14-day trial ended — workspace is read-only. Exports and invoice payments still work.'

  const readOnlyAction =
    subscriptionStatus === 'past_due' ? 'Manage billing →' : 'Upgrade to Studio →'

  return (
    <div className="mb-4 space-y-2 print:hidden">
      {showReadOnlyBanner ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning-container px-3.5 py-2 text-xs text-on-warning-container sm:text-sm"
        >
          <p>{readOnlyMessage}</p>
          {onBillingPage ? null : (
            <Link
              href="/dashboard/settings/billing"
              className="shrink-0 font-semibold underline underline-offset-2"
            >
              {readOnlyAction}
            </Link>
          )}
        </div>
      ) : null}

      {showTrialBanner ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-highest bg-surface px-3.5 py-1.5 text-xs text-on-surface-variant">
          <p>
            <span className="font-semibold text-on-surface">
              Free trial: {trialDaysRemaining} {trialDaysRemaining === 1 ? 'day' : 'days'} left
            </span>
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
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary-tint px-3.5 py-2 text-xs text-on-surface">
          <div className="space-y-0.5">
            <p>
              Verify <span className="font-semibold">{userEmail}</span> to enable outbound invites
              &amp; client emails.
            </p>
            {verifyNotice ? <p className="font-medium text-primary">{verifyNotice}</p> : null}
            {verifyError ? (
              <p className="font-medium text-on-danger-container">{verifyError}</p>
            ) : null}
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={handleResendVerification}
            className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {sending ? 'Sending…' : 'Resend verification'}
          </button>
        </div>
      ) : null}
    </div>
  )
}
