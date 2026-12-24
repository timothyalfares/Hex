import { randomUUID } from 'node:crypto'
import {
  InMemoryRateLimitAdapter,
  StripeBillingAdapter,
  computeStripeSignatureHeader,
} from '@hex/adapters'
import { STUDIO_LIMITS, TRIAL_LIMITS } from '@hex/core/billing'
import type { BillingPort } from '@hex/core/ports'
import type {
  BillingRecord,
  BillingRepository,
  ClientRepository,
  ProjectRepository,
  TeamRepository,
} from '@hex/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import type { TenantContext } from '../session'

const TRUSTED_ORIGIN = 'http://localhost:3000'
const BILLING_WEBHOOK_SECRET = 'whsec_billing_api_test_123'
const NOW_MS = Date.now()
const NOW_SEC = Math.floor(NOW_MS / 1000)
const FUTURE_TRIAL_END = new Date(NOW_MS + 7 * 86_400_000)
const PAST_TRIAL_END = new Date(NOW_MS - 60_000)
const PERIOD_END = new Date(NOW_MS + 30 * 86_400_000)

const ORIGIN_JSON_HEADERS = {
  'content-type': 'application/json',
  origin: TRUSTED_ORIGIN,
}

function makeTenant(roles: string[] = ['owner']): TenantContext {
  return {
    userId: 'user-owner-1',
    userName: 'Alice Owner',
    userEmail: 'owner@acme.test',
    userEmailVerified: true,
    organizationId: 'org-1',
    organization: {
      id: 'org-1',
      name: 'Acme Studio',
      slug: 'acme-studio',
      logo: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
    roles,
  }
}

function makeBillingRecord(overrides?: Partial<BillingRecord>): BillingRecord {
  return {
    plan: 'trial',
    subscriptionStatus: 'trialing',
    trialEndsAt: FUTURE_TRIAL_END,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    currentPeriodEnd: null,
    subscriptionUpdatedAt: null,
    ...overrides,
  }
}

function createMockBillingRepo(
  state: BillingRecord = makeBillingRecord(),
  counts = { activeProjectCount: 0, pendingInviteCount: 0 },
) {
  return {
    getBillingState: vi.fn<BillingRepository['getBillingState']>().mockResolvedValue(state),
    getUsageCounts: vi.fn<BillingRepository['getUsageCounts']>().mockResolvedValue(counts),
    saveCustomerId: vi.fn<BillingRepository['saveCustomerId']>().mockResolvedValue(undefined),
    applySubscriptionWebhook: vi
      .fn<BillingRepository['applySubscriptionWebhook']>()
      .mockResolvedValue({ applied: true, organizationId: 'org-1' }),
  } satisfies BillingRepository
}

describe('Billing API, Stripe billing webhook, and trial guardrails', () => {
  let tenant: TenantContext
  let billingRepo: ReturnType<typeof createMockBillingRepo>
  let billingPort: BillingPort | null
  let rateLimiter: InMemoryRateLimitAdapter
  let clientRepo: { create: ReturnType<typeof vi.fn> }
  let projectRepo: { create: ReturnType<typeof vi.fn> }
  let teamRepo: { createInvitation: ReturnType<typeof vi.fn> }
  let fetchFn: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    tenant = makeTenant(['owner'])
    billingRepo = createMockBillingRepo()
    rateLimiter = new InMemoryRateLimitAdapter()
    clientRepo = {
      create: vi.fn().mockResolvedValue({ id: randomUUID(), name: 'Client A' }),
    }
    projectRepo = {
      create: vi.fn().mockResolvedValue({ id: randomUUID(), title: 'Project A' }),
    }
    teamRepo = {
      createInvitation: vi.fn().mockResolvedValue({
        id: 'inv-1',
        email: 'teammate@acme.test',
        role: 'member',
        status: 'pending',
        expiresAt: FUTURE_TRIAL_END,
        createdAt: new Date(NOW_MS),
      }),
    }
    fetchFn = vi.fn<typeof fetch>()
    billingPort = new StripeBillingAdapter({
      secretKey: 'sk_test_billing',
      priceId: 'price_studio_4900',
      webhookSecret: BILLING_WEBHOOK_SECRET,
      fetchFn,
      nowMs: () => NOW_MS,
    })
  })

  function buildApp() {
    return createApiApp({
      resolveTenant: async () => ({ status: 'ok', tenant }),
      billingRepo: () => billingRepo,
      billingPort: () => billingPort,
      rateLimitPort: () => rateLimiter,
      clientRepo: () => clientRepo as unknown as ClientRepository,
      projectRepo: () => projectRepo as unknown as ProjectRepository,
      teamRepo: () => teamRepo as unknown as TeamRepository,
      emailPort: () => ({ sendEmail: vi.fn().mockResolvedValue({ messageId: 'msg-1' }) }),
      trustedOrigins: [TRUSTED_ORIGIN],
    })
  }

  it('GET /v1/billing returns trial and studio summaries for any member', async () => {
    tenant = makeTenant(['member'])
    billingRepo.getUsageCounts.mockResolvedValueOnce({
      activeProjectCount: 3,
      pendingInviteCount: 1,
    })
    const app = buildApp()

    const trialRes = await app.request('/api/v1/billing')
    expect(trialRes.status).toBe(200)
    expect(trialRes.headers.get('cache-control')).toBe('no-store')
    expect(await trialRes.json()).toEqual({
      plan: 'trial',
      subscriptionStatus: 'trialing',
      trialEndsAt: FUTURE_TRIAL_END.toISOString(),
      currentPeriodEnd: null,
      activeProjectCount: 3,
      limits: TRIAL_LIMITS,
      billingEnabled: true,
    })

    billingRepo.getBillingState.mockResolvedValueOnce(
      makeBillingRecord({
        plan: 'studio',
        subscriptionStatus: 'active',
        stripeCustomerId: 'cus_1',
        currentPeriodEnd: PERIOD_END,
      }),
    )
    billingPort = null
    const studioRes = await app.request('/api/v1/billing')
    expect(studioRes.status).toBe(200)
    expect(await studioRes.json()).toMatchObject({
      plan: 'studio',
      subscriptionStatus: 'active',
      currentPeriodEnd: PERIOD_END.toISOString(),
      limits: STUDIO_LIMITS,
      billingEnabled: false,
    })
  })

  it('POST /v1/billing/checkout enforces role, 503 when disabled, saves customerId, and rate limits at 10/hr', async () => {
    const app = buildApp()

    tenant = makeTenant(['member'])
    const memberRes = await app.request('/api/v1/billing/checkout', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(memberRes.status).toBe(403)
    expect((await memberRes.json()).error.code).toBe('FORBIDDEN_ROLE')

    tenant = makeTenant(['owner'])
    billingPort = null
    const disabledRes = await app.request('/api/v1/billing/checkout', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(disabledRes.status).toBe(503)
    expect((await disabledRes.json()).error.code).toBe('BILLING_UNAVAILABLE')

    billingPort = new StripeBillingAdapter({
      secretKey: 'sk_test_billing',
      priceId: 'price_studio_4900',
      webhookSecret: BILLING_WEBHOOK_SECRET,
      fetchFn,
      nowMs: () => NOW_MS,
    })
    fetchFn.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            id: 'cs_sub_1',
            url: 'https://checkout.stripe.com/c/pay/cs_sub_1',
            customer: 'cus_new_1',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    )

    // 1st was consumed by disabledRes check? Yes, rate limit ran before enabled check: 9 more succeed.
    const okRes = await app.request('/api/v1/billing/checkout', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_sub_1',
    })
    expect(billingRepo.saveCustomerId).toHaveBeenCalledWith('org-1', 'cus_new_1')

    for (let i = 0; i < 8; i += 1) {
      const res = await app.request('/api/v1/billing/checkout', {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: '{}',
      })
      expect(res.status).toBe(200)
    }

    const limitedRes = await app.request('/api/v1/billing/checkout', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(limitedRes.status).toBe(429)
    expect(limitedRes.headers.get('retry-after')).toBeTruthy()
    expect((await limitedRes.json()).error.code).toBe('RATE_LIMITED')
  })

  it('POST /v1/billing/portal requires linked customer and returns portalUrl', async () => {
    const app = buildApp()
    const missingCustomerRes = await app.request('/api/v1/billing/portal', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(missingCustomerRes.status).toBe(400)
    expect((await missingCustomerRes.json()).error.code).toBe('VALIDATION_ERROR')

    billingRepo.getBillingState.mockResolvedValue(
      makeBillingRecord({
        plan: 'studio',
        subscriptionStatus: 'past_due',
        stripeCustomerId: 'cus_existing',
      }),
    )
    fetchFn.mockResolvedValueOnce(
      new Response(JSON.stringify({ url: 'https://billing.stripe.com/p/session/bps_1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )

    // Still reachable even when subscription is past_due (read-only workspace)!
    const okRes = await app.request('/api/v1/billing/portal', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({
      portalUrl: 'https://billing.stripe.com/p/session/bps_1',
    })
  })

  it('blocks mutations with 402 TRIAL_EXPIRED while allowing reads and billing upgrades', async () => {
    billingRepo.getBillingState.mockResolvedValue(
      makeBillingRecord({
        plan: 'trial',
        subscriptionStatus: 'trialing',
        trialEndsAt: PAST_TRIAL_END,
      }),
    )
    fetchFn.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'cs_sub_upgrade',
          url: 'https://checkout.stripe.com/c/pay/cs_sub_upgrade',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )

    const app = buildApp()
    const writeRes = await app.request('/api/v1/clients', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ name: 'Blocked Client', email: 'blocked@example.test' }),
    })
    expect(writeRes.status).toBe(402)
    expect((await writeRes.json()).error.code).toBe('TRIAL_EXPIRED')
    expect(clientRepo.create).not.toHaveBeenCalled()

    const readBillingRes = await app.request('/api/v1/billing')
    expect(readBillingRes.status).toBe(200)

    const upgradeRes = await app.request('/api/v1/billing/checkout', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(upgradeRes.status).toBe(200)
  })

  it('returns 402 TRIAL_LIMIT_REACHED at 5 active projects and 5 pending invites during trial', async () => {
    billingRepo.getUsageCounts.mockResolvedValue({
      activeProjectCount: 5,
      pendingInviteCount: 5,
    })
    const app = buildApp()

    const projRes = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({
        clientId: randomUUID(),
        title: 'Sixth Project',
        currency: 'USD',
      }),
    })
    expect(projRes.status).toBe(402)
    expect((await projRes.json()).error.code).toBe('TRIAL_LIMIT_REACHED')
    expect(projectRepo.create).not.toHaveBeenCalled()

    const inviteRes = await app.request('/api/v1/team/invitations', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ email: 'sixth@acme.test', role: 'member' }),
    })
    expect(inviteRes.status).toBe(402)
    expect((await inviteRes.json()).error.code).toBe('TRIAL_LIMIT_REACHED')
    expect(teamRepo.createInvitation).not.toHaveBeenCalled()

    // Active Studio bypasses soft ceilings.
    billingRepo.getBillingState.mockResolvedValue(
      makeBillingRecord({ plan: 'studio', subscriptionStatus: 'active' }),
    )
    const studioProjRes = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({
        clientId: randomUUID(),
        title: 'Sixth Project Studio',
        currency: 'USD',
      }),
    })
    expect(studioProjRes.status).toBe(201)
    expect(projectRepo.create).toHaveBeenCalledTimes(1)
  })

  it('POST /webhooks/stripe-billing verifies signatures, handles stale/ignored events, and updates billing', async () => {
    const app = buildApp()

    const payload = JSON.stringify({
      id: 'evt_sub_1',
      type: 'customer.subscription.updated',
      created: NOW_SEC,
      data: {
        object: {
          id: 'sub_1',
          customer: 'cus_1',
          status: 'active',
          metadata: { organizationId: 'org-1' },
          items: { data: [{ current_period_end: NOW_SEC + 30 * 86_400 }] },
        },
      },
    })
    const validSig = computeStripeSignatureHeader(payload, BILLING_WEBHOOK_SECRET, NOW_SEC)

    const badSigRes = await app.request('/api/webhooks/stripe-billing', {
      method: 'POST',
      headers: { 'stripe-signature': `t=${NOW_SEC},v1=deadbeef` },
      body: payload,
    })
    expect(badSigRes.status).toBe(400)

    const okRes = await app.request('/api/webhooks/stripe-billing', {
      method: 'POST',
      headers: { 'stripe-signature': validSig },
      body: payload,
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({ received: true, applied: true })
    expect(billingRepo.applySubscriptionWebhook).toHaveBeenCalledWith({
      eventId: 'evt_sub_1',
      eventType: 'customer.subscription.updated',
      eventCreatedAt: new Date(NOW_SEC * 1000),
      organizationId: 'org-1',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'active',
      currentPeriodEnd: new Date((NOW_SEC + 30 * 86_400) * 1000),
    })

    billingRepo.applySubscriptionWebhook.mockResolvedValueOnce({
      applied: false,
      reason: 'stale',
      organizationId: 'org-1',
    })
    const staleRes = await app.request('/api/webhooks/stripe-billing', {
      method: 'POST',
      headers: { 'stripe-signature': validSig },
      body: payload,
    })
    expect(staleRes.status).toBe(200)
    expect(await staleRes.json()).toEqual({ received: true, applied: false, reason: 'stale' })

    const ignoredPayload = JSON.stringify({
      id: 'evt_ign',
      type: 'charge.succeeded',
      created: NOW_SEC,
      data: { object: { id: 'ch_1' } },
    })
    const ignoredRes = await app.request('/api/webhooks/stripe-billing', {
      method: 'POST',
      headers: {
        'stripe-signature': computeStripeSignatureHeader(
          ignoredPayload,
          BILLING_WEBHOOK_SECRET,
          NOW_SEC,
        ),
      },
      body: ignoredPayload,
    })
    expect(ignoredRes.status).toBe(200)
    expect(await ignoredRes.json()).toEqual({ received: true, ignored: true })
  })
})
