import { describe, expect, it } from 'vitest'
import type { Database } from '../client'
import { DrizzleBillingRepository } from '../repositories/billing-repository'
import { auditLog, billingWebhookEvent, invitation, project, workspaceSettings } from '../schema'

const BASE_TIME = new Date('2026-12-01T00:00:00Z')
const LATER_TIME = new Date('2026-12-02T00:00:00Z')
const EARLIER_TIME = new Date('2026-11-30T00:00:00Z')
const PERIOD_END = new Date('2027-01-01T00:00:00Z')

function makeSettingsRow(overrides?: Partial<typeof workspaceSettings.$inferSelect>) {
  return {
    id: 'ws-1',
    organizationId: 'org-a',
    defaultCurrency: 'USD',
    brandColor: '#0f172a',
    invoicePrefix: 'INV',
    nextInvoiceSeq: 1,
    defaultTaxRateBps: 0,
    legalName: null,
    taxIdLabel: 'ABN',
    taxId: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    region: null,
    postalCode: null,
    country: null,
    bankDetails: null,
    invoiceFooter: null,
    paymentTermsDays: 14,
    plan: 'trial' as const,
    subscriptionStatus: 'trialing' as const,
    trialEndsAt: new Date('2026-12-15T00:00:00Z'),
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    subscriptionCurrentPeriodEnd: null,
    subscriptionUpdatedAt: null,
    stripeConnectAccountId: null,
    stripeConnectStatus: 'not_connected' as const,
    stripeConnectChargesEnabled: false,
    stripeConnectPayoutsEnabled: false,
    stripeConnectUpdatedAt: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  }
}

