import { randomUUID } from 'node:crypto'
import type { EmailPort, PaymentPort, RateLimitPort } from '@hex/core/ports'
import type {
  ChangeOrderRepository,
  InvoiceRepository,
  MilestoneRepository,
  PortalRepository,
  ProjectRepository,
} from '@hex/db'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import { makeActiveTrialBillingRepo } from './test-billing'

const TRUSTED_ORIGIN = 'http://localhost:3000'
const VALID_TOKEN = 'b'.repeat(43)
const ORG_ID = 'org-test-1'
const PROJECT_ID = '11111111-1111-4111-8111-111111111111'
const MILESTONE_ID = '22222222-2222-4222-8222-222222222222'
const CHANGE_ORDER_ID = '33333333-3333-4333-8333-333333333333'
const INVOICE_ID = '44444444-4444-4444-8444-444444444444'

const ALLOW_ALL_RATE_LIMIT: RateLimitPort = {
  check: async () => ({
    allowed: true,
    remaining: 100,
    resetAtMs: Date.now() + 60_000,
  }),
}

const TENANT = {
  status: 'ok' as const,
  tenant: {
    userId: 'user-owner-1',
    userName: 'Studio Owner',
    userEmail: 'owner@studio.test',
    userEmailVerified: true,
    organizationId: ORG_ID,
    organization: {
      id: ORG_ID,
      name: 'Hex Studio',
      slug: 'hex-studio',
      logo: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
    roles: ['owner'],
  },
}

const PROJECT_DETAIL = {
  project: {
    id: PROJECT_ID,
    organizationId: ORG_ID,
    clientId: 'client-1',
    title: 'Website Redesign',
    description: null,
    status: 'active',
    currency: 'AUD',
    portalToken: VALID_TOKEN,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  client: {
    id: 'client-1',
    name: 'Jane Doe',
    email: 'client@acme.test',
    company: 'Acme Pty Ltd',
  },
  milestones: [],
  summary: {
    currency: 'AUD',
    totalMinor: 0,
    signedOffMinor: 0,
    totalCount: 0,
    signedOffCount: 0,
  },
  changeOrders: [],
  changeOrderSummary: {
    currency: 'AUD',
    approvedDeltaMinor: 0,
    pendingDeltaMinor: 0,
    approvedDaysDelta: 0,
    totalCount: 0,
    sentCount: 0,
    approvedCount: 0,
    declinedCount: 0,
  },
}

const INVOICE_DETAIL = {
  invoice: {
    id: INVOICE_ID,
    organizationId: ORG_ID,
    projectId: PROJECT_ID,
    clientId: 'client-1',
    invoiceNumber: 'HEX-0001',
    status: 'issued',
    currency: 'AUD',
    subtotalMinor: 100_000,
    taxRateBps: 1000,
    taxMinor: 10_000,
    totalMinor: 110_000,
    dueDate: new Date('2026-12-31T00:00:00Z'),
    issuedAt: new Date('2026-12-01T00:00:00Z'),
    paidAt: null,
    voidedAt: null,
    notes: null,
    pdfStorageKey: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  client: {
    id: 'client-1',
    name: 'Jane Doe',
    email: 'client@acme.test',
    company: 'Acme Pty Ltd',
  },
  project: {
    id: PROJECT_ID,
    title: 'Website Redesign',
    portalToken: VALID_TOKEN,
  },
  items: [],
  payments: [],
  ledgerEntries: [],
}

function makeEmailPortMock() {
  return {
    sendEmail: vi
      .fn<EmailPort['sendEmail']>()
      .mockResolvedValue({ messageId: `msg-${randomUUID()}` }),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('transactional email hooks', () => {
  it('sends milestone review email only when transitioned to ready_for_review', async () => {
    const emailPort = makeEmailPortMock()
    const transitionStatus = vi
      .fn()
      .mockResolvedValueOnce({
        id: MILESTONE_ID,
        title: 'Design System',
        amountMinor: 250_000,
        currency: 'AUD',
        status: 'ready_for_review',
      })
      .mockResolvedValueOnce({
        id: MILESTONE_ID,
        title: 'Design System',
        amountMinor: 250_000,
        currency: 'AUD',
        status: 'in_progress',
      })

    const app = createApiApp({
      resolveTenant: async () => TENANT,
      milestoneRepo: () => ({ transitionStatus }) as unknown as MilestoneRepository,
      billingRepo: () => makeActiveTrialBillingRepo(),
      projectRepo: () =>
        ({
          findDetailById: vi.fn().mockResolvedValue(PROJECT_DETAIL),
        }) as unknown as ProjectRepository,
      emailPort: () => emailPort,
      rateLimitPort: () => ALLOW_ALL_RATE_LIMIT,
      trustedOrigins: [TRUSTED_ORIGIN],
    })

    const readyRes = await app.request(
      `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/status`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
        body: JSON.stringify({ status: 'ready_for_review' }),
      },
    )
    expect(readyRes.status).toBe(200)
    expect(emailPort.sendEmail).toHaveBeenCalledTimes(1)
    expect(emailPort.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'client@acme.test',
        replyTo: 'owner@studio.test',
        subject: 'Ready for review: Design System (Website Redesign)',
        text: expect.stringContaining(`/p/${VALID_TOKEN}`),
      }),
    )

    const progressRes = await app.request(
      `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/status`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
        body: JSON.stringify({ status: 'in_progress' }),
      },
    )
    expect(progressRes.status).toBe(200)
    expect(emailPort.sendEmail).toHaveBeenCalledTimes(1)
  })

  it('sends change order email when transitioned to sent', async () => {
    const emailPort = makeEmailPortMock()
    const transitionStatus = vi.fn().mockResolvedValue({
      id: CHANGE_ORDER_ID,
      title: 'Extra Landing Page',
      amountDeltaMinor: 50_000,
      daysDelta: 3,
      currency: 'AUD',
      status: 'sent',
    })

    const app = createApiApp({
      resolveTenant: async () => TENANT,
      changeOrderRepo: () => ({ transitionStatus }) as unknown as ChangeOrderRepository,
      billingRepo: () => makeActiveTrialBillingRepo(),
      projectRepo: () =>
        ({
          findDetailById: vi.fn().mockResolvedValue(PROJECT_DETAIL),
        }) as unknown as ProjectRepository,
      emailPort: () => emailPort,
      rateLimitPort: () => ALLOW_ALL_RATE_LIMIT,
      trustedOrigins: [TRUSTED_ORIGIN],
    })

    const res = await app.request(
      `/api/v1/projects/${PROJECT_ID}/change-orders/${CHANGE_ORDER_ID}/status`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
        body: JSON.stringify({ status: 'sent' }),
      },
    )
    expect(res.status).toBe(200)
    expect(emailPort.sendEmail).toHaveBeenCalledTimes(1)
    expect(emailPort.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'client@acme.test',
        replyTo: 'owner@studio.test',
        subject: expect.stringContaining('Change order awaiting approval: Extra Landing Page'),
        text: expect.stringContaining(`/p/${VALID_TOKEN}`),
      }),
    )
  })

  it('sends invoice issued email on issue and payment receipt on mark-paid', async () => {
    const emailPort = makeEmailPortMock()
    const invoiceRepo = {
      issue: vi.fn().mockResolvedValue(INVOICE_DETAIL.invoice),
      markPaid: vi.fn().mockResolvedValue({
        invoice: { ...INVOICE_DETAIL.invoice, status: 'paid' },
        payment: {
          id: 'pay-1',
          amountMinor: 110_000,
          currency: 'AUD',
        },
      }),
      findDetailById: vi.fn().mockResolvedValue(INVOICE_DETAIL),
    } as unknown as InvoiceRepository

    const app = createApiApp({
      resolveTenant: async () => TENANT,
      invoiceRepo: () => invoiceRepo,
      billingRepo: () => makeActiveTrialBillingRepo(),
      emailPort: () => emailPort,
      rateLimitPort: () => ALLOW_ALL_RATE_LIMIT,
      trustedOrigins: [TRUSTED_ORIGIN],
    })

    const issueRes = await app.request(`/api/v1/invoices/${INVOICE_ID}/issue`, {
      method: 'POST',
      headers: { origin: TRUSTED_ORIGIN },
    })
    expect(issueRes.status).toBe(200)
    expect(emailPort.sendEmail).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        to: 'client@acme.test',
        replyTo: 'owner@studio.test',
        subject: expect.stringContaining('Invoice HEX-0001 from Hex Studio'),
        text: expect.stringContaining(`/p/${VALID_TOKEN}`),
      }),
    )

    const paidRes = await app.request(`/api/v1/invoices/${INVOICE_ID}/mark-paid`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
      body: JSON.stringify({ reference: 'BANK-001' }),
    })
    expect(paidRes.status).toBe(200)
    expect(emailPort.sendEmail).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        to: 'client@acme.test',
        replyTo: 'owner@studio.test',
        subject: expect.stringContaining('Payment receipt: HEX-0001'),
        text: expect.stringContaining(`/p/${VALID_TOKEN}`),
      }),
    )
  })

  it('notifies agency owner on public portal sign-off and change order approve', async () => {
    const emailPort = makeEmailPortMock()
    const portalRepo = {
      signOffMilestone: vi.fn().mockResolvedValue({
        id: MILESTONE_ID,
        title: 'Design System',
        status: 'signed_off',
      }),
      approveChangeOrder: vi.fn().mockResolvedValue({
        id: CHANGE_ORDER_ID,
        title: 'Extra Landing Page',
        status: 'approved',
      }),
      getNotificationTarget: vi.fn().mockResolvedValue({
        workspaceName: 'Hex Studio',
        projectId: PROJECT_ID,
        projectTitle: 'Website Redesign',
        recipientEmail: 'owner@studio.test',
      }),
    } as unknown as PortalRepository

    const app = createApiApp({
      portalRepo: () => portalRepo,
      emailPort: () => emailPort,
      rateLimitPort: () => ALLOW_ALL_RATE_LIMIT,
      trustedOrigins: [TRUSTED_ORIGIN],
    })

    const signOffRes = await app.request(
      `/api/public/portal/${VALID_TOKEN}/milestones/${MILESTONE_ID}/sign-off`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
        body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
      },
    )
    expect(signOffRes.status).toBe(200)
    expect(emailPort.sendEmail).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        to: 'owner@studio.test',
        subject: 'Client update: Milestone signed off — Design System',
        text: expect.stringContaining(`/dashboard/projects/${PROJECT_ID}`),
      }),
    )

    const approveRes = await app.request(
      `/api/public/portal/${VALID_TOKEN}/change-orders/${CHANGE_ORDER_ID}/approve`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
        body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
      },
    )
    expect(approveRes.status).toBe(200)
    expect(emailPort.sendEmail).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        to: 'owner@studio.test',
        subject: 'Client update: Change order approved — Extra Landing Page',
        text: expect.stringContaining(`/dashboard/projects/${PROJECT_ID}`),
      }),
    )
  })

  it('sends payment receipt on fresh Stripe webhook settlement and skips duplicates', async () => {
    const emailPort = makeEmailPortMock()
    const settleStripeWebhookPayment = vi
      .fn()
      .mockResolvedValueOnce({ settled: true, duplicate: false })
      .mockResolvedValueOnce({ settled: true, duplicate: true })

    const getByToken = vi.fn()
    const portalRepo = {
      settleStripeWebhookPayment,
      getByToken,
    } as unknown as PortalRepository

    const invoiceRepo = {
      findDetailById: vi.fn().mockResolvedValue({ ...INVOICE_DETAIL, workspaceName: 'Hex Studio' }),
    } as unknown as InvoiceRepository

    const paymentPort: PaymentPort = {
      createCheckoutSession: vi.fn(),
      verifyWebhookEvent: vi.fn().mockReturnValue({
        eventId: 'evt_1',
        type: 'checkout.session.completed',
        organizationId: ORG_ID,
        invoiceId: INVOICE_ID,
        amountMinor: 110_000,
        currency: 'AUD',
        paymentIntentId: 'pi_1',
      }),
    }

    const app = createApiApp({
      portalRepo: () => portalRepo,
      invoiceRepo: () => invoiceRepo,
      paymentPort: () => paymentPort,
      emailPort: () => emailPort,
      rateLimitPort: () => ALLOW_ALL_RATE_LIMIT,
      trustedOrigins: [TRUSTED_ORIGIN],
    })

    const first = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=sig' },
      body: '{}',
    })
    expect(first.status).toBe(200)
    expect(getByToken).not.toHaveBeenCalled()
    expect(emailPort.sendEmail).toHaveBeenCalledTimes(1)
    expect(emailPort.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'client@acme.test',
        subject: expect.stringContaining('Payment receipt: HEX-0001'),
      }),
    )

    const duplicate = await app.request('/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=sig' },
      body: '{}',
    })
    expect(duplicate.status).toBe(200)
    expect(emailPort.sendEmail).toHaveBeenCalledTimes(1)
  })

  it('never fails the HTTP mutation when email delivery throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const emailPort: EmailPort = {
      sendEmail: vi.fn().mockRejectedValue(new Error('Resend 503 with secret-key')),
    }

    const app = createApiApp({
      resolveTenant: async () => TENANT,
      milestoneRepo: () =>
        ({
          transitionStatus: vi.fn().mockResolvedValue({
            id: MILESTONE_ID,
            title: 'Design System',
            amountMinor: 250_000,
            currency: 'AUD',
            status: 'ready_for_review',
          }),
        }) as unknown as MilestoneRepository,
      billingRepo: () => makeActiveTrialBillingRepo(),
      projectRepo: () =>
        ({
          findDetailById: vi.fn().mockResolvedValue(PROJECT_DETAIL),
        }) as unknown as ProjectRepository,
      emailPort: () => emailPort,
      rateLimitPort: () => ALLOW_ALL_RATE_LIMIT,
      trustedOrigins: [TRUSTED_ORIGIN],
    })

    const res = await app.request(
      `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/status`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: TRUSTED_ORIGIN },
        body: JSON.stringify({ status: 'ready_for_review' }),
      },
    )
    expect(res.status).toBe(200)
    expect(errorSpy).toHaveBeenCalledWith('[hex:email:error]', {
      event: 'milestone.ready_for_review',
      status: 'failed',
    })
  })
})
