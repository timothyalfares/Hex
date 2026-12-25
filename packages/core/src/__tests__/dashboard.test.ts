import { describe, expect, it } from 'vitest'
import {
  DASHBOARD_COLLECTED_WINDOW_DAYS,
  DASHBOARD_QUEUE_LIMIT,
  DashboardOverviewSchema,
  buildDashboardOnboarding,
  buildOverdueAgingSummary,
  buildReceiptHref,
  capDashboardQueue,
  computeUtcCalendarDaysOverdue,
  computeWholeDaysSince,
  getCollectedWindowStart,
  getOverdueAgingBucket,
  getOverdueSeverity,
  getSignOffSeverity,
  getUnbilledSeverity,
  sumCurrencyTotals,
} from '../dashboard'

describe('@hex/core/dashboard', () => {
  it('sums currency totals strictly per ISO code with default currency first', () => {
    const result = sumCurrencyTotals(
      [
        { currency: 'EUR', amountMinor: 50_000 },
        { currency: 'USD', amountMinor: 120_000 },
        { currency: 'AUD', amountMinor: 80_000 },
        { currency: 'USD', amountMinor: 30_000 },
        { currency: 'GBP', amountMinor: 10_000 },
        { currency: 'GBP', amountMinor: -10_000 }, // cancels out to 0 -> omitted
        { currency: 'CAD', amountMinor: -25_000 }, // net negative change order kept
      ],
      'AUD',
    )

    expect(result).toEqual([
      { currency: 'AUD', amountMinor: 80_000 },
      { currency: 'CAD', amountMinor: -25_000 },
      { currency: 'EUR', amountMinor: 50_000 },
      { currency: 'USD', amountMinor: 150_000 },
    ])
  })

  it('rejects non-integer amounts when summing currency totals', () => {
    expect(() => sumCurrencyTotals([{ currency: 'USD', amountMinor: 10.5 }], 'USD')).toThrow()
  })

  it('computes elapsed days and UTC calendar overdue days accurately', () => {
    const now = new Date('2026-12-26T06:00:00Z')

    expect(computeWholeDaysSince(new Date('2026-12-26T05:00:00Z'), now)).toBe(0)
    expect(computeWholeDaysSince(new Date('2026-12-25T05:59:59Z'), now)).toBe(1)
    expect(computeWholeDaysSince(new Date('2026-12-27T00:00:00Z'), now)).toBe(0)

    expect(computeUtcCalendarDaysOverdue(null, now)).toBe(0)
    expect(computeUtcCalendarDaysOverdue(new Date('2026-12-26T23:59:59Z'), now)).toBe(0)
    expect(computeUtcCalendarDaysOverdue(new Date('2026-12-25T23:59:59Z'), now)).toBe(1)
    expect(computeUtcCalendarDaysOverdue(new Date('2026-11-26T00:00:00Z'), now)).toBe(30)
    expect(computeUtcCalendarDaysOverdue(new Date('2026-12-30T00:00:00Z'), now)).toBe(0)

    const windowStart = getCollectedWindowStart(now)
    expect(now.getTime() - windowStart.getTime()).toBe(
      DASHBOARD_COLLECTED_WINDOW_DAYS * 24 * 60 * 60 * 1000,
    )
  })

  it('maps aging thresholds and overdue AR buckets consistently', () => {
    expect(getSignOffSeverity(6)).toBe('normal')
    expect(getSignOffSeverity(7)).toBe('warning')
    expect(getSignOffSeverity(14)).toBe('critical')

    expect(getUnbilledSeverity(13)).toBe('normal')
    expect(getUnbilledSeverity(14)).toBe('warning')
    expect(getUnbilledSeverity(30)).toBe('critical')

    expect(getOverdueAgingBucket(0)).toBe('days_1_30')
    expect(getOverdueAgingBucket(30)).toBe('days_1_30')
    expect(getOverdueAgingBucket(31)).toBe('days_31_60')
    expect(getOverdueAgingBucket(60)).toBe('days_31_60')
    expect(getOverdueAgingBucket(61)).toBe('days_61_plus')

    expect(getOverdueSeverity(0)).toBe('normal')
    expect(getOverdueSeverity(1)).toBe('warning')
    expect(getOverdueSeverity(30)).toBe('warning')
    expect(getOverdueSeverity(31)).toBe('critical')
  })

  it('builds overdue aging summaries in fixed bucket order per currency', () => {
    const summary = buildOverdueAgingSummary(
      [
        { currency: 'USD', totalMinor: 100_000, daysOverdue: 10 },
        { currency: 'AUD', totalMinor: 50_000, daysOverdue: 20 },
        { currency: 'USD', totalMinor: 250_000, daysOverdue: 45 },
        { currency: 'USD', totalMinor: 90_000, daysOverdue: 75 },
      ],
      'AUD',
    )

    expect(summary).toEqual([
      {
        bucket: 'days_1_30',
        count: 2,
        totalsByCurrency: [
          { currency: 'AUD', amountMinor: 50_000 },
          { currency: 'USD', amountMinor: 100_000 },
        ],
      },
      {
        bucket: 'days_31_60',
        count: 1,
        totalsByCurrency: [{ currency: 'USD', amountMinor: 250_000 }],
      },
      {
        bucket: 'days_61_plus',
        count: 1,
        totalsByCurrency: [{ currency: 'USD', amountMinor: 90_000 }],
      },
    ])
  })

  it('builds onboarding summary, receipt href, queue cap, and validates overview schema', () => {
    const brandNew = buildDashboardOnboarding({
      clientCount: 0,
      projectCount: 0,
      milestoneCount: 0,
      invoiceCount: 0,
      hasSentOrApprovedItem: false,
      hasBusinessProfile: false,
      hasLogo: false,
      stripeConnectActive: false,
      firstProjectId: null,
    })
    expect(brandNew.isBrandNew).toBe(true)

    const active = buildDashboardOnboarding({
      clientCount: 1,
      projectCount: 1,
      milestoneCount: 2,
      invoiceCount: 0,
      hasSentOrApprovedItem: true,
      hasBusinessProfile: true,
      hasLogo: false,
      stripeConnectActive: false,
      firstProjectId: 'proj-1',
    })
    expect(active.isBrandNew).toBe(false)

    expect(buildReceiptHref('proj-1', 'change_order', 'co-1')).toBe(
      '/dashboard/projects/proj-1/receipts/change-order/co-1',
    )
    expect(capDashboardQueue(Array.from({ length: 25 }, (_, i) => i))).toHaveLength(
      DASHBOARD_QUEUE_LIMIT,
    )

    const parsed = DashboardOverviewSchema.parse({
      generatedAt: '2026-12-26T06:00:00.000Z',
      defaultCurrency: 'USD',
      canRemindInvoices: true,
      onboarding: active,
      counts: {
        activeProjects: 1,
        awaitingSignOff: 1,
        unbilledApproved: 1,
        draftInvoices: 0,
        overdueInvoices: 0,
      },
      totals: {
        awaitingSignOffByCurrency: [{ currency: 'USD', amountMinor: 100_000 }],
        unbilledApprovedByCurrency: [{ currency: 'USD', amountMinor: 50_000 }],
        draftInvoicesByCurrency: [],
        overdueInvoicesByCurrency: [],
        outstandingInvoicesByCurrency: [],
        approvedChangeOrdersByCurrency: [{ currency: 'USD', amountMinor: 50_000 }],
        collectedLast30DaysByCurrency: [],
      },
      overdueAging: buildOverdueAgingSummary([], 'USD'),
      queues: {
        awaitingSignOff: [
          {
            kind: 'milestone',
            id: 'ms-1',
            projectId: 'proj-1',
            projectTitle: 'Website Redesign',
            clientName: 'Acme Corp',
            title: 'Homepage Design',
            amountMinor: 100_000,
            daysDelta: null,
            currency: 'USD',
            waitingSince: '2026-12-18T00:00:00.000Z',
            ageDays: 8,
            severity: 'warning',
            lastRemindedAt: null,
            canRemind: true,
          },
        ],
        unbilledApproved: [
          {
            kind: 'change_order',
            id: 'co-1',
            projectId: 'proj-1',
            projectTitle: 'Website Redesign',
            clientName: 'Acme Corp',
            title: 'Extra Landing Page',
            amountMinor: 50_000,
            currency: 'USD',
            approvedAt: '2026-12-20T00:00:00.000Z',
            ageDays: 6,
            severity: 'normal',
            receiptHref: buildReceiptHref('proj-1', 'change_order', 'co-1'),
          },
        ],
        overdueInvoices: [],
      },
    })

    expect(parsed.counts.awaitingSignOff).toBe(1)
  })
})
