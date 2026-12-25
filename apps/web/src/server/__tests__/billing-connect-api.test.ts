import type { BillingPort, ConnectPaymentPort, EmailPort, RateLimitPort } from '@hex/core/ports'
import type {
  BillingRepository,
  ChangeOrderRepository,
  ClientRepository,
  InvoiceRepository,
  MilestoneRepository,
  PortalRepository,
  ProjectRepository,
  TeamRepository,
  WorkspaceRepository,
} from '@hex/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import { PORTAL_SECURITY_HEADERS } from '../routes/public-portal'

const VALID_TOKEN = 'c'.repeat(43)
const TRUSTED_ORIGIN = 'http://localhost:3000'
const INVOICE_ID = '11111111-1111-4111-8111-111111111111'
const NOW = new Date('2026-12-25T00:00:00.000Z')

function createMockBillingRepo() {
  return {
    getBillingState: vi.fn().mockResolvedValue({
      plan: 'studio',
      subscriptionStatus: 'active',
      trialEndsAt: null,
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
      currentPeriodEnd: null,
      subscriptionUpdatedAt: NOW,
    }),
    getUsageCounts: vi.fn().mockResolvedValue({ activeProjectCount: 1, pendingInviteCount: 0 }),
    saveCustomerId: vi.fn(),
    applySubscriptionWebhook: vi.fn(),
    getConnectState: vi.fn().mockResolvedValue({
      accountId: null,
      status: 'not_connected',
      chargesEnabled: false,
      payoutsEnabled: false,
      updatedAt: null,
    }),
    saveConnectAccount: vi.fn().mockResolvedValue({ saved: true, accountId: 'acct_new_1' }),
    applyConnectWebhook: vi.fn().mockResolvedValue({ applied: true, organizationId: 'org-1' }),
  } satisfies BillingRepository
}

function createMockConnectPort(): ConnectPaymentPort {
  return {
    enabled: true,
    createCheckoutSession: vi.fn().mockResolvedValue({
      sessionId: 'cs_conn_1',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_conn_1',
    }),
    verifyWebhookEvent: vi.fn(),
    createConnectAccount: vi.fn().mockResolvedValue({
      accountId: 'acct_new_1',
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
      disabledReason: null,
    }),
    createConnectOnboardingLink: vi.fn().mockResolvedValue({
      url: 'https://connect.stripe.com/setup/e/acct_new_1',
    }),
    createConnectLoginLink: vi.fn().mockResolvedValue({
      url: 'https://connect.stripe.com/express/acct_new_1/login',
    }),
    getConnectAccountStatus: vi.fn(),
    verifyConnectWebhookEvent: vi.fn().mockReturnValue({
      eventId: 'evt_conn_1',
      type: 'account.updated',
      eventCreatedAt: NOW,
      organizationId: 'org-1',
      accountId: 'acct_new_1',
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
      disabledReason: null,
    }),
  }
}

