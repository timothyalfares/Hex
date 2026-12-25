import {
  type CurrencyTotal,
  DASHBOARD_QUEUE_LIMIT,
  type DashboardAwaitingItem,
  type DashboardOverdueInvoice,
  type DashboardOverview,
  type DashboardUnbilledItem,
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
} from '@hex/core/dashboard'
import type { CurrencyCode } from '@hex/core/money'
import {
  canRemindChangeOrder,
  canRemindInvoice,
  canRemindMilestone,
  isInvoiceOverdueAt,
} from '@hex/core/reminders'
import type {
  ChangeOrderStatus,
  InvoiceStatus,
  MilestoneStatus,
  ProjectStatus,
} from '@hex/core/states'
import { asc, eq, sql } from 'drizzle-orm'
import type { Database } from '../client'
import {
  changeOrder,
  client,
  invoice,
  milestone,
  organization,
  project,
  workspaceSettings,
} from '../schema'
import { queryLatestReminderMap } from './reminder-repository'

export interface DashboardOverviewOptions {
  canRemindInvoices: boolean
  now?: Date
}

export interface DashboardRepository {
  getOverview(organizationId: string, options: DashboardOverviewOptions): Promise<DashboardOverview>
}

export interface DashboardSnapshotProject {
  id: string
  title: string
  status: ProjectStatus
  clientId: string
  hasPortalLink: boolean
}

export interface DashboardSnapshotClient {
  id: string
  name: string
}

export interface DashboardSnapshotMilestone {
  id: string
  projectId: string
  title: string
  amountMinor: number
  currency: CurrencyCode
  status: MilestoneStatus
  signedOffAt: Date | null
  billedInvoiceId: string | null
  updatedAt: Date
}

export interface DashboardSnapshotChangeOrder {
  id: string
  projectId: string
  title: string
  amountDeltaMinor: number
  daysDelta: number
  currency: CurrencyCode
  status: ChangeOrderStatus
  sentAt: Date | null
  approvedAt: Date | null
  billedInvoiceId: string | null
  updatedAt: Date
}

export interface DashboardSnapshotInvoice {
  id: string
  projectId: string | null
  clientId: string
  invoiceNumber: string
  status: InvoiceStatus
  currency: CurrencyCode
  totalMinor: number
  dueDate: Date | null
  paidAt: Date | null
}

export interface DashboardSnapshotInput {
  defaultCurrency: CurrencyCode
  hasLogo: boolean
  hasBusinessProfile: boolean
  stripeConnectActive: boolean
  canRemindInvoices: boolean
  now: Date
  clients: readonly DashboardSnapshotClient[]
  projects: readonly DashboardSnapshotProject[]
  milestones: readonly DashboardSnapshotMilestone[]
  changeOrders: readonly DashboardSnapshotChangeOrder[]
  invoices: readonly DashboardSnapshotInvoice[]
  reminderMaps?: {
    milestones: ReadonlyMap<string, Date>
    changeOrders: ReadonlyMap<string, Date>
    invoices: ReadonlyMap<string, Date>
  }
}

interface PendingAwaitingCandidate extends DashboardAwaitingItem {
  waitingSinceMs: number
}

interface PendingUnbilledCandidate extends DashboardUnbilledItem {
  approvedAtMs: number
}

interface PendingOverdueCandidate extends DashboardOverdueInvoice {
  dueDateMs: number
}

/**
 * Pure snapshot aggregator used by `DrizzleDashboardRepository` and unit tests.
 */
