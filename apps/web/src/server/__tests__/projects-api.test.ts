import { randomUUID } from 'node:crypto'
import { InvalidStateTransitionError } from '@hex/core/states'
import {
  type ClientRepository,
  type ProjectDetailRecord,
  type ProjectRecord,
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

function makeProjectRecord(overrides?: Partial<ProjectRecord>): ProjectRecord {
  const now = new Date('2026-01-01T00:00:00Z')
  return {
    id: randomUUID(),
    organizationId: 'org-a',
    clientId: randomUUID(),
    title: 'Website Redesign',
    description: 'Phase 1 scope',
    status: 'active',
    currency: 'AUD',
    portalToken: 'A'.repeat(43),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function createMockProjectRepo() {
  return {
    list: vi.fn<ProjectRepository['list']>(),
    findDetailById: vi.fn<ProjectRepository['findDetailById']>(),
    create: vi.fn<ProjectRepository['create']>(),
    update: vi.fn<ProjectRepository['update']>(),
    transitionStatus: vi.fn<ProjectRepository['transitionStatus']>(),
    rotatePortalToken: vi.fn<ProjectRepository['rotatePortalToken']>(),
  } satisfies ProjectRepository
}

describe('Hono /api/v1/projects routes', () => {
  let repo: ReturnType<typeof createMockProjectRepo>
  let resolution: TenantResolution

  beforeEach(() => {
    repo = createMockProjectRepo()
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
  })

  function buildApp() {
    return createApiApp({
      resolveTenant: async () => resolution,
      clientRepo: () => ({}) as ClientRepository,
      workspaceRepo: () => ({}) as WorkspaceRepository,
      projectRepo: () => repo,
      billingRepo: () => makeActiveTrialBillingRepo(),
      trustedOrigins: ['http://localhost:3000'],
    })
  }

  it('enforces auth and CSRF guards on /v1/projects routes', async () => {
    const app = buildApp()

    resolution = { status: 'unauthenticated' }
    const unauth = await app.request('/api/v1/projects')
    expect(unauth.status).toBe(401)
    expect((await unauth.json()).error.code).toBe('UNAUTHORIZED')

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    const crossOrigin = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example.com' },
      body: JSON.stringify({ clientId: randomUUID(), title: 'Evil' }),
    })
    expect(crossOrigin.status).toBe(403)
    expect((await crossOrigin.json()).error.code).toBe('CSRF_FORBIDDEN')

    const crossSite = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: { ...ORIGIN_HEADERS, 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ clientId: randomUUID(), title: 'Evil' }),
    })
    expect(crossSite.status).toBe(403)
    expect((await crossSite.json()).error.code).toBe('CSRF_FORBIDDEN')
    expect(repo.list).not.toHaveBeenCalled()
    expect(repo.create).not.toHaveBeenCalled()
  })

  it('GET /v1/projects validates query params and forwards tenant scope to repo', async () => {
    const app = buildApp()
    const clientId = randomUUID()

    for (const qs of [
      'status=invalid',
      'clientId=not-a-uuid',
      `q=${'a'.repeat(101)}`,
      'limit=101',
    ]) {
      const invalid = await app.request(`/api/v1/projects?${qs}`)
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
    }
    expect(repo.list).not.toHaveBeenCalled()

    const { portalToken: _omit, ...listBase } = makeProjectRecord({ clientId })
    repo.list.mockResolvedValueOnce({
      projects: [{ ...listBase, clientName: 'Alice', clientCompany: 'Acme' }],
      total: 1,
    })

    const res = await app.request(`/api/v1/projects?status=active&clientId=${clientId}&q=web`)
    expect(res.status).toBe(200)
    expect(repo.list).toHaveBeenCalledWith('org-a', {
      status: 'active',
      clientId,
      q: 'web',
      limit: 50,
      offset: 0,
    })
    const body = await res.json()
    expect(body.total).toBe(1)
    expect(body.projects[0].clientName).toBe('Alice')
  })

  it('POST /v1/projects validates strict body, calls create, and maps RepoError 404', async () => {
    const app = buildApp()
    const clientId = randomUUID()

    const malformed = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: '{bad-json',
    })
    expect(malformed.status).toBe(400)

    for (const extra of [{ organizationId: 'org-b' }, { status: 'completed' }]) {
      const spoof = await app.request('/api/v1/projects', {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ clientId, title: 'Demo', ...extra }),
      })
      expect(spoof.status).toBe(400)
      expect((await spoof.json()).error.code).toBe('VALIDATION_ERROR')
    }
    expect(repo.create).not.toHaveBeenCalled()

    const created = makeProjectRecord({ clientId, currency: 'USD' })
    repo.create.mockResolvedValueOnce(created)

    const okRes = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ clientId, title: 'Website Redesign', currency: 'USD' }),
    })
    expect(okRes.status).toBe(201)
    expect(okRes.headers.get('cache-control')).toBe('no-store')
    expect(repo.create).toHaveBeenCalledWith('org-a', 'user-org-a', {
      clientId,
      title: 'Website Redesign',
      currency: 'USD',
    })
    expect((await okRes.json()).project.id).toBe(created.id)

    repo.create.mockRejectedValueOnce(new RepoError(404, 'NOT_FOUND', 'Client not found.'))
    const missingClient = await app.request('/api/v1/projects', {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ clientId, title: 'Cross-tenant' }),
    })
    expect(missingClient.status).toBe(404)
    expect((await missingClient.json()).error.code).toBe('NOT_FOUND')
  })

  it('GET /v1/projects/:id validates UUID, returns 404 when missing, and returns detail', async () => {
    const app = buildApp()

    const badId = await app.request('/api/v1/projects/not-a-uuid')
    expect(badId.status).toBe(400)
    expect(repo.findDetailById).not.toHaveBeenCalled()

    const projectId = randomUUID()
    repo.findDetailById.mockResolvedValueOnce(null)
    expect((await app.request(`/api/v1/projects/${projectId}`)).status).toBe(404)

    const proj = makeProjectRecord({ id: projectId })
    const detail: ProjectDetailRecord = {
      project: proj,
      client: { id: proj.clientId, name: 'Alice', email: 'alice@example.com', company: 'Acme' },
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
    repo.findDetailById.mockResolvedValueOnce(detail)

    const res = await app.request(`/api/v1/projects/${projectId}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(repo.findDetailById).toHaveBeenLastCalledWith('org-a', projectId)
    expect((await res.json()).project.id).toBe(projectId)
  })

  it('PATCH /v1/projects/:id rejects malformed UUID/JSON, empty/immutable fields, and maps 404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()

    const badId = await app.request('/api/v1/projects/not-a-uuid', {
      method: 'PATCH',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'Valid' }),
    })
    expect(badId.status).toBe(400)

    const badJson = await app.request(`/api/v1/projects/${projectId}`, {
      method: 'PATCH',
      headers: ORIGIN_HEADERS,
      body: '{bad-json',
    })
    expect(badJson.status).toBe(400)

    for (const body of [
      {},
      { currency: 'USD' },
      { clientId: randomUUID() },
      { organizationId: 'org-b' },
    ]) {
      const bad = await app.request(`/api/v1/projects/${projectId}`, {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify(body),
      })
      expect(bad.status).toBe(400)
    }
    expect(repo.update).not.toHaveBeenCalled()

    repo.update.mockResolvedValueOnce(
      makeProjectRecord({ id: projectId, title: 'Renamed', description: null }),
    )
    const okRes = await app.request(`/api/v1/projects/${projectId}`, {
      method: 'PATCH',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ title: 'Renamed', description: null }),
    })
    expect(okRes.status).toBe(200)
    expect(repo.update).toHaveBeenCalledWith('org-a', 'user-org-a', projectId, {
      title: 'Renamed',
      description: null,
    })

    repo.update.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}`, {
          method: 'PATCH',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ title: 'Missing' }),
        })
      ).status,
    ).toBe(404)

    for (const code of ['PROJECT_COMPLETED', 'PROJECT_ARCHIVED'] as const) {
      repo.update.mockRejectedValueOnce(new RepoError(409, code, 'Read-only project.'))
      const blocked = await app.request(`/api/v1/projects/${projectId}`, {
        method: 'PATCH',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ title: 'Blocked' }),
      })
      expect(blocked.status).toBe(409)
      expect((await blocked.json()).error.code).toBe(code)
    }
  })

  it('POST /v1/projects/:id/status enforces validation, RBAC, and transition/404 errors', async () => {
    const app = buildApp()
    const projectId = randomUUID()

    const badId = await app.request('/api/v1/projects/not-a-uuid/status', {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ status: 'active' }),
    })
    expect(badId.status).toBe(400)

    for (const body of ['{bad-json', JSON.stringify({ status: 'active', extra: true })]) {
      const badBody = await app.request(`/api/v1/projects/${projectId}/status`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body,
      })
      expect(badBody.status).toBe(400)
    }

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    for (const status of ['completed', 'archived'] as const) {
      const denied = await app.request(`/api/v1/projects/${projectId}/status`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ status }),
      })
      expect(denied.status).toBe(403)
      expect((await denied.json()).error.code).toBe('FORBIDDEN_ROLE')
    }
    expect(repo.transitionStatus).not.toHaveBeenCalled()

    // Non-admin member IS allowed non-admin status transitions
    repo.transitionStatus.mockResolvedValueOnce(
      makeProjectRecord({ id: projectId, status: 'active' }),
    )
    const memberActive = await app.request(`/api/v1/projects/${projectId}/status`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ status: 'active' }),
    })
    expect(memberActive.status).toBe(200)
    expect(repo.transitionStatus).toHaveBeenCalledWith('org-a', 'user-org-a', projectId, 'active')

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin', 'member']) }
    repo.transitionStatus.mockResolvedValueOnce(
      makeProjectRecord({ id: projectId, status: 'completed' }),
    )
    const okRes = await app.request(`/api/v1/projects/${projectId}/status`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ status: 'completed' }),
    })
    expect(okRes.status).toBe(200)
    expect(repo.transitionStatus).toHaveBeenCalledWith(
      'org-a',
      'user-org-a',
      projectId,
      'completed',
    )

    repo.transitionStatus.mockRejectedValueOnce(
      new InvalidStateTransitionError('project', 'archived', 'active'),
    )
    const badTransition = await app.request(`/api/v1/projects/${projectId}/status`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ status: 'active' }),
    })
    expect(badTransition.status).toBe(409)
    expect((await badTransition.json()).error.code).toBe('INVALID_STATE_TRANSITION')

    repo.transitionStatus.mockResolvedValueOnce(null)
    expect(
      (
        await app.request(`/api/v1/projects/${projectId}/status`, {
          method: 'POST',
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ status: 'archived' }),
        })
      ).status,
    ).toBe(404)
  })

  it('POST /v1/projects/:id/rotate-portal-token enforces RBAC, bounded empty/{} JSON body, cache header, and 404/409', async () => {
    const app = buildApp()
    const projectId = randomUUID()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const denied = await app.request(`/api/v1/projects/${projectId}/rotate-portal-token`, {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(denied.status).toBe(403)
    expect((await denied.json()).error.code).toBe('FORBIDDEN_ROLE')

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin']) }
    const badId = await app.request('/api/v1/projects/not-a-uuid/rotate-portal-token', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(badId.status).toBe(400)

    for (const body of [
      '{bad',
      JSON.stringify({ force: true }),
      JSON.stringify([]),
      'null',
      '123',
      '"text"',
    ]) {
      const invalid = await app.request(`/api/v1/projects/${projectId}/rotate-portal-token`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body,
      })
      expect(invalid.status).toBe(400)
    }

    const nonJsonContentType = await app.request(
      `/api/v1/projects/${projectId}/rotate-portal-token`,
      {
        method: 'POST',
        headers: { 'content-type': 'text/plain', origin: 'http://localhost:3000' },
        body: '{}',
      },
    )
    expect(nonJsonContentType.status).toBe(400)

    const oversized = await app.request(`/api/v1/projects/${projectId}/rotate-portal-token`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: ' '.repeat(1025),
    })
    expect(oversized.status).toBe(413)
    expect(repo.rotatePortalToken).not.toHaveBeenCalled()

    repo.rotatePortalToken.mockResolvedValueOnce({ portalToken: 'B'.repeat(43) })
    const emptyBody = await app.request(`/api/v1/projects/${projectId}/rotate-portal-token`, {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(emptyBody.status).toBe(200)
    expect(emptyBody.headers.get('cache-control')).toBe('no-store')
    expect((await emptyBody.json()).portalToken).toBe('B'.repeat(43))
    expect(repo.rotatePortalToken).toHaveBeenCalledWith('org-a', 'user-org-a', projectId)

    repo.rotatePortalToken.mockResolvedValueOnce({ portalToken: 'C'.repeat(43) })
    const objBody = await app.request(`/api/v1/projects/${projectId}/rotate-portal-token`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({}),
    })
    expect(objBody.status).toBe(200)

    repo.rotatePortalToken.mockResolvedValueOnce(null)
    const missing = await app.request(`/api/v1/projects/${projectId}/rotate-portal-token`, {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(missing.status).toBe(404)
    expect((await missing.json()).error.code).toBe('NOT_FOUND')

    repo.rotatePortalToken.mockRejectedValueOnce(
      new RepoError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot rotate tokens.'),
    )
    const archived = await app.request(`/api/v1/projects/${projectId}/rotate-portal-token`, {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(archived.status).toBe(409)
    expect((await archived.json()).error.code).toBe('PROJECT_ARCHIVED')
  })
})