function createMockDb(options?: {
  settingsRow?: typeof workspaceSettings.$inferSelect | null
  activeProjectCount?: number
  pendingInviteCount?: number
}) {
  const updates: Array<{ table: unknown; set: Record<string, unknown> }> = []
  const inserts: Array<{ table: unknown; values: Record<string, unknown> }> = []
  const seenWebhookEventIds = new Set<string>()
  let row = options?.settingsRow ?? null

  const makeSelectChain = (rows: unknown[]) => {
    const chain = {
      where: () => chain,
      for: () => chain,
      limit: async () => rows,
      // biome-ignore lint/suspicious/noThenProperty: minimal drizzle count() query mock
      then: (resolve: (value: unknown[]) => unknown, reject?: (err: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
    }
    return chain
  }

  const selectFn = () => ({
    from: (table: unknown) => {
      if (table === workspaceSettings) {
        return makeSelectChain(row ? [row] : [])
      }
      if (table === project) {
        return makeSelectChain([{ total: options?.activeProjectCount ?? 0 }])
      }
      if (table === invitation) {
        return makeSelectChain([{ total: options?.pendingInviteCount ?? 0 }])
      }
      return makeSelectChain([])
    },
  })

  const updateFn = (table: unknown) => ({
    set: (values: Record<string, unknown>) => {
      updates.push({ table, set: values })
      if (table === workspaceSettings && row) {
        row = { ...row, ...values } as typeof workspaceSettings.$inferSelect
      }
      return {
        where: async () => undefined,
      }
    },
  })

  const insertFn = (table: unknown) => ({
    values: (values: Record<string, unknown>) => {
      if (table === billingWebhookEvent) {
        const eventId = String(values.eventId ?? '')
        const inserted = !seenWebhookEventIds.has(eventId)
        if (inserted) {
          seenWebhookEventIds.add(eventId)
          inserts.push({ table, values })
        }
        return {
          onConflictDoNothing: () => ({
            returning: async () => (inserted ? [{ id: `bwe-${eventId}` }] : []),
          }),
        }
      }
      inserts.push({ table, values })
      return Promise.resolve(undefined)
    },
  })

  const tx = { select: selectFn, update: updateFn, insert: insertFn }
  const db = {
    select: selectFn,
    update: updateFn,
    insert: insertFn,
    transaction: async <T>(fn: (trx: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as Database

  return { db, updates, inserts, getRow: () => row }
}

describe('DrizzleBillingRepository', () => {
  it('maps stored billing state and fails closed when settings row is missing', async () => {
    const present = createMockDb({
      settingsRow: makeSettingsRow({
        plan: 'studio',
        subscriptionStatus: 'active',
        stripeCustomerId: 'cus_1',
        stripeSubscriptionId: 'sub_1',
        subscriptionCurrentPeriodEnd: PERIOD_END,
        subscriptionUpdatedAt: BASE_TIME,
      }),
    })
    const repo = new DrizzleBillingRepository(present.db)
    expect(await repo.getBillingState('org-a')).toEqual({
      plan: 'studio',
      subscriptionStatus: 'active',
      trialEndsAt: new Date('2026-12-15T00:00:00Z'),
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
      currentPeriodEnd: PERIOD_END,
      subscriptionUpdatedAt: BASE_TIME,
    })

    const missing = createMockDb({ settingsRow: null })
    const missingRepo = new DrizzleBillingRepository(missing.db)
    expect(await missingRepo.getBillingState('org-missing')).toEqual({
      plan: 'trial',
      subscriptionStatus: 'trialing',
      trialEndsAt: null,
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      currentPeriodEnd: null,
      subscriptionUpdatedAt: null,
    })
  })

  it('returns active project and pending invite usage counts', async () => {
    const mock = createMockDb({ activeProjectCount: 4, pendingInviteCount: 2 })
    const repo = new DrizzleBillingRepository(mock.db)
    expect(await repo.getUsageCounts('org-a')).toEqual({
      activeProjectCount: 4,
      pendingInviteCount: 2,
    })
  })

  it('activates Studio on checkout.session.completed and writes non-PII audit log', async () => {
    const mock = createMockDb({ settingsRow: makeSettingsRow() })
    const repo = new DrizzleBillingRepository(mock.db)

    const result = await repo.applySubscriptionWebhook({
      eventId: 'evt_1',
      eventType: 'checkout.session.completed',
      eventCreatedAt: BASE_TIME,
      organizationId: 'org-a',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'active',
    })

    expect(result).toEqual({ applied: true, organizationId: 'org-a' })
    expect(mock.getRow()?.plan).toBe('studio')
    expect(mock.getRow()?.subscriptionStatus).toBe('active')
    expect(mock.getRow()?.stripeCustomerId).toBe('cus_1')
    expect(mock.getRow()?.stripeSubscriptionId).toBe('sub_1')
    expect(mock.inserts).toEqual([
      {
        table: billingWebhookEvent,
        values: {
          organizationId: 'org-a',
          eventId: 'evt_1',
          eventType: 'checkout.session.completed',
          eventCreatedAt: BASE_TIME,
        },
      },
      {
        table: auditLog,
        values: {
          organizationId: 'org-a',
          actorId: null,
          actorType: 'system',
          action: 'billing.subscription_updated',
          entityType: 'workspace_settings',
          entityId: 'ws-1',
          metadata: {
            plan: 'studio',
            status: 'active',
            previousStatus: 'trialing',
            eventId: 'evt_1',
            eventType: 'checkout.session.completed',
          },
        },
      },
    ])
  })

  it('deduplicates replayed eventIds persistently even after a later status change', async () => {
    const mock = createMockDb({ settingsRow: makeSettingsRow() })
    const repo = new DrizzleBillingRepository(mock.db)

    expect(
      await repo.applySubscriptionWebhook({
        eventId: 'evt_replay',
        eventType: 'customer.subscription.updated',
        eventCreatedAt: BASE_TIME,
        organizationId: 'org-a',
        customerId: 'cus_1',
        subscriptionId: 'sub_1',
        status: 'active',
      }),
    ).toEqual({ applied: true, organizationId: 'org-a' })

    // Replaying the exact same eventId with a newer timestamp / different status must still dedup.
    expect(
      await repo.applySubscriptionWebhook({
        eventId: 'evt_replay',
        eventType: 'customer.subscription.updated',
        eventCreatedAt: LATER_TIME,
        organizationId: 'org-a',
        customerId: 'cus_1',
        subscriptionId: 'sub_1',
        status: 'past_due',
      }),
    ).toEqual({ applied: false, reason: 'duplicate', organizationId: 'org-a' })
  })

  it('rejects stale out-of-order events, duplicate redeliveries, and customer mismatches', async () => {
    const mock = createMockDb({
      settingsRow: makeSettingsRow({
        plan: 'studio',
        subscriptionStatus: 'active',
        stripeCustomerId: 'cus_1',
        stripeSubscriptionId: 'sub_1',
        subscriptionCurrentPeriodEnd: PERIOD_END,
        subscriptionUpdatedAt: BASE_TIME,
      }),
    })
    const repo = new DrizzleBillingRepository(mock.db)

    expect(
      await repo.applySubscriptionWebhook({
        eventId: 'evt_old',
        eventType: 'customer.subscription.updated',
        eventCreatedAt: EARLIER_TIME,
        organizationId: 'org-a',
        customerId: 'cus_1',
        subscriptionId: 'sub_1',
        status: 'past_due',
      }),
    ).toEqual({ applied: false, reason: 'stale', organizationId: 'org-a' })

    expect(
      await repo.applySubscriptionWebhook({
        eventId: 'evt_dup',
        eventType: 'customer.subscription.updated',
        eventCreatedAt: BASE_TIME,
        organizationId: 'org-a',
        customerId: 'cus_1',
        subscriptionId: 'sub_1',
        status: 'active',
        currentPeriodEnd: PERIOD_END,
      }),
    ).toEqual({ applied: false, reason: 'duplicate', organizationId: 'org-a' })

    expect(
      await repo.applySubscriptionWebhook({
        eventId: 'evt_hijack',
        eventType: 'customer.subscription.updated',
        eventCreatedAt: LATER_TIME,
        organizationId: 'org-a',
        customerId: 'cus_other',
        subscriptionId: 'sub_other',
        status: 'canceled',
      }),
    ).toEqual({ applied: false, reason: 'customer_mismatch', organizationId: 'org-a' })

    expect(mock.updates).toHaveLength(0)
    expect(mock.inserts).toHaveLength(0)
  })

  it('handles past_due preserving period end, canceled preserving plan, no_status, and not_found', async () => {
    const mock = createMockDb({
      settingsRow: makeSettingsRow({
        plan: 'studio',
        subscriptionStatus: 'active',
        stripeCustomerId: 'cus_1',
        stripeSubscriptionId: 'sub_1',
        subscriptionCurrentPeriodEnd: PERIOD_END,
        subscriptionUpdatedAt: BASE_TIME,
      }),
    })
    const repo = new DrizzleBillingRepository(mock.db)

    expect(
      await repo.applySubscriptionWebhook({
        eventId: 'evt_nostatus',
        eventType: 'customer.subscription.updated',
        eventCreatedAt: LATER_TIME,
        organizationId: 'org-a',
      }),
    ).toEqual({ applied: false, reason: 'no_status' })

    expect(
      await repo.applySubscriptionWebhook({
        eventId: 'evt_fail',
        eventType: 'invoice.payment_failed',
        eventCreatedAt: LATER_TIME,
        customerId: 'cus_1',
        subscriptionId: 'sub_1',
        status: 'past_due',
      }),
    ).toEqual({ applied: true, organizationId: 'org-a' })
    expect(mock.getRow()?.plan).toBe('studio')
    expect(mock.getRow()?.subscriptionStatus).toBe('past_due')
    expect(mock.getRow()?.subscriptionCurrentPeriodEnd).toEqual(PERIOD_END)

    const cancelTime = new Date('2026-12-03T00:00:00Z')
    expect(
      await repo.applySubscriptionWebhook({
        eventId: 'evt_cancel',
        eventType: 'customer.subscription.deleted',
        eventCreatedAt: cancelTime,
        subscriptionId: 'sub_1',
        status: 'canceled',
      }),
    ).toEqual({ applied: true, organizationId: 'org-a' })
    expect(mock.getRow()?.plan).toBe('studio')
    expect(mock.getRow()?.subscriptionStatus).toBe('canceled')

    const missing = createMockDb({ settingsRow: null })
    const missingRepo = new DrizzleBillingRepository(missing.db)
    expect(
      await missingRepo.applySubscriptionWebhook({
        eventId: 'evt_missing',
        eventType: 'customer.subscription.updated',
        eventCreatedAt: cancelTime,
        subscriptionId: 'sub_unknown',
        status: 'active',
      }),
    ).toEqual({ applied: false, reason: 'not_found' })
  })

  it('manages Stripe Connect state idempotently, rejects mismatches, and deduplicates events', async () => {
    const missing = createMockDb({ settingsRow: null })
    expect(await new DrizzleBillingRepository(missing.db).getConnectState('org-a')).toEqual({
      accountId: null,
      status: 'not_connected',
      chargesEnabled: false,
      payoutsEnabled: false,
      updatedAt: null,
    })

    const mock = createMockDb({ settingsRow: makeSettingsRow() })
    const repo = new DrizzleBillingRepository(mock.db)

    // First save records account + audit log; second save returns existing without overwriting.
    expect(await repo.saveConnectAccount('org-a', 'acct_123', 'user-owner')).toEqual({
      saved: true,
      accountId: 'acct_123',
    })
    expect(await repo.saveConnectAccount('org-a', 'acct_other', 'user-owner')).toEqual({
      saved: false,
      accountId: 'acct_123',
    })
    expect(mock.getRow()?.stripeConnectAccountId).toBe('acct_123')
    expect(mock.getRow()?.stripeConnectStatus).toBe('pending')

    // Reject account mismatch.
    expect(
      await repo.applyConnectWebhook({
        eventId: 'evt_mismatch',
        eventCreatedAt: LATER_TIME,
        organizationId: 'org-a',
        accountId: 'acct_hijack',
        chargesEnabled: true,
        payoutsEnabled: true,
      }),
    ).toEqual({ applied: false, reason: 'account_mismatch', organizationId: 'org-a' })

    // Valid activation updates Connect state and records billing_webhook_event + audit_log.
    expect(
      await repo.applyConnectWebhook({
        eventId: 'evt_conn_1',
        eventCreatedAt: LATER_TIME,
        organizationId: 'org-a',
        accountId: 'acct_123',
        chargesEnabled: true,
        payoutsEnabled: true,
        detailsSubmitted: true,
      }),
    ).toEqual({ applied: true, organizationId: 'org-a' })
    expect(await repo.getConnectState('org-a')).toEqual({
      accountId: 'acct_123',
      status: 'active',
      chargesEnabled: true,
      payoutsEnabled: true,
      updatedAt: LATER_TIME,
    })

    // Replayed eventId with newer timestamp / changed status is rejected persistently.
    const newerTime = new Date('2026-12-03T00:00:00Z')
    expect(
      await repo.applyConnectWebhook({
        eventId: 'evt_conn_1',
        eventCreatedAt: newerTime,
        organizationId: 'org-a',
        accountId: 'acct_123',
        chargesEnabled: false,
        payoutsEnabled: false,
        disabledReason: 'requirements.past_due',
      }),
    ).toEqual({ applied: false, reason: 'duplicate', organizationId: 'org-a' })

    // Stale event is rejected.
    expect(
      await repo.applyConnectWebhook({
        eventId: 'evt_conn_old',
        eventCreatedAt: BASE_TIME,
        organizationId: 'org-a',
        accountId: 'acct_123',
        chargesEnabled: false,
        payoutsEnabled: false,
      }),
    ).toEqual({ applied: false, reason: 'stale', organizationId: 'org-a' })
  })
})