export function buildDashboardOverview(input: DashboardSnapshotInput): DashboardOverview {
  const { now, defaultCurrency, canRemindInvoices } = input
  const clientNameById = new Map(input.clients.map((row) => [row.id, row.name]))
  const projectById = new Map(input.projects.map((row) => [row.id, row]))
  const collectedWindowStartMs = getCollectedWindowStart(now).getTime()

  const awaitingAll: PendingAwaitingCandidate[] = []
  const unbilledAll: PendingUnbilledCandidate[] = []
  const approvedCoEntries: CurrencyTotal[] = []
  let hasSentOrApprovedItem = false

  for (const ms of input.milestones) {
    if (ms.status === 'ready_for_review' || ms.status === 'signed_off') {
      hasSentOrApprovedItem = true
    }

    const proj = projectById.get(ms.projectId)
    if (!proj) continue
    const clientName = clientNameById.get(proj.clientId) ?? 'Unknown client'

    if (canRemindMilestone(proj.status, ms.status)) {
      const ageDays = computeWholeDaysSince(ms.updatedAt, now)
      awaitingAll.push({
        kind: 'milestone',
        id: ms.id,
        projectId: proj.id,
        projectTitle: proj.title,
        clientName,
        title: ms.title,
        amountMinor: ms.amountMinor,
        daysDelta: null,
        currency: ms.currency,
        waitingSince: ms.updatedAt.toISOString(),
        waitingSinceMs: ms.updatedAt.getTime(),
        ageDays,
        severity: getSignOffSeverity(ageDays),
        lastRemindedAt: input.reminderMaps?.milestones.get(ms.id)?.toISOString() ?? null,
        canRemind: proj.hasPortalLink,
      })
    }

    if (
      proj.status !== 'archived' &&
      ms.status === 'signed_off' &&
      ms.billedInvoiceId === null &&
      ms.amountMinor > 0
    ) {
      const approvedAt = ms.signedOffAt ?? ms.updatedAt
      const ageDays = computeWholeDaysSince(approvedAt, now)
      unbilledAll.push({
        kind: 'milestone',
        id: ms.id,
        projectId: proj.id,
        projectTitle: proj.title,
        clientName,
        title: ms.title,
        amountMinor: ms.amountMinor,
        currency: ms.currency,
        approvedAt: approvedAt.toISOString(),
        approvedAtMs: approvedAt.getTime(),
        ageDays,
        severity: getUnbilledSeverity(ageDays),
        receiptHref: buildReceiptHref(proj.id, 'milestone', ms.id),
      })
    }
  }

  for (const co of input.changeOrders) {
    if (co.status === 'sent' || co.status === 'approved' || co.status === 'declined') {
      hasSentOrApprovedItem = true
    }

    if (co.status === 'approved') {
      approvedCoEntries.push({ currency: co.currency, amountMinor: co.amountDeltaMinor })
    }

    const proj = projectById.get(co.projectId)
    if (!proj) continue
    const clientName = clientNameById.get(proj.clientId) ?? 'Unknown client'

    if (canRemindChangeOrder(proj.status, co.status)) {
      const waitingSince = co.sentAt ?? co.updatedAt
      const ageDays = computeWholeDaysSince(waitingSince, now)
      awaitingAll.push({
        kind: 'change_order',
        id: co.id,
        projectId: proj.id,
        projectTitle: proj.title,
        clientName,
        title: co.title,
        amountMinor: co.amountDeltaMinor,
        daysDelta: co.daysDelta,
        currency: co.currency,
        waitingSince: waitingSince.toISOString(),
        waitingSinceMs: waitingSince.getTime(),
        ageDays,
        severity: getSignOffSeverity(ageDays),
        lastRemindedAt: input.reminderMaps?.changeOrders.get(co.id)?.toISOString() ?? null,
        canRemind: proj.hasPortalLink,
      })
    }

    if (
      proj.status !== 'archived' &&
      co.status === 'approved' &&
      co.billedInvoiceId === null &&
      co.amountDeltaMinor > 0
    ) {
      const approvedAt = co.approvedAt ?? co.updatedAt
      const ageDays = computeWholeDaysSince(approvedAt, now)
      unbilledAll.push({
        kind: 'change_order',
        id: co.id,
        projectId: proj.id,
        projectTitle: proj.title,
        clientName,
        title: co.title,
        amountMinor: co.amountDeltaMinor,
        currency: co.currency,
        approvedAt: approvedAt.toISOString(),
        approvedAtMs: approvedAt.getTime(),
        ageDays,
        severity: getUnbilledSeverity(ageDays),
        receiptHref: buildReceiptHref(proj.id, 'change_order', co.id),
      })
    }
  }

  const draftEntries: CurrencyTotal[] = []
  let draftCount = 0
  const outstandingEntries: CurrencyTotal[] = []
  const collectedEntries: CurrencyTotal[] = []
  const overdueAll: PendingOverdueCandidate[] = []

  for (const inv of input.invoices) {
    if (inv.status === 'draft') {
      draftCount += 1
      draftEntries.push({ currency: inv.currency, amountMinor: inv.totalMinor })
      continue
    }

    if (inv.status === 'paid') {
      if (inv.paidAt && inv.paidAt.getTime() >= collectedWindowStartMs) {
        collectedEntries.push({ currency: inv.currency, amountMinor: inv.totalMinor })
      }
      continue
    }

    if (inv.status === 'sent' || inv.status === 'overdue') {
      outstandingEntries.push({ currency: inv.currency, amountMinor: inv.totalMinor })
    }

    if (isInvoiceOverdueAt(inv.status, inv.dueDate, now)) {
      const proj = inv.projectId ? projectById.get(inv.projectId) : undefined
      const daysOverdue = computeUtcCalendarDaysOverdue(inv.dueDate, now)
      overdueAll.push({
        id: inv.id,
        projectId: proj?.id ?? inv.projectId,
        projectTitle: proj?.title ?? null,
        clientName: clientNameById.get(inv.clientId) ?? 'Unknown client',
        invoiceNumber: inv.invoiceNumber,
        totalMinor: inv.totalMinor,
        currency: inv.currency,
        dueDate: inv.dueDate ? inv.dueDate.toISOString() : null,
        dueDateMs: inv.dueDate ? inv.dueDate.getTime() : Number.MAX_SAFE_INTEGER,
        daysOverdue,
        agingBucket: getOverdueAgingBucket(daysOverdue),
        severity: getOverdueSeverity(daysOverdue),
        lastRemindedAt: input.reminderMaps?.invoices.get(inv.id)?.toISOString() ?? null,
        canRemind:
          canRemindInvoices && canRemindInvoice(inv.status) && Boolean(proj?.hasPortalLink),
      })
    }
  }

  awaitingAll.sort((a, b) => a.waitingSinceMs - b.waitingSinceMs || a.id.localeCompare(b.id))
  unbilledAll.sort((a, b) => a.approvedAtMs - b.approvedAtMs || a.id.localeCompare(b.id))
  overdueAll.sort(
    (a, b) => a.dueDateMs - b.dueDateMs || a.invoiceNumber.localeCompare(b.invoiceNumber),
  )

  const activeProjects = input.projects.filter(
    (proj) => proj.status !== 'archived' && proj.status !== 'completed',
  ).length
  const firstOpenProject = input.projects.find((proj) => proj.status !== 'archived')

  return {
    generatedAt: now.toISOString(),
    defaultCurrency,
    canRemindInvoices,
    onboarding: buildDashboardOnboarding({
      clientCount: input.clients.length,
      projectCount: input.projects.length,
      milestoneCount: input.milestones.length,
      invoiceCount: input.invoices.length,
      hasSentOrApprovedItem,
      hasBusinessProfile: input.hasBusinessProfile,
      hasLogo: input.hasLogo,
      stripeConnectActive: input.stripeConnectActive,
      firstProjectId: firstOpenProject?.id ?? input.projects[0]?.id ?? null,
    }),
    counts: {
      activeProjects,
      awaitingSignOff: awaitingAll.length,
      unbilledApproved: unbilledAll.length,
      draftInvoices: draftCount,
      overdueInvoices: overdueAll.length,
    },
    totals: {
      awaitingSignOffByCurrency: sumCurrencyTotals(
        awaitingAll.map((item) => ({ currency: item.currency, amountMinor: item.amountMinor })),
        defaultCurrency,
      ),
      unbilledApprovedByCurrency: sumCurrencyTotals(
        unbilledAll.map((item) => ({ currency: item.currency, amountMinor: item.amountMinor })),
        defaultCurrency,
      ),
      draftInvoicesByCurrency: sumCurrencyTotals(draftEntries, defaultCurrency),
      overdueInvoicesByCurrency: sumCurrencyTotals(
        overdueAll.map((item) => ({ currency: item.currency, amountMinor: item.totalMinor })),
        defaultCurrency,
      ),
      outstandingInvoicesByCurrency: sumCurrencyTotals(outstandingEntries, defaultCurrency),
      approvedChangeOrdersByCurrency: sumCurrencyTotals(approvedCoEntries, defaultCurrency),
      collectedLast30DaysByCurrency: sumCurrencyTotals(collectedEntries, defaultCurrency),
    },
    overdueAging: buildOverdueAgingSummary(overdueAll, defaultCurrency),
    queues: {
      awaitingSignOff: capDashboardQueue(awaitingAll, DASHBOARD_QUEUE_LIMIT).map(
        ({ waitingSinceMs: _ignored, ...item }) => item,
      ),
      unbilledApproved: capDashboardQueue(unbilledAll, DASHBOARD_QUEUE_LIMIT).map(
        ({ approvedAtMs: _ignored, ...item }) => item,
      ),
      overdueInvoices: capDashboardQueue(overdueAll, DASHBOARD_QUEUE_LIMIT).map(
        ({ dueDateMs: _ignored, ...item }) => item,
      ),
    },
  }
}

