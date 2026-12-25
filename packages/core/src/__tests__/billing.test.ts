import { describe, expect, it } from 'vitest'
import {
  BILLING_ACTION_RATE_LIMIT,
  type BillingState,
  BillingSummarySchema,
  CONNECT_STATUS,
  ConnectSummarySchema,
  PLAN_TIER,
  STUDIO_CURRENCY,
  STUDIO_LIMITS,
  STUDIO_MONTHLY_PRICE_MINOR,
  SUBSCRIPTION_STATUS,
  TRIAL_DAYS,
  TRIAL_LIMITS,
  canAcceptOnlinePayments,
  canCreateInvite,
  canCreateProject,
  canWriteWorkspace,
  computeApplicationFeeMinor,
  computeTrialEndsAt,
  deriveConnectStatus,
  getPlanLimits,
  getTrialDaysRemaining,
  isStudioActive,
  isTrialExpired,
  shouldApplyConnectUpdate,
  shouldApplySubscriptionUpdate,
} from '../billing'

const DAY_MS = 24 * 60 * 60 * 1000
const NOW = new Date('2026-12-10T12:00:00.000Z')

const activeTrial = (offsetMs = 5 * DAY_MS): BillingState => ({
  plan: 'trial',
  subscriptionStatus: 'trialing',
  trialEndsAt: new Date(NOW.getTime() + offsetMs),
})

const studioActive: BillingState = {
  plan: 'studio',
  subscriptionStatus: 'active',
  trialEndsAt: new Date(NOW.getTime() - 10 * DAY_MS),
}

describe('billing constants & schemas', () => {
  it('exposes the expected plan tiers, statuses, price, and trial ceilings', () => {
    expect(PLAN_TIER).toEqual(['trial', 'studio'])
    expect(SUBSCRIPTION_STATUS).toEqual(['none', 'trialing', 'active', 'past_due', 'canceled'])
    expect(TRIAL_DAYS).toBe(14)
    expect(STUDIO_CURRENCY).toBe('USD')
    expect(STUDIO_MONTHLY_PRICE_MINOR).toBe(4900)
    expect(BILLING_ACTION_RATE_LIMIT).toEqual({ limit: 10, windowSeconds: 3600 })
    expect(TRIAL_LIMITS).toEqual({
      maxActiveProjects: 5,
      maxPendingInvites: 5,
      maxOutboundEmailsPerDay: 20,
      maxOutboundEmailsPerTrial: 100,
      maxOutboundEmailsPerRecipientPerHour: 3,
    })
    expect(STUDIO_LIMITS.maxActiveProjects).toBeNull()
    expect(STUDIO_LIMITS.maxPendingInvites).toBeNull()
    expect(STUDIO_LIMITS.maxOutboundEmailsPerTrial).toBeNull()
  })

  it('validates BillingSummarySchema strictly', () => {
    const valid = BillingSummarySchema.safeParse({
      plan: 'trial',
      subscriptionStatus: 'trialing',
      trialEndsAt: '2026-12-24T12:00:00.000Z',
      currentPeriodEnd: null,
      activeProjectCount: 2,
      limits: TRIAL_LIMITS,
      billingEnabled: false,
    })
    expect(valid.success).toBe(true)

    const withExtra = BillingSummarySchema.safeParse({
      plan: 'trial',
      subscriptionStatus: 'trialing',
      trialEndsAt: null,
      currentPeriodEnd: null,
      activeProjectCount: 0,
      limits: TRIAL_LIMITS,
      billingEnabled: false,
      unexpected: true,
    })
    expect(withExtra.success).toBe(false)
  })
})

describe('computeTrialEndsAt', () => {
  it('adds 14 UTC days by default without mutating input', () => {
    const start = new Date('2026-12-01T08:30:00.000Z')
    const end = computeTrialEndsAt(start)
    expect(start.toISOString()).toBe('2026-12-01T08:30:00.000Z')
    expect(end.toISOString()).toBe('2026-12-15T08:30:00.000Z')
  })

  it('supports custom trial day lengths', () => {
    const start = new Date('2026-12-01T00:00:00.000Z')
    expect(computeTrialEndsAt(start, 7).toISOString()).toBe('2026-12-08T00:00:00.000Z')
  })
})

describe('isStudioActive & getPlanLimits', () => {
  it('returns true only when plan is studio and status is active', () => {
    expect(isStudioActive(studioActive)).toBe(true)
    expect(isStudioActive({ plan: 'studio', subscriptionStatus: 'past_due' })).toBe(false)
    expect(isStudioActive({ plan: 'studio', subscriptionStatus: 'canceled' })).toBe(false)
    expect(isStudioActive({ plan: 'studio', subscriptionStatus: 'trialing' })).toBe(false)
    expect(isStudioActive({ plan: 'trial', subscriptionStatus: 'active' })).toBe(false)
  })

  it('returns STUDIO_LIMITS only for active studio subscriptions', () => {
    expect(getPlanLimits(studioActive)).toBe(STUDIO_LIMITS)
    expect(getPlanLimits(activeTrial())).toBe(TRIAL_LIMITS)
    expect(getPlanLimits({ plan: 'studio', subscriptionStatus: 'past_due' })).toBe(TRIAL_LIMITS)
  })
})

