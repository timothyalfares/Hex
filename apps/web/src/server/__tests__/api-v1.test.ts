import { randomUUID } from 'node:crypto'
import type { BusinessProfileInput } from '@hex/core/business-profile'
import type { CurrencyCode } from '@hex/core/money'
import {
  type ClientQuery,
  type CreateClientInput,
  type UpdateClientInput,
  type UpdateWorkspaceSettingsInput,
  WORKSPACE_SETTINGS_DEFAULTS,
} from '@hex/core/schemas'
import { InvalidStateTransitionError } from '@hex/core/states'
import {
  type BusinessProfileRecord,
  ClientHasLinkedRecordsError,
  type ClientRecord,
  type ClientRepository,
  DuplicateClientEmailError,
  type MembershipWithOrg,
  RepoError,
  type WorkspaceRepository,
  type WorkspaceSettingsRecord,
  getPostgresErrorCode,
} from '@hex/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import type { TenantContext, TenantResolution } from '../session'
import { makeActiveTrialBillingRepo } from './test-billing'

interface AuditEvent {
  organizationId: string
  actorId: string
  action: string
  entityId: string
  metadata: Record<string, unknown>
}

class InMemoryTestStore implements ClientRepository, WorkspaceRepository {
  clients = new Map<string, ClientRecord>()
  settings = new Map<string, WorkspaceSettingsRecord>()
  profiles = new Map<string, BusinessProfileRecord>()
  linkedClientIds = new Map<string, 'project' | 'invoice'>()
  audits: AuditEvent[] = []

  async list(organizationId: string, query: ClientQuery) {
    const q = query.q?.toLowerCase()
    const filtered = Array.from(this.clients.values())
      .filter((row) => row.organizationId === organizationId)
      .filter((row) => {
        if (!q) return true
        return (
          row.name.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q) ||
          (row.company?.toLowerCase().includes(q) ?? false)
        )
      })
      .sort((a, b) => {
        const diff = b.createdAt.getTime() - a.createdAt.getTime()
        return diff !== 0 ? diff : a.id.localeCompare(b.id)
      })

