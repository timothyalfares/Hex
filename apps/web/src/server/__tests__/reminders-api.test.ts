import type { EmailPort, RateLimitPort } from '@hex/core/ports'
import type {
  InvoiceDetailRecord,
  InvoiceRepository,
  ProjectDetailRecord,
  ProjectRepository,
  ReminderRepository,
} from '@hex/db'
import { describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import { makeActiveTrialBillingRepo } from './test-billing'

const TRUSTED_ORIGIN = 'http://localhost:3000'
const ORG_ID = 'org-test-1'
const PROJECT_ID = '11111111-1111-4111-8111-111111111111'
const MILESTONE_ID = '22222222-2222-4222-8222-222222222222'
const CHANGE_ORDER_ID = '33333333-3333-4333-8333-333333333333'
const INVOICE_ID = '44444444-4444-4444-8444-444444444444'
const VALID_TOKEN = 'r'.repeat(43)

function makeTenant(overrides?: { roles?: string[]; verified?: boolean }) {
  return {
    status: 'ok' as const,
    tenant: {
      userId: 'user-1',
      userName: 'Alex Studio',
      userEmail: 'alex@studio.test',
      userEmailVerified: overrides?.verified ?? true,
      organizationId: ORG_ID,
      organization: {
        id: ORG_ID,
        name: 'Northstar Studio',
        slug: 'northstar',
        logo: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      roles: overrides?.roles ?? ['owner'],
    },
  }
}

function makeProjectDetail(overrides?: {
  projectStatus?: ProjectDetailRecord['project']['status']
  milestoneStatus?: ProjectDetailRecord['milestones'][number]['status']
  coStatus?: ProjectDetailRecord['changeOrders'][number]['status']
}): ProjectDetailRecord {
  return {
    project: {
      id: PROJECT_ID,
      organizationId: ORG_ID,
      clientId: 'client-1',
      title: 'Website Redesign',
      description: null,
      status: overrides?.projectStatus ?? 'active',
      currency: 'USD',
      portalToken: VALID_TOKEN,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    },
    client: {
      id: 'client-1',
      name: 'Jordan Client',
      email: 'jordan@acme.test',
      company: 'Acme Inc',
    },
    milestones: [
      {
        id: MILESTONE_ID,
        organizationId: ORG_ID,
        projectId: PROJECT_ID,
        title: 'Homepage UI',
        description: null,
        dueDate: null,
        amountMinor: 250_000,
        currency: 'USD',
        sortOrder: 0,
        status: overrides?.milestoneStatus ?? 'ready_for_review',
        signedOffAt: null,
        signedOffBy: null,
        revisionNote: null,
        revisionRequestedAt: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      },
    ],
    summary: {
      currency: 'USD',
      totalMinor: 250_000,
      signedOffMinor: 0,
      totalCount: 1,
      signedOffCount: 0,
    },
    changeOrders: [
      {
        id: CHANGE_ORDER_ID,
        organizationId: ORG_ID,
        projectId: PROJECT_ID,
        title: 'Multi-location booking',
        description: null,
        amountDeltaMinor: 120_000,
        currency: 'USD',
        daysDelta: 4,
        status: overrides?.coStatus ?? 'sent',
        sentAt: new Date('2026-01-02T00:00:00Z'),
        approvedAt: null,
        approvedBy: null,
        declinedAt: null,
        declinedBy: null,
        declineNote: null,
        createdAt: new Date('2026-01-02T00:00:00Z'),
        updatedAt: new Date('2026-01-02T00:00:00Z'),
      },
    ],
    changeOrderSummary: {
      currency: 'USD',
      approvedDeltaMinor: 0,
      pendingDeltaMinor: 120_000,
      approvedDaysDelta: 0,
      totalCount: 1,
      sentCount: 1,
      approvedCount: 0,
      declinedCount: 0,
    },
  }
}

function makeInvoiceDetail(overrides?: {
  status?: InvoiceDetailRecord['invoice']['status']
  dueDate?: Date | null
  hasProject?: boolean
}): InvoiceDetailRecord {
  return {
    invoice: {
      id: INVOICE_ID,
      organizationId: ORG_ID,
      projectId: overrides?.hasProject === false ? null : PROJECT_ID,
      clientId: 'client-1',
      invoiceNumber: 'INV-1042',
      status: overrides?.status ?? 'sent',
      currency: 'USD',
      subtotalMinor: 250_000,
      taxRateBps: 0,
      taxMinor: 0,
      totalMinor: 250_000,
      notes: null,
      dueDate:
        overrides?.dueDate === undefined ? new Date('2025-01-01T00:00:00Z') : overrides.dueDate,
      issuedAt: new Date('2024-12-15T00:00:00Z'),
      paidAt: null,
      voidedAt: null,
      pdfStorageKey: null,
      issuerSnapshot: null,
      createdAt: new Date('2024-12-15T00:00:00Z'),
      updatedAt: new Date('2024-12-15T00:00:00Z'),
    },
    workspaceName: 'Northstar Studio',
    client: {
      id: 'client-1',
      name: 'Jordan Client',
      email: 'jordan@acme.test',
      company: 'Acme Inc',
    },
    project:
      overrides?.hasProject === false
        ? null
        : { id: PROJECT_ID, title: 'Website Redesign', portalToken: VALID_TOKEN },
    items: [],
    payments: [],
    ledgerEntries: [],
  }
}

function createHarness(options?: {
  roles?: string[]
  verified?: boolean
  projectDetail?: ProjectDetailRecord | null
  invoiceDetail?: InvoiceDetailRecord | null
  latestReminderAt?: Date | null
  sendEmailImpl?: EmailPort['sendEmail']
  rateLimitCheck?: RateLimitPort['check']
}) {
  const sendEmail = vi.fn<EmailPort['sendEmail']>(
    options?.sendEmailImpl ?? (async () => ({ messageId: 'msg-1' })),
  )
  const getLatestReminderAt = vi.fn<ReminderRepository['getLatestReminderAt']>(
    async () => options?.latestReminderAt ?? null,
  )
  const recordReminderSent = vi.fn<ReminderRepository['recordReminderSent']>(
    async (input) => input.sentAt ?? new Date(),
  )
  const check = vi.fn<RateLimitPort['check']>(
    options?.rateLimitCheck ??
      (async () => ({ allowed: true, remaining: 50, resetAtMs: Date.now() + 60_000 })),
  )

  const app = createApiApp({
    resolveTenant: async () => makeTenant({ roles: options?.roles, verified: options?.verified }),
    billingRepo: () => makeActiveTrialBillingRepo(),
    projectRepo: () =>
      ({
        findDetailById: vi
          .fn()
          .mockResolvedValue(
            options && 'projectDetail' in options ? options.projectDetail : makeProjectDetail(),
          ),
      }) as unknown as ProjectRepository,
    invoiceRepo: () =>
      ({
        findDetailById: vi
          .fn()
          .mockResolvedValue(
            options && 'invoiceDetail' in options ? options.invoiceDetail : makeInvoiceDetail(),
          ),
      }) as unknown as InvoiceRepository,
    reminderRepo: () => ({
      getLatestReminderAt,
      getLatestReminderMap: vi.fn().mockResolvedValue(new Map()),
      recordReminderSent,
    }),
    emailPort: () => ({ sendEmail }),
    rateLimitPort: () => ({ check }),
    trustedOrigins: [TRUSTED_ORIGIN],
  })

  return { app, sendEmail, getLatestReminderAt, recordReminderSent, check }
}

function post(app: ReturnType<typeof createApiApp>, path: string, body?: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: {
      origin: TRUSTED_ORIGIN,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

describe('Client reminder nudge API routes (Spec 013 Task 13.3)', () => {
  it('sends milestone reminder for member with optional note and records non-PII audit log', async () => {
    const { app, sendEmail, recordReminderSent } = createHarness({ roles: ['member'] })
    const res = await post(
      app,
      `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/remind`,
      {
        note: 'Quick bump before Friday demo',
      },
    )
    expect(res.status).toBe(200)
    const json = (await res.json()) as { sentAt: string; nextEligibleAt: string }
    expect(new Date(json.nextEligibleAt).getTime() - new Date(json.sentAt).getTime()).toBe(
      24 * 60 * 60 * 1000,
    )
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(sendEmail.mock.calls[0]?.[0]).toMatchObject({
      to: 'jordan@acme.test',
      replyTo: 'alex@studio.test',
      subject: 'Reminder: Milestone awaiting review — Homepage UI (Website Redesign)',
    })
    expect(sendEmail.mock.calls[0]?.[0].html).toContain('Quick bump before Friday demo')
    expect(sendEmail.mock.calls[0]?.[0].html).toContain(`/p/${VALID_TOKEN}`)
    expect(recordReminderSent).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG_ID,
        actorId: 'user-1',
        entityType: 'milestone',
        entityId: MILESTONE_ID,
        hasNote: true,
      }),
    )
  })

  it('sends change-order reminder with empty request body', async () => {
    const { app, sendEmail, recordReminderSent } = createHarness()
    const res = await post(
      app,
      `/api/v1/projects/${PROJECT_ID}/change-orders/${CHANGE_ORDER_ID}/remind`,
    )
    expect(res.status).toBe(200)
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(sendEmail.mock.calls[0]?.[0].subject).toContain(
      'Reminder: Change order awaiting approval',
    )
    expect(recordReminderSent).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: 'change_order', hasNote: false }),
    )
  })

  it('sends overdue invoice reminder linking directly to portal invoice view', async () => {
    const { app, sendEmail, recordReminderSent } = createHarness()
    const res = await post(app, `/api/v1/invoices/${INVOICE_ID}/remind`, { note: 'Thank you!' })
    expect(res.status).toBe(200)
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(sendEmail.mock.calls[0]?.[0].subject).toContain('Overdue reminder: Invoice INV-1042')
    expect(sendEmail.mock.calls[0]?.[0].html).toContain(`/p/${VALID_TOKEN}/invoices/${INVOICE_ID}`)
    expect(recordReminderSent).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: 'invoice', entityId: INVOICE_ID, hasNote: true }),
    )
  })

  it('enforces RBAC on invoice reminders and verified email on all reminder routes', async () => {
    const member = createHarness({ roles: ['member'] })
    const invForbidden = await post(member.app, `/api/v1/invoices/${INVOICE_ID}/remind`)
    expect(invForbidden.status).toBe(403)
    expect((await invForbidden.json()).error.code).toBe('FORBIDDEN_ROLE')
    expect(member.sendEmail).not.toHaveBeenCalled()

    const unverified = createHarness({ verified: false })
    const msBlocked = await post(
      unverified.app,
      `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/remind`,
    )
    expect(msBlocked.status).toBe(403)
    expect((await msBlocked.json()).error.code).toBe('EMAIL_NOT_VERIFIED')
    expect(unverified.sendEmail).not.toHaveBeenCalled()
  })

  it('rejects ineligible statuses, missing entities, and unlinked invoices', async () => {
    const missingProject = createHarness({ projectDetail: null })
    expect(
      (
        await post(
          missingProject.app,
          `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/remind`,
        )
      ).status,
    ).toBe(404)

    const signedOff = createHarness({
      projectDetail: makeProjectDetail({ milestoneStatus: 'signed_off' }),
    })
    const resMs = await post(
      signedOff.app,
      `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/remind`,
    )
    expect(resMs.status).toBe(409)
    expect((await resMs.json()).error.code).toBe('INVALID_STATE_TRANSITION')

    const draftCo = createHarness({ projectDetail: makeProjectDetail({ coStatus: 'draft' }) })
    expect(
      (
        await post(
          draftCo.app,
          `/api/v1/projects/${PROJECT_ID}/change-orders/${CHANGE_ORDER_ID}/remind`,
        )
      ).status,
    ).toBe(409)

    const paidInv = createHarness({ invoiceDetail: makeInvoiceDetail({ status: 'paid' }) })
    expect((await post(paidInv.app, `/api/v1/invoices/${INVOICE_ID}/remind`)).status).toBe(409)

    const standaloneInv = createHarness({
      invoiceDetail: makeInvoiceDetail({ hasProject: false }),
    })
    expect((await post(standaloneInv.app, `/api/v1/invoices/${INVOICE_ID}/remind`)).status).toBe(
      409,
    )
  })

  it('returns 429 with Retry-After for 24h cooldown, 60s lock, and outbound email quota', async () => {
    const recent = new Date(Date.now() - 60 * 60 * 1000) // 1h ago
    const cooledDown = createHarness({ latestReminderAt: recent })
    const cdRes = await post(
      cooledDown.app,
      `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/remind`,
    )
    expect(cdRes.status).toBe(429)
    expect(Number(cdRes.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(cooledDown.check).not.toHaveBeenCalled()
    expect(cooledDown.sendEmail).not.toHaveBeenCalled()

    const locked = createHarness({
      rateLimitCheck: async (key) =>
        key.startsWith('remind:lock:')
          ? { allowed: false, remaining: 0, resetAtMs: Date.now() + 30_000 }
          : { allowed: true, remaining: 50, resetAtMs: Date.now() + 60_000 },
    })
    const lockRes = await post(
      locked.app,
      `/api/v1/projects/${PROJECT_ID}/milestones/${MILESTONE_ID}/remind`,
    )
    expect(lockRes.status).toBe(429)
    expect(Number(lockRes.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(locked.sendEmail).not.toHaveBeenCalled()

    const quotaBlocked = createHarness({
      rateLimitCheck: async (key) =>
        key.startsWith('email:')
          ? { allowed: false, remaining: 0, resetAtMs: Date.now() + 120_000 }
          : { allowed: true, remaining: 50, resetAtMs: Date.now() + 60_000 },
    })
    const qRes = await post(quotaBlocked.app, `/api/v1/invoices/${INVOICE_ID}/remind`)
    expect(qRes.status).toBe(429)
    expect(Number(qRes.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(quotaBlocked.sendEmail).not.toHaveBeenCalled()
  })

  it('returns 502 and does not record audit_log when email delivery fails', async () => {
    const { app, recordReminderSent } = createHarness({
      sendEmailImpl: async () => {
        throw new Error('Resend 503')
      },
    })
    const res = await post(app, `/api/v1/invoices/${INVOICE_ID}/remind`, { note: 'Checking in' })
    expect(res.status).toBe(502)
    expect(recordReminderSent).not.toHaveBeenCalled()
  })

  it('rejects malformed payloads and unknown fields strictly', async () => {
    const { app, sendEmail } = createHarness()
    const extraRes = await post(app, `/api/v1/invoices/${INVOICE_ID}/remind`, {
      note: 'Hi',
      to: 'attacker@evil.test',
    })
    expect(extraRes.status).toBe(400)
    expect(sendEmail).not.toHaveBeenCalled()

    const longRes = await post(app, `/api/v1/invoices/${INVOICE_ID}/remind`, {
      note: 'x'.repeat(501),
    })
    expect(longRes.status).toBe(400)
    expect(sendEmail).not.toHaveBeenCalled()
  })
})
