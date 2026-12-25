import { z } from 'zod'
import { type CurrencyCode, CurrencyCodeSchema, addMoney, assertMinorUnits, money } from './money'

/** Maximum number of rows returned per dashboard action queue. */
export const DASHBOARD_QUEUE_LIMIT = 20

/** Days waiting on client sign-off before warning / critical emphasis. */
export const DASHBOARD_SIGN_OFF_WARNING_DAYS = 7
export const DASHBOARD_SIGN_OFF_CRITICAL_DAYS = 14

/** Days approved but unbilled before warning / critical emphasis. */
export const DASHBOARD_UNBILLED_WARNING_DAYS = 14
export const DASHBOARD_UNBILLED_CRITICAL_DAYS = 30

/** Days overdue before an invoice is flagged as critical AR risk. */
export const DASHBOARD_OVERDUE_CRITICAL_DAYS = 30

/** Trailing window for cash collected KPI. */
export const DASHBOARD_COLLECTED_WINDOW_DAYS = 30

const MS_PER_DAY = 24 * 60 * 60 * 1000

export const CurrencyTotalSchema = z.object({
  currency: CurrencyCodeSchema,
  amountMinor: z.number().int().safe(),
})
export type CurrencyTotal = z.infer<typeof CurrencyTotalSchema>

export const AgingSeveritySchema = z.enum(['normal', 'warning', 'critical'])
export type AgingSeverity = z.infer<typeof AgingSeveritySchema>

export const OverdueAgingBucketSchema = z.enum(['days_1_30', 'days_31_60', 'days_61_plus'])
export type OverdueAgingBucket = z.infer<typeof OverdueAgingBucketSchema>

export const OVERDUE_AGING_BUCKET_ORDER: readonly OverdueAgingBucket[] = [
  'days_1_30',
  'days_31_60',
  'days_61_plus',
]

export const OverdueAgingSummarySchema = z.object({
  bucket: OverdueAgingBucketSchema,
  count: z.number().int().nonnegative(),
  totalsByCurrency: z.array(CurrencyTotalSchema),
})
export type OverdueAgingSummary = z.infer<typeof OverdueAgingSummarySchema>

export const DashboardOnboardingSchema = z.object({
  clientCount: z.number().int().nonnegative(),
  projectCount: z.number().int().nonnegative(),
  milestoneCount: z.number().int().nonnegative(),
  invoiceCount: z.number().int().nonnegative(),
  hasSentOrApprovedItem: z.boolean(),
  hasBusinessProfile: z.boolean(),
  hasLogo: z.boolean(),
  stripeConnectActive: z.boolean(),
  firstProjectId: z.string().nullable(),
  isBrandNew: z.boolean(),
})
export type DashboardOnboarding = z.infer<typeof DashboardOnboardingSchema>

export const DashboardAwaitingItemSchema = z.object({
  kind: z.enum(['milestone', 'change_order']),
  id: z.string(),
  projectId: z.string(),
  projectTitle: z.string(),
  clientName: z.string(),
  title: z.string(),
  amountMinor: z.number().int().safe(),
  daysDelta: z.number().int().nullable(),
  currency: CurrencyCodeSchema,
  waitingSince: z.string(),
  ageDays: z.number().int().nonnegative(),
  severity: AgingSeveritySchema,
  lastRemindedAt: z.string().nullable(),
  canRemind: z.boolean(),
})
export type DashboardAwaitingItem = z.infer<typeof DashboardAwaitingItemSchema>

export const DashboardUnbilledItemSchema = z.object({
  kind: z.enum(['milestone', 'change_order']),
  id: z.string(),
  projectId: z.string(),
  projectTitle: z.string(),
  clientName: z.string(),
  title: z.string(),
  amountMinor: z.number().int().positive(),
  currency: CurrencyCodeSchema,
  approvedAt: z.string(),
  ageDays: z.number().int().nonnegative(),
  severity: AgingSeveritySchema,
  receiptHref: z.string(),
})
export type DashboardUnbilledItem = z.infer<typeof DashboardUnbilledItemSchema>

export const DashboardOverdueInvoiceSchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  projectTitle: z.string().nullable(),
  clientName: z.string(),
  invoiceNumber: z.string(),
  totalMinor: z.number().int().nonnegative(),
  currency: CurrencyCodeSchema,
  dueDate: z.string().nullable(),
  daysOverdue: z.number().int().nonnegative(),
  agingBucket: OverdueAgingBucketSchema,
  severity: AgingSeveritySchema,
  lastRemindedAt: z.string().nullable(),
  canRemind: z.boolean(),
})
export type DashboardOverdueInvoice = z.infer<typeof DashboardOverdueInvoiceSchema>

export const DashboardOverviewSchema = z.object({
  generatedAt: z.string(),
  defaultCurrency: CurrencyCodeSchema,
  canRemindInvoices: z.boolean(),
  onboarding: DashboardOnboardingSchema,
  counts: z.object({
    activeProjects: z.number().int().nonnegative(),
    awaitingSignOff: z.number().int().nonnegative(),
    unbilledApproved: z.number().int().nonnegative(),
    draftInvoices: z.number().int().nonnegative(),
    overdueInvoices: z.number().int().nonnegative(),
  }),
  totals: z.object({
    awaitingSignOffByCurrency: z.array(CurrencyTotalSchema),
    unbilledApprovedByCurrency: z.array(CurrencyTotalSchema),
    draftInvoicesByCurrency: z.array(CurrencyTotalSchema),
    overdueInvoicesByCurrency: z.array(CurrencyTotalSchema),
    outstandingInvoicesByCurrency: z.array(CurrencyTotalSchema),
    approvedChangeOrdersByCurrency: z.array(CurrencyTotalSchema),
    collectedLast30DaysByCurrency: z.array(CurrencyTotalSchema),
  }),
  overdueAging: z.array(OverdueAgingSummarySchema),
  queues: z.object({
    awaitingSignOff: z.array(DashboardAwaitingItemSchema),
    unbilledApproved: z.array(DashboardUnbilledItemSchema),
    overdueInvoices: z.array(DashboardOverdueInvoiceSchema),
  }),
})
export type DashboardOverview = z.infer<typeof DashboardOverviewSchema>

/**
 * Computes elapsed whole 24-hour periods from `from` to `now`, clamped at 0.
 */
export function computeWholeDaysSince(from: Date, now: Date = new Date()): number {
  const diffMs = now.getTime() - from.getTime()
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0
  return Math.floor(diffMs / MS_PER_DAY)
}

function toUtcMidnightMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}

/**
 * Computes UTC calendar days past `dueDate` (matches `isInvoiceOverdueAt` date comparison).
 * Returns 0 if `dueDate` is null, today, or in the future.
 */
export function computeUtcCalendarDaysOverdue(
  dueDate: Date | null,
  now: Date = new Date(),
): number {
  if (!dueDate) return 0
  const diffMs = toUtcMidnightMs(now) - toUtcMidnightMs(dueDate)
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0
  return Math.floor(diffMs / MS_PER_DAY)
}

export function getSignOffSeverity(ageDays: number): AgingSeverity {
  if (ageDays >= DASHBOARD_SIGN_OFF_CRITICAL_DAYS) return 'critical'
  if (ageDays >= DASHBOARD_SIGN_OFF_WARNING_DAYS) return 'warning'
  return 'normal'
}

export function getUnbilledSeverity(ageDays: number): AgingSeverity {
  if (ageDays >= DASHBOARD_UNBILLED_CRITICAL_DAYS) return 'critical'
  if (ageDays >= DASHBOARD_UNBILLED_WARNING_DAYS) return 'warning'
  return 'normal'
}

