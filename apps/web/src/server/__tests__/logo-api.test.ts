import { randomUUID } from 'node:crypto'
import type { BusinessProfileInput } from '@hex/core/business-profile'
import { LOCAL_LOGO_PUBLIC_PREFIX, MAX_LOGO_BYTES } from '@hex/core/logo'
import type { CurrencyCode } from '@hex/core/money'
import type { PutObjectInput, StoragePort, StoredObject } from '@hex/core/ports'
import type { UpdateWorkspaceSettingsInput } from '@hex/core/schemas'
import type {
  BusinessProfileRecord,
  MembershipWithOrg,
  UpdateOrganizationLogoMetadata,
  WorkspaceRepository,
  WorkspaceSettingsRecord,
} from '@hex/db'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'
import type { StorageDriver } from '../services'
import type { TenantContext, TenantResolution } from '../session'
import { makeActiveTrialBillingRepo } from './test-billing'

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02])
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
const BLOB_ORIGIN = 'https://store.public.blob.vercel-storage.com'

class MockWorkspaceRepo implements WorkspaceRepository {
  logos = new Map<string, string | null>()
  audits: Array<{
    organizationId: string
    actorId: string
    action: string
    metadata: Record<string, unknown>
  }> = []

  async findMembershipWithOrg(): Promise<MembershipWithOrg | null> {
    return null
  }
  async listUserOrganizations(): Promise<MembershipWithOrg[]> {
    return []
  }
  async getOwnedOrgBillingSummary() {
    return { ownedCount: 1, hasActiveStudio: false }
  }
  async getSettings(): Promise<WorkspaceSettingsRecord | null> {
    return null
  }
  async seedDefaultSettings(_orgId: string, _currency?: CurrencyCode) {}
  async getBusinessProfile(): Promise<BusinessProfileRecord> {
    return {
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
  }
  async upsertBusinessProfile(
    _orgId: string,
    _actorId: string,
    _input: BusinessProfileInput,
  ): Promise<BusinessProfileRecord> {
    return this.getBusinessProfile()
  }
  async upsertSettings(
    _orgId: string,
    _actorId: string,
    _input: UpdateWorkspaceSettingsInput,
  ): Promise<WorkspaceSettingsRecord> {
    throw new Error('Not implemented')
  }
  async updateOrganizationLogo(
    organizationId: string,
    actorId: string,
    logo: string | null,
    metadata?: UpdateOrganizationLogoMetadata,
  ) {
    const previousLogo = this.logos.get(organizationId) ?? null
    this.logos.set(organizationId, logo)
    this.audits.push({
      organizationId,
      actorId,
      action: logo ? 'organization.logo_updated' : 'organization.logo_removed',
      metadata: logo && metadata ? { ...metadata } : {},
    })
    return { previousLogo, logo }
  }
}

class MockStorage implements StoragePort {
  objects = new Map<string, Uint8Array>()
  deleted: string[] = []
  constructor(private readonly returnRemoteUrl: boolean) {}

