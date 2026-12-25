'use client'

import { formatShortDate } from '@/lib/format'
import {
  type PlanLimits,
  type PlanTier,
  STUDIO_CURRENCY,
  STUDIO_MONTHLY_PRICE_MINOR,
  type SubscriptionStatus,
} from '@hex/core/billing'
import { formatMoney } from '@hex/core/money'
import { useState } from 'react'

interface BillingManagerProps {
  plan: PlanTier
  subscriptionStatus: SubscriptionStatus
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  trialDaysRemaining: number | null
  activeProjectCount: number
  pendingInviteCount: number
  limits: PlanLimits
  billingEnabled: boolean
  hasCustomer: boolean
  canManage: boolean
  upgradedNotice: boolean
}

function statusLabel(status: SubscriptionStatus): string {
  switch (status) {
    case 'active':
      return 'Active'
    case 'trialing':
      return 'Trialing'
    case 'past_due':
      return 'Past due'
    case 'canceled':
      return 'Canceled'
    default:
      return 'Inactive'
  }
}

function statusBadgeClass(status: SubscriptionStatus): string {
  switch (status) {
    case 'active':
      return 'bg-success-container text-on-success-container border-success/20'
    case 'trialing':
      return 'bg-primary-tint text-primary border-primary/20'
    case 'past_due':
    case 'canceled':
      return 'bg-warning-container text-on-warning-container border-warning/30'
    default:
      return 'bg-surface-container text-on-surface-variant border-surface-highest'
  }
}

function isSafeRedirectUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function BillingManager({
  plan,
  subscriptionStatus,
  trialEndsAt,
  currentPeriodEnd,
  trialDaysRemaining,
  activeProjectCount,
  pendingInviteCount,
  limits,
  billingEnabled,
  hasCustomer,
  canManage,
  upgradedNotice,
}: BillingManagerProps) {
  const [busyAction, setBusyAction] = useState<'checkout' | 'portal' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const isActiveStudio = plan === 'studio' && subscriptionStatus === 'active'
  const studioPrice = formatMoney({
    amountMinor: STUDIO_MONTHLY_PRICE_MINOR,
    currency: STUDIO_CURRENCY,
  })
  const trialEndLabel = formatShortDate(trialEndsAt) || null
  const periodEndLabel = formatShortDate(currentPeriodEnd) || null

  async function launchBillingAction(action: 'checkout' | 'portal') {
    setBusyAction(action)
    setError(null)
    try {
      const res = await fetch(`/api/v1/billing/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      const data = (await res.json().catch(() => null)) as {
        checkoutUrl?: string
        portalUrl?: string
        error?: { message?: string }
      } | null
      if (!res.ok) {
        setError(data?.error?.message ?? 'Unable to open Stripe right now.')
        return
      }
      const targetUrl = action === 'checkout' ? data?.checkoutUrl : data?.portalUrl
      if (!targetUrl || !isSafeRedirectUrl(targetUrl)) {
        setError('Received an invalid billing redirect URL.')
        return
      }
      window.location.assign(targetUrl)
    } catch {
      setError('Unable to reach the billing service. Please try again.')
    } finally {
      setBusyAction(null)
    }
  }

  const projectRatio =
    limits.maxActiveProjects && limits.maxActiveProjects > 0
      ? Math.min(100, Math.round((activeProjectCount / limits.maxActiveProjects) * 100))
      : null
  const inviteRatio =
    limits.maxPendingInvites && limits.maxPendingInvites > 0
      ? Math.min(100, Math.round((pendingInviteCount / limits.maxPendingInvites) * 100))
      : null

  return (
    <div className="space-y-6">
      {upgradedNotice ? (
        <div className="rounded-lg border border-success/20 bg-success-container px-4 py-3 text-sm text-on-success-container">
          Checkout complete — your Studio subscription activates automatically as soon as Stripe
          confirms payment. Refresh in a moment if your status has not updated yet.
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/20 bg-danger-container px-4 py-3 text-sm text-on-danger-container"
        >
          {error}
        </div>
      ) : null}

      <section className="rounded-xl border border-surface-highest bg-surface-lowest p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h2 className="font-headline text-xl font-bold text-on-surface">
                {plan === 'studio' ? 'Studio Plan' : 'Free Trial'}
              </h2>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(subscriptionStatus)}`}
              >
                {statusLabel(subscriptionStatus)}
              </span>
            </div>
            <p className="text-sm text-on-surface-variant">
              {isActiveStudio && periodEndLabel
                ? `Renews ${periodEndLabel} · ${studioPrice}/month`
                : subscriptionStatus === 'trialing' && trialEndLabel
                  ? `Trial ends ${trialEndLabel}${trialDaysRemaining !== null ? ` (${trialDaysRemaining} ${trialDaysRemaining === 1 ? 'day' : 'days'} left)` : ''}`
                  : subscriptionStatus === 'past_due'
                    ? 'Payment failed. Update your payment method to restore workspace edits.'
                    : subscriptionStatus === 'canceled'
                      ? 'Subscription canceled. Re-subscribe to restore workspace edits.'
                      : 'Upgrade to Studio to keep editing this workspace.'}
            </p>
          </div>

          <div className="text-right">
            <p className="font-headline text-2xl font-bold text-on-surface">
              {studioPrice}
              <span className="text-sm font-medium text-on-surface-variant"> / mo</span>
            </p>
            <p className="text-xs text-on-surface-variant">Studio · billed monthly</p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg bg-surface-low p-4">
            <p className="text-xs font-medium text-on-surface-variant">Active projects</p>
            <p className="mt-1 font-headline text-lg font-bold text-on-surface">
              {activeProjectCount}{' '}
              <span className="text-sm font-normal text-on-surface-variant">
                / {limits.maxActiveProjects ?? 'Unlimited'}
              </span>
            </p>
            {projectRatio !== null ? (
              <div
                role="progressbar"
                tabIndex={0}
                aria-label="Active projects used"
                aria-valuenow={activeProjectCount}
                aria-valuemin={0}
                aria-valuemax={limits.maxActiveProjects ?? undefined}
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-highest"
              >
                <div
                  className={`h-full rounded-full ${projectRatio >= 100 ? 'bg-warning' : 'bg-primary'}`}
                  style={{ width: `${projectRatio}%` }}
                />
              </div>
            ) : null}
          </div>

          <div className="rounded-lg bg-surface-low p-4">
            <p className="text-xs font-medium text-on-surface-variant">Pending invites</p>
            <p className="mt-1 font-headline text-lg font-bold text-on-surface">
              {pendingInviteCount}{' '}
              <span className="text-sm font-normal text-on-surface-variant">
                / {limits.maxPendingInvites ?? 'Unlimited'}
              </span>
            </p>
            {inviteRatio !== null ? (
              <div
                role="progressbar"
                tabIndex={0}
                aria-label="Pending invites used"
                aria-valuenow={pendingInviteCount}
                aria-valuemin={0}
                aria-valuemax={limits.maxPendingInvites ?? undefined}
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-highest"
              >
                <div
                  className={`h-full rounded-full ${inviteRatio >= 100 ? 'bg-warning' : 'bg-primary'}`}
                  style={{ width: `${inviteRatio}%` }}
                />
              </div>
            ) : null}
          </div>

          <div className="rounded-lg bg-surface-low p-4">
            <p className="text-xs font-medium text-on-surface-variant">Outbound email cap</p>
            <p className="mt-1 font-headline text-lg font-bold text-on-surface">
              {limits.maxOutboundEmailsPerDay}{' '}
              <span className="text-sm font-normal text-on-surface-variant">/ day</span>
            </p>
          </div>

          <div className="rounded-lg bg-surface-low p-4">
            <p className="text-xs font-medium text-on-surface-variant">Workspaces</p>
            <p className="mt-1 font-headline text-lg font-bold text-on-surface">
              {isActiveStudio ? 'Multiple' : '1 trial'}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-surface-highest pt-5">
          {!canManage ? (
            <p className="text-sm text-on-surface-variant">
              Only workspace owners or admins can change or manage the subscription.
            </p>
          ) : !billingEnabled ? (
            <p className="text-sm text-on-surface-variant">
              Stripe subscription billing is not configured in this environment.
            </p>
          ) : (
            <>
              {!isActiveStudio ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => launchBillingAction('checkout')}
                  className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  {busyAction === 'checkout'
                    ? 'Redirecting to Stripe…'
                    : `Upgrade to Studio (${studioPrice}/mo)`}
                </button>
              ) : null}

              {hasCustomer ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => launchBillingAction('portal')}
                  className="rounded-lg border border-surface-highest bg-surface-lowest px-4 py-2.5 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container disabled:opacity-60"
                >
                  {busyAction === 'portal' ? 'Opening billing portal…' : 'Manage billing'}
                </button>
              ) : null}
            </>
          )}
        </div>
      </section>
    </div>
  )
}
