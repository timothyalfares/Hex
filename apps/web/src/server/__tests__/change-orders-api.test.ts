import { randomUUID } from 'node:crypto'
import { CHANGE_ORDER_MAX_DAYS_DELTA } from '@hex/core/change-orders'
import { InvalidStateTransitionError } from '@hex/core/states'
import { INT4_MAX } from '@hex/core/validation'
import {
  type ChangeOrderRecord,
  type ChangeOrderRepository,
  type ClientRepository,
  type MilestoneRepository,
  type PortalRepository,
  type ProjectRepository,
  RepoError,
  type WorkspaceRepository,
} from '@hex/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import type { TenantContext, TenantResolution } from '../session'
import { makeActiveTrialBillingRepo } from './test-billing'

const ORIGIN_HEADERS = {
  'content-type': 'application/json',
  origin: 'http://localhost:3000',
}

function makeTenant(orgId: string, roles: string[] = ['owner']): TenantContext {
  return {
    userId: `user-${orgId}`,
    userName: 'Test User',
    userEmail: `${orgId}@example.com`,
    userEmailVerified: true,
    organizationId: orgId,
    organization: {
      id: orgId,
      name: `Org ${orgId}`,
      slug: `org-${orgId}`,
      logo: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    },
    roles,
  }
}

function makeChangeOrderRecord(overrides?: Partial<ChangeOrderRecord>): ChangeOrderRecord {
  const now = new Date('2026-01-01T00:00:00Z')
  return {
    id: randomUUID(),
    organizationId: 'org-a',
    projectId: randomUUID(),
    title: 'Add HubSpot sync',
    description: 'Lead webhook integration',
    amountDeltaMinor: 250_000,
    currency: 'AUD',
    daysDelta: 5,
    status: 'draft',
    sentAt: null,
    approvedAt: null,
    approvedBy: null,
    declinedAt: null,
    declinedBy: null,
    declineNote: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function createMockChangeOrderRepo() {
  return {
    create: vi.fn<ChangeOrderRepository['create']>(),
    update: vi.fn<ChangeOrderRepository['update']>(),
    transitionStatus: vi.fn<ChangeOrderRepository['transitionStatus']>(),
    delete: vi.fn<ChangeOrderRepository['delete']>(),
  } satisfies ChangeOrderRepository
}

describe('Hono /api/v1/projects/:id/change-orders routes', () => {
  let repo: ReturnType<typeof createMockChangeOrderRepo>
  let resolution: TenantResolution

  beforeEach(() => {
    repo = createMockChangeOrderRepo()
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
  })

  function buildApp() {
    return createApiApp({
      resolveTenant: async () => resolution,
      clientRepo: () => ({}) as ClientRepository,
      workspaceRepo: () => ({}) as WorkspaceRepository,
      projectRepo: () => ({}) as ProjectRepository,
      milestoneRepo: () => ({}) as MilestoneRepository,
      changeOrderRepo: () => repo,
      portalRepo: () => ({}) as PortalRepository,
      billingRepo: () => makeActiveTrialBillingRepo(),
      trustedOrigins: ['http://localhost:3000'],
    })
  }

  it('enforces auth and CSRF guards on change-order mutation routes', async () => {
    const app = buildApp()
    const projectId = randomUUID()

    resolution = { status: 'unauthenticated' }
    const unauth = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'CO1', amountDeltaMinor: 1000 }),
    })
    expect(unauth.status).toBe(401)
    expect((await unauth.json()).error.code).toBe('UNAUTHORIZED')

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    const crossOrigin = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example.com' },
      body: JSON.stringify({ title: 'CO1', amountDeltaMinor: 1000 }),
    })
    expect(crossOrigin.status).toBe(403)
    expect((await crossOrigin.json()).error.code).toBe('CSRF_FORBIDDEN')

    const crossSite = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
      method: 'POST',
      headers: { ...ORIGIN_HEADERS, 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ title: 'CO1', amountDeltaMinor: 1000 }),
    })
    expect(crossSite.status).toBe(403)
    expect((await crossSite.json()).error.code).toBe('CSRF_FORBIDDEN')

    const crossOriginDelete = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${randomUUID()}`,
      {
        method: 'DELETE',
        headers: { origin: 'https://evil.example.com' },
      },
    )
    expect(crossOriginDelete.status).toBe(403)
    expect((await crossOriginDelete.json()).error.code).toBe('CSRF_FORBIDDEN')
    expect(repo.create).not.toHaveBeenCalled()
    expect(repo.delete).not.toHaveBeenCalled()
  })

  it('POST /change-orders validates UUID/JSON/schema, enforces credit RBAC, and maps 201/404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()

    const badId = await app.request('/api/v1/projects/not-a-uuid/change-orders', {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'CO1', amountDeltaMinor: 1000 }),
    })
    expect(badId.status).toBe(400)

    const badJson = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: '{bad',
    })
    expect(badJson.status).toBe(400)

    for (const payload of [
      { title: 'No-op', amountDeltaMinor: 0, daysDelta: 0 },
      { title: 'Overflow', amountDeltaMinor: INT4_MAX + 1 },
      { title: 'Underflow', amountDeltaMinor: -(INT4_MAX + 1) },
      { title: 'Bad days', amountDeltaMinor: 0, daysDelta: CHANGE_ORDER_MAX_DAYS_DELTA + 1 },
      { title: 'Spoof currency', amountDeltaMinor: 1000, currency: 'USD' },
      { title: 'Spoof status', amountDeltaMinor: 1000, status: 'approved' },
      { title: 'Spoof org', amountDeltaMinor: 1000, organizationId: 'org-b' },
    ]) {
      const invalid = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify(payload),
      })
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
    }

    // Member blocked from creating negative scope credits BEFORE repo call
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const creditDenied = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'Credit', amountDeltaMinor: -50_000 }),
    })
    expect(creditDenied.status).toBe(403)
    expect((await creditDenied.json()).error.code).toBe('FORBIDDEN_ROLE')
    expect(repo.create).not.toHaveBeenCalled()

    // Member allowed to create positive add-on & $0 schedule extension
    const createdAddon = makeChangeOrderRecord({ projectId })
    repo.create.mockResolvedValueOnce(createdAddon)
    const addonRes = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'Add HubSpot sync', amountDeltaMinor: 250_000, daysDelta: 5 }),
    })
    expect(addonRes.status).toBe(201)
    expect(repo.create).toHaveBeenCalledWith('org-a', 'user-org-a', false, projectId, {
      title: 'Add HubSpot sync',
      amountDeltaMinor: 250_000,
      daysDelta: 5,
    })

    repo.create.mockResolvedValueOnce(
      makeChangeOrderRecord({ projectId, amountDeltaMinor: 0, daysDelta: 3 }),
    )
    const scheduleRes = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'Schedule shift', amountDeltaMinor: 0, daysDelta: 3 }),
    })
    expect(scheduleRes.status).toBe(201)

    // Admin allowed to create negative scope credit
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin']) }
    repo.create.mockResolvedValueOnce(
      makeChangeOrderRecord({ projectId, amountDeltaMinor: -50_000, daysDelta: 0 }),
    )
    const creditOk = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'Scope reduction', amountDeltaMinor: -50_000 }),
    })
    expect(creditOk.status).toBe(201)
    expect(repo.create).toHaveBeenLastCalledWith('org-a', 'user-org-a', true, projectId, {
      title: 'Scope reduction',
      amountDeltaMinor: -50_000,
      daysDelta: 0,
    })

    repo.create.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}/change-orders`, {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ title: 'Missing proj', amountDeltaMinor: 1000 }),
        })
      ).status,
    ).toBe(404)

    for (const code of ['CREDIT_EXCEEDS_SCOPE', 'PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.create.mockRejectedValueOnce(new RepoError(409, code, 'Blocked.'))
      const blocked = await app.request(`/api/v1/projects/${projectId}/change-orders`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ title: 'Blocked', amountDeltaMinor: -1000 }),
      })
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })

  it('PATCH /change-orders/:changeOrderId validates UUIDs/body, enforces credit RBAC, and maps 400/403/404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()
    const changeOrderId = randomUUID()

    for (const path of [
      `/api/v1/projects/bad/change-orders/${changeOrderId}`,
      `/api/v1/projects/${projectId}/change-orders/bad`,
    ]) {
      const badId = await app.request(path, {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ title: 'Updated' }),
      })
      expect(badId.status).toBe(400)
    }

    for (const body of [
      '{bad',
      JSON.stringify({}),
      JSON.stringify({ currency: 'USD' }),
      JSON.stringify({ status: 'sent' }),
    ]) {
      const invalid = await app.request(
        `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
        {
          method: 'PATCH',
          headers: ORIGIN_HEADERS,
          body,
        },
      )
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
    }

    // Member blocked from patching amount negative BEFORE repo call
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const creditDenied = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
      {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ amountDeltaMinor: -5000 }),
      },
    )
    expect(creditDenied.status).toBe(403)
    expect((await creditDenied.json()).error.code).toBe('FORBIDDEN_ROLE')
    expect(repo.update).not.toHaveBeenCalled()

    // Repo-enforced 403 (editing existing credit) and 400 (merged no-op)
    repo.update.mockRejectedValueOnce(new RepoError(403, 'FORBIDDEN_ROLE', 'Admin only.'))
    const repoDenied = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
      {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ title: 'Touch credit' }),
      },
    )
    expect(repoDenied.status).toBe(403)
    expect((await repoDenied.json()).error.code).toBe('FORBIDDEN_ROLE')

    repo.update.mockRejectedValueOnce(
      new RepoError(
        400,
        'VALIDATION_ERROR',
        'Change order must include a price or timeline change.',
      ),
    )
    const mergedNoop = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
      {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ amountDeltaMinor: 0 }),
      },
    )
    expect(mergedNoop.status).toBe(400)
    expect((await mergedNoop.json()).error.code).toBe('VALIDATION_ERROR')

    repo.update.mockResolvedValueOnce(
      makeChangeOrderRecord({ id: changeOrderId, projectId, description: null }),
    )
    const okRes = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
      {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ description: null }),
      },
    )
    expect(okRes.status).toBe(200)
    expect(repo.update).toHaveBeenLastCalledWith(
      'org-a',
      'user-org-a',
      false,
      projectId,
      changeOrderId,
      {
        description: null,
      },
    )

    repo.update.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}/change-orders/${changeOrderId}`, {
          method: 'PATCH',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ title: 'Missing' }),
        })
      ).status,
    ).toBe(404)

    for (const code of [
      'CHANGE_ORDER_LOCKED',
      'CREDIT_EXCEEDS_SCOPE',
      'PROJECT_COMPLETED',
      'PROJECT_ARCHIVED',
    ] as const) {
      repo.update.mockRejectedValueOnce(new RepoError(409, code, 'Locked.'))
      const blocked = await app.request(
        `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
        {
          method: 'PATCH',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ title: 'Locked edit' }),
        },
      )
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })

  it('POST /change-orders/:changeOrderId/status blocks approved/declined, allows send/recall, and maps 403/404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()
    const changeOrderId = randomUUID()

    for (const path of [
      `/api/v1/projects/bad/change-orders/${changeOrderId}/status`,
      `/api/v1/projects/${projectId}/change-orders/bad/status`,
    ]) {
      const badId = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'sent' }),
      })
      expect(badId.status).toBe(400)
    }

    for (const body of [
      '{bad',
      JSON.stringify({ status: 'approved' }),
      JSON.stringify({ status: 'declined' }),
      JSON.stringify({ status: 'sent', extra: true }),
    ]) {
      const invalid = await app.request(
        `/api/v1/projects/${projectId}/change-orders/${changeOrderId}/status`,
        {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body,
        },
      )
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
    }
    expect(repo.transitionStatus).not.toHaveBeenCalled()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    repo.transitionStatus.mockResolvedValueOnce(
      makeChangeOrderRecord({ id: changeOrderId, projectId, status: 'sent', sentAt: new Date() }),
    )
    const sent = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}/status`,
      {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'sent' }),
      },
    )
    expect(sent.status).toBe(200)
    expect(repo.transitionStatus).toHaveBeenCalledWith(
      'org-a',
      'user-org-a',
      false,
      projectId,
      changeOrderId,
      'sent',
    )

    // Agency recall: sent -> draft
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    repo.transitionStatus.mockResolvedValueOnce(
      makeChangeOrderRecord({ id: changeOrderId, projectId, status: 'draft', sentAt: null }),
    )
    const recalled = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}/status`,
      {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'draft' }),
      },
    )
    expect(recalled.status).toBe(200)
    expect((await recalled.json()).changeOrder.status).toBe('draft')
    expect(repo.transitionStatus).toHaveBeenLastCalledWith(
      'org-a',
      'user-org-a',
      true,
      projectId,
      changeOrderId,
      'draft',
    )

    repo.transitionStatus.mockRejectedValueOnce(new RepoError(403, 'FORBIDDEN_ROLE', 'Admin only.'))
    const denied = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}/status`,
      {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'sent' }),
      },
    )
    expect(denied.status).toBe(403)
    expect((await denied.json()).error.code).toBe('FORBIDDEN_ROLE')

    repo.transitionStatus.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}/change-orders/${changeOrderId}/status`, {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ status: 'sent' }),
        })
      ).status,
    ).toBe(404)

    repo.transitionStatus.mockRejectedValueOnce(
      new InvalidStateTransitionError('change_order', 'approved', 'draft'),
    )
    const invalidTransition = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}/status`,
      {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'draft' }),
      },
    )
    expect(invalidTransition.status).toBe(409)
    expect((await invalidTransition.json()).error.code).toBe('INVALID_STATE_TRANSITION')

    for (const code of ['CREDIT_EXCEEDS_SCOPE', 'PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.transitionStatus.mockRejectedValueOnce(new RepoError(409, code, 'Blocked.'))
      const blocked = await app.request(
        `/api/v1/projects/${projectId}/change-orders/${changeOrderId}/status`,
        {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ status: 'sent' }),
        },
      )
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })

  it('DELETE /change-orders/:changeOrderId enforces admin RBAC first, validates UUIDs, and maps 204/404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()
    const changeOrderId = randomUUID()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const denied = await app.request('/api/v1/projects/bad/change-orders/bad', {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(denied.status).toBe(403)
    expect((await denied.json()).error.code).toBe('FORBIDDEN_ROLE')
    expect(repo.delete).not.toHaveBeenCalled()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin', 'member']) }
    for (const path of [
      `/api/v1/projects/bad/change-orders/${changeOrderId}`,
      `/api/v1/projects/${projectId}/change-orders/bad`,
    ]) {
      const badId = await app.request(path, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      })
      expect(badId.status).toBe(400)
    }
    expect(repo.delete).not.toHaveBeenCalled()

    repo.delete.mockResolvedValueOnce(false)
    const missing = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
      {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      },
    )
    expect(missing.status).toBe(404)

    repo.delete.mockResolvedValueOnce(true)
    const deleted = await app.request(
      `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
      {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      },
    )
    expect(deleted.status).toBe(204)
    expect(await deleted.text()).toBe('')
    expect(repo.delete).toHaveBeenLastCalledWith('org-a', 'user-org-a', projectId, changeOrderId)

    for (const code of ['CHANGE_ORDER_LOCKED', 'PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.delete.mockRejectedValueOnce(new RepoError(409, code, 'Locked.'))
      const blocked = await app.request(
        `/api/v1/projects/${projectId}/change-orders/${changeOrderId}`,
        {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000' },
        },
      )
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })
})
