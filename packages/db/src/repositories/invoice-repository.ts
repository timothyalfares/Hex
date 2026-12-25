import { randomUUID } from 'node:crypto'
import { buildIssuerSnapshot, computeDueDate } from '@hex/core/business-profile'
import {
  type CreateProjectInvoiceInput,
  type InvoiceQuery,
  type MarkInvoicePaidInput,
  NegativeInvoiceTotalError,
  buildInvoiceTotals,
  buildIssuedJournalEntries,
  buildPaymentJournalEntries,
  buildVoidReversalEntries,
  escapeCsvCell,
  formatInvoiceNumber,
} from '@hex/core/invoices'
import { InvalidMoneyAmountError } from '@hex/core/money'
import { WORKSPACE_SETTINGS_DEFAULTS } from '@hex/core/schemas'
import { transitionInvoice } from '@hex/core/states'
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError } from '../errors'
import {
  changeOrder,
  client,
  invoice,
  invoiceItem,
  ledgerEntry,
  milestone,
  organization,
  payment,
  project,
  workspaceSettings,
} from '../schema'
import { writeAuditLog } from './helpers'
import type {
  InvoiceCsvRow,
  InvoiceDetailRecord,
  InvoiceItemRecord,
  InvoiceListResult,
  InvoiceRecord,
  InvoiceRepository,
  PaymentRecord,
} from './invoice-types'
import { queryLatestReminderAt } from './reminder-repository'

function minorToDecimalString(amountMinor: number): string {
  const sign = amountMinor < 0 ? '-' : ''
  const abs = Math.abs(amountMinor)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  return `${sign}${whole}.${frac}`
}

function bpsToPercentString(bps: number): string {
  const whole = Math.floor(bps / 100)
  const frac = String(bps % 100).padStart(2, '0')
  return `${whole}.${frac}%`
}

function formatIsoDate(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : ''
}

const CSV_HEADER = [
  'invoice_number',
  'status',
  'client_name',
  'project_title',
  'currency',
  'subtotal',
  'tax_rate',
  'tax',
  'total',
  'due_date',
  'issued_at',
  'paid_at',
  'created_at',
]

export function buildInvoiceCsv(rows: readonly InvoiceCsvRow[]): string {
  const lines = [CSV_HEADER.join(',')]
  for (const row of rows) {
    lines.push(
      [
        escapeCsvCell(row.invoiceNumber),
        escapeCsvCell(row.status),
        escapeCsvCell(row.clientName),
        escapeCsvCell(row.projectTitle ?? ''),
        escapeCsvCell(row.currency),
        escapeCsvCell(minorToDecimalString(row.subtotalMinor)),
        escapeCsvCell(bpsToPercentString(row.taxRateBps)),
        escapeCsvCell(minorToDecimalString(row.taxMinor)),
        escapeCsvCell(minorToDecimalString(row.totalMinor)),
        escapeCsvCell(formatIsoDate(row.dueDate)),
        escapeCsvCell(formatIsoDate(row.issuedAt)),
        escapeCsvCell(formatIsoDate(row.paidAt)),
        escapeCsvCell(formatIsoDate(row.createdAt)),
      ].join(','),
    )
  }
  return lines.join('\n')
}

export const MAX_CSV_EXPORT_ROWS = 10_000

export class DrizzleInvoiceRepository implements InvoiceRepository {
  constructor(private readonly db: Database) {}