describe('canWriteWorkspace & isTrialExpired', () => {
  it('allows writes during an active trial and denies at or after expiry', () => {
    expect(canWriteWorkspace(activeTrial(1), NOW)).toBe(true)
    expect(isTrialExpired(activeTrial(1), NOW)).toBe(false)

    expect(canWriteWorkspace(activeTrial(0), NOW)).toBe(false)
    expect(isTrialExpired(activeTrial(0), NOW)).toBe(true)

    expect(canWriteWorkspace(activeTrial(-DAY_MS), NOW)).toBe(false)
    expect(isTrialExpired(activeTrial(-DAY_MS), NOW)).toBe(true)
  })

  it('fails closed when a trialing workspace has no trialEndsAt', () => {
    const state: BillingState = {
      plan: 'trial',
      subscriptionStatus: 'trialing',
      trialEndsAt: null,
    }
    expect(canWriteWorkspace(state, NOW)).toBe(false)
    expect(isTrialExpired(state, NOW)).toBe(false)
  })

  it('allows writes for active Studio even after the original trial ended', () => {
    expect(canWriteWorkspace(studioActive, NOW)).toBe(true)
    expect(isTrialExpired(studioActive, NOW)).toBe(false)
  })

  it('denies writes for none, past_due, and canceled subscriptions', () => {
    for (const subscriptionStatus of ['none', 'past_due', 'canceled'] as const) {
      const studio: BillingState = { plan: 'studio', subscriptionStatus, trialEndsAt: null }
      const trial: BillingState = {
        plan: 'trial',
        subscriptionStatus,
        trialEndsAt: new Date(NOW.getTime() + DAY_MS),
      }
      expect(canWriteWorkspace(studio, NOW)).toBe(false)
      expect(canWriteWorkspace(trial, NOW)).toBe(false)
      expect(isTrialExpired(studio, NOW)).toBe(false)
      expect(isTrialExpired(trial, NOW)).toBe(true)
    }
  })
})

describe('getTrialDaysRemaining', () => {
  it('returns ceiling remaining days, 0 when expired, and null when not trialing', () => {
    expect(getTrialDaysRemaining(activeTrial(2.1 * DAY_MS), NOW)).toBe(3)
    expect(getTrialDaysRemaining(activeTrial(0), NOW)).toBe(0)
    expect(getTrialDaysRemaining(activeTrial(-DAY_MS), NOW)).toBe(0)
    expect(getTrialDaysRemaining(studioActive, NOW)).toBeNull()
    expect(
      getTrialDaysRemaining(
        { plan: 'trial', subscriptionStatus: 'trialing', trialEndsAt: null },
        NOW,
      ),
    ).toBeNull()
  })
})

describe('canCreateProject & canCreateInvite', () => {
  it('enforces the 5-project ceiling during an active trial', () => {
    expect(canCreateProject(activeTrial(), 0, NOW)).toBe(true)
    expect(canCreateProject(activeTrial(), 4, NOW)).toBe(true)
    expect(canCreateProject(activeTrial(), 5, NOW)).toBe(false)
    expect(canCreateProject(activeTrial(), 6, NOW)).toBe(false)
  })

  it('denies project creation when trial is expired or workspace is canceled', () => {
    expect(canCreateProject(activeTrial(-1), 0, NOW)).toBe(false)
    expect(
      canCreateProject(
        { plan: 'studio', subscriptionStatus: 'canceled', trialEndsAt: null },
        0,
        NOW,
      ),
    ).toBe(false)
  })

  it('allows unlimited projects on an active Studio plan', () => {
    expect(canCreateProject(studioActive, 5, NOW)).toBe(true)
    expect(canCreateProject(studioActive, 500, NOW)).toBe(true)
  })

  it('enforces the 5 pending-invite ceiling during an active trial', () => {
    expect(canCreateInvite(activeTrial(), 4, NOW)).toBe(true)
    expect(canCreateInvite(activeTrial(), 5, NOW)).toBe(false)
    expect(canCreateInvite(activeTrial(-1), 0, NOW)).toBe(false)
    expect(canCreateInvite(studioActive, 50, NOW)).toBe(true)
  })
})