export function getOverdueAgingBucket(daysOverdue: number): OverdueAgingBucket {
  if (daysOverdue > 60) return 'days_61_plus'
  if (daysOverdue > 30) return 'days_31_60'
  return 'days_1_30'
}

export function getOverdueSeverity(daysOverdue: number): AgingSeverity {
  if (daysOverdue > DASHBOARD_OVERDUE_CRITICAL_DAYS) return 'critical'
  if (daysOverdue >= 1) return 'warning'
  return 'normal'
}

/**
 * Aggregates integer minor-unit amounts strictly per ISO currency code.
 * Zero-sum currency buckets are omitted; results sort `defaultCurrency` first, then alphabetical.
 */
export function sumCurrencyTotals(
  entries: readonly CurrencyTotal[],
  defaultCurrency: CurrencyCode,
): CurrencyTotal[] {
  const totals = new Map<CurrencyCode, number>()

  for (const entry of entries) {
    assertMinorUnits(entry.amountMinor, 'amountMinor')
    const current = totals.get(entry.currency)
    const next =
      current === undefined
        ? money(entry.amountMinor, entry.currency)
        : addMoney(money(current, entry.currency), money(entry.amountMinor, entry.currency))
    totals.set(entry.currency, next.amountMinor)
  }

  return Array.from(totals.entries())
    .filter(([, amountMinor]) => amountMinor !== 0)
    .map(([currency, amountMinor]) => ({ currency, amountMinor }))
    .sort((a, b) => {
      if (a.currency === defaultCurrency && b.currency !== defaultCurrency) return -1
      if (b.currency === defaultCurrency && a.currency !== defaultCurrency) return 1
      return a.currency.localeCompare(b.currency)
    })
}

export function buildOverdueAgingSummary(
  items: readonly { currency: CurrencyCode; totalMinor: number; daysOverdue: number }[],
  defaultCurrency: CurrencyCode,
): OverdueAgingSummary[] {
  const grouped = new Map<OverdueAgingBucket, { count: number; entries: CurrencyTotal[] }>()
  for (const bucket of OVERDUE_AGING_BUCKET_ORDER) {
    grouped.set(bucket, { count: 0, entries: [] })
  }

  for (const item of items) {
    assertMinorUnits(item.totalMinor, 'totalMinor')
    const bucket = getOverdueAgingBucket(item.daysOverdue)
    const state = grouped.get(bucket)
    if (!state) continue
    state.count += 1
    state.entries.push({ currency: item.currency, amountMinor: item.totalMinor })
  }

  return OVERDUE_AGING_BUCKET_ORDER.map((bucket) => {
    const state = grouped.get(bucket) ?? { count: 0, entries: [] }
    return {
      bucket,
      count: state.count,
      totalsByCurrency: sumCurrencyTotals(state.entries, defaultCurrency),
    }
  })
}

export function buildReceiptHref(
  projectId: string,
  kind: 'milestone' | 'change_order',
  itemId: string,
): string {
  const segment = kind === 'change_order' ? 'change-order' : 'milestone'
  return `/dashboard/projects/${encodeURIComponent(projectId)}/receipts/${segment}/${encodeURIComponent(itemId)}`
}

export function buildDashboardOnboarding(input: {
  clientCount: number
  projectCount: number
  milestoneCount: number
  invoiceCount: number
  hasSentOrApprovedItem: boolean
  hasBusinessProfile: boolean
  hasLogo: boolean
  stripeConnectActive: boolean
  firstProjectId: string | null
}): DashboardOnboarding {
  return {
    ...input,
    isBrandNew: input.projectCount === 0 && input.invoiceCount === 0,
  }
}

export function getCollectedWindowStart(now: Date = new Date()): Date {
  return new Date(now.getTime() - DASHBOARD_COLLECTED_WINDOW_DAYS * MS_PER_DAY)
}

export function capDashboardQueue<T>(items: readonly T[], limit = DASHBOARD_QUEUE_LIMIT): T[] {
  return items.slice(0, Math.max(0, limit))
}