  async list(organizationId: string, query: InvoiceQuery): Promise<InvoiceListResult> {
    const conditions = [eq(invoice.organizationId, organizationId)]
    if (query.status === 'overdue' || query.status === 'sent') {
      const startOfTodayUtc = new Date()
      startOfTodayUtc.setUTCHours(0, 0, 0, 0)
      if (query.status === 'overdue') {
        const overdueCond = or(
          eq(invoice.status, 'overdue'),
          and(eq(invoice.status, 'sent'), lt(invoice.dueDate, startOfTodayUtc)),
        )
        if (overdueCond) conditions.push(overdueCond)
      } else {
        const activeSentCond = and(
          eq(invoice.status, 'sent'),
          or(isNull(invoice.dueDate), gte(invoice.dueDate, startOfTodayUtc)),
        )
        if (activeSentCond) conditions.push(activeSentCond)
      }
    } else if (query.status) {
      conditions.push(eq(invoice.status, query.status))
    }
    if (query.projectId) {
      conditions.push(eq(invoice.projectId, query.projectId))
    }
    const whereClause = and(...conditions)

    const [rows, [countRow]] = await Promise.all([
      this.db
        .select({
          invoice,
          clientName: client.name,
          clientCompany: client.company,
          projectTitle: project.title,
        })
        .from(invoice)
        .innerJoin(
          client,
          and(eq(client.id, invoice.clientId), eq(client.organizationId, organizationId)),
        )
        .leftJoin(
          project,
          and(eq(project.id, invoice.projectId), eq(project.organizationId, organizationId)),
        )
        .where(whereClause)
        .orderBy(desc(invoice.createdAt), asc(invoice.id))
        .limit(query.limit)
        .offset(query.offset),
      this.db.select({ count: sql<string>`COUNT(*)::bigint` }).from(invoice).where(whereClause),
    ])

    return {
      invoices: rows.map((r) => ({
        ...r.invoice,
        clientName: r.clientName,
        clientCompany: r.clientCompany,
        projectTitle: r.projectTitle,
      })),
      totalCount: Number(countRow?.count ?? '0'),
    }
  }

  async findDetailById(
    organizationId: string,
    invoiceId: string,
  ): Promise<InvoiceDetailRecord | null> {
    const [row] = await this.db
      .select({
        invoice,
        workspaceName: organization.name,
        client: {
          id: client.id,
          name: client.name,
          email: client.email,
          company: client.company,
        },
        project: {
          id: project.id,
          title: project.title,
          portalToken: project.portalToken,
        },
      })
      .from(invoice)
      .innerJoin(organization, eq(organization.id, invoice.organizationId))
      .innerJoin(
        client,
        and(eq(client.id, invoice.clientId), eq(client.organizationId, organizationId)),
      )
      .leftJoin(
        project,
        and(eq(project.id, invoice.projectId), eq(project.organizationId, organizationId)),
      )
      .where(and(eq(invoice.id, invoiceId), eq(invoice.organizationId, organizationId)))
      .limit(1)

    if (!row) {
      return null
    }

    const [items, payments] = await Promise.all([
      this.db
        .select()
        .from(invoiceItem)
        .where(eq(invoiceItem.invoiceId, invoiceId))
        .orderBy(asc(invoiceItem.sortOrder), asc(invoiceItem.id)),
      this.db
        .select()
        .from(payment)
        .where(and(eq(payment.invoiceId, invoiceId), eq(payment.organizationId, organizationId)))
        .orderBy(desc(payment.createdAt), asc(payment.id)),
    ])

    const paymentIds = payments.map((p) => p.id)
    const invoiceLedgerRows = await this.db
      .select()
      .from(ledgerEntry)
      .where(
        and(
          eq(ledgerEntry.organizationId, organizationId),
          eq(ledgerEntry.referenceType, 'invoice'),
          eq(ledgerEntry.referenceId, invoiceId),
        ),
      )
      .orderBy(asc(ledgerEntry.recordedAt), asc(ledgerEntry.id))

    const [paymentLedgerRows, lastRemindedAt] = await Promise.all([
      paymentIds.length > 0
        ? this.db
            .select()
            .from(ledgerEntry)
            .where(
              and(
                eq(ledgerEntry.organizationId, organizationId),
                eq(ledgerEntry.referenceType, 'payment'),
                inArray(ledgerEntry.referenceId, paymentIds),
              ),
            )
            .orderBy(asc(ledgerEntry.recordedAt), asc(ledgerEntry.id))
        : Promise.resolve([]),
      queryLatestReminderAt(this.db, organizationId, 'invoice', invoiceId),
    ])

    return {
      invoice: row.invoice,
      workspaceName: row.workspaceName,
      client: row.client,
      project: row.project,
      items,
      payments,
      ledgerEntries: [...invoiceLedgerRows, ...paymentLedgerRows],
      lastRemindedAt,
    }
  }

