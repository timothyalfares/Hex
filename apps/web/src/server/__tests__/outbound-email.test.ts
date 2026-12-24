import { InMemoryRateLimitAdapter } from '@hex/adapters'
import { STUDIO_LIMITS, TRIAL_LIMITS } from '@hex/core/billing'
import type { EmailPort } from '@hex/core/ports'
import type {
  ChangeOrderRepository,
  InvoiceRepository,
  MilestoneRepository,
  TeamRepository,
} from '@hex/db'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import {
  checkOutboundEmailQuota,
  hashRecipientEmail,
  sendDirectOutboundEmailWithGuard,
} from '../outbound-email'
import type { TenantContext } from '../session'
import { makeActiveTrialBillingRepo } from './test-billing'

const ORG_ID = 'org-quota-1'
const PROJECT_ID = '00000000-0000-4000-8000-000000000010'
const ITEM_ID = '00000000-0000-4000-8000-000000000020'
const HEADERS = { 'content-type': 'application/json', origin: 'http://localhost:3000' }

function makeUnverifiedTenant(): TenantContext {
  return {
    userId: 'user-1',
    userName: 'Unverified Owner',
    userEmail: 'owner@unverified.test',
    userEmailVerified: false,
    organizationId: ORG_ID,
    organization: {
      id: ORG_ID,
      name: 'Hex Studio',
      slug: 'hex-studio',
      logo: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
    roles: ['owner'],
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('outbound email quota helpers', () => {
  it('hashes recipient emails deterministically without storing plaintext PII in keys', () => {
    const h1 = hashRecipientEmail(' Client@Example.com ')
    const h2 = hashRecipientEmail('client@example.com')
    expect(h1).toBe(h2)
    expect(h1).toHaveLength(32)
    expect(h1).not.toContain('client')
    expect(h1).not.toContain('@')
  })

  it('enforces 3/hr per recipient without draining daily org quota on blocked retries', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const limiter = new InMemoryRateLimitAdapter()

    for (let i = 0; i < 3; i++) {
      const res = await checkOutboundEmailQuota(limiter, {
        organizationId: ORG_ID,
        recipientEmail: 'same@client.test',
      })
      expect(res.allowed).toBe(true)
    }

    const blocked = await checkOutboundEmailQuota(limiter, {
      organizationId: ORG_ID,
      recipientEmail: 'same@client.test',
    })
    expect(blocked.allowed).toBe(false)
    if (!blocked.allowed) {
      expect(blocked.reason).toBe('recipient_limit')
    }

    // A different recipient can still send using the remaining org daily quota.
    const other = await checkOutboundEmailQuota(limiter, {
      organizationId: ORG_ID,
      recipientEmail: 'other@client.test',
    })
    expect(other.allowed).toBe(true)
  })

  it('enforces the 20/day org cap during trial', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const limiter = new InMemoryRateLimitAdapter()

    for (let i = 0; i < TRIAL_LIMITS.maxOutboundEmailsPerDay; i++) {
      const res = await checkOutboundEmailQuota(limiter, {
        organizationId: ORG_ID,
        recipientEmail: `r${i}@client.test`,
      })
      expect(res.allowed).toBe(true)
    }

    const blocked = await checkOutboundEmailQuota(limiter, {
      organizationId: ORG_ID,
      recipientEmail: 'overflow@client.test',
    })
    expect(blocked.allowed).toBe(false)
    if (!blocked.allowed) {
      expect(blocked.reason).toBe('daily_limit')
    }
  })

  it('enforces the per-trial cap only when maxOutboundEmailsPerTrial is non-null', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const limiter = new InMemoryRateLimitAdapter()
    const customTrial = {
      ...TRIAL_LIMITS,
      maxOutboundEmailsPerDay: 50,
      maxOutboundEmailsPerTrial: 2,
      maxOutboundEmailsPerRecipientPerHour: 10,
    }

    expect(
      (
        await checkOutboundEmailQuota(limiter, {
          organizationId: ORG_ID,
          recipientEmail: 'a@client.test',
          limits: customTrial,
        })
      ).allowed,
    ).toBe(true)
    expect(
      (
        await checkOutboundEmailQuota(limiter, {
          organizationId: ORG_ID,
          recipientEmail: 'b@client.test',
          limits: customTrial,
        })
      ).allowed,
    ).toBe(true)
    const blocked = await checkOutboundEmailQuota(limiter, {
      organizationId: ORG_ID,
      recipientEmail: 'c@client.test',
      limits: customTrial,
    })
    expect(blocked).toMatchObject({ allowed: false, reason: 'trial_limit' })

    // Studio plan disables the trial cap entirely.
    const studioRes = await checkOutboundEmailQuota(limiter, {
      organizationId: 'org-studio',
      recipientEmail: 'c@client.test',
      limits: STUDIO_LIMITS,
    })
    expect(studioRes.allowed).toBe(true)
  })

  it('never sends email when emailVerified is false', async () => {
    const sendEmail = vi.fn()
    const emailPort: EmailPort = { sendEmail }
    const limiter = new InMemoryRateLimitAdapter()

    const result = await sendDirectOutboundEmailWithGuard({
      emailVerified: false,
      organizationId: ORG_ID,
      input: { to: 'client@test.com', subject: 'Hi', html: '<p>Hi</p>' },
      emailPort,
      rateLimitPort: limiter,
      eventName: 'test.email',
    })
    expect(result).toEqual({ sent: false, reason: 'email_not_verified' })
    expect(sendEmail).not.toHaveBeenCalled()
  })
})

