import { randomUUID } from 'node:crypto'
import { InvalidStateTransitionError } from '@hex/core/states'
import { INT4_MAX } from '@hex/core/validation'
import {
  type ClientRepository,
  type MilestoneRecord,
  type MilestoneRepository,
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

function makeMilestoneRecord(overrides?: Partial<MilestoneRecord>): MilestoneRecord {
  const now = new Date('2026-01-01T00:00:00Z')
  return {
    id: randomUUID(),
    organizationId: 'org-a',
    projectId: randomUUID(),
    title: 'Discovery & Architecture',
    description: 'Initial scope breakdown',
    dueDate: new Date('2026-03-01T00:00:00Z'),
    amountMinor: 150_000,
    currency: 'AUD',
    sortOrder: 0,
    status: 'pending',
    signedOffAt: null,
    signedOffBy: null,
    revisionNote: null,
    revisionRequestedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function createMockMilestoneRepo() {
  return {
    create: vi.fn<MilestoneRepository['create']>(),
    createMany: vi.fn<MilestoneRepository['createMany']>(),
    update: vi.fn<MilestoneRepository['update']>(),
    transitionStatus: vi.fn<MilestoneRepository['transitionStatus']>(),
    delete: vi.fn<MilestoneRepository['delete']>(),
  } satisfies MilestoneRepository
}

describe('Hono /api/v1/projects/:id/milestones routes', () => {
  let repo: ReturnType<typeof createMockMilestoneRepo>
  let resolution: TenantResolution

  beforeEach(() => {
    repo = createMockMilestoneRepo()
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
  })

  function buildApp() {
    return createApiApp({
      resolveTenant: async () => resolution,
      clientRepo: () => ({}) as ClientRepository,
      workspaceRepo: () => ({}) as WorkspaceRepository,
      projectRepo: () => ({}) as ProjectRepository,
      milestoneRepo: () => repo,
      billingRepo: () => makeActiveTrialBillingRepo(),
      trustedOrigins: ['http://localhost:3000'],
    })
  }

  it('enforces auth and CSRF guards on milestone mutation routes', async () => {
    const app = buildApp()
    const projectId = randomUUID()

    resolution = { status: 'unauthenticated' }
    const unauth = await app.request(`/api/v1/projects/${projectId}/milestones`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'M1', amountMinor: 1000 }),
    })
    expect(unauth.status).toBe(401)
    expect((await unauth.json()).error.code).toBe('UNAUTHORIZED')

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    const crossOrigin = await app.request(`/api/v1/projects/${projectId}/milestones`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example.com' },
      body: JSON.stringify({ title: 'M1', amountMinor: 1000 }),
    })
    expect(crossOrigin.status).toBe(403)
    expect((await crossOrigin.json()).error.code).toBe('CSRF_FORBIDDEN')

    const crossSite = await app.request(`/api/v1/projects/${projectId}/milestones`, {
      method: 'POST',
      headers: { ...ORIGIN_HEADERS, 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ title: 'M1', amountMinor: 1000 }),
    })
    expect(crossSite.status).toBe(403)
    expect((await crossSite.json()).error.code).toBe('CSRF_FORBIDDEN')

    const crossOriginDelete = await app.request(
      `/api/v1/projects/${projectId}/milestones/${randomUUID()}`,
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

  it('POST /milestones validates UUID/JSON/strict schema and maps 201/404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()

    const badId = await app.request('/api/v1/projects/not-a-uuid/milestones', {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'M1', amountMinor: 1000 }),
    })
    expect(badId.status).toBe(400)

    const badJson = await app.request(`/api/v1/projects/${projectId}/milestones`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: '{bad',
    })
    expect(badJson.status).toBe(400)

    for (const payload of [
      { title: 'Bad date', amountMinor: 1000, dueDate: '2026-02-30' },
      { title: 'Negative', amountMinor: -1 },
      { title: 'Overflow', amountMinor: INT4_MAX + 1 },
      { title: 'Spoof currency', amountMinor: 1000, currency: 'USD' },
      { title: 'Spoof status', amountMinor: 1000, status: 'signed_off' },
      { title: 'Spoof org', amountMinor: 1000, organizationId: 'org-b' },
      { title: 'Unsafe http link', amountMinor: 1000, deliverableUrl: 'http://figma.com/file/1' },
      { title: 'JS scheme link', amountMinor: 1000, deliverableUrl: 'javascript:alert(1)' },
      {
        title: 'Credentialed link',
        amountMinor: 1000,
        deliverableUrl: 'https://user:pass@figma.com/file/1',
      },
      {
        title: 'Oversized label',
        amountMinor: 1000,
        deliverableUrl: 'https://figma.com/file/1',
        deliverableLabel: 'x'.repeat(61),
      },
    ]) {
      const invalid = await app.request(`/api/v1/projects/${projectId}/milestones`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify(payload),
      })
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
    }
    expect(repo.create).not.toHaveBeenCalled()

    // Any member role can create milestones
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const created = makeMilestoneRecord({ projectId })
    repo.create.mockResolvedValueOnce(created)
    const okRes = await app.request(`/api/v1/projects/${projectId}/milestones`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({
        title: 'Discovery & Architecture',
        amountMinor: 150_000,
        dueDate: '2026-03-01',
        deliverableUrl: 'https://www.figma.com/file/abc/Discovery',
        deliverableLabel: 'Figma Prototype',
      }),
    })
    expect(okRes.status).toBe(201)
    expect(repo.create).toHaveBeenCalledWith('org-a', 'user-org-a', projectId, {
      title: 'Discovery & Architecture',
      amountMinor: 150_000,
      dueDate: new Date('2026-03-01T00:00:00.000Z'),
      deliverableUrl: 'https://www.figma.com/file/abc/Discovery',
      deliverableLabel: 'Figma Prototype',
    })
    expect((await okRes.json()).milestone.id).toBe(created.id)

    repo.create.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}/milestones`, {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ title: 'Missing proj', amountMinor: 1000 }),
        })
      ).status,
    ).toBe(404)

    for (const code of ['PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.create.mockRejectedValueOnce(new RepoError(409, code, 'Read-only project.'))
      const blocked = await app.request(`/api/v1/projects/${projectId}/milestones`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ title: 'Blocked', amountMinor: 1000 }),
      })
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })

  it('PATCH /milestones/:milestoneId validates UUIDs/body, supports null clears, and maps 404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()
    const milestoneId = randomUUID()

    for (const path of [
      `/api/v1/projects/bad/milestones/${milestoneId}`,
      `/api/v1/projects/${projectId}/milestones/bad`,
    ]) {
      const badId = await app.request(path, {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ title: 'Updated' }),
      })
      expect(badId.status).toBe(400)
    }

    const badJson = await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}`, {
      method: 'PATCH',
      headers: ORIGIN_HEADERS,
      body: '{bad',
    })
    expect(badJson.status).toBe(400)

    for (const body of [{}, { currency: 'USD' }, { status: 'in_progress' }]) {
      const invalid = await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}`, {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify(body),
      })
      expect(invalid.status).toBe(400)
    }
    expect(repo.update).not.toHaveBeenCalled()

    // Any member role can update milestones
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    repo.update.mockResolvedValueOnce(
      makeMilestoneRecord({ id: milestoneId, projectId, description: null, dueDate: null }),
    )
    const okRes = await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}`, {
      method: 'PATCH',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ description: null, dueDate: null }),
    })
    expect(okRes.status).toBe(200)
    expect(repo.update).toHaveBeenCalledWith('org-a', 'user-org-a', projectId, milestoneId, {
      description: null,
      dueDate: null,
    })

    repo.update.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}`, {
          method: 'PATCH',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ title: 'Missing' }),
        })
      ).status,
    ).toBe(404)

    for (const code of ['MILESTONE_LOCKED', 'PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.update.mockRejectedValueOnce(new RepoError(409, code, 'Locked.'))
      const blocked = await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}`, {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ title: 'Locked edit' }),
      })
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })

  it('POST /milestones/:milestoneId/status blocks signed_off, allows recall, and maps 404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()
    const milestoneId = randomUUID()

    for (const path of [
      `/api/v1/projects/bad/milestones/${milestoneId}/status`,
      `/api/v1/projects/${projectId}/milestones/bad/status`,
    ]) {
      const badId = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'in_progress' }),
      })
      expect(badId.status).toBe(400)
    }

    for (const body of [
      '{bad',
      JSON.stringify({ status: 'signed_off' }),
      JSON.stringify({ status: 'in_progress', extra: true }),
    ]) {
      const invalid = await app.request(
        `/api/v1/projects/${projectId}/milestones/${milestoneId}/status`,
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

    // Any member role can transition milestone status
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    repo.transitionStatus.mockResolvedValueOnce(
      makeMilestoneRecord({ id: milestoneId, projectId, status: 'ready_for_review' }),
    )
    const sent = await app.request(
      `/api/v1/projects/${projectId}/milestones/${milestoneId}/status`,
      {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'ready_for_review' }),
      },
    )
    expect(sent.status).toBe(200)
    expect(repo.transitionStatus).toHaveBeenCalledWith(
      'org-a',
      'user-org-a',
      projectId,
      milestoneId,
      'ready_for_review',
    )

    // Agency recall: ready_for_review -> in_progress
    repo.transitionStatus.mockResolvedValueOnce(
      makeMilestoneRecord({ id: milestoneId, projectId, status: 'in_progress' }),
    )
    const recalled = await app.request(
      `/api/v1/projects/${projectId}/milestones/${milestoneId}/status`,
      {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'in_progress' }),
      },
    )
    expect(recalled.status).toBe(200)
    expect((await recalled.json()).milestone.status).toBe('in_progress')

    repo.transitionStatus.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}/status`, {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ status: 'in_progress' }),
        })
      ).status,
    ).toBe(404)

    repo.transitionStatus.mockRejectedValueOnce(
      new InvalidStateTransitionError('milestone', 'signed_off', 'in_progress'),
    )
    const invalidTransition = await app.request(
      `/api/v1/projects/${projectId}/milestones/${milestoneId}/status`,
      {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status: 'in_progress' }),
      },
    )
    expect(invalidTransition.status).toBe(409)
    expect((await invalidTransition.json()).error.code).toBe('INVALID_STATE_TRANSITION')

    for (const code of ['PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.transitionStatus.mockRejectedValueOnce(new RepoError(409, code, 'Read-only project.'))
      const blocked = await app.request(
        `/api/v1/projects/${projectId}/milestones/${milestoneId}/status`,
        {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ status: 'in_progress' }),
        },
      )
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })

  it('DELETE /milestones/:milestoneId enforces admin RBAC first, validates UUIDs, and maps 204/404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()
    const milestoneId = randomUUID()

    // Non-admin rejected BEFORE UUID validation (no existence oracle)
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const denied = await app.request('/api/v1/projects/bad/milestones/bad', {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(denied.status).toBe(403)
    expect((await denied.json()).error.code).toBe('FORBIDDEN_ROLE')
    expect(repo.delete).not.toHaveBeenCalled()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin', 'member']) }
    for (const path of [
      `/api/v1/projects/bad/milestones/${milestoneId}`,
      `/api/v1/projects/${projectId}/milestones/bad`,
    ]) {
      const badId = await app.request(path, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      })
      expect(badId.status).toBe(400)
    }
    expect(repo.delete).not.toHaveBeenCalled()

    repo.delete.mockResolvedValueOnce(false)
    const missing = await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}`, {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(missing.status).toBe(404)

    repo.delete.mockResolvedValueOnce(true)
    const deleted = await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}`, {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(deleted.status).toBe(204)
    expect(await deleted.text()).toBe('')
    expect(repo.delete).toHaveBeenLastCalledWith('org-a', 'user-org-a', projectId, milestoneId)

    for (const code of ['MILESTONE_LOCKED', 'PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.delete.mockRejectedValueOnce(new RepoError(409, code, 'Locked.'))
      const blocked = await app.request(`/api/v1/projects/${projectId}/milestones/${milestoneId}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      })
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })

  it('POST /milestones/import enforces auth/CSRF/strict validation and maps 201/404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()

    resolution = { status: 'unauthenticated' }
    const unauth = await app.request(`/api/v1/projects/${projectId}/milestones/import`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ items: [{ title: 'Discovery', amountMinor: 400_000 }] }),
    })
    expect(unauth.status).toBe(401)
    expect((await unauth.json()).error.code).toBe('UNAUTHORIZED')

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    const csrf = await app.request(`/api/v1/projects/${projectId}/milestones/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example.com' },
      body: JSON.stringify({ items: [{ title: 'Discovery', amountMinor: 400_000 }] }),
    })
    expect(csrf.status).toBe(403)
    expect((await csrf.json()).error.code).toBe('CSRF_FORBIDDEN')

    const badId = await app.request('/api/v1/projects/not-a-uuid/milestones/import', {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ items: [{ title: 'Discovery', amountMinor: 400_000 }] }),
    })
    expect(badId.status).toBe(400)

    const badJson = await app.request(`/api/v1/projects/${projectId}/milestones/import`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: '{bad',
    })
    expect(badJson.status).toBe(400)

    for (const payload of [
      { items: [] },
      { items: [{ title: 'Bad\nTitle', amountMinor: 100 }] },
      { items: [{ title: 'Neg', amountMinor: -1 }] },
      { items: [{ title: 'Spoof currency', amountMinor: 100, currency: 'EUR' }] },
      { items: [{ title: 'Valid', amountMinor: 100 }], organizationId: 'org-b' },
      {
        items: Array.from({ length: 51 }, (_, i) => ({ title: `P${i}`, amountMinor: 100 })),
      },
    ]) {
      const invalid = await app.request(`/api/v1/projects/${projectId}/milestones/import`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify(payload),
      })
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
    }
    expect(repo.createMany).not.toHaveBeenCalled()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const createdRows = [
      makeMilestoneRecord({ projectId, title: 'Discovery', amountMinor: 400_000, sortOrder: 0 }),
      makeMilestoneRecord({ projectId, title: 'Launch', amountMinor: 250_050, sortOrder: 1 }),
    ]
    repo.createMany.mockResolvedValueOnce({
      milestones: createdRows,
      count: 2,
      totalMinor: 650_050,
      currency: 'AUD',
    })

    const okRes = await app.request(`/api/v1/projects/${projectId}/milestones/import`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({
        items: [
          { title: 'Discovery', dueDate: '2027-01-15', amountMinor: 400_000 },
          { title: 'Launch', amountMinor: 250_050 },
        ],
      }),
    })
    expect(okRes.status).toBe(201)
    expect(okRes.headers.get('cache-control')).toBe('no-store')
    expect(repo.createMany).toHaveBeenCalledWith('org-a', 'user-org-a', projectId, [
      { title: 'Discovery', dueDate: new Date('2027-01-15T00:00:00.000Z'), amountMinor: 400_000 },
      { title: 'Launch', amountMinor: 250_050 },
    ])
    const body = await okRes.json()
    expect(body.count).toBe(2)
    expect(body.totalMinor).toBe(650_050)
    expect(body.currency).toBe('AUD')

    repo.createMany.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}/milestones/import`, {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ items: [{ title: 'Discovery', amountMinor: 100 }] }),
        })
      ).status,
    ).toBe(404)

    for (const code of ['PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.createMany.mockRejectedValueOnce(new RepoError(409, code, 'Read-only project.'))
      const blocked = await app.request(`/api/v1/projects/${projectId}/milestones/import`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ items: [{ title: 'Discovery', amountMinor: 100 }] }),
      })
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })
})
