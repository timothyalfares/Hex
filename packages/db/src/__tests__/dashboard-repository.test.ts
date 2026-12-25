import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../client'
import {
  DrizzleDashboardRepository,
  buildDashboardOverview,
} from '../repositories/dashboard-repository'

const NOW = new Date('2026-12-26T06:00:00Z')

describe('buildDashboardOverview', () => {
  it('marks brand-new workspaces with empty totals and zero queues', () => {
    const overview = buildDashboardOverview({
      defaultCurrency: 'AUD',
      hasLogo: false,
      hasBusinessProfile: false,
      stripeConnectActive: false,
      canRemindInvoices: true,
      now: NOW,
      clients: [],
      projects: [],
      milestones: [],
      changeOrders: [],
      invoices: [],
    })

    expect(overview.onboarding.isBrandNew).toBe(true)
    expect(overview.onboarding.firstProjectId).toBeNull()
    expect(overview.counts).toEqual({
      activeProjects: 0,
      awaitingSignOff: 0,
      unbilledApproved: 0,
      draftInvoices: 0,
      overdueInvoices: 0,
    })
    expect(overview.totals.collectedLast30DaysByCurrency).toEqual([])
    expect(overview.overdueAging.every((bucket) => bucket.count === 0)).toBe(true)
  })

  it('aggregates queues, multi-currency totals, AR aging, draft invoices, and exclusions accurately', () => {
    const overview = buildDashboardOverview({
      defaultCurrency: 'USD',
      hasLogo: true,
      hasBusinessProfile: true,
      stripeConnectActive: true,
      canRemindInvoices: true,
      now: NOW,
      clients: [
        { id: 'c-1', name: 'Acme Corp' },
        { id: 'c-2', name: 'Globex' },
      ],
      projects: [
        {
          id: 'p-1',
          title: 'Web Redesign',
          status: 'active',
          clientId: 'c-1',
          hasPortalLink: true,
        },
        {
          id: 'p-2',
          title: 'Legacy Site',
          status: 'archived',
          clientId: 'c-2',
          hasPortalLink: true,
        },
        {
          id: 'p-3',
          title: 'Audit',
          status: 'completed',
          clientId: 'c-2',
          hasPortalLink: true,
        },
      ],
      milestones: [
        // Active, awaiting sign-off (10 days -> warning)
        {
          id: 'ms-1',
          projectId: 'p-1',
          title: 'UI Wireframes',
          amountMinor: 200_000,
          currency: 'USD',
          status: 'ready_for_review',
          signedOffAt: null,
          billedInvoiceId: null,
          updatedAt: new Date('2026-12-16T06:00:00Z'),
        },
        // Archived, awaiting -> excluded
        {
          id: 'ms-2',
          projectId: 'p-2',
          title: 'Old MS',
          amountMinor: 999_000,
          currency: 'USD',
          status: 'ready_for_review',
          signedOffAt: null,
          billedInvoiceId: null,
          updatedAt: new Date('2026-12-01T06:00:00Z'),
        },
        // Signed off, unbilled, positive (15 days -> warning)
        {
          id: 'ms-3',
          projectId: 'p-1',
          title: 'Discovery',
          amountMinor: 150_000,
          currency: 'USD',
          status: 'signed_off',
          signedOffAt: new Date('2026-12-11T06:00:00Z'),
          billedInvoiceId: null,
          updatedAt: new Date('2026-12-11T06:00:00Z'),
        },
        // Signed off, already billed -> excluded from unbilled
        {
          id: 'ms-4',
          projectId: 'p-1',
          title: 'Kickoff',
          amountMinor: 100_000,
          currency: 'USD',
          status: 'signed_off',
          signedOffAt: new Date('2026-12-01T06:00:00Z'),
          billedInvoiceId: 'inv-paid-recent',
          updatedAt: new Date('2026-12-01T06:00:00Z'),
        },
        // Zero-dollar signed off -> excluded from unbilled
        {
          id: 'ms-5',
          projectId: 'p-1',
          title: 'Free QA',
          amountMinor: 0,
          currency: 'USD',
          status: 'signed_off',
          signedOffAt: new Date('2026-12-10T06:00:00Z'),
          billedInvoiceId: null,
          updatedAt: new Date('2026-12-10T06:00:00Z'),
        },
      ],
      changeOrders: [
        // Sent on active project (16 days -> critical)
        {
          id: 'co-1',
          projectId: 'p-1',
          title: 'Add SSO',
          amountDeltaMinor: 80_000,
          daysDelta: 4,
          currency: 'EUR',
          status: 'sent',
          sentAt: new Date('2026-12-10T06:00:00Z'),
          approvedAt: null,
          billedInvoiceId: null,
          updatedAt: new Date('2026-12-10T06:00:00Z'),
        },
        // Approved, unbilled, positive
        {
          id: 'co-2',
          projectId: 'p-1',
          title: 'Extra Page',
          amountDeltaMinor: 120_000,
          daysDelta: 2,
          currency: 'USD',
          status: 'approved',
          sentAt: new Date('2026-12-05T06:00:00Z'),
          approvedAt: new Date('2026-12-20T06:00:00Z'),
          billedInvoiceId: null,
          updatedAt: new Date('2026-12-20T06:00:00Z'),
        },
        // Approved scope reduction -> included in net CO total, excluded from unbilled
        {
          id: 'co-3',
          projectId: 'p-1',
          title: 'Drop Blog',
          amountDeltaMinor: -20_000,
          daysDelta: -2,
          currency: 'USD',
          status: 'approved',
          sentAt: new Date('2026-12-05T06:00:00Z'),
          approvedAt: new Date('2026-12-21T06:00:00Z'),
          billedInvoiceId: null,
          updatedAt: new Date('2026-12-21T06:00:00Z'),
        },
      ],
      invoices: [
        {
          id: 'inv-draft',
          projectId: 'p-1',
          clientId: 'c-1',
          invoiceNumber: 'INV-0001',
          status: 'draft',
          currency: 'USD',
          totalMinor: 50_000,
          dueDate: null,
          paidAt: null,
        },
        // Sent, past UTC due date -> overdue (10d -> days_1_30, remindable)
        {
          id: 'inv-overdue-1',
          projectId: 'p-1',
          clientId: 'c-1',
          invoiceNumber: 'INV-0002',
          status: 'sent',
          currency: 'USD',
          totalMinor: 300_000,
          dueDate: new Date('2026-12-16T00:00:00Z'),
          paidAt: null,
        },
        // Standalone overdue invoice (>30d -> critical, not remindable)
        {
          id: 'inv-overdue-2',
          projectId: null,
          clientId: 'c-2',
          invoiceNumber: 'INV-0003',
          status: 'overdue',
          currency: 'EUR',
          totalMinor: 90_000,
          dueDate: new Date('2026-11-10T00:00:00Z'),
          paidAt: null,
        },
        // Sent, not yet due -> outstanding only
        {
          id: 'inv-current',
          projectId: 'p-1',
          clientId: 'c-1',
          invoiceNumber: 'INV-0004',
          status: 'sent',
          currency: 'USD',
          totalMinor: 100_000,
          dueDate: new Date('2026-12-26T00:00:00Z'),
          paidAt: null,
        },
        // Paid within 30 days -> collected
        {
          id: 'inv-paid-recent',
          projectId: 'p-1',
          clientId: 'c-1',
          invoiceNumber: 'INV-0005',
          status: 'paid',
          currency: 'USD',
          totalMinor: 400_000,
          dueDate: new Date('2026-12-01T00:00:00Z'),
          paidAt: new Date('2026-12-05T00:00:00Z'),
        },
        // Paid > 30 days ago -> excluded from 30d collected
        {
          id: 'inv-paid-old',
          projectId: 'p-1',
          clientId: 'c-1',
          invoiceNumber: 'INV-0006',
          status: 'paid',
          currency: 'USD',
          totalMinor: 500_000,
          dueDate: new Date('2026-10-01T00:00:00Z'),
          paidAt: new Date('2026-10-15T00:00:00Z'),
        },
        // Void -> excluded everywhere
        {
          id: 'inv-void',
          projectId: 'p-1',
          clientId: 'c-1',
          invoiceNumber: 'INV-0007',
          status: 'void',
          currency: 'USD',
          totalMinor: 700_000,
          dueDate: new Date('2026-11-01T00:00:00Z'),
          paidAt: null,
        },
      ],
      reminderMaps: {
        milestones: new Map([['ms-1', new Date('2026-12-25T10:00:00Z')]]),
        changeOrders: new Map(),
        invoices: new Map([['inv-overdue-1', new Date('2026-12-24T10:00:00Z')]]),
      },
    })

    expect(overview.onboarding.isBrandNew).toBe(false)
    expect(overview.onboarding.hasSentOrApprovedItem).toBe(true)
    expect(overview.onboarding.firstProjectId).toBe('p-1')

    expect(overview.counts).toEqual({
      activeProjects: 1,
      awaitingSignOff: 2,
      unbilledApproved: 2,
      draftInvoices: 1,
      overdueInvoices: 2,
    })

    expect(overview.totals.awaitingSignOffByCurrency).toEqual([
      { currency: 'USD', amountMinor: 200_000 },
      { currency: 'EUR', amountMinor: 80_000 },
    ])
    expect(overview.totals.unbilledApprovedByCurrency).toEqual([
      { currency: 'USD', amountMinor: 270_000 },
    ])
    expect(overview.totals.draftInvoicesByCurrency).toEqual([
      { currency: 'USD', amountMinor: 50_000 },
    ])
    expect(overview.totals.overdueInvoicesByCurrency).toEqual([
      { currency: 'USD', amountMinor: 300_000 },
      { currency: 'EUR', amountMinor: 90_000 },
    ])
    expect(overview.totals.outstandingInvoicesByCurrency).toEqual([
      { currency: 'USD', amountMinor: 400_000 },
      { currency: 'EUR', amountMinor: 90_000 },
    ])
    expect(overview.totals.approvedChangeOrdersByCurrency).toEqual([
      { currency: 'USD', amountMinor: 100_000 },
    ])
    expect(overview.totals.collectedLast30DaysByCurrency).toEqual([
      { currency: 'USD', amountMinor: 400_000 },
    ])

    // Oldest awaiting sign-off first (co-1 Dec 10, then ms-1 Dec 16)
    expect(overview.queues.awaitingSignOff.map((item) => item.id)).toEqual(['co-1', 'ms-1'])
    expect(overview.queues.awaitingSignOff[0]?.severity).toBe('critical')
    expect(overview.queues.awaitingSignOff[1]?.lastRemindedAt).toBe('2026-12-25T10:00:00.000Z')

    // Oldest unbilled first (ms-3 Dec 11, then co-2 Dec 20)
    expect(overview.queues.unbilledApproved.map((item) => item.id)).toEqual(['ms-3', 'co-2'])
    expect(overview.queues.unbilledApproved[0]?.severity).toBe('warning')

    // Oldest overdue due date first (inv-overdue-2 Nov 10, then inv-overdue-1 Dec 16)
    expect(overview.queues.overdueInvoices.map((item) => item.id)).toEqual([
      'inv-overdue-2',
      'inv-overdue-1',
    ])
    expect(overview.queues.overdueInvoices[0]?.canRemind).toBe(false)
    expect(overview.queues.overdueInvoices[0]?.agingBucket).toBe('days_31_60')
    expect(overview.queues.overdueInvoices[1]?.canRemind).toBe(true)
    expect(overview.queues.overdueInvoices[1]?.lastRemindedAt).toBe('2026-12-24T10:00:00.000Z')
  })

  it('disables invoice reminders for non-admin members and caps queues at 20', () => {
    const milestones = Array.from({ length: 24 }, (_, idx) => ({
      id: `ms-${idx}`,
      projectId: 'p-1',
      title: `MS ${idx}`,
      amountMinor: 10_000,
      currency: 'USD' as const,
      status: 'ready_for_review' as const,
      signedOffAt: null,
      billedInvoiceId: null,
      updatedAt: new Date(NOW.getTime() - idx * 86_400_000),
    }))

    const overview = buildDashboardOverview({
      defaultCurrency: 'USD',
      hasLogo: false,
      hasBusinessProfile: false,
      stripeConnectActive: false,
      canRemindInvoices: false,
      now: NOW,
      clients: [{ id: 'c-1', name: 'Acme' }],
      projects: [
        { id: 'p-1', title: 'Site', status: 'active', clientId: 'c-1', hasPortalLink: true },
      ],
      milestones,
      changeOrders: [],
      invoices: [
        {
          id: 'inv-1',
          projectId: 'p-1',
          clientId: 'c-1',
          invoiceNumber: 'INV-1',
          status: 'overdue',
          currency: 'USD',
          totalMinor: 50_000,
          dueDate: new Date('2026-12-01T00:00:00Z'),
          paidAt: null,
        },
      ],
    })

    expect(overview.counts.awaitingSignOff).toBe(24)
    expect(overview.queues.awaitingSignOff).toHaveLength(20)
    expect(overview.totals.awaitingSignOffByCurrency).toEqual([
      { currency: 'USD', amountMinor: 240_000 },
    ])
    expect(overview.queues.overdueInvoices[0]?.canRemind).toBe(false)
  })
})

describe('DrizzleDashboardRepository', () => {
  it('short-circuits audit_log reminder lookups when no actionable items exist', async () => {
    const select = vi.fn(() => {
      const chain = Object.assign(Promise.resolve([]), {
        from: () => chain,
        where: () => chain,
        orderBy: async () => [],
        limit: async () => [],
      })
      return chain
    })

    const repo = new DrizzleDashboardRepository({ select } as unknown as Database)
    const result = await repo.getOverview('org-empty', { canRemindInvoices: true, now: NOW })

    expect(select).toHaveBeenCalledTimes(7)
    expect(result.onboarding.isBrandNew).toBe(true)
    expect(result.defaultCurrency).toBe('USD')
  })
})