/**
 * Read-only, tenant-scoped repository powering `/dashboard` and `GET /v1/dashboard/overview`.
 * Never selects client email addresses, bank details, or raw `portalToken` values.
 */
export class DrizzleDashboardRepository implements DashboardRepository {
  constructor(private readonly db: Database) {}

  async getOverview(
    organizationId: string,
    options: DashboardOverviewOptions,
  ): Promise<DashboardOverview> {
    const now = options.now ?? new Date()

    const [orgRows, settingsRows, clientRows, projectRows, milestoneRows, coRows, invoiceRows] =
      await Promise.all([
        this.db
          .select({ logo: organization.logo })
          .from(organization)
          .where(eq(organization.id, organizationId))
          .limit(1),
        this.db
          .select({
            defaultCurrency: workspaceSettings.defaultCurrency,
            legalName: workspaceSettings.legalName,
            stripeConnectStatus: workspaceSettings.stripeConnectStatus,
          })
          .from(workspaceSettings)
          .where(eq(workspaceSettings.organizationId, organizationId))
          .limit(1),
        this.db
          .select({ id: client.id, name: client.name })
          .from(client)
          .where(eq(client.organizationId, organizationId)),
        this.db
          .select({
            id: project.id,
            title: project.title,
            status: project.status,
            clientId: project.clientId,
            hasPortalLink: sql<boolean>`length(${project.portalToken}) > 0`,
          })
          .from(project)
          .where(eq(project.organizationId, organizationId))
          .orderBy(asc(project.createdAt)),
        this.db
          .select({
            id: milestone.id,
            projectId: milestone.projectId,
            title: milestone.title,
            amountMinor: milestone.amountMinor,
            currency: milestone.currency,
            status: milestone.status,
            signedOffAt: milestone.signedOffAt,
            billedInvoiceId: milestone.billedInvoiceId,
            updatedAt: milestone.updatedAt,
          })
          .from(milestone)
          .where(eq(milestone.organizationId, organizationId)),
        this.db
          .select({
            id: changeOrder.id,
            projectId: changeOrder.projectId,
            title: changeOrder.title,
            amountDeltaMinor: changeOrder.amountDeltaMinor,
            daysDelta: changeOrder.daysDelta,
            currency: changeOrder.currency,
            status: changeOrder.status,
            sentAt: changeOrder.sentAt,
            approvedAt: changeOrder.approvedAt,
            billedInvoiceId: changeOrder.billedInvoiceId,
            updatedAt: changeOrder.updatedAt,
          })
          .from(changeOrder)
          .where(eq(changeOrder.organizationId, organizationId)),
        this.db
          .select({
            id: invoice.id,
            projectId: invoice.projectId,
            clientId: invoice.clientId,
            invoiceNumber: invoice.invoiceNumber,
            status: invoice.status,
            currency: invoice.currency,
            totalMinor: invoice.totalMinor,
            dueDate: invoice.dueDate,
            paidAt: invoice.paidAt,
          })
          .from(invoice)
          .where(eq(invoice.organizationId, organizationId)),
      ])

    const settings = settingsRows[0]
    const baseInput: DashboardSnapshotInput = {
      defaultCurrency: (settings?.defaultCurrency as CurrencyCode | undefined) ?? 'USD',
      hasLogo: Boolean(orgRows[0]?.logo?.trim()),
      hasBusinessProfile: Boolean(settings?.legalName?.trim()),
      stripeConnectActive: settings?.stripeConnectStatus === 'active',
      canRemindInvoices: options.canRemindInvoices,
      now,
      clients: clientRows,
      projects: projectRows.map((row) => ({ ...row, hasPortalLink: Boolean(row.hasPortalLink) })),
      milestones: milestoneRows,
      changeOrders: coRows,
      invoices: invoiceRows,
    }

    const preliminary = buildDashboardOverview(baseInput)
    const awaitingMilestoneIds = preliminary.queues.awaitingSignOff
      .filter((item) => item.kind === 'milestone')
      .map((item) => item.id)
    const awaitingChangeOrderIds = preliminary.queues.awaitingSignOff
      .filter((item) => item.kind === 'change_order')
      .map((item) => item.id)
    const overdueInvoiceIds = preliminary.queues.overdueInvoices.map((item) => item.id)

    if (
      awaitingMilestoneIds.length === 0 &&
      awaitingChangeOrderIds.length === 0 &&
      overdueInvoiceIds.length === 0
    ) {
      return preliminary
    }

    const [milestoneReminders, coReminders, invoiceReminders] = await Promise.all([
      queryLatestReminderMap(this.db, organizationId, 'milestone', awaitingMilestoneIds),
      queryLatestReminderMap(this.db, organizationId, 'change_order', awaitingChangeOrderIds),
      queryLatestReminderMap(this.db, organizationId, 'invoice', overdueInvoiceIds),
    ])

    return buildDashboardOverview({
      ...baseInput,
      reminderMaps: {
        milestones: milestoneReminders,
        changeOrders: coReminders,
        invoices: invoiceReminders,
      },
    })
  }
}