describe('Stripe Connect API & portal checkout guard (Spec 010 Task 10.4)', () => {
  let billingRepo: ReturnType<typeof createMockBillingRepo>
  let portalRepo: { getCheckoutTarget: ReturnType<typeof vi.fn> }
  let connectPort: ConnectPaymentPort | null
  let roles: string[]

  function buildApp() {
    const rateLimitPort: RateLimitPort = {
      check: vi
        .fn()
        .mockResolvedValue({ allowed: true, remaining: 9, resetAtMs: Date.now() + 60_000 }),
    }
    return createApiApp({
      resolveTenant: async () => ({
        status: 'ok',
        tenant: {
          userId: 'user-1',
          userName: 'Studio Owner',
          userEmail: 'owner@studio.test',
          userEmailVerified: true,
          sessionId: 'sess-1',
          organizationId: 'org-1',
          roles,
          organization: {
            id: 'org-1',
            name: 'Studio One',
            slug: 'studio-one',
            logo: null,
            createdAt: NOW,
          },
        },
      }),
      clientRepo: () => ({}) as ClientRepository,
      workspaceRepo: () => ({}) as WorkspaceRepository,
      billingRepo: () => billingRepo,
      projectRepo: () => ({}) as ProjectRepository,
      milestoneRepo: () => ({}) as MilestoneRepository,
      changeOrderRepo: () => ({}) as ChangeOrderRepository,
      invoiceRepo: () => ({}) as InvoiceRepository,
      portalRepo: () => portalRepo as unknown as PortalRepository,
      teamRepo: () => ({}) as TeamRepository,
      paymentPort: () => connectPort,
      billingPort: () => ({ enabled: false }) as BillingPort,
      emailPort: () => ({ sendEmail: vi.fn() }) as EmailPort,
      rateLimitPort: () => rateLimitPort,
      trustedOrigins: [TRUSTED_ORIGIN],
    })
  }

  beforeEach(() => {
    billingRepo = createMockBillingRepo()
    portalRepo = {
      getCheckoutTarget: vi.fn().mockResolvedValue({
        organizationId: 'org-1',
        invoiceId: INVOICE_ID,
        invoiceNumber: 'INV-0001',
        amountMinor: 100_00,
        currency: 'USD',
        customerEmail: 'client@acme.test',
      }),
    }
    connectPort = createMockConnectPort()
    roles = ['owner']
    process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS = undefined
  })

  it('enforces RBAC on status, onboarding, and login-link routes', async () => {
    const app = buildApp()

    roles = ['member']
    expect((await app.request('/api/v1/billing/connect/status')).status).toBe(403)
    expect(
      (
        await app.request('/api/v1/billing/connect/onboarding', {
          method: 'POST',
          headers: { origin: TRUSTED_ORIGIN },
        })
      ).status,
    ).toBe(403)

    roles = ['admin']
    const adminStatus = await app.request('/api/v1/billing/connect/status')
    expect(adminStatus.status).toBe(200)
    expect(await adminStatus.json()).toEqual({
      configured: true,
      accountId: null,
      status: 'not_connected',
      chargesEnabled: false,
      payoutsEnabled: false,
    })
    expect(
      (
        await app.request('/api/v1/billing/connect/onboarding', {
          method: 'POST',
          headers: { origin: TRUSTED_ORIGIN },
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await app.request('/api/v1/billing/connect/login-link', {
          method: 'POST',
          headers: { origin: TRUSTED_ORIGIN },
        })
      ).status,
    ).toBe(403)
  })

  it('creates an Express account lazily, returns onboarding URL, and guards login-link', async () => {
    const app = buildApp()

    const loginNotConnected = await app.request('/api/v1/billing/connect/login-link', {
      method: 'POST',
      headers: { origin: TRUSTED_ORIGIN },
    })
    expect(loginNotConnected.status).toBe(409)
    expect((await loginNotConnected.json()).error.code).toBe('CONNECT_NOT_CONNECTED')

    const onboarding = await app.request('/api/v1/billing/connect/onboarding', {
      method: 'POST',
      headers: { origin: TRUSTED_ORIGIN },
    })
    expect(onboarding.status).toBe(200)
    expect(await onboarding.json()).toEqual({
      url: 'https://connect.stripe.com/setup/e/acct_new_1',
    })
    expect(billingRepo.saveConnectAccount).toHaveBeenCalledWith('org-1', 'acct_new_1', 'user-1')

    billingRepo.getConnectState.mockResolvedValueOnce({
      accountId: 'acct_existing',
      status: 'active',
      chargesEnabled: true,
      payoutsEnabled: true,
      updatedAt: NOW,
    })
    const loginOk = await app.request('/api/v1/billing/connect/login-link', {
      method: 'POST',
      headers: { origin: TRUSTED_ORIGIN },
    })
    expect(loginOk.status).toBe(200)
    expect(await loginOk.json()).toEqual({
      url: 'https://connect.stripe.com/express/acct_new_1/login',
    })
  })

  it('handles /api/webhooks/stripe-connect cleanly and returns 503 when unconfigured', async () => {
    const app = buildApp()
    const ok = await app.request('/api/webhooks/stripe-connect', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=abc' },
      body: '{}',
    })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ received: true, applied: true })
    expect(billingRepo.applyConnectWebhook).toHaveBeenCalledWith({
      eventId: 'evt_conn_1',
      eventCreatedAt: NOW,
      organizationId: 'org-1',
      accountId: 'acct_new_1',
      chargesEnabled: true,
      payoutsEnabled: true,
      detailsSubmitted: true,
      disabledReason: null,
    })

    connectPort = null
    const disabled = await app.request('/api/webhooks/stripe-connect', {
      method: 'POST',
      body: '{}',
    })
    expect(disabled.status).toBe(503)
  })

  it('blocks portal checkout with 503 PAYMENTS_NOT_ENABLED until Connect chargesEnabled=true, then forwards destination + fee', async () => {
    const app = buildApp()
    const checkoutPath = `/api/public/portal/${VALID_TOKEN}/invoices/${INVOICE_ID}/checkout`

    const blocked = await app.request(checkoutPath, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
      body: '{}',
    })
    expect(blocked.status).toBe(503)
    expect((await blocked.json()).error.code).toBe('PAYMENTS_NOT_ENABLED')
    expect(blocked.headers.get('X-Frame-Options')).toBe(PORTAL_SECURITY_HEADERS[4][1])

    billingRepo.getConnectState.mockResolvedValueOnce({
      accountId: 'acct_dest_1',
      status: 'active',
      chargesEnabled: true,
      payoutsEnabled: true,
      updatedAt: NOW,
    })
    process.env.STRIPE_CONNECT_APPLICATION_FEE_BPS = '250'
    const allowed = await app.request(checkoutPath, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
      body: '{}',
    })
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toEqual({
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_conn_1',
    })
    expect(connectPort?.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        destinationAccountId: 'acct_dest_1',
        applicationFeeMinor: 250,
      }),
    )
  })
})