  async createFromProject(
    organizationId: string,
    projectId: string,
    actorId: string,
    input: CreateProjectInvoiceInput,
  ): Promise<{ invoice: InvoiceRecord; items: InvoiceItemRecord[] }> {
    return this.db.transaction(async (tx) => {
      const [proj] = await tx
        .select()
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!proj) {
        throw new RepoError(404, 'NOT_FOUND', 'Project not found.')
      }
      if (proj.status === 'archived') {
        throw new RepoError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be invoiced.')
      }

      // Ensure workspace_settings row exists before locking for sequential numbering.
      await tx
        .insert(workspaceSettings)
        .values({
          organizationId,
          defaultCurrency: WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency,
          brandColor: WORKSPACE_SETTINGS_DEFAULTS.brandColor,
          invoicePrefix: WORKSPACE_SETTINGS_DEFAULTS.invoicePrefix,
          defaultTaxRateBps: WORKSPACE_SETTINGS_DEFAULTS.defaultTaxRateBps,
          nextInvoiceSeq: 1,
        })
        .onConflictDoNothing({ target: workspaceSettings.organizationId })

      const [settings] = await tx
        .select()
        .from(workspaceSettings)
        .where(eq(workspaceSettings.organizationId, organizationId))
        .for('update')
        .limit(1)

      if (!settings) {
        throw new Error('Failed to lock workspace settings for invoice numbering.')
      }

      const selectedMilestones =
        input.milestoneIds.length > 0
          ? await tx
              .select()
              .from(milestone)
              .where(
                and(
                  eq(milestone.organizationId, organizationId),
                  eq(milestone.projectId, projectId),
                  inArray(milestone.id, input.milestoneIds),
                ),
              )
              .orderBy(asc(milestone.sortOrder), asc(milestone.id))
              .for('update')
          : []

      if (selectedMilestones.length !== input.milestoneIds.length) {
        throw new RepoError(404, 'NOT_FOUND', 'One or more milestones were not found.')
      }
      for (const m of selectedMilestones) {
        if (m.status !== 'signed_off') {
          throw new RepoError(
            409,
            'INVALID_STATE_TRANSITION',
            'Only signed-off milestones can be invoiced.',
          )
        }
        if (m.billedInvoiceId !== null) {
          throw new RepoError(409, 'ALREADY_BILLED', 'Milestone is already linked to an invoice.')
        }
      }

      const selectedChangeOrders =
        input.changeOrderIds.length > 0
          ? await tx
              .select()
              .from(changeOrder)
              .where(
                and(
                  eq(changeOrder.organizationId, organizationId),
                  eq(changeOrder.projectId, projectId),
                  inArray(changeOrder.id, input.changeOrderIds),
                ),
              )
              .orderBy(asc(changeOrder.createdAt), asc(changeOrder.id))
              .for('update')
          : []

      if (selectedChangeOrders.length !== input.changeOrderIds.length) {
        throw new RepoError(404, 'NOT_FOUND', 'One or more change orders were not found.')
      }
      for (const co of selectedChangeOrders) {
        if (co.status !== 'approved') {
          throw new RepoError(
            409,
            'INVALID_STATE_TRANSITION',
            'Only approved change orders can be invoiced.',
          )
        }
        if (co.billedInvoiceId !== null) {
          throw new RepoError(
            409,
            'ALREADY_BILLED',
            'Change order is already linked to an invoice.',
          )
        }
      }

      const lineInputs = [
        ...selectedMilestones.map((m) => ({
          sourceType: 'milestone' as const,
          sourceId: m.id,
          description: m.title,
          quantity: 1,
          unitPriceMinor: m.amountMinor,
          lineTotalMinor: m.amountMinor,
          currency: m.currency,
        })),
        ...selectedChangeOrders.map((co) => ({
          sourceType: 'change_order' as const,
          sourceId: co.id,
          description: co.amountDeltaMinor < 0 ? `Scope credit: ${co.title}` : co.title,
          quantity: 1,
          unitPriceMinor: co.amountDeltaMinor,
          lineTotalMinor: co.amountDeltaMinor,
          currency: co.currency,
        })),
      ]

      const taxRateBps = input.taxRateBps ?? settings.defaultTaxRateBps
      let totals: ReturnType<typeof buildInvoiceTotals>
      try {
        totals = buildInvoiceTotals(lineInputs, taxRateBps, proj.currency)
      } catch (error) {
        if (error instanceof NegativeInvoiceTotalError) {
          throw new RepoError(409, 'INVOICE_TOTAL_NEGATIVE', error.message)
        }
        if (error instanceof InvalidMoneyAmountError) {
          throw new RepoError(400, 'VALIDATION_ERROR', error.message)
        }
        throw error
      }

      const invoiceNumber = formatInvoiceNumber(settings.invoicePrefix, settings.nextInvoiceSeq)

      await tx
        .update(workspaceSettings)
        .set({ nextInvoiceSeq: settings.nextInvoiceSeq + 1 })
        .where(eq(workspaceSettings.id, settings.id))

      const [created] = await tx
        .insert(invoice)
        .values({
          organizationId,
          projectId,
          clientId: proj.clientId,
          invoiceNumber,
          status: 'draft',
          currency: totals.currency,
          subtotalMinor: totals.subtotalMinor,
          taxRateBps: totals.taxRateBps,
          taxMinor: totals.taxMinor,
          totalMinor: totals.totalMinor,
          notes: input.notes ?? null,
          dueDate: input.dueDate ?? null,
        })
        .returning()

      if (!created) {
        throw new Error('Failed to create invoice record.')
      }

      const items = await tx
        .insert(invoiceItem)
        .values(
          lineInputs.map((item, idx) => ({
            invoiceId: created.id,
            sourceType: item.sourceType,
            sourceId: item.sourceId,
            description: item.description,
            quantity: item.quantity,
            unitPriceMinor: item.unitPriceMinor,
            lineTotalMinor: item.lineTotalMinor,
            sortOrder: idx,
          })),
        )
        .returning()

      if (input.milestoneIds.length > 0) {
        await tx
          .update(milestone)
          .set({ billedInvoiceId: created.id })
          .where(
            and(
              eq(milestone.organizationId, organizationId),
              eq(milestone.projectId, projectId),
              inArray(milestone.id, input.milestoneIds),
            ),
          )
      }

      if (input.changeOrderIds.length > 0) {
        await tx
          .update(changeOrder)
          .set({ billedInvoiceId: created.id })
          .where(
            and(
              eq(changeOrder.organizationId, organizationId),
              eq(changeOrder.projectId, projectId),
              inArray(changeOrder.id, input.changeOrderIds),
            ),
          )
      }

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'invoice.created',
        entityType: 'invoice',
        entityId: created.id,
        metadata: {
          invoiceNumber: created.invoiceNumber,
          totalMinor: created.totalMinor,
          currency: created.currency,
          milestoneCount: selectedMilestones.length,
          changeOrderCount: selectedChangeOrders.length,
        },
      })