describe('shouldApplySubscriptionUpdate', () => {
  it('accepts initial updates and same-or-newer timestamps, rejecting older ones', () => {
    const t1 = new Date('2026-12-10T12:00:00.000Z')
    const t2 = new Date('2026-12-10T12:00:01.000Z')
    const t0 = new Date('2026-12-10T11:59:59.000Z')

    expect(shouldApplySubscriptionUpdate(null, t1)).toBe(true)
    expect(shouldApplySubscriptionUpdate(t1, t1)).toBe(true)
    expect(shouldApplySubscriptionUpdate(t1, t2)).toBe(true)
    expect(shouldApplySubscriptionUpdate(t1, t0)).toBe(false)
  })
})

describe('Stripe Connect helpers (Spec 010)', () => {
  it('validates CONNECT_STATUS and ConnectSummarySchema strictly', () => {
    expect(CONNECT_STATUS).toEqual(['not_connected', 'pending', 'active', 'restricted'])
    expect(
      ConnectSummarySchema.safeParse({
        configured: true,
        accountId: 'acct_123',
        status: 'active',
        chargesEnabled: true,
        payoutsEnabled: true,
      }).success,
    ).toBe(true)
    expect(
      ConnectSummarySchema.safeParse({
        configured: true,
        accountId: null,
        status: 'not_connected',
        chargesEnabled: false,
        payoutsEnabled: false,
        extra: true,
      }).success,
    ).toBe(false)
  })

  it('derives normalized Connect statuses fail-closed', () => {
    expect(
      deriveConnectStatus({ accountId: null, chargesEnabled: true, payoutsEnabled: true }),
    ).toBe('not_connected')
    expect(
      deriveConnectStatus({
        accountId: 'acct_1',
        chargesEnabled: true,
        payoutsEnabled: true,
        disabledReason: 'requirements.past_due',
      }),
    ).toBe('restricted')
    expect(
      deriveConnectStatus({ accountId: 'acct_1', chargesEnabled: true, payoutsEnabled: true }),
    ).toBe('active')
    expect(
      deriveConnectStatus({
        accountId: 'acct_1',
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: true,
      }),
    ).toBe('restricted')
    expect(
      deriveConnectStatus({
        accountId: 'acct_1',
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: false,
      }),
    ).toBe('pending')
    expect(
      deriveConnectStatus({ accountId: 'acct_1', chargesEnabled: true, payoutsEnabled: false }),
    ).toBe('pending')
  })

  it('guards online portal payments cleanly', () => {
    expect(
      canAcceptOnlinePayments(
        { accountId: 'acct_1', chargesEnabled: true, status: 'active' },
        true,
      ),
    ).toBe(true)
    expect(
      canAcceptOnlinePayments(
        { accountId: 'acct_1', chargesEnabled: true, status: 'pending' },
        true,
      ),
    ).toBe(true)
    expect(
      canAcceptOnlinePayments(
        { accountId: 'acct_1', chargesEnabled: true, status: 'active' },
        false,
      ),
    ).toBe(false)
    expect(
      canAcceptOnlinePayments({ accountId: null, chargesEnabled: true, status: 'active' }, true),
    ).toBe(false)
    expect(
      canAcceptOnlinePayments(
        { accountId: 'acct_1', chargesEnabled: false, status: 'pending' },
        true,
      ),
    ).toBe(false)
    expect(
      canAcceptOnlinePayments(
        { accountId: 'acct_1', chargesEnabled: true, status: 'restricted' },
        true,
      ),
    ).toBe(false)
  })

  it('computes exact integer application fees and rejects invalid bounds', () => {
    expect(computeApplicationFeeMinor(100_00, 0)).toBe(0)
    expect(computeApplicationFeeMinor(100_00, 250)).toBe(250)
    expect(computeApplicationFeeMinor(10_01, 100)).toBe(10)
    expect(computeApplicationFeeMinor(99, 9999)).toBe(98)
    expect(() => computeApplicationFeeMinor(0, 100)).toThrow(RangeError)
    expect(() => computeApplicationFeeMinor(-100, 100)).toThrow(RangeError)
    expect(() => computeApplicationFeeMinor(1000, -1)).toThrow(RangeError)
    expect(() => computeApplicationFeeMinor(1000, 10_000)).toThrow(RangeError)
    expect(() => computeApplicationFeeMinor(100.5, 100)).toThrow()
    expect(() => computeApplicationFeeMinor(1000, 10.5)).toThrow()
  })

  it('checks out-of-order Connect webhook timestamps', () => {
    const base = new Date('2026-12-10T12:00:00.000Z')
    const older = new Date('2026-12-10T11:59:59.000Z')
    const newer = new Date('2026-12-10T12:00:01.000Z')
    expect(shouldApplyConnectUpdate(null, base)).toBe(true)
    expect(shouldApplyConnectUpdate(base, older)).toBe(false)
    expect(shouldApplyConnectUpdate(base, base)).toBe(true)
    expect(shouldApplyConnectUpdate(base, newer)).toBe(true)
  })
})
