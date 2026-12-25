import { randomUUID } from 'node:crypto'
import { StripePaymentAdapter, computeStripeSignatureHeader } from '@hex/adapters'
import type { PaymentPort } from '@hex/core/ports'
import {
  type BillingRepository,
  type ChangeOrderRepository,
  type ClientRepository,
  type InvoiceRepository,
  type MilestoneRepository,
  type PortalRepository,
  type ProjectRepository,
  RepoError,
  type WorkspaceRepository,
} from '@hex/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import { PORTAL_SECURITY_HEADERS } from '../routes/public-portal'

const VALID_TOKEN = 'a'.repeat(43)
const TRUSTED_ORIGIN = 'http://localhost:3000'
const WEBHOOK_SECRET = 'whsec_test_hex_123'
const NOW_MS = 1_700_000_000_000
const NOW_SEC = Math.floor(NOW_MS / 1000)
const ORIGIN_JSON_HEADERS = {
  'content-type': 'application/json',
  origin: TRUSTED_ORIGIN,
}

function expectPortalSecurityHeaders(res: Response) {
  for (const [name, value] of PORTAL_SECURITY_HEADERS) {
    expect(res.headers.get(name)).toBe(value)
  }
}

function createMockPortalRepo() {
  return {
    getByToken: vi.fn<PortalRepository['getByToken']>(),
    signOffMilestone: vi.fn<PortalRepository['signOffMilestone']>(),
    requestMilestoneChanges: vi.fn<PortalRepository['requestMilestoneChanges']>(),
    approveChangeOrder: vi.fn<PortalRepository['approveChangeOrder']>(),
    declineChangeOrder: vi.fn<PortalRepository['declineChangeOrder']>(),
    getInvoiceDetail: vi.fn<PortalRepository['getInvoiceDetail']>(),
    getCheckoutTarget: vi.fn<PortalRepository['getCheckoutTarget']>(),
    settleStripeWebhookPayment: vi.fn<PortalRepository['settleStripeWebhookPayment']>(),
  } satisfies PortalRepository
}

