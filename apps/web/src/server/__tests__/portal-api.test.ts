import { randomUUID } from 'node:crypto'
import { InvalidStateTransitionError } from '@hex/core/states'
import {
  type ClientRepository,
  type MilestoneRepository,
  type PortalRepository,
  type ProjectRepository,
  type PublicPortalChangeOrderDTO,
  type PublicPortalMilestoneDTO,
  type PublicPortalView,
  RepoError,
  type WorkspaceRepository,
} from '@hex/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '../../../next.config'
import { createApiApp } from '../app'
import { PORTAL_MAX_BODY_BYTES, PORTAL_SECURITY_HEADERS } from '../routes/public-portal'

const VALID_TOKEN = 'a'.repeat(43)
const TRUSTED_ORIGIN = 'http://localhost:3000'
const ORIGIN_JSON_HEADERS = {
  'content-type': 'application/json',
  origin: TRUSTED_ORIGIN,
}

function expectPortalSecurityHeaders(res: Response) {
  for (const [name, value] of PORTAL_SECURITY_HEADERS) {
    expect(res.headers.get(name)).toBe(value)
  }
}

function makePublicMilestone(
  overrides?: Partial<PublicPortalMilestoneDTO>,
): PublicPortalMilestoneDTO {
  return {
    id: randomUUID(),
    title: 'Discovery & Architecture',
    description: 'Initial scope breakdown',
    dueDate: new Date('2026-03-01T00:00:00Z'),
    amountMinor: 150_000,
    currency: 'AUD',
    sortOrder: 0,
    status: 'ready_for_review',
    signedOffAt: null,
    signedOffBy: null,
    revisionNote: null,
    revisionRequestedAt: null,
    ...overrides,
  }
}

function makePublicChangeOrder(
  overrides?: Partial<PublicPortalChangeOrderDTO>,
): PublicPortalChangeOrderDTO {
  return {
    id: randomUUID(),
    title: 'Additional landing page',
    description: 'Extra responsive campaign page',
    amountDeltaMinor: 50_000,
    currency: 'AUD',
    daysDelta: 5,
    status: 'sent',
    sentAt: new Date('2026-03-02T00:00:00Z'),
    approvedAt: null,
    approvedBy: null,
    declinedAt: null,
    declinedBy: null,
    declineNote: null,
    ...overrides,
  }
}

