import { DashboardOverviewSchema } from '@hex/core/dashboard'
import { type DashboardRepository, buildDashboardOverview } from '@hex/db'
import { describe, expect, it, vi } from 'vitest'
import { createApiApp } from '../app'

const ORG_ID = 'org-dashboard-1'
const NOW = new Date('2026-12-26T06:00:00Z')

function makeTenant(roles: string[]) {
  return {
    status: 'ok' as const,
    tenant: {
      userId: 'user-1',
      userName: 'Alex Studio',
      userEmail: 'alex@studio.test',
      userEmailVerified: true,
      organizationId: ORG_ID,
      organization: {
        id: ORG_ID,
        name: 'Northstar Studio',
        slug: 'northstar',
        logo: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      roles,
    },
  }
}

function makeFakeOverview(canRemindInvoices: boolean) {
  return buildDashboardOverview({
    defaultCurrency: 'USD',
    hasLogo: false,
    hasBusinessProfile: true,
    stripeConnectActive: false,
    canRemindInvoices,
    now: NOW,
    clients: [{ id: 'c-1', name: 'Acme Corp' }],
    projects: [
      { id: 'p-1', title: 'Brand Site', status: 'active', clientId: 'c-1', hasPortalLink: true },
    ],
    milestones: [
      {
        id: 'ms-1',
        projectId: 'p-1',
        title: 'Homepage UI',
        amountMinor: 250_000,
        currency: 'USD',
        status: 'ready_for_review',
        signedOffAt: null,
        billedInvoiceId: null,
        updatedAt: new Date('2026-12-18T06:00:00Z'),
      },
    ],
    changeOrders: [],
    invoices: [
      {
        id: 'inv-1',
        projectId: 'p-1',
        clientId: 'c-1',
        invoiceNumber: 'INV-0001',
        status: 'overdue',
        currency: 'USD',
        totalMinor: 150_000,
        dueDate: new Date('2026-12-10T00:00:00Z'),
        paidAt: null,
      },
    ],
  })
}

describe('GET /api/v1/dashboard/overview', () => {
  it('returns 401 when unauthenticated', async () => {
    const getOverview = vi.fn()
    const app = createApiApp({
      resolveTenant: async () => ({ status: 'unauthenticated' }),
      dashboardRepo: () => ({ getOverview }) as DashboardRepository,
    })

    const res = await app.request('/api/v1/dashboard/overview')
    expect(res.status).toBe(401)
    expect(getOverview).not.toHaveBeenCalled()
  })

  it('returns overview with no-store header and enables invoice reminders for owners/admins', async () => {
    const getOverview = vi.fn(async (_orgId: string, opts: { canRemindInvoices: boolean }) =>
      makeFakeOverview(opts.canRemindInvoices),
    )
    const app = createApiApp({
      resolveTenant: async () => makeTenant(['owner']),
      dashboardRepo: () => ({ getOverview }),
    })

    const res = await app.request('/api/v1/dashboard/overview')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(getOverview).toHaveBeenCalledWith(ORG_ID, { canRemindInvoices: true })

    const rawText = await res.text()
    expect(rawText).not.toContain('portalToken')
    expect(rawText).not.toContain('@')

    const parsed = DashboardOverviewSchema.parse(JSON.parse(rawText))
    expect(parsed.canRemindInvoices).toBe(true)
    expect(parsed.queues.overdueInvoices[0]?.canRemind).toBe(true)
    expect(parsed.counts.awaitingSignOff).toBe(1)
    expect(parsed.counts.overdueInvoices).toBe(1)
  })

  it('allows workspace members to read overview with canRemindInvoices=false', async () => {
    const getOverview = vi.fn(async (_orgId: string, opts: { canRemindInvoices: boolean }) =>
      makeFakeOverview(opts.canRemindInvoices),
    )
    const app = createApiApp({
      resolveTenant: async () => makeTenant(['member']),
      dashboardRepo: () => ({ getOverview }),
    })

    const res = await app.request('/api/v1/dashboard/overview')
    expect(res.status).toBe(200)
    expect(getOverview).toHaveBeenCalledWith(ORG_ID, { canRemindInvoices: false })

    const parsed = DashboardOverviewSchema.parse(await res.json())
    expect(parsed.canRemindInvoices).toBe(false)
    expect(parsed.queues.overdueInvoices[0]?.canRemind).toBe(false)
  })
})