  async putObject(input: PutObjectInput) {
    this.objects.set(input.key, input.body)
    if (this.returnRemoteUrl) {
      return { key: input.key, url: `${BLOB_ORIGIN}/${input.key}` }
    }
    return { key: input.key }
  }
  async getObject(key: string): Promise<StoredObject | null> {
    const body = this.objects.get(key)
    return body ? { key, body } : null
  }
  async deleteObject(keyOrUrl: string) {
    this.deleted.push(keyOrUrl)
    const normalized = keyOrUrl.startsWith(`${BLOB_ORIGIN}/`)
      ? keyOrUrl.slice(BLOB_ORIGIN.length + 1)
      : keyOrUrl
    this.objects.delete(normalized)
  }
  async exists(key: string) {
    return this.objects.has(key)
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

function makeUploadRequest(bytes: Uint8Array, filename = 'logo.png', type = 'image/png') {
  const form = new FormData()
  form.set('file', new File([Buffer.from(bytes)], filename, { type }))
  return new Request('http://localhost:3000/api/v1/workspace/logo', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000' },
    body: form,
  })
}

describe('Studio logo API routes', () => {
  let repo: MockWorkspaceRepo
  let storage: MockStorage
  let driver: StorageDriver
  let resolution: TenantResolution
  let expiredTrial: boolean

  beforeEach(() => {
    repo = new MockWorkspaceRepo()
    driver = 'vercel-blob'
    storage = new MockStorage(true)
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    expiredTrial = false
  })

  function buildApp() {
    return createApiApp({
      resolveTenant: async () => resolution,
      workspaceRepo: () => repo,
      billingRepo: () =>
        expiredTrial
          ? makeActiveTrialBillingRepo({
              subscriptionStatus: 'trialing',
              trialEndsAt: new Date('2020-01-01T00:00:00Z'),
            })
          : makeActiveTrialBillingRepo(),
      storagePort: () => storage,
      storageDriver: () => driver,
      trustedOrigins: ['http://localhost:3000'],
    })
  }

  it('uploads PNG logo, audits, and deletes previous managed blob on replace', async () => {
    const app = buildApp()
    const firstRes = await app.request(makeUploadRequest(PNG_BYTES))
    expect(firstRes.status).toBe(200)
    const firstUrl = (await firstRes.json()).logo as string
    expect(firstUrl.startsWith(`${BLOB_ORIGIN}/orgs/org-a/logo-`)).toBe(true)
    expect(firstUrl.endsWith('.png')).toBe(true)
    expect(repo.audits.at(-1)).toMatchObject({
      organizationId: 'org-a',
      action: 'organization.logo_updated',
      metadata: { mimeType: 'image/png', sizeBytes: PNG_BYTES.byteLength },
    })

    const secondRes = await app.request(makeUploadRequest(PNG_BYTES))
    expect(secondRes.status).toBe(200)
    const secondUrl = (await secondRes.json()).logo as string
    expect(secondUrl).not.toBe(firstUrl)
    expect(storage.deleted).toEqual([firstUrl])
  })

  it('rejects member role (403), expired trial (402), non-multipart (400), SVG (400), and >2MB (413)', async () => {
    const app = buildApp()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    expect((await app.request(makeUploadRequest(PNG_BYTES))).status).toBe(403)

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    expiredTrial = true
    expect((await app.request(makeUploadRequest(PNG_BYTES))).status).toBe(402)
    expiredTrial = false

    const nonMultipart = await app.request('/api/v1/workspace/logo', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: '{}',
    })
    expect(nonMultipart.status).toBe(400)

    // Spoofed Content-Type image/png containing SVG bytes must be rejected
    const svgRes = await app.request(makeUploadRequest(SVG_BYTES, 'logo.png', 'image/png'))
    expect(svgRes.status).toBe(400)
    expect((await svgRes.json()).error.code).toBe('UNSUPPORTED_FORMAT')

    const tooBig = new Uint8Array(MAX_LOGO_BYTES + 1)
    tooBig.set(PNG_BYTES, 0)
    expect((await app.request(makeUploadRequest(tooBig))).status).toBe(413)
    expect(storage.objects.size).toBe(0)
  })

  it('rolls back uploaded object if DB update fails', async () => {
    vi.spyOn(repo, 'updateOrganizationLogo').mockRejectedValueOnce(new Error('DB down'))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await buildApp().request(makeUploadRequest(PNG_BYTES))
      expect(res.status).toBe(500)
      expect(storage.deleted).toHaveLength(1)
      expect(storage.objects.size).toBe(0)
    } finally {
      errSpy.mockRestore()
    }
  })

  it('never deletes cross-tenant or untrusted previous logo URLs', async () => {
    const otherOrgUrl = `${BLOB_ORIGIN}/orgs/org-b/logo-${randomUUID()}.png`
    repo.logos.set('org-a', otherOrgUrl)
    const res = await buildApp().request(makeUploadRequest(PNG_BYTES))
    expect(res.status).toBe(200)
    expect(storage.deleted).toEqual([])
  })

  it('deletes logo on DELETE /api/v1/workspace/logo and audits removal', async () => {
    const app = buildApp()
    const uploadedUrl = (await (await app.request(makeUploadRequest(PNG_BYTES))).json())
      .logo as string

    const delRes = await app.request('/api/v1/workspace/logo', {
      method: 'DELETE',
      headers: { origin: 'http://localhost:3000' },
    })
    expect(delRes.status).toBe(200)
    expect((await delRes.json()).logo).toBeNull()
    expect(storage.deleted).toEqual([uploadedUrl])
    expect(repo.audits.at(-1)?.action).toBe('organization.logo_removed')
  })

  it('serves local dev logo route with nosniff and returns 404 when driver is vercel-blob', async () => {
    driver = 'local'
    storage = new MockStorage(false)
    const app = buildApp()

    const upRes = await app.request(makeUploadRequest(PNG_BYTES))
    expect(upRes.status).toBe(200)
    const localUrl = (await upRes.json()).logo as string
    expect(localUrl.startsWith(`${LOCAL_LOGO_PUBLIC_PREFIX}/org-a/logo-`)).toBe(true)

    const getRes = await app.request(localUrl)
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get('content-type')).toBe('image/png')
    expect(getRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(new Uint8Array(await getRes.arrayBuffer())).toEqual(PNG_BYTES)

    // Invalid filename rejected
    expect((await app.request(`${LOCAL_LOGO_PUBLIC_PREFIX}/org-a/evil.svg`)).status).toBe(404)

    // Disabled when driver is vercel-blob
    driver = 'vercel-blob'
    expect((await app.request(localUrl)).status).toBe(404)
  })
})
