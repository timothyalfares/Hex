import type { BillingRecord, BillingRepository } from '@hex/db'
import { vi } from 'vitest'

export function makeActiveTrialBillingRepo(overrides?: Partial<BillingRecord>): BillingRepository {
  const state: BillingRecord = {
    plan: 'trial',
    subscriptionStatus: 'trialing',
    trialEndsAt: new Date(Date.now() + 14 * 86_400_000),
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    currentPeriodEnd: null,
    subscriptionUpdatedAt: null,
    ...overrides,
  }
  return {
    getBillingState: vi.fn<BillingRepository['getBillingState']>().mockResolvedValue(state),
    getUsageCounts: vi
      .fn<BillingRepository['getUsageCounts']>()
      .mockResolvedValue({ activeProjectCount: 0, pendingInviteCount: 0 }),
    saveCustomerId: vi.fn<BillingRepository['saveCustomerId']>().mockResolvedValue(undefined),
    applySubscriptionWebhook: vi
      .fn<BillingRepository['applySubscriptionWebhook']>()
      .mockResolvedValue({ applied: true }),
  }
}
