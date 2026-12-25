import { InMemoryRateLimitAdapter } from '@hex/adapters'
import type { EmailPort } from '@hex/core/ports'
import { RepoError, type TeamInvitationRecord, type TeamRepository } from '@hex/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import type { TenantContext, TenantResolution } from '../session'
import { makeActiveTrialBillingRepo } from './test-billing'

const HEADERS = { 'content-type': 'application/json', origin: 'http://localhost:3000' }

function makeTenant(orgId: string, roles: string[]): TenantContext {
  return {
    userId: `user-${orgId}`,
    userName: 'Ada Admin',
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

function makeInvitation(overrides?: Partial<TeamInvitationRecord>): TeamInvitationRecord {
  return {
    id: 'inv-1',
    organizationId: 'org-a',
    email: 'new@example.com',
    role: 'member',
    status: 'pending',
    expiresAt: new Date('2026-02-01T00:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    inviterId: 'user-org-a',
    ...overrides,
  }
}

describe('Hono /api/v1/team* routes', () => {
  let repo: { [K in keyof TeamRepository]: ReturnType<typeof vi.fn<TeamRepository[K]>> }
  let resolution: TenantResolution
  let sendEmail: ReturnType<typeof vi.fn>

  beforeEach(() => {
    repo = {
      list: vi.fn<TeamRepository['list']>(),
      createInvitation: vi.fn<TeamRepository['createInvitation']>(),
      cancelInvitation: vi.fn<TeamRepository['cancelInvitation']>(),
      findPendingInvitationById: vi.fn<TeamRepository['findPendingInvitationById']>(),
      resendInvitation: vi.fn<TeamRepository['resendInvitation']>(),
      updateMemberRole: vi.fn<TeamRepository['updateMemberRole']>(),
      removeMember: vi.fn<TeamRepository['removeMember']>(),
    }
    sendEmail = vi.fn().mockResolvedValue(undefined)
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
  })

  function buildApp() {
    const limiter = new InMemoryRateLimitAdapter()
    return createApiApp({
      resolveTenant: async () => resolution,
      billingRepo: () => makeActiveTrialBillingRepo(),
      teamRepo: () => repo,
      emailPort: () => ({ sendEmail }) as unknown as EmailPort,
      rateLimitPort: () => limiter,
      trustedOrigins: ['http://localhost:3000'],
    })
  }

  const post = (app: ReturnType<typeof buildApp>, path: string, body?: unknown) =>
    app.request(path, {
      method: 'POST',
      headers: HEADERS,
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  it('GET /team is open to plain members and scopes by organizationId', async () => {
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    repo.list.mockResolvedValue({
      members: [
        {
          id: 'm1',
          userId: 'u1',
          name: 'Ada',
          email: 'ada@example.com',
          role: 'owner',
          createdAt: new Date(),
        },
      ],
      invitations: [makeInvitation()],
    })
    const res = await buildApp().request('/api/v1/team')
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.members).toHaveLength(1)
    expect(json.invitations[0]).not.toHaveProperty('inviterId')
    expect(repo.list).toHaveBeenCalledWith('org-a')
  })

  it('rejects unauthenticated and cross-origin requests', async () => {
    const app = buildApp()
    resolution = { status: 'unauthenticated' }
    expect((await app.request('/api/v1/team')).status).toBe(401)
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    const csrf = await app.request('/api/v1/team/invitations', {
      method: 'POST',
      headers: { origin: 'https://evil.example.com' },
    })
    expect(csrf.status).toBe(403)
    expect(repo.createInvitation).not.toHaveBeenCalled()
  })

  it('returns 403 for members on invite, resend and cancel', async () => {
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const app = buildApp()
    const invite = await post(app, '/api/v1/team/invitations', {
      email: 'a@example.com',
      role: 'member',
    })
    expect(invite.status).toBe(403)
    expect((await invite.json()).error.code).toBe('FORBIDDEN_ROLE')
    expect((await post(app, '/api/v1/team/invitations/inv-1/resend')).status).toBe(403)
    const del = await app.request('/api/v1/team/invitations/inv-1', {
      method: 'DELETE',
      headers: HEADERS,
    })
    expect(del.status).toBe(403)
    expect(repo.createInvitation).not.toHaveBeenCalled()
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('invites with normalized email, attributes the actor and sends the email', async () => {
    repo.createInvitation.mockResolvedValue(makeInvitation({ role: 'admin' }))
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin']) }
    const res = await post(buildApp(), '/api/v1/team/invitations', {
      email: '  New@Example.com ',
      role: 'admin',
    })
    expect(res.status).toBe(201)
    expect(repo.createInvitation).toHaveBeenCalledWith('org-a', 'user-org-a', {
      email: 'new@example.com',
      role: 'admin',
    })
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(sendEmail.mock.calls[0]?.[0].to).toBe('new@example.com')
  })

  it('never accepts the owner role or unknown fields', async () => {
    const app = buildApp()
    const owner = await post(app, '/api/v1/team/invitations', {
      email: 'a@example.com',
      role: 'owner',
    })
    expect(owner.status).toBe(400)
    const extra = await post(app, '/api/v1/team/invitations', {
      email: 'a@example.com',
      role: 'member',
      organizationId: 'org-b',
    })
    expect(extra.status).toBe(400)
    expect(repo.createInvitation).not.toHaveBeenCalled()
  })

  it('maps duplicate invite and existing member to 409 without emailing', async () => {
    const app = buildApp()
    repo.createInvitation.mockRejectedValueOnce(
      new RepoError(409, 'ALREADY_INVITED', 'This email already has a pending invitation.'),
    )
    const dup = await post(app, '/api/v1/team/invitations', {
      email: 'a@example.com',
      role: 'member',
    })
    expect(dup.status).toBe(409)
    expect((await dup.json()).error.code).toBe('ALREADY_INVITED')

    repo.createInvitation.mockRejectedValueOnce(
      new RepoError(409, 'ALREADY_MEMBER', 'This person is already a workspace member.'),
    )
    const member = await post(app, '/api/v1/team/invitations', {
      email: 'b@example.com',
      role: 'member',
    })
    expect((await member.json()).error.code).toBe('ALREADY_MEMBER')
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('does not roll back the invite when the email send fails', async () => {
    repo.createInvitation.mockResolvedValue(makeInvitation())
    sendEmail.mockRejectedValue(new Error('smtp down'))
    const res = await post(buildApp(), '/api/v1/team/invitations', {
      email: 'a@example.com',
      role: 'member',
    })
    expect(res.status).toBe(201)
  })

  it('rate limits invites per organization', async () => {
    repo.createInvitation.mockResolvedValue(makeInvitation())
    const app = buildApp()
    let last = 201
    for (let i = 0; i < 21; i++) {
      last = (
        await post(app, '/api/v1/team/invitations', { email: `u${i}@example.com`, role: 'member' })
      ).status
    }
    expect(last).toBe(429)
  })

  it('resend returns 404 for another org’s invitation and re-sends otherwise', async () => {
    const app = buildApp()
    repo.findPendingInvitationById.mockResolvedValueOnce(null)
    const missing = await post(app, '/api/v1/team/invitations/inv-other/resend')
    expect(missing.status).toBe(404)
    expect(repo.findPendingInvitationById).toHaveBeenCalledWith('org-a', 'inv-other')
    expect(repo.resendInvitation).not.toHaveBeenCalled()
    expect(sendEmail).not.toHaveBeenCalled()

    const inv = makeInvitation()
    repo.findPendingInvitationById.mockResolvedValueOnce(inv)
    repo.resendInvitation.mockResolvedValueOnce(inv)
    const ok = await post(app, '/api/v1/team/invitations/inv-1/resend')
    expect(ok.status).toBe(200)
    expect(repo.resendInvitation).toHaveBeenCalledWith('org-a', 'inv-1')
    expect(sendEmail).toHaveBeenCalledTimes(1)
  })

  it('cancel passes the actor for audit and returns 404 cross-tenant', async () => {
    const app = buildApp()
    repo.cancelInvitation.mockResolvedValueOnce(makeInvitation({ status: 'canceled' }))
    const ok = await app.request('/api/v1/team/invitations/inv-1', {
      method: 'DELETE',
      headers: HEADERS,
    })
    expect(ok.status).toBe(200)
    expect(repo.cancelInvitation).toHaveBeenCalledWith('org-a', 'user-org-a', 'inv-1')

    repo.cancelInvitation.mockResolvedValueOnce(null)
    const missing = await app.request('/api/v1/team/invitations/inv-x', {
      method: 'DELETE',
      headers: HEADERS,
    })
    expect(missing.status).toBe(404)
  })

  const send = (app: ReturnType<typeof buildApp>, method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: HEADERS,
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  const memberRow = (role: string) => ({
    id: 'm1',
    userId: 'u1',
    name: 'Bo',
    email: 'bo@example.com',
    role,
    createdAt: new Date(),
  })

  it('PATCH role: members get 403, owner role strict-validated, actor passed to repo', async () => {
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    expect(
      (await send(buildApp(), 'PATCH', '/api/v1/team/members/m1', { role: 'admin' })).status,
    ).toBe(403)
    expect(repo.updateMemberRole).not.toHaveBeenCalled()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin']) }
    const app = buildApp()
    expect((await send(app, 'PATCH', '/api/v1/team/members/m1', { role: 'boss' })).status).toBe(400)
    expect(
      (await send(app, 'PATCH', '/api/v1/team/members/m1', { role: 'member', organizationId: 'x' }))
        .status,
    ).toBe(400)

    repo.updateMemberRole.mockResolvedValue(memberRow('admin'))
    const ok = await send(app, 'PATCH', '/api/v1/team/members/m1', { role: 'admin' })
    expect(ok.status).toBe(200)
    expect(repo.updateMemberRole).toHaveBeenCalledWith(
      'org-a',
      { userId: 'user-org-a', roles: ['admin'] },
      'm1',
      'admin',
    )
  })

  it('PATCH role maps repo guard errors and cross-tenant 404', async () => {
    const app = buildApp()
    repo.updateMemberRole.mockRejectedValueOnce(
      new RepoError(409, 'LAST_OWNER', 'A workspace must keep at least one owner.'),
    )
    const last = await send(app, 'PATCH', '/api/v1/team/members/m1', { role: 'member' })
    expect(last.status).toBe(409)
    expect((await last.json()).error.code).toBe('LAST_OWNER')

    repo.updateMemberRole.mockRejectedValueOnce(new RepoError(403, 'FORBIDDEN_ROLE', 'no'))
    expect((await send(app, 'PATCH', '/api/v1/team/members/m1', { role: 'owner' })).status).toBe(
      403,
    )

    repo.updateMemberRole.mockRejectedValueOnce(
      new RepoError(404, 'NOT_FOUND', 'Member not found.'),
    )
    expect(
      (await send(app, 'PATCH', '/api/v1/team/members/other', { role: 'member' })).status,
    ).toBe(404)
  })

  it('DELETE member lets plain members call it (leave) and defers guards to the repo', async () => {
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const app = buildApp()
    repo.removeMember.mockResolvedValueOnce({ id: 'm9', userId: 'user-org-a', self: true })
    const leave = await send(app, 'DELETE', '/api/v1/team/members/m9')
    expect(leave.status).toBe(200)
    expect((await leave.json()).removed.self).toBe(true)
    expect(repo.removeMember).toHaveBeenCalledWith(
      'org-a',
      { userId: 'user-org-a', roles: ['member'] },
      'm9',
    )

    repo.removeMember.mockRejectedValueOnce(new RepoError(403, 'FORBIDDEN_ROLE', 'no'))
    expect((await send(app, 'DELETE', '/api/v1/team/members/m1')).status).toBe(403)
  })

  it('DELETE member maps last-owner and cross-tenant errors', async () => {
    const app = buildApp()
    repo.removeMember.mockRejectedValueOnce(new RepoError(409, 'LAST_OWNER', 'keep one'))
    expect((await send(app, 'DELETE', '/api/v1/team/members/m1')).status).toBe(409)
    repo.removeMember.mockRejectedValueOnce(new RepoError(404, 'NOT_FOUND', 'Member not found.'))
    expect((await send(app, 'DELETE', '/api/v1/team/members/other')).status).toBe(404)
  })
})