    return {
      clients: filtered.slice(query.offset, query.offset + query.limit),
      total: filtered.length,
    }
  }

  async findById(organizationId: string, id: string) {
    const row = this.clients.get(id)
    if (!row || row.organizationId !== organizationId) return null
    return row
  }

  async create(organizationId: string, actorId: string, input: CreateClientInput) {
    for (const existing of this.clients.values()) {
      if (existing.organizationId === organizationId && existing.email === input.email) {
        // Simulate DrizzleQueryError wrapping Postgres 23505 on error.cause.code
        const code = getPostgresErrorCode({ cause: { code: '23505' } })
        if (code === '23505') throw new DuplicateClientEmailError()
      }
    }

    const now = new Date()
    const record: ClientRecord = {
      id: randomUUID(),
      organizationId,
      name: input.name,
      email: input.email,
      company: input.company ?? null,
      phone: input.phone ?? null,
      notes: input.notes ?? null,
      createdAt: now,
      updatedAt: now,
    }
    this.clients.set(record.id, record)
    this.audits.push({
      organizationId,
      actorId,
      action: 'client.created',
      entityId: record.id,
      metadata: {
        changedFields: Object.entries(input)
          .filter(([, value]) => value !== undefined)
          .map(([k]) => k),
      },
    })
    return record
  }

  async update(organizationId: string, actorId: string, id: string, input: UpdateClientInput) {
    const existing = this.clients.get(id)
    if (!existing || existing.organizationId !== organizationId) return null

    if (input.email !== undefined) {
      for (const other of this.clients.values()) {
        if (
          other.id !== id &&
          other.organizationId === organizationId &&
          other.email === input.email
        ) {
          const code = getPostgresErrorCode({ cause: { code: '23505' } })
          if (code === '23505') throw new DuplicateClientEmailError()
        }
      }
    }

    const changedFields: string[] = []
    const updated: ClientRecord = { ...existing, updatedAt: new Date() }
    if (input.name !== undefined) {
      updated.name = input.name
      changedFields.push('name')
    }
    if (input.email !== undefined) {
      updated.email = input.email
      changedFields.push('email')
    }
    if (input.company !== undefined) {
      updated.company = input.company
      changedFields.push('company')
    }
    if (input.phone !== undefined) {
      updated.phone = input.phone
      changedFields.push('phone')
    }
    if (input.notes !== undefined) {
      updated.notes = input.notes
      changedFields.push('notes')
    }

    this.clients.set(id, updated)
    this.audits.push({
      organizationId,
      actorId,
      action: 'client.updated',
      entityId: id,
      metadata: { changedFields },
    })
    return updated
  }

  async delete(organizationId: string, actorId: string, id: string) {
    const existing = this.clients.get(id)
    if (!existing || existing.organizationId !== organizationId) return false

    if (this.linkedClientIds.has(id)) {
      const code = getPostgresErrorCode({ cause: { code: '23503' } })
      if (code === '23503') throw new ClientHasLinkedRecordsError()
    }

    this.clients.delete(id)
    this.audits.push({
      organizationId,
      actorId,
      action: 'client.deleted',
      entityId: id,
      metadata: { changedFields: [] },
    })
    return true
  }

  async findMembershipWithOrg(): Promise<MembershipWithOrg | null> {
    return null
  }

  async listUserOrganizations(): Promise<MembershipWithOrg[]> {
    return []
  }

  async getOwnedOrgBillingSummary() {
    return { ownedCount: 0, hasActiveStudio: false }
  }

  async getSettings(organizationId: string) {
    return this.settings.get(organizationId) ?? null
  }

  async seedDefaultSettings(organizationId: string, defaultCurrency?: CurrencyCode) {
    if (this.settings.has(organizationId)) return
    const now = new Date()
    this.settings.set(organizationId, {
      id: randomUUID(),
      organizationId,
      defaultCurrency: defaultCurrency ?? WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency,
      brandColor: WORKSPACE_SETTINGS_DEFAULTS.brandColor,
      invoicePrefix: WORKSPACE_SETTINGS_DEFAULTS.invoicePrefix,
      defaultTaxRateBps: WORKSPACE_SETTINGS_DEFAULTS.defaultTaxRateBps,
      createdAt: now,
      updatedAt: now,
    })
  }

  async getBusinessProfile(organizationId: string): Promise<BusinessProfileRecord> {
    return (
      this.profiles.get(organizationId) ?? {
        legalName: null,
        taxIdLabel: 'ABN',
        taxId: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        region: null,
        postalCode: null,
        country: null,
        bankDetails: null,
        invoiceFooter: null,
        paymentTermsDays: 14,
      }
    )
  }

  async upsertBusinessProfile(
    organizationId: string,
    actorId: string,
    input: BusinessProfileInput,
  ) {
    const next: BusinessProfileRecord = {
      legalName: input.legalName ?? null,
      taxIdLabel: input.taxIdLabel,
      taxId: input.taxId ?? null,
      addressLine1: input.addressLine1 ?? null,
      addressLine2: input.addressLine2 ?? null,
      city: input.city ?? null,
      region: input.region ?? null,
      postalCode: input.postalCode ?? null,
      country: input.country ?? null,
      bankDetails: input.bankDetails ?? null,
      invoiceFooter: input.invoiceFooter ?? null,
      paymentTermsDays: input.paymentTermsDays,
    }
    this.profiles.set(organizationId, next)
    this.audits.push({
      organizationId,
      actorId,
      action: 'workspace.profile_updated',
      entityId: organizationId,
      metadata: { after: next },
    })
    return next
  }

  async upsertSettings(
    organizationId: string,
    actorId: string,
    input: UpdateWorkspaceSettingsInput,
  ) {
    const existing = this.settings.get(organizationId) ?? null
    const now = new Date()
    const next: WorkspaceSettingsRecord = {
      id: existing?.id ?? randomUUID(),
      organizationId,
      defaultCurrency:
        input.defaultCurrency ??
        existing?.defaultCurrency ??
        WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency,
      brandColor:
        input.brandColor ?? existing?.brandColor ?? WORKSPACE_SETTINGS_DEFAULTS.brandColor,
      invoicePrefix:
        input.invoicePrefix ?? existing?.invoicePrefix ?? WORKSPACE_SETTINGS_DEFAULTS.invoicePrefix,
      defaultTaxRateBps:
        input.defaultTaxRateBps ??
        existing?.defaultTaxRateBps ??
        WORKSPACE_SETTINGS_DEFAULTS.defaultTaxRateBps,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    this.settings.set(organizationId, next)
    this.audits.push({
      organizationId,
      actorId,
      action: 'workspace.settings_updated',
      entityId: next.id,
      metadata: {
        before: existing
          ? {
              defaultCurrency: existing.defaultCurrency,
              brandColor: existing.brandColor,
              invoicePrefix: existing.invoicePrefix,
              defaultTaxRateBps: existing.defaultTaxRateBps,
            }
          : null,
        after: {
          defaultCurrency: next.defaultCurrency,
          brandColor: next.brandColor,
          invoicePrefix: next.invoicePrefix,
          defaultTaxRateBps: next.defaultTaxRateBps,
        },
      },
    })
    return next
  }

  async updateOrganizationLogo(
    organizationId: string,
    actorId: string,
    logo: string | null,
    metadata?: { mimeType: string; sizeBytes: number },
  ) {
    this.audits.push({
      organizationId,
      actorId,
      action: logo ? 'organization.logo_updated' : 'organization.logo_removed',
      entityId: organizationId,
      metadata: logo && metadata ? { ...metadata } : {},
    })
    return { previousLogo: null, logo }
  }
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

describe('Hono /api/v1 workspace & client routes', () => {
  let store: InMemoryTestStore
  let resolution: TenantResolution

  beforeEach(() => {
    store = new InMemoryTestStore()
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
  })

  function buildApp() {
    return createApiApp({
      resolveTenant: async () => resolution,
      clientRepo: () => store,
      workspaceRepo: () => store,
      billingRepo: () => makeActiveTrialBillingRepo(),
      trustedOrigins: ['http://localhost:3000'],
    })
  }

  it('rejects unauthenticated, missing workspace, and revoked membership', async () => {
    const app = buildApp()

    resolution = { status: 'unauthenticated' }
    const unauth = await app.request('/api/v1/clients')
    expect(unauth.status).toBe(401)
    expect((await unauth.json()).error.code).toBe('UNAUTHORIZED')

    resolution = { status: 'no_active_workspace', userId: 'u1' }
    const noOrg = await app.request('/api/v1/clients')
    expect(noOrg.status).toBe(403)
    expect((await noOrg.json()).error.code).toBe('NO_ACTIVE_WORKSPACE')

    resolution = { status: 'revoked', userId: 'u1' }
    const revoked = await app.request('/api/v1/clients')
    expect(revoked.status).toBe(403)
    expect((await revoked.json()).error.code).toBe('WORKSPACE_ACCESS_REVOKED')
  })

  it('blocks untrusted cross-origin CSRF mutations', async () => {
    const app = buildApp()
    const res = await app.request('/api/v1/clients', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example.com',
      },
      body: JSON.stringify({ name: 'Alice', email: 'alice@example.com' }),
    })
    expect(res.status).toBe(403)
    expect((await res.json()).error.code).toBe('CSRF_FORBIDDEN')
    expect(store.audits).toHaveLength(0)
  })

  it('enforces RBAC on workspace settings and client delete (including multi-role)', async () => {
    const app = buildApp()
    const created = await app.request('/api/v1/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Alice', email: 'alice@example.com' }),
    })
    const clientId = (await created.json()).client.id as string

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const patchSettings = await app.request('/api/v1/workspace/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ defaultCurrency: 'AUD' }),
    })
    expect(patchSettings.status).toBe(403)
    expect((await patchSettings.json()).error.code).toBe('FORBIDDEN_ROLE')

    const memberDelete = await app.request(`/api/v1/clients/${clientId}`, {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(memberDelete.status).toBe(403)

    // Multi-role member holding admin+member is allowed to delete
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin', 'member']) }
    const adminDelete = await app.request(`/api/v1/clients/${clientId}`, {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(adminDelete.status).toBe(204)
  })

  it('supports read-only GET /workspace fallback and PATCH upsert recovery', async () => {
    const app = buildApp()
    const getRes = await app.request('/api/v1/workspace')
    expect(getRes.status).toBe(200)
    const getBody = await getRes.json()
    expect(getBody.settings.defaultCurrency).toBe('USD')
    expect(store.settings.size).toBe(0) // GET must not mutate DB

    const patchRes = await app.request('/api/v1/workspace/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ defaultCurrency: 'AUD', invoicePrefix: 'hex' }),
    })
    expect(patchRes.status).toBe(200)
    expect((await patchRes.json()).settings).toMatchObject({
      defaultCurrency: 'AUD',
      invoicePrefix: 'HEX',
    })
    expect(store.settings.size).toBe(1)
  })

  it('handles client CRUD, IDOR isolation, malformed JSON, strict validation, and non-PII audit logs', async () => {
    const app = buildApp()

    const malformed = await app.request('/api/v1/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: '{invalid-json',
    })
    expect(malformed.status).toBe(400)
    expect((await malformed.json()).error.code).toBe('VALIDATION_ERROR')

    const orgSpoof = await app.request('/api/v1/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({
        name: 'Spoof',
        email: 'spoof@example.com',
        organizationId: 'org-b',
      }),
    })
    expect(orgSpoof.status).toBe(400)

    const createRes = await app.request('/api/v1/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({
        name: '100% Real Client',
        email: 'Alice@Example.com',
        company: 'Acme Co',
        notes: 'Private client note',
      }),
    })
    expect(createRes.status).toBe(201)
    const createdClient = (await createRes.json()).client as ClientRecord
    expect(createdClient.email).toBe('alice@example.com')

    // Audit log must never store raw PII
    const createAudit = store.audits.find((a) => a.action === 'client.created')
    expect(JSON.stringify(createAudit?.metadata)).not.toContain('alice@example.com')
    expect(JSON.stringify(createAudit?.metadata)).not.toContain('Private client note')

    // Duplicate email within same workspace
    const dupRes = await app.request('/api/v1/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Alice 2', email: 'alice@example.com' }),
    })
    expect(dupRes.status).toBe(409)
    expect((await dupRes.json()).error.code).toBe('DUPLICATE_EMAIL')

    // Cross-tenant IDOR probe returns 404
    resolution = { status: 'ok', tenant: makeTenant('org-b', ['owner']) }
    expect((await app.request(`/api/v1/clients/${createdClient.id}`)).status).toBe(404)
    expect(
      (
        await app.request(`/api/v1/clients/${createdClient.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          body: JSON.stringify({ name: 'Hijacked' }),
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await app.request(`/api/v1/clients/${createdClient.id}`, {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000' },
        })
      ).status,
    ).toBe(404)

    // Switch back to org-a: empty PATCH rejected, null clears nullable field
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    const emptyPatch = await app.request(`/api/v1/clients/${createdClient.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({}),
    })
    expect(emptyPatch.status).toBe(400)

    const clearCompany = await app.request(`/api/v1/clients/${createdClient.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ company: null }),
    })
    expect(clearCompany.status).toBe(200)
    expect((await clearCompany.json()).client.company).toBeNull()

    // Search literal % character works
    const searchRes = await app.request('/api/v1/clients?q=100%25')
    expect(searchRes.status).toBe(200)
    expect((await searchRes.json()).total).toBe(1)

    // Linked project AND linked invoice block hard delete with 409 and emit no phantom audit row
    store.linkedClientIds.set(createdClient.id, 'project')
    const blockedProject = await app.request(`/api/v1/clients/${createdClient.id}`, {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(blockedProject.status).toBe(409)
    expect((await blockedProject.json()).error.code).toBe('CLIENT_HAS_LINKED_RECORDS')

    store.linkedClientIds.set(createdClient.id, 'invoice')
    const blockedInvoice = await app.request(`/api/v1/clients/${createdClient.id}`, {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(blockedInvoice.status).toBe(409)
    expect(store.audits.filter((a) => a.action === 'client.deleted')).toHaveLength(0)

    // Double delete returns 204 then 404, emitting exactly one audit entry
    store.linkedClientIds.delete(createdClient.id)
    const firstDelete = await app.request(`/api/v1/clients/${createdClient.id}`, {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(firstDelete.status).toBe(204)
    expect(await firstDelete.text()).toBe('')

    const secondDelete = await app.request(`/api/v1/clients/${createdClient.id}`, {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(secondDelete.status).toBe(404)
    expect(store.audits.filter((a) => a.action === 'client.deleted')).toHaveLength(1)
  })

  it('blocks Sec-Fetch-Site: cross-site CSRF mutations', async () => {
    const app = buildApp()
    const res = await app.request('/api/v1/clients', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:3000',
        'sec-fetch-site': 'cross-site',
      },
      body: JSON.stringify({ name: 'Alice', email: 'alice@example.com' }),
    })
    expect(res.status).toBe(403)
    expect((await res.json()).error.code).toBe('CSRF_FORBIDDEN')
    expect(store.audits).toHaveLength(0)
  })

  it('returns 400 VALIDATION_ERROR for malformed UUID route params', async () => {
    const app = buildApp()
    const res = await app.request('/api/v1/clients/not-a-uuid')
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR')
  })

  it('maps InvalidStateTransitionError, RepoError, and redacted unexpected errors in app.onError', async () => {
    const app = buildApp()
    const clientId = randomUUID()

    vi.spyOn(store, 'findById').mockRejectedValueOnce(
      new InvalidStateTransitionError('milestone', 'signed_off', 'signed_off'),
    )
    const transitionRes = await app.request(`/api/v1/clients/${clientId}`)
    expect(transitionRes.status).toBe(409)
    expect((await transitionRes.json()).error.code).toBe('INVALID_STATE_TRANSITION')

    vi.spyOn(store, 'findById').mockRejectedValueOnce(
      new RepoError(409, 'MILESTONE_LOCKED', 'Milestone terms are locked.'),
    )
    const repoRes = await app.request(`/api/v1/clients/${clientId}`)
    expect(repoRes.status).toBe(409)
    expect((await repoRes.json()).error).toEqual({
      code: 'MILESTONE_LOCKED',
      message: 'Milestone terms are locked.',
    })

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      vi.spyOn(store, 'findById').mockRejectedValueOnce(
        Object.assign(new Error('insert failed'), {
          params: ['secret@example.com'],
          cause: { code: '22003' },
        }),
      )
      const internalRes = await app.request(`/api/v1/clients/${clientId}`)
      expect(internalRes.status).toBe(500)
      const body = await internalRes.json()
      expect(body.error).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
      })
      expect(JSON.stringify(errSpy.mock.calls)).not.toContain('secret@example.com')
    } finally {
      errSpy.mockRestore()
    }
  })

  it('gates business profile PATCH by role, validates, and audits', async () => {
    const app = buildApp()
    const patch = (body: unknown) =>
      app.request('/api/v1/workspace/business-profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify(body),
      })

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    expect((await patch({ legalName: 'Acme' })).status).toBe(403)

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin']) }
    expect((await patch({ paymentTermsDays: 999 })).status).toBe(400)

    const ok = await patch({ legalName: 'Acme Pty', taxId: '12 345', paymentTermsDays: 30 })
    expect(ok.status).toBe(200)
    expect((await ok.json()).profile.paymentTermsDays).toBe(30)
    expect(store.audits.at(-1)?.action).toBe('workspace.profile_updated')

    // Tenant isolation: another org still sees defaults
    resolution = { status: 'ok', tenant: makeTenant('org-b', ['member']) }
    const other = await app.request('/api/v1/workspace/business-profile')
    expect((await other.json()).profile.legalName).toBeNull()
  })
})