describe('unverified email route guards (403 EMAIL_NOT_VERIFIED)', () => {
  it('blocks invites, milestone review, change order send, and invoice issue before mutating DB', async () => {
    const sendEmail = vi.fn()
    const createInvitation = vi.fn()
    const resendInvitation = vi.fn()
    const milestoneTransition = vi.fn()
    const changeOrderTransition = vi.fn()
    const invoiceIssue = vi.fn()
    const invoiceMarkPaid = vi.fn().mockResolvedValue({
      invoice: { id: ITEM_ID, invoiceNumber: 'INV-1', status: 'paid' },
      payment: { amountMinor: 1000, currency: 'USD' },
    })
    const invoiceDetail = vi.fn().mockResolvedValue({
      client: { email: 'client@test.com' },
      project: { title: 'Site', portalToken: 'tok-1' },
    })

    const app = createApiApp({
      resolveTenant: async () => ({ status: 'ok', tenant: makeUnverifiedTenant() }),
      billingRepo: () => makeActiveTrialBillingRepo(),
      teamRepo: () => ({ createInvitation, resendInvitation }) as unknown as TeamRepository,
      milestoneRepo: () =>
        ({ transitionStatus: milestoneTransition }) as unknown as MilestoneRepository,
      changeOrderRepo: () =>
        ({ transitionStatus: changeOrderTransition }) as unknown as ChangeOrderRepository,
      invoiceRepo: () =>
        ({
          issue: invoiceIssue,
          markPaid: invoiceMarkPaid,
          findDetailById: invoiceDetail,
        }) as unknown as InvoiceRepository,
      emailPort: () => ({ sendEmail }),
      rateLimitPort: () => new InMemoryRateLimitAdapter(),
      trustedOrigins: ['http://localhost:3000'],
    })

    const inviteRes = await app.request('/api/v1/team/invitations', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ email: 'teammate@test.com', role: 'member' }),
    })
    expect(inviteRes.status).toBe(403)
    expect((await inviteRes.json()).error.code).toBe('EMAIL_NOT_VERIFIED')
    expect(createInvitation).not.toHaveBeenCalled()

    const resendRes = await app.request('/api/v1/team/invitations/inv-1/resend', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({}),
    })
    expect(resendRes.status).toBe(403)
    expect((await resendRes.json()).error.code).toBe('EMAIL_NOT_VERIFIED')
    expect(resendInvitation).not.toHaveBeenCalled()

    const msRes = await app.request(`/api/v1/projects/${PROJECT_ID}/milestones/${ITEM_ID}/status`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ status: 'ready_for_review' }),
    })
    expect(msRes.status).toBe(403)
    expect((await msRes.json()).error.code).toBe('EMAIL_NOT_VERIFIED')
    expect(milestoneTransition).not.toHaveBeenCalled()

    const coRes = await app.request(
      `/api/v1/projects/${PROJECT_ID}/change-orders/${ITEM_ID}/status`,
      {
        method: 'POST',
        headers: HEADERS,
        body: JSON.stringify({ status: 'sent' }),
      },
    )
    expect(coRes.status).toBe(403)
    expect((await coRes.json()).error.code).toBe('EMAIL_NOT_VERIFIED')
    expect(changeOrderTransition).not.toHaveBeenCalled()

    const issueRes = await app.request(`/api/v1/invoices/${ITEM_ID}/issue`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({}),
    })
    expect(issueRes.status).toBe(403)
    expect((await issueRes.json()).error.code).toBe('EMAIL_NOT_VERIFIED')
    expect(invoiceIssue).not.toHaveBeenCalled()

    // mark-paid still records the payment, while skipping the outbound receipt email.
    const paidRes = await app.request(`/api/v1/invoices/${ITEM_ID}/mark-paid`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ reference: 'WIRE-123' }),
    })
    expect(paidRes.status).toBe(200)
    expect(invoiceMarkPaid).toHaveBeenCalledTimes(1)
    expect(sendEmail).not.toHaveBeenCalled()
  })
})