      return { invoice: created, items }
    })
  }

  async issue(organizationId: string, invoiceId: string, actorId: string): Promise<InvoiceRecord> {
    return this.db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoice)
        .where(and(eq(invoice.id, invoiceId), eq(invoice.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!inv) {
        throw new RepoError(404, 'NOT_FOUND', 'Invoice not found.')
      }

      transitionInvoice(inv.status, 'sent')
      const now = new Date()
      const isZeroTotal = inv.totalMinor === 0
      const nextStatus = isZeroTotal ? 'paid' : 'sent'

      // Freeze issuer details so later profile edits never alter an issued invoice.
      const [settings] = await tx
        .select()
        .from(workspaceSettings)
        .where(eq(workspaceSettings.organizationId, organizationId))
        .limit(1)
      const issuerSnapshot = buildIssuerSnapshot(settings ?? {})

      const [updated] = await tx
        .update(invoice)
        .set({
          status: nextStatus,
          issuedAt: now,
          paidAt: isZeroTotal ? now : null,
          issuerSnapshot,
          // Respect an explicit due date chosen at creation; otherwise apply payment terms.
          dueDate: inv.dueDate ?? computeDueDate(now, issuerSnapshot.paymentTermsDays),
        })
        .where(and(eq(invoice.id, invoiceId), eq(invoice.organizationId, organizationId)))
        .returning()

      if (!updated) {
        throw new RepoError(404, 'NOT_FOUND', 'Invoice not found.')
      }

      if (!isZeroTotal) {
        const journalEntries = buildIssuedJournalEntries(
          {
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            subtotalMinor: inv.subtotalMinor,
            taxMinor: inv.taxMinor,
            totalMinor: inv.totalMinor,
            currency: inv.currency,
          },
          randomUUID(),
        )
        await tx.insert(ledgerEntry).values(
          journalEntries.map((entry) => ({
            organizationId,
            ...entry,
          })),
        )
      }

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: isZeroTotal ? 'invoice.paid' : 'invoice.issued',
        entityType: 'invoice',
        entityId: updated.id,
        metadata: {
          invoiceNumber: updated.invoiceNumber,
          totalMinor: updated.totalMinor,
          currency: updated.currency,
          zeroTotalFastPath: isZeroTotal,
        },
      })

      return updated
    })
  }

  async markPaid(
    organizationId: string,
    invoiceId: string,
    actorId: string,
    input: MarkInvoicePaidInput,
  ): Promise<{ invoice: InvoiceRecord; payment: PaymentRecord }> {
    return this.db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoice)
        .where(and(eq(invoice.id, invoiceId), eq(invoice.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!inv) {
        throw new RepoError(404, 'NOT_FOUND', 'Invoice not found.')
      }

      transitionInvoice(inv.status, 'paid')
      if (inv.totalMinor <= 0) {
        throw new RepoError(409, 'INVALID_STATE_TRANSITION', 'Zero-value invoice cannot be paid.')
      }

      const now = new Date()
      const [recordedPayment] = await tx
        .insert(payment)
        .values({
          organizationId,
          invoiceId: inv.id,
          idempotencyKey: `manual:${inv.id}:${randomUUID()}`,
          provider: 'manual',
          providerRef: input.reference ?? null,
          amountMinor: inv.totalMinor,
          currency: inv.currency,
          status: 'succeeded',
          receivedAt: now,
        })
        .returning()

      if (!recordedPayment) {
        throw new Error('Failed to record manual payment.')
      }

      const [updated] = await tx
        .update(invoice)
        .set({ status: 'paid', paidAt: now })
        .where(and(eq(invoice.id, invoiceId), eq(invoice.organizationId, organizationId)))
        .returning()

      if (!updated) {
        throw new RepoError(404, 'NOT_FOUND', 'Invoice not found.')
      }

      const journalEntries = buildPaymentJournalEntries(
        {
          paymentId: recordedPayment.id,
          invoiceNumber: inv.invoiceNumber,
          amountMinor: recordedPayment.amountMinor,
          currency: recordedPayment.currency,
        },
        randomUUID(),
      )
      await tx.insert(ledgerEntry).values(
        journalEntries.map((entry) => ({
          organizationId,
          ...entry,
        })),
      )

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'invoice.paid',
        entityType: 'invoice',
        entityId: updated.id,
        metadata: {
          invoiceNumber: updated.invoiceNumber,
          provider: 'manual',
          amountMinor: recordedPayment.amountMinor,
          currency: recordedPayment.currency,
        },
      })

      return { invoice: updated, payment: recordedPayment }
    })
  }

  async voidInvoice(
    organizationId: string,
    invoiceId: string,
    actorId: string,
  ): Promise<InvoiceRecord> {
    return this.db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoice)
        .where(and(eq(invoice.id, invoiceId), eq(invoice.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!inv) {
        throw new RepoError(404, 'NOT_FOUND', 'Invoice not found.')
      }

      transitionInvoice(inv.status, 'void')
      const previousStatus = inv.status
      const now = new Date()

      const [updated] = await tx
        .update(invoice)
        .set({ status: 'void', voidedAt: now })
        .where(and(eq(invoice.id, invoiceId), eq(invoice.organizationId, organizationId)))
        .returning()

      if (!updated) {
        throw new RepoError(404, 'NOT_FOUND', 'Invoice not found.')
      }

      await Promise.all([
        tx
          .update(milestone)
          .set({ billedInvoiceId: null })
          .where(
            and(
              eq(milestone.organizationId, organizationId),
              eq(milestone.billedInvoiceId, invoiceId),
            ),
          ),
        tx
          .update(changeOrder)
          .set({ billedInvoiceId: null })
          .where(
            and(
              eq(changeOrder.organizationId, organizationId),
              eq(changeOrder.billedInvoiceId, invoiceId),
            ),
          ),
      ])

      if (previousStatus === 'sent' || previousStatus === 'overdue') {
        const originalEntries = await tx
          .select()
          .from(ledgerEntry)
          .where(
            and(
              eq(ledgerEntry.organizationId, organizationId),
              eq(ledgerEntry.referenceType, 'invoice'),
              eq(ledgerEntry.referenceId, invoiceId),
            ),
          )
          .orderBy(asc(ledgerEntry.recordedAt), asc(ledgerEntry.id))

        const reversals = buildVoidReversalEntries(
          originalEntries.map((entry) => ({
            journalGroupId: entry.journalGroupId,
            accountCode: entry.accountCode,
            entryType: entry.entryType,
            amountMinor: entry.amountMinor,
            currency: entry.currency,
            referenceType: 'invoice',
            referenceId: entry.referenceId,
            description: entry.description,
          })),
          randomUUID(),
          inv.invoiceNumber,
        )
        if (reversals.length > 0) {
          await tx.insert(ledgerEntry).values(
            reversals.map((entry) => ({
              organizationId,
              ...entry,
            })),
          )
        }
      }

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'invoice.voided',
        entityType: 'invoice',
        entityId: updated.id,
        metadata: {
          invoiceNumber: updated.invoiceNumber,
          previousStatus,
          totalMinor: updated.totalMinor,
          currency: updated.currency,
        },
      })

      return updated
    })
  }

  async listForCsv(organizationId: string): Promise<InvoiceCsvRow[]> {
    const rows = await this.db
      .select({
        invoiceNumber: invoice.invoiceNumber,
        status: invoice.status,
        clientName: client.name,
        projectTitle: project.title,
        currency: invoice.currency,
        subtotalMinor: invoice.subtotalMinor,
        taxRateBps: invoice.taxRateBps,
        taxMinor: invoice.taxMinor,
        totalMinor: invoice.totalMinor,
        dueDate: invoice.dueDate,
        issuedAt: invoice.issuedAt,
        paidAt: invoice.paidAt,
        createdAt: invoice.createdAt,
      })
      .from(invoice)
      .innerJoin(
        client,
        and(eq(client.id, invoice.clientId), eq(client.organizationId, organizationId)),
      )
      .leftJoin(
        project,
        and(eq(project.id, invoice.projectId), eq(project.organizationId, organizationId)),
      )
      .where(eq(invoice.organizationId, organizationId))
      .orderBy(desc(invoice.createdAt), asc(invoice.id))
      .limit(MAX_CSV_EXPORT_ROWS)

    return rows
  }
}
