import { randomUUID } from 'node:crypto'
import { InvalidStateTransitionError } from '@hex/core/states'
import {
  type ChangeOrderRepository,
  type ClientRepository,
  type InvoiceItemRecord,
  type InvoiceRecord,
  type InvoiceRepository,
  type MilestoneRepository,
  type PaymentRecord,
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

function makeInvoiceRecord(overrides?: Partial<InvoiceRecord>): InvoiceRecord {
  const now = new Date('2026-01-01T00:00:00Z')
  return {
    id: randomUUID(),
    organizationId: 'org-a',
    projectId: randomUUID(),
    clientId: randomUUID(),
    invoiceNumber: 'INV-0001',
    status: 'draft',
    currency: 'AUD',
    subtotalMinor: 150_000,
    taxRateBps: 1000,
    taxMinor: 15_000,
    totalMinor: 165_000,
    notes: null,
    dueDate: null,
    issuedAt: null,
    paidAt: null,
    voidedAt: null,
    pdfStorageKey: null,
    issuerSnapshot: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function makePaymentRecord(invoiceId: string): PaymentRecord {
  const now = new Date('2026-01-02T00:00:00Z')
  return {
    id: randomUUID(),
    organizationId: 'org-a',
    invoiceId,
    idempotencyKey: `manual:${invoiceId}:1`,
    provider: 'manual',
    providerRef: 'WIRE-123',
    amountMinor: 165_000,
    currency: 'AUD',
    status: 'succeeded',
    receivedAt: now,
    createdAt: now,
  }
}

function createMockInvoiceRepo() {
  return {
    list: vi.fn<InvoiceRepository['list']>(),
    findDetailById: vi.fn<InvoiceRepository['findDetailById']>(),
    createFromProject: vi.fn<InvoiceRepository['createFromProject']>(),
    issue: vi.fn<InvoiceRepository['issue']>(),
    markPaid: vi.fn<InvoiceRepository['markPaid']>(),
    voidInvoice: vi.fn<InvoiceRepository['voidInvoice']>(),
    listForCsv: vi.fn<InvoiceRepository['listForCsv']>(),
  } satisfies InvoiceRepository
}

describe('Hono /api/v1/invoices* routes', () => {
  let repo: ReturnType<typeof createMockInvoiceRepo>
  let resolution: TenantResolution

  beforeEach(() => {
    repo = createMockInvoiceRepo()
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
  })

  function buildApp() {
    return createApiApp({
      resolveTenant: async () => resolution,
      clientRepo: () => ({}) as ClientRepository,
      workspaceRepo: () => ({}) as WorkspaceRepository,
      projectRepo: () => ({}) as ProjectRepository,
      milestoneRepo: () => ({}) as MilestoneRepository,
      changeOrderRepo: () => ({}) as ChangeOrderRepository,
      invoiceRepo: () => repo,
      portalRepo: () => ({}) as PortalRepository,
      billingRepo: () => makeActiveTrialBillingRepo(),
      trustedOrigins: ['http://localhost:3000'],
    })
  }

  it('blocks unauthenticated and cross-origin requests', async () => {
    const app = buildApp()
    resolution = { status: 'unauthenticated' }
    const unauth = await app.request('/api/v1/invoices')
    expect(unauth.status).toBe(401)
    expect((await unauth.json()).error.code).toBe('UNAUTHORIZED')

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    const csrf = await app.request(`/api/v1/invoices/${randomUUID()}/issue`, {
      method: 'POST',
      headers: { origin: 'https://evil.example.com' },
    })
    expect(csrf.status).toBe(403)
    expect((await csrf.json()).error.code).toBe('CSRF_FORBIDDEN')
    expect(repo.issue).not.toHaveBeenCalled()
  })

  it('GET /invoices and GET /invoices/:id validate params and scope by organizationId', async () => {
    const app = buildApp()

    const badQuery = await app.request('/api/v1/invoices?status=bogus')
    expect(badQuery.status).toBe(400)
    expect((await badQuery.json()).error.code).toBe('VALIDATION_ERROR')

    repo.list.mockResolvedValueOnce({ invoices: [], totalCount: 0 })
    const listRes = await app.request('/api/v1/invoices?status=sent&limit=20&offset=0')
    expect(listRes.status).toBe(200)
    expect(repo.list).toHaveBeenCalledWith('org-a', {
      status: 'sent',
      limit: 20,
      offset: 0,
    })

    const badId = await app.request('/api/v1/invoices/not-a-uuid')
    expect(badId.status).toBe(400)

    const inv = makeInvoiceRecord()
    repo.findDetailById.mockResolvedValueOnce(null)
    expect((await app.request(`/api/v1/invoices/${inv.id}`)).status).toBe(404)

    repo.findDetailById.mockResolvedValueOnce({
      invoice: inv,
      client: { id: inv.clientId, name: 'Jane', email: 'jane@acme.test', company: 'Acme' },
      project: { id: inv.projectId as string, title: 'Website', portalToken: 'a'.repeat(43) },
      items: [],
      payments: [],
      ledgerEntries: [],
    })
    const ok = await app.request(`/api/v1/invoices/${inv.id}`)
    expect(ok.status).toBe(200)
    expect((await ok.json()).invoice.invoiceNumber).toBe('INV-0001')
  })

  it('POST /projects/:id/invoices allows admins, validates strictly, and maps 409 conflicts', async () => {
    const app = buildApp()
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin']) }
    const projectId = randomUUID()
    const milestoneId = randomUUID()
    const path = `/api/v1/projects/${projectId}/invoices`

    for (const payload of [
      { milestoneIds: [], changeOrderIds: [] },
      { milestoneIds: [milestoneId, milestoneId] },
      { milestoneIds: [milestoneId], extra: true },
    ]) {
      const invalid = await app.request(path, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: JSON.stringify(payload),
      })
      expect(invalid.status).toBe(400)
      expect((await invalid.json()).error.code).toBe('VALIDATION_ERROR')
    }
    expect(repo.createFromProject).not.toHaveBeenCalled()

    const inv = makeInvoiceRecord({ projectId })
    const item: InvoiceItemRecord = {
      id: randomUUID(),
      invoiceId: inv.id,
      sourceType: 'milestone',
      sourceId: milestoneId,
      description: 'Discovery',
      quantity: 1,
      unitPriceMinor: 150_000,
      lineTotalMinor: 150_000,
      sortOrder: 0,
    }
    repo.createFromProject.mockResolvedValueOnce({ invoice: inv, items: [item] })

    const created = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ milestoneIds: [milestoneId], changeOrderIds: [] }),
    })
    expect(created.status).toBe(201)
    expect((await created.json()).invoice.id).toBe(inv.id)

    repo.createFromProject.mockRejectedValueOnce(
      new RepoError(409, 'ALREADY_BILLED', 'Milestone is already linked to an invoice.'),
    )
    const dup = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ milestoneIds: [milestoneId] }),
    })
    expect(dup.status).toBe(409)
    expect((await dup.json()).error.code).toBe('ALREADY_BILLED')

    repo.createFromProject.mockRejectedValueOnce(
      new RepoError(409, 'INVOICE_TOTAL_NEGATIVE', 'Invoice subtotal cannot be negative.'),
    )
    const neg = await app.request(path, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ milestoneIds: [milestoneId] }),
    })
    expect(neg.status).toBe(409)
    expect((await neg.json()).error.code).toBe('INVOICE_TOTAL_NEGATIVE')
  })

  it('enforces admin RBAC before UUID parse on create, issue, mark-paid, and void routes', async () => {
    const app = buildApp()
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }

    const createRes = await app.request('/api/v1/projects/not-a-uuid/invoices', {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: '{}',
    })
    expect(createRes.status).toBe(403)
    expect((await createRes.json()).error.code).toBe('FORBIDDEN_ROLE')
    expect(repo.createFromProject).not.toHaveBeenCalled()

    for (const action of ['issue', 'mark-paid', 'void']) {
      const res = await app.request(`/api/v1/invoices/not-a-uuid/${action}`, {
        method: 'POST',
        headers: ORIGIN_HEADERS,
        body: '{}',
      })
      expect(res.status).toBe(403)
      expect((await res.json()).error.code).toBe('FORBIDDEN_ROLE')
    }
    expect(repo.issue).not.toHaveBeenCalled()
    expect(repo.markPaid).not.toHaveBeenCalled()
    expect(repo.voidInvoice).not.toHaveBeenCalled()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['admin']) }
    const inv = makeInvoiceRecord({ status: 'sent', issuedAt: new Date('2026-01-01T00:00:00Z') })
    repo.issue.mockResolvedValueOnce(inv)
    expect(
      (
        await app.request(`/api/v1/invoices/${inv.id}/issue`, {
          method: 'POST',
          headers: ORIGIN_HEADERS,
        })
      ).status,
    ).toBe(200)

    const paid = makeInvoiceRecord({ ...inv, status: 'paid', paidAt: new Date('2026-01-02Z') })
    repo.markPaid.mockResolvedValueOnce({ invoice: paid, payment: makePaymentRecord(inv.id) })
    const paidRes = await app.request(`/api/v1/invoices/${inv.id}/mark-paid`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
      body: JSON.stringify({ reference: '  WIRE-123  ' }),
    })
    expect(paidRes.status).toBe(200)
    expect(repo.markPaid).toHaveBeenCalledWith('org-a', inv.id, 'user-org-a', {
      reference: 'WIRE-123',
    })

    repo.voidInvoice.mockRejectedValueOnce(
      new InvalidStateTransitionError('invoice', 'paid', 'void'),
    )
    const badVoid = await app.request(`/api/v1/invoices/${inv.id}/void`, {
      method: 'POST',
      headers: ORIGIN_HEADERS,
    })
    expect(badVoid.status).toBe(409)
    expect((await badVoid.json()).error.code).toBe('INVALID_STATE_TRANSITION')
  })

  it('GET /invoices/export.csv restricts to admin and returns formula-safe CSV with no-store', async () => {
    const app = buildApp()
    resolution = { status: 'ok', tenant: makeTenant('org-a', ['member']) }
    const forbidden = await app.request('/api/v1/invoices/export.csv')
    expect(forbidden.status).toBe(403)
    expect((await forbidden.json()).error.code).toBe('FORBIDDEN_ROLE')
    expect(repo.listForCsv).not.toHaveBeenCalled()

    resolution = { status: 'ok', tenant: makeTenant('org-a', ['owner']) }
    repo.listForCsv.mockResolvedValueOnce([
      {
        invoiceNumber: 'INV-0001',
        status: 'sent',
        clientName: '=cmd|calc',
        projectTitle: 'Website',
        currency: 'AUD',
        subtotalMinor: 100_000,
        taxRateBps: 1000,
        taxMinor: 10_000,
        totalMinor: 110_000,
        dueDate: null,
        issuedAt: new Date('2026-01-01T00:00:00Z'),
        paidAt: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    ])

    const ok = await app.request('/api/v1/invoices/export.csv')
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff')
    const csv = await ok.text()
    expect(csv).toContain("INV-0001,sent,'=cmd|calc,Website,AUD,1000.00,10.00%,100.00,1100.00")
  })
})