function makePortalView(overrides?: Partial<PublicPortalView>): PublicPortalView {
  const m = makePublicMilestone()
  return {
    workspace: { name: 'Hex Demo Studio', brandColor: '#0F172A', logo: null },
    project: {
      title: 'Website Redesign',
      description: 'Phase 1 build',
      status: 'active',
      currency: 'AUD',
    },
    client: { name: 'Jane Doe', company: 'Acme Pty Ltd' },
    milestones: [m],
    summary: {
      currency: 'AUD',
      totalMinor: 150_000,
      signedOffMinor: 0,
      totalCount: 1,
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
    invoices: [],
    ...overrides,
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

describe('Hono /api/public/portal/* routes', () => {
  let repo: ReturnType<typeof createMockPortalRepo>
  let resolveTenant: ReturnType<typeof vi.fn>

  beforeEach(() => {
    repo = createMockPortalRepo()
    resolveTenant = vi.fn()
  })

  function buildApp() {
    return createApiApp({
      resolveTenant: resolveTenant as never,
      clientRepo: () => ({}) as ClientRepository,
      workspaceRepo: () => ({}) as WorkspaceRepository,
      projectRepo: () => ({}) as ProjectRepository,
      milestoneRepo: () => ({}) as MilestoneRepository,
      portalRepo: () => repo,
      rateLimitPort: () => ({
        check: async () => ({
          allowed: true,
          remaining: 100,
          resetAtMs: Date.now() + 60_000,
        }),
      }),
      trustedOrigins: [TRUSTED_ORIGIN],
    })
  }

  it('GET /:token validates format, maps 404/200 with security headers, and never invokes resolveTenant', async () => {
    const app = buildApp()

    for (const badToken of ['short', `${'a'.repeat(42)}!`, 'a'.repeat(44)]) {
      const res = await app.request(`/api/public/portal/${badToken}`)
      expect(res.status).toBe(404)
      expect((await res.json()).error.code).toBe('NOT_FOUND')
      expectPortalSecurityHeaders(res)
    }
    expect(repo.getByToken).not.toHaveBeenCalled()

    repo.getByToken.mockResolvedValueOnce(null)
    const missing = await app.request(`/api/public/portal/${VALID_TOKEN}`)
    expect(missing.status).toBe(404)
    expect((await missing.json()).error.code).toBe('NOT_FOUND')
    expectPortalSecurityHeaders(missing)

    const co = makePublicChangeOrder()
    const view = makePortalView({
      changeOrders: [co],
      changeOrderSummary: {
        currency: 'AUD',
        approvedDeltaMinor: 0,
        pendingDeltaMinor: co.amountDeltaMinor,
        approvedDaysDelta: 0,
        totalCount: 1,
        sentCount: 1,
        approvedCount: 0,
        declinedCount: 0,
      },
    })
    repo.getByToken.mockResolvedValueOnce(view)
    const ok = await app.request(`/api/public/portal/${VALID_TOKEN}`)
    expect(ok.status).toBe(200)
    expectPortalSecurityHeaders(ok)

    const body = await ok.json()
    expect(body.workspace).toEqual(view.workspace)
    expect(body.project).toEqual(view.project)
    expect(body.client).toEqual(view.client)
    expect(body.summary).toEqual(view.summary)
    expect(body.milestones).toHaveLength(1)
    expect(body.milestones[0]).not.toHaveProperty('organizationId')
    expect(body.milestones[0]).not.toHaveProperty('projectId')
    expect(body.changeOrders).toHaveLength(1)
    expect(body.changeOrders[0]).toMatchObject({
      id: co.id,
      title: co.title,
      description: co.description,
      amountDeltaMinor: co.amountDeltaMinor,
      currency: co.currency,
      daysDelta: co.daysDelta,
      status: 'sent',
    })
    expect(body.changeOrders[0]).not.toHaveProperty('organizationId')
    expect(body.changeOrders[0]).not.toHaveProperty('projectId')
    expect(body.changeOrderSummary).toEqual(view.changeOrderSummary)
    expect(repo.getByToken).toHaveBeenLastCalledWith(VALID_TOKEN)
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('enforces strict Origin, Sec-Fetch-Site, Content-Type, and 16 KB body guards on all POST endpoints', async () => {
    const app = buildApp()
    const milestoneId = randomUUID()
    const changeOrderId = randomUUID()
    const endpoints = [
      {
        path: `/api/public/portal/${VALID_TOKEN}/milestones/${milestoneId}/sign-off`,
        validBody: JSON.stringify({ signerName: 'Jane Doe' }),
      },
      {
        path: `/api/public/portal/${VALID_TOKEN}/milestones/${milestoneId}/request-changes`,
        validBody: JSON.stringify({
          signerName: 'Jane Doe',
          note: 'Please adjust header spacing.',
        }),
      },
      {
        path: `/api/public/portal/${VALID_TOKEN}/change-orders/${changeOrderId}/approve`,
        validBody: JSON.stringify({ signerName: 'Jane Doe' }),
      },
      {
        path: `/api/public/portal/${VALID_TOKEN}/change-orders/${changeOrderId}/decline`,
        validBody: JSON.stringify({
          signerName: 'Jane Doe',
          note: 'Out of budget for Q2.',
        }),
      },
    ]

    for (const { path, validBody } of endpoints) {
      // Missing Origin, Origin: null, untrusted Origin, Sec-Fetch-Site: cross-site -> 403
      const forbiddenHeaderCases: HeadersInit[] = [
        { 'content-type': 'application/json' },
        { 'content-type': 'application/json', origin: 'null' },
        { 'content-type': 'application/json', origin: 'https://evil.example.com' },
        { ...ORIGIN_JSON_HEADERS, 'sec-fetch-site': 'cross-site' },
      ]
      for (const headers of forbiddenHeaderCases) {
        const res = await app.request(path, {
          method: 'POST',
          headers,
          body: validBody,
        })
        expect(res.status).toBe(403)
        expect((await res.json()).error.code).toBe('CSRF_FORBIDDEN')
        expectPortalSecurityHeaders(res)
      }

      // Missing or non-JSON Content-Type -> 400
      const badContentTypeCases: HeadersInit[] = [
        { origin: TRUSTED_ORIGIN },
        { origin: TRUSTED_ORIGIN, 'content-type': 'text/plain' },
      ]
      for (const headers of badContentTypeCases) {
        const res = await app.request(path, {
          method: 'POST',
          headers,
          body: validBody,
        })
        expect(res.status).toBe(400)
        expect((await res.json()).error.code).toBe('VALIDATION_ERROR')
        expectPortalSecurityHeaders(res)
      }

      // Oversized Content-Length -> 413
      const tooLargeHeader = await app.request(path, {
        method: 'POST',
        headers: {
          ...ORIGIN_JSON_HEADERS,
          'content-length': String(PORTAL_MAX_BODY_BYTES + 1),
        },
        body: validBody,
      })
      expect(tooLargeHeader.status).toBe(413)
      expect((await tooLargeHeader.json()).error.code).toBe('VALIDATION_ERROR')
      expectPortalSecurityHeaders(tooLargeHeader)

      // Oversized streamed body > 16 KB -> 413
      const oversizedPayload = JSON.stringify({
        signerName: 'Jane Doe',
        note: 'x'.repeat(PORTAL_MAX_BODY_BYTES + 64),
      })
      const tooLargeBody = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: oversizedPayload,
      })
      expect(tooLargeBody.status).toBe(413)
      expect((await tooLargeBody.json()).error.code).toBe('VALIDATION_ERROR')
      expectPortalSecurityHeaders(tooLargeBody)
    }

    expect(repo.signOffMilestone).not.toHaveBeenCalled()
    expect(repo.requestMilestoneChanges).not.toHaveBeenCalled()
    expect(repo.approveChangeOrder).not.toHaveBeenCalled()
    expect(repo.declineChangeOrder).not.toHaveBeenCalled()
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('enforces execution order: Origin/Content-Type/size before token (404), milestoneId UUID (400), and JSON parse (400)', async () => {
    const app = buildApp()
    const validMilestoneId = randomUUID()
    const badTokenPath = '/api/public/portal/invalid-token/milestones/not-a-uuid/sign-off'

    const badOrigin = await app.request(badTokenPath, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example.com' },
      body: '{bad',
    })
    expect(badOrigin.status).toBe(403)
    expect((await badOrigin.json()).error.code).toBe('CSRF_FORBIDDEN')
    expectPortalSecurityHeaders(badOrigin)

    const badContentType = await app.request(badTokenPath, {
      method: 'POST',
      headers: { origin: TRUSTED_ORIGIN, 'content-type': 'text/plain' },
      body: '{bad',
    })
    expect(badContentType.status).toBe(400)
    const badContentTypeBody = await badContentType.json()
    expect(badContentTypeBody.error.code).toBe('VALIDATION_ERROR')
    expect(badContentTypeBody.error.message).toBe('Content-Type must be application/json.')
    expectPortalSecurityHeaders(badContentType)

    const tooLarge = await app.request(badTokenPath, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: 'x'.repeat(PORTAL_MAX_BODY_BYTES + 1),
    })
    expect(tooLarge.status).toBe(413)
    expect((await tooLarge.json()).error.code).toBe('VALIDATION_ERROR')
    expectPortalSecurityHeaders(tooLarge)

    const badToken = await app.request(badTokenPath, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: '{bad',
    })
    expect(badToken.status).toBe(404)
    expect((await badToken.json()).error.code).toBe('NOT_FOUND')
    expectPortalSecurityHeaders(badToken)

    const badUuid = await app.request(
      `/api/public/portal/${VALID_TOKEN}/milestones/not-a-uuid/sign-off`,
      {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: '{bad',
      },
    )
    expect(badUuid.status).toBe(400)
    const badUuidBody = await badUuid.json()
    expect(badUuidBody.error.code).toBe('VALIDATION_ERROR')
    expect(badUuidBody.error.message).toBe('Invalid milestone ID format.')
    expectPortalSecurityHeaders(badUuid)

    const badJson = await app.request(
      `/api/public/portal/${VALID_TOKEN}/milestones/${validMilestoneId}/request-changes`,
      {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: '{bad',
      },
    )
    expect(badJson.status).toBe(400)
    const badJsonBody = await badJson.json()
    expect(badJsonBody.error.code).toBe('VALIDATION_ERROR')
    expect(badJsonBody.error.message).toBe('Malformed JSON request body.')
    expectPortalSecurityHeaders(badJson)

    const badCoToken = await app.request(
      '/api/public/portal/invalid-token/change-orders/not-a-uuid/approve',
      {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: '{bad',
      },
    )
    expect(badCoToken.status).toBe(404)
    expect((await badCoToken.json()).error.code).toBe('NOT_FOUND')
    expectPortalSecurityHeaders(badCoToken)

    const badCoUuid = await app.request(
      `/api/public/portal/${VALID_TOKEN}/change-orders/not-a-uuid/approve`,
      {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: '{bad',
      },
    )
    expect(badCoUuid.status).toBe(400)
    const badCoUuidBody = await badCoUuid.json()
    expect(badCoUuidBody.error.code).toBe('VALIDATION_ERROR')
    expect(badCoUuidBody.error.message).toBe('Invalid change order ID format.')
    expectPortalSecurityHeaders(badCoUuid)

    expect(repo.signOffMilestone).not.toHaveBeenCalled()
    expect(repo.requestMilestoneChanges).not.toHaveBeenCalled()
    expect(repo.approveChangeOrder).not.toHaveBeenCalled()
    expect(repo.declineChangeOrder).not.toHaveBeenCalled()
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('POST .../sign-off validates schema, trims signerName, and maps 200/404/409 with security headers', async () => {
    const app = buildApp()
    const milestoneId = randomUUID()
    const path = `/api/public/portal/${VALID_TOKEN}/milestones/${milestoneId}/sign-off`

    for (const payload of [
      { signerName: 'A', authorized: true },
      { signerName: 'Jane\nDoe', authorized: true },
      { signerName: 'Jane Doe' },
      { signerName: 'Jane Doe', authorized: false },
      { signerName: 'Jane Doe', authorized: true, extra: true },
    ]) {
      const invalid = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: JSON.stringify(payload),
      })
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
      expectPortalSecurityHeaders(invalid)
    }
    expect(repo.signOffMilestone).not.toHaveBeenCalled()

    const signed = makePublicMilestone({
      id: milestoneId,
      status: 'signed_off',
      signedOffAt: new Date('2026-03-02T12:00:00Z'),
      signedOffBy: 'Jane Doe',
    })
    repo.signOffMilestone.mockResolvedValueOnce(signed)

    const ok = await app.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        origin: TRUSTED_ORIGIN,
      },
      body: JSON.stringify({ signerName: '  Jane Doe  ', authorized: true }),
    })
    expect(ok.status).toBe(200)
    expectPortalSecurityHeaders(ok)
    expect((await ok.json()).milestone.status).toBe('signed_off')
    expect(repo.signOffMilestone).toHaveBeenCalledWith(VALID_TOKEN, milestoneId, {
      signerName: 'Jane Doe',
      authorized: true,
    })

    repo.signOffMilestone.mockRejectedValueOnce(
      new RepoError(404, 'NOT_FOUND', 'Milestone not found for this project.'),
    )
    const notFound = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
    })
    expect(notFound.status).toBe(404)
    expect((await notFound.json()).error.code).toBe('NOT_FOUND')
    expectPortalSecurityHeaders(notFound)

    repo.signOffMilestone.mockRejectedValueOnce(
      new RepoError(409, 'PROJECT_COMPLETED', 'Project is completed and read-only.'),
    )
    const completed = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
    })
    expect(completed.status).toBe(409)
    expect((await completed.json()).error.code).toBe('PROJECT_COMPLETED')
    expectPortalSecurityHeaders(completed)

    repo.signOffMilestone.mockRejectedValueOnce(
      new InvalidStateTransitionError('milestone', 'signed_off', 'signed_off'),
    )
    const conflict = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
    })
    expect(conflict.status).toBe(409)
    expect((await conflict.json()).error.code).toBe('INVALID_STATE_TRANSITION')
    expectPortalSecurityHeaders(conflict)
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('POST .../request-changes validates schema, trims inputs, and maps 200/404/409 with security headers', async () => {
    const app = buildApp()
    const milestoneId = randomUUID()
    const path = `/api/public/portal/${VALID_TOKEN}/milestones/${milestoneId}/request-changes`

    for (const payload of [
      { signerName: 'Jane Doe', note: 'fix' },
      { signerName: 'Jane Doe' },
      { signerName: 'Jane\nDoe', note: 'Please adjust header spacing.' },
      { signerName: 'Jane Doe', note: 'Please adjust header spacing.', extra: true },
    ]) {
      const invalid = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: JSON.stringify(payload),
      })
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
      expectPortalSecurityHeaders(invalid)
    }
    expect(repo.requestMilestoneChanges).not.toHaveBeenCalled()

    const revised = makePublicMilestone({
      id: milestoneId,
      status: 'in_progress',
      revisionNote: 'Please adjust the header spacing.',
      revisionRequestedAt: new Date('2026-03-02T12:00:00Z'),
    })
    repo.requestMilestoneChanges.mockResolvedValueOnce(revised)

    const ok = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({
        signerName: 'Jane Doe',
        note: '  Please adjust the header spacing.  ',
      }),
    })
    expect(ok.status).toBe(200)
    expectPortalSecurityHeaders(ok)
    expect((await ok.json()).milestone.status).toBe('in_progress')
    expect(repo.requestMilestoneChanges).toHaveBeenCalledWith(VALID_TOKEN, milestoneId, {
      signerName: 'Jane Doe',
      note: 'Please adjust the header spacing.',
    })

    repo.requestMilestoneChanges.mockRejectedValueOnce(
      new RepoError(404, 'NOT_FOUND', 'Milestone not found for this project.'),
    )
    const notFound = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', note: 'Please adjust spacing.' }),
    })
    expect(notFound.status).toBe(404)
    expect((await notFound.json()).error.code).toBe('NOT_FOUND')
    expectPortalSecurityHeaders(notFound)

    repo.requestMilestoneChanges.mockRejectedValueOnce(
      new RepoError(409, 'PROJECT_COMPLETED', 'Project is completed and read-only.'),
    )
    const completed = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', note: 'Please adjust spacing.' }),
    })
    expect(completed.status).toBe(409)
    expect((await completed.json()).error.code).toBe('PROJECT_COMPLETED')
    expectPortalSecurityHeaders(completed)

    repo.requestMilestoneChanges.mockRejectedValueOnce(
      new InvalidStateTransitionError('milestone', 'in_progress', 'in_progress'),
    )
    const conflict = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', note: 'Please adjust spacing.' }),
    })
    expect(conflict.status).toBe(409)
    expect((await conflict.json()).error.code).toBe('INVALID_STATE_TRANSITION')
    expectPortalSecurityHeaders(conflict)
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('POST .../change-orders/:changeOrderId/approve validates schema, trims signerName, and maps 200/404/409 with security headers', async () => {
    const app = buildApp()
    const changeOrderId = randomUUID()
    const path = `/api/public/portal/${VALID_TOKEN}/change-orders/${changeOrderId}/approve`

    for (const payload of [
      { signerName: 'A', authorized: true },
      { signerName: 'Jane\nDoe', authorized: true },
      { signerName: 'Jane Doe' },
      { signerName: 'Jane Doe', authorized: false },
      { signerName: 'Jane Doe', authorized: true, extra: true },
    ]) {
      const invalid = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: JSON.stringify(payload),
      })
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
      expectPortalSecurityHeaders(invalid)
    }
    expect(repo.approveChangeOrder).not.toHaveBeenCalled()

    const approved = makePublicChangeOrder({
      id: changeOrderId,
      status: 'approved',
      approvedAt: new Date('2026-03-03T12:00:00Z'),
      approvedBy: 'Jane Doe',
    })
    repo.approveChangeOrder.mockResolvedValueOnce(approved)

    const ok = await app.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        origin: TRUSTED_ORIGIN,
      },
      body: JSON.stringify({ signerName: '  Jane Doe  ', authorized: true }),
    })
    expect(ok.status).toBe(200)
    expectPortalSecurityHeaders(ok)
    expect((await ok.json()).changeOrder.status).toBe('approved')
    expect(repo.approveChangeOrder).toHaveBeenCalledWith(VALID_TOKEN, changeOrderId, {
      signerName: 'Jane Doe',
      authorized: true,
    })

    repo.approveChangeOrder.mockRejectedValueOnce(
      new RepoError(404, 'NOT_FOUND', 'Change order not found for this project.'),
    )
    const notFound = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
    })
    expect(notFound.status).toBe(404)
    expect((await notFound.json()).error.code).toBe('NOT_FOUND')
    expectPortalSecurityHeaders(notFound)

    repo.approveChangeOrder.mockRejectedValueOnce(
      new RepoError(409, 'CREDIT_EXCEEDS_SCOPE', 'Credit exceeds adjusted project scope.'),
    )
    const exceedsScope = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
    })
    expect(exceedsScope.status).toBe(409)
    expect((await exceedsScope.json()).error.code).toBe('CREDIT_EXCEEDS_SCOPE')
    expectPortalSecurityHeaders(exceedsScope)

    repo.approveChangeOrder.mockRejectedValueOnce(
      new RepoError(409, 'PROJECT_COMPLETED', 'Project is completed and read-only.'),
    )
    const completed = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
    })
    expect(completed.status).toBe(409)
    expect((await completed.json()).error.code).toBe('PROJECT_COMPLETED')
    expectPortalSecurityHeaders(completed)

    repo.approveChangeOrder.mockRejectedValueOnce(
      new InvalidStateTransitionError('change_order', 'approved', 'approved'),
    )
    const conflict = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', authorized: true }),
    })
    expect(conflict.status).toBe(409)
    expect((await conflict.json()).error.code).toBe('INVALID_STATE_TRANSITION')
    expectPortalSecurityHeaders(conflict)
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('POST .../change-orders/:changeOrderId/decline validates schema, normalizes note, and maps 200/404/409 with security headers', async () => {
    const app = buildApp()
    const changeOrderId = randomUUID()
    const path = `/api/public/portal/${VALID_TOKEN}/change-orders/${changeOrderId}/decline`

    for (const payload of [
      { signerName: 'A' },
      { signerName: 'Jane\nDoe' },
      { signerName: 'Jane Doe', note: 'x'.repeat(1001) },
      { signerName: 'Jane Doe', extra: true },
    ]) {
      const invalid = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: JSON.stringify(payload),
      })
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
      expectPortalSecurityHeaders(invalid)
    }
    expect(repo.declineChangeOrder).not.toHaveBeenCalled()

    const declinedWithoutNote = makePublicChangeOrder({
      id: changeOrderId,
      status: 'declined',
      declinedAt: new Date('2026-03-03T12:00:00Z'),
      declinedBy: 'Jane Doe',
      declineNote: null,
    })

    repo.declineChangeOrder.mockResolvedValueOnce(declinedWithoutNote)
    const omittedRes = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe' }),
    })
    expect(omittedRes.status).toBe(200)
    expectPortalSecurityHeaders(omittedRes)
    expect((await omittedRes.json()).changeOrder.status).toBe('declined')
    expect(repo.declineChangeOrder).toHaveBeenLastCalledWith(VALID_TOKEN, changeOrderId, {
      signerName: 'Jane Doe',
    })

    for (const blankNote of [null, '   ']) {
      repo.declineChangeOrder.mockResolvedValueOnce(declinedWithoutNote)
      const res = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_JSON_HEADERS,
        body: JSON.stringify({ signerName: 'Jane Doe', note: blankNote }),
      })
      expect(res.status).toBe(200)
      expectPortalSecurityHeaders(res)
      expect(repo.declineChangeOrder).toHaveBeenLastCalledWith(VALID_TOKEN, changeOrderId, {
        signerName: 'Jane Doe',
        note: null,
      })
    }

    repo.declineChangeOrder.mockResolvedValueOnce(
      makePublicChangeOrder({
        id: changeOrderId,
        status: 'declined',
        declinedAt: new Date('2026-03-03T12:00:00Z'),
        declinedBy: 'Jane Doe',
        declineNote: 'Out of budget for Q2.',
      }),
    )
    const notedRes = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe', note: '  Out of budget for Q2.  ' }),
    })
    expect(notedRes.status).toBe(200)
    expectPortalSecurityHeaders(notedRes)
    expect((await notedRes.json()).changeOrder.declineNote).toBe('Out of budget for Q2.')
    expect(repo.declineChangeOrder).toHaveBeenLastCalledWith(VALID_TOKEN, changeOrderId, {
      signerName: 'Jane Doe',
      note: 'Out of budget for Q2.',
    })

    repo.declineChangeOrder.mockRejectedValueOnce(
      new RepoError(404, 'NOT_FOUND', 'Change order not found for this project.'),
    )
    const notFound = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe' }),
    })
    expect(notFound.status).toBe(404)
    expect((await notFound.json()).error.code).toBe('NOT_FOUND')
    expectPortalSecurityHeaders(notFound)

    repo.declineChangeOrder.mockRejectedValueOnce(
      new RepoError(409, 'PROJECT_COMPLETED', 'Project is completed and read-only.'),
    )
    const completed = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe' }),
    })
    expect(completed.status).toBe(409)
    expect((await completed.json()).error.code).toBe('PROJECT_COMPLETED')
    expectPortalSecurityHeaders(completed)

    repo.declineChangeOrder.mockRejectedValueOnce(
      new InvalidStateTransitionError('change_order', 'declined', 'declined'),
    )
    const conflict = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_JSON_HEADERS,
      body: JSON.stringify({ signerName: 'Jane Doe' }),
    })
    expect(conflict.status).toBe(409)
    expect((await conflict.json()).error.code).toBe('INVALID_STATE_TRANSITION')
    expectPortalSecurityHeaders(conflict)
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('emits security headers on unexpected 500 errors and unmatched /api/public/portal/* routes', async () => {
    const app = buildApp()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      repo.getByToken.mockRejectedValueOnce(new Error('db connection exploded'))
      const res500 = await app.request(`/api/public/portal/${VALID_TOKEN}`)
      expect(res500.status).toBe(500)
      const body500 = await res500.json()
      expect(body500.error.code).toBe('INTERNAL_ERROR')
      expect(body500.error.message).toBe('An unexpected error occurred.')
      expectPortalSecurityHeaders(res500)
      expect(errorSpy).toHaveBeenCalledTimes(1)
    } finally {
      errorSpy.mockRestore()
    }

    const unmatched = await app.request(`/api/public/portal/${VALID_TOKEN}`, {
      method: 'DELETE',
    })
    expect(unmatched.status).toBe(404)
    expectPortalSecurityHeaders(unmatched)
    expect(resolveTenant).not.toHaveBeenCalled()
  })

  it('configures Next.js security headers for /p/:path* and /api/public/portal/:path*', async () => {
    expect(nextConfig.headers).toBeTypeOf('function')
    const rules = (await nextConfig.headers?.()) ?? []

    for (const source of ['/p/:path*', '/api/public/portal/:path*']) {
      const rule = rules.find((entry) => entry.source === source)
      expect(rule).toBeDefined()
      for (const [key, value] of PORTAL_SECURITY_HEADERS) {
        expect(rule?.headers).toContainEqual({ key, value })
      }
    }
  })

  it('GET /:token/invoices/:invoiceId validates ids, maps repo 404, and returns the detail with security headers', async () => {
    const app = buildApp()
    const invoiceId = '123e4567-e89b-42d3-a456-426614174000'

    const badToken = await app.request(`/api/public/portal/short/invoices/${invoiceId}`)
    expect(badToken.status).toBe(404)
    const badId = await app.request(`/api/public/portal/${VALID_TOKEN}/invoices/not-a-uuid`)
    expect(badId.status).toBe(400)
    expect(repo.getInvoiceDetail).not.toHaveBeenCalled()

    repo.getInvoiceDetail.mockRejectedValueOnce(
      new RepoError(404, 'NOT_FOUND', 'Invoice not found for this project.'),
    )
    const missing = await app.request(`/api/public/portal/${VALID_TOKEN}/invoices/${invoiceId}`)
    expect(missing.status).toBe(404)
    expectPortalSecurityHeaders(missing)

    repo.getInvoiceDetail.mockResolvedValueOnce({ canPay: false } as never)
    const ok = await app.request(`/api/public/portal/${VALID_TOKEN}/invoices/${invoiceId}`)
    expect(ok.status).toBe(200)
    expect((await ok.json()).canPay).toBe(false)
    expect(repo.getInvoiceDetail).toHaveBeenLastCalledWith(VALID_TOKEN, invoiceId)
    expectPortalSecurityHeaders(ok)
  })
})