describe('Public portal checkout & Stripe webhook routes', () => {
  let repo: ReturnType<typeof createMockPortalRepo>
  let resolveTenant: ReturnType<typeof vi.fn>
  let paymentPort: PaymentPort | null

  beforeEach(() => {
    repo = createMockPortalRepo()
    resolveTenant = vi.fn()
    paymentPort = new StripePaymentAdapter({
      secretKey: 'sk_test_hex',
      webhookSecret: WEBHOOK_SECRET,
      nowMs: () => NOW_MS,
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            id: 'cs_test_123',
            url: 'https://checkout.stripe.com/c/pay/cs_test_123',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    })
  })

  function buildApp() {
    const billingRepo = {
      getBillingState: vi.fn(),
      getUsageCounts: vi.fn(),
      saveCustomerId: vi.fn(),
      applySubscriptionWebhook: vi.fn(),
      getConnectState: vi.fn().mockResolvedValue({
        accountId: 'acct_test_123',
        status: 'active',
        chargesEnabled: true,
        payoutsEnabled: true,
        updatedAt: new Date(NOW_MS),
      }),
    } satisfies BillingRepository

    return createApiApp({
      resolveTenant: resolveTenant as never,
      clientRepo: () => ({}) as ClientRepository,
      workspaceRepo: () => ({}) as WorkspaceRepository,
      billingRepo: () => billingRepo,
      projectRepo: () => ({}) as ProjectRepository,
      milestoneRepo: () => ({}) as MilestoneRepository,
      changeOrderRepo: () => ({}) as ChangeOrderRepository,
      invoiceRepo: () => ({}) as InvoiceRepository,
      portalRepo: () => repo,
      paymentPort: () => paymentPort,
      trustedOrigins: [TRUSTED_ORIGIN],
    })
  }

  it('POST /public/portal/:token/invoices/:invoiceId/checkout enforces guards, 503 when disabled, and returns checkoutUrl', async () => {
    const app = buildApp()
    const invoiceId = randomUUID()
    const path = `/api/public/portal/${VALID_TOKEN}/invoices/${invoiceId}/checkout`

    const badOrigin = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example.com' },
      body: '{}',
    })
    expect(badOrigin.status).toBe(403)
    expect((await badOrigin.json()).error.code).toBe('CSRF_FORBIDDEN')
    expectPortalSecurityHeaders(badOrigin)

    const badType = await app.request(path, {
      method: 'POST',
      headers: { origin: TRUSTED_ORIGIN, 'content-type': 'text/plain' },
      body: '{}',
    })
    expect(badType.status).toBe(400)
    expectPortalSecurityHeaders(badType)

    const badToken = await app.request(
      '/api/public/portal/bad-token/invoices/not-a-uuid/checkout',
      { method: 'POST', headers: ORIGIN_JSON_HEADERS, body: '{}' },
    )
    expect(badToken.status).toBe(404)
    expectPortalSecurityHeaders(badToken)

    paymentPort = null
    const unavailable = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(unavailable.status).toBe(503)
    expect((await unavailable.json()).error.code).toBe('PAYMENT_UNAVAILABLE')
    expectPortalSecurityHeaders(unavailable)

    paymentPort = new StripePaymentAdapter({
      secretKey: 'sk_test_hex',
      webhookSecret: WEBHOOK_SECRET,
      nowMs: () => NOW_MS,
      fetchFn: vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'cs_test_999',
            url: 'https://checkout.stripe.com/c/pay/cs_test_999',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    })

    repo.getCheckoutTarget.mockResolvedValueOnce({
      organizationId: 'org-a',
      invoiceId,
      invoiceNumber: 'INV-0001',
      amountMinor: 165_000,
      currency: 'AUD',
      customerEmail: 'jane@acme.test',
    })

    const ok = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_999',
    })
    expectPortalSecurityHeaders(ok)

    repo.getCheckoutTarget.mockRejectedValueOnce(
      new RepoError(409, 'INVALID_STATE_TRANSITION', 'Invoice is not payable.'),
    )
    const conflict = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{}',
    })
    expect(conflict.status).toBe(409)
    expectPortalSecurityHeaders(conflict)
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('POST /webhooks/stripe verifies signatures, settles idempotently, ignores other events, and rejects mismatches', async () => {
    const app = buildApp()
    const invoiceId = randomUUID()
    const completedPayload = JSON.stringify({
      id: 'evt_123',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_123',
          payment_status: 'paid',
          payment_intent: 'pi_123',
          amount_total: 165_000,
          currency: 'aud',
          metadata: { organizationId: 'org-a', invoiceId },
        },
      },
    })
    const validSig = computeStripeSignatureHeader(completedPayload, WEBHOOK_SECRET, NOW_SEC)

    const badSig = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=deadbeef' },
      body: completedPayload,
    })
    expect(badSig.status).toBe(400)
    expect((await badSig.json()).error.code).toBe('VALIDATION_ERROR')
    expect(repo.settleStripeWebhookPayment).not.toHaveBeenCalled()

    repo.settleStripeWebhookPayment.mockResolvedValueOnce({ settled: true, duplicate: false })
    const ok = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': validSig },
      body: completedPayload,
    })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ received: true, settled: true, duplicate: false })
    expect(repo.settleStripeWebhookPayment).toHaveBeenCalledWith({
      eventId: 'evt_123',
      organizationId: 'org-a',
      invoiceId,
      amountMinor: 165_000,
      currency: 'AUD',
      providerRef: 'pi_123',
    })

    repo.settleStripeWebhookPayment.mockResolvedValueOnce({ settled: false, duplicate: true })
    const replay = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': validSig },
      body: completedPayload,
    })
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({ received: true, settled: false, duplicate: true })

    const ignoredPayload = JSON.stringify({
      id: 'evt_ignored',
      type: 'customer.created',
      data: { object: {} },
    })
    const ignoredRes = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: {
        'stripe-signature': computeStripeSignatureHeader(ignoredPayload, WEBHOOK_SECRET, NOW_SEC),
      },
      body: ignoredPayload,
    })
    expect(ignoredRes.status).toBe(200)
    expect(await ignoredRes.json()).toEqual({ received: true, ignored: true })

    const nonUuidPayload = JSON.stringify({
      id: 'evt_bad_uuid',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_bad_uuid',
          payment_status: 'paid',
          amount_total: 165_000,
          currency: 'aud',
          metadata: { organizationId: 'org-a', invoiceId: 'not-a-uuid' },
        },
      },
    })
    const nonUuidRes = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: {
        'stripe-signature': computeStripeSignatureHeader(nonUuidPayload, WEBHOOK_SECRET, NOW_SEC),
      },
      body: nonUuidPayload,
    })
    expect(nonUuidRes.status).toBe(400)
    expect((await nonUuidRes.json()).error.code).toBe('VALIDATION_ERROR')

    repo.settleStripeWebhookPayment.mockRejectedValueOnce(
      new RepoError(409, 'VALIDATION_ERROR', 'Webhook payment amount or currency does not match.'),
    )
    const mismatch = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': validSig },
      body: completedPayload,
    })
    expect(mismatch.status).toBe(409)

    paymentPort = null
    const disabled = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': validSig },
      body: completedPayload,
    })
    expect(disabled.status).toBe(503)
    expect((await disabled.json()).error.code).toBe('PAYMENT_UNAVAILABLE')
    expect(resolveTenant).not.toHaveBeenCalled()
  })
})
