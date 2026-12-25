import type { IssuerSnapshot } from '@hex/core/business-profile'
import type { InvoiceItemSourceType, LedgerAccountCode, LedgerEntryType } from '@hex/core/invoices'
import type { CurrencyCode } from '@hex/core/money'
import type { InvoiceStatus, PaymentStatus } from '@hex/core/states'
import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { organization } from './auth'
import { client, project } from './crm'

export const proposal = pgTable(
  'proposal',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    summary: text('summary'),
    status: text('status').notNull().default('draft'),
    currency: text('currency').notNull().default('USD'),
    subtotalMinor: integer('subtotal_minor').notNull().default(0),
    taxRateBps: integer('tax_rate_bps').notNull().default(0),
    taxMinor: integer('tax_minor').notNull().default(0),
    totalMinor: integer('total_minor').notNull().default(0),
    validUntil: timestamp('valid_until', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedBy: text('accepted_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('proposal_org_idx').on(table.organizationId),
    index('proposal_project_idx').on(table.projectId),
  ],
)

export const proposalItem = pgTable(
  'proposal_item',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    proposalId: uuid('proposal_id')
      .notNull()
      .references(() => proposal.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    quantity: integer('quantity').notNull().default(1),
    unitPriceMinor: integer('unit_price_minor').notNull(),
    lineTotalMinor: integer('line_total_minor').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [index('proposal_item_proposal_idx').on(table.proposalId)],
)

export const invoice = pgTable(
  'invoice',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => project.id, { onDelete: 'restrict' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => client.id, { onDelete: 'restrict' }),
    invoiceNumber: text('invoice_number').notNull(),
    status: text('status').$type<InvoiceStatus>().notNull().default('draft'),
    currency: text('currency').$type<CurrencyCode>().notNull().default('USD'),
    subtotalMinor: integer('subtotal_minor').notNull().default(0),
    taxRateBps: integer('tax_rate_bps').notNull().default(0),
    taxMinor: integer('tax_minor').notNull().default(0),
    totalMinor: integer('total_minor').notNull().default(0),
    notes: text('notes'),
    dueDate: timestamp('due_date', { withTimezone: true }),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    pdfStorageKey: text('pdf_storage_key'),
    issuerSnapshot: jsonb('issuer_snapshot').$type<IssuerSnapshot>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('invoice_org_number_uidx').on(table.organizationId, table.invoiceNumber),
    index('invoice_org_idx').on(table.organizationId),
    index('invoice_org_status_idx').on(table.organizationId, table.status),
    index('invoice_org_created_idx').on(table.organizationId, table.createdAt),
    index('invoice_project_idx').on(table.projectId),
    index('invoice_client_idx').on(table.clientId),
    check(
      'invoice_status_chk',
      sql`${table.status} IN ('draft', 'sent', 'paid', 'overdue', 'void')`,
    ),
    check(
      'invoice_currency_chk',
      sql`${table.currency} IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`,
    ),
    check('invoice_tax_rate_bps_chk', sql`${table.taxRateBps} BETWEEN 0 AND 10000`),
    check(
      'invoice_amounts_non_negative_chk',
      sql`${table.subtotalMinor} >= 0 AND ${table.taxMinor} >= 0 AND ${table.totalMinor} >= 0`,
    ),
    check(
      'invoice_total_sum_chk',
      sql`${table.totalMinor} = ${table.subtotalMinor} + ${table.taxMinor}`,
    ),
  ],
)

export const invoiceItem = pgTable(
  'invoice_item',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoice.id, { onDelete: 'restrict' }),
    sourceType: text('source_type').$type<InvoiceItemSourceType>().notNull().default('custom'),
    sourceId: uuid('source_id'),
    description: text('description').notNull(),
    quantity: integer('quantity').notNull().default(1),
    unitPriceMinor: integer('unit_price_minor').notNull(),
    lineTotalMinor: integer('line_total_minor').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    index('invoice_item_invoice_idx').on(table.invoiceId),
    index('invoice_item_source_idx').on(table.sourceType, table.sourceId),
    check(
      'invoice_item_source_type_chk',
      sql`${table.sourceType} IN ('milestone', 'change_order', 'custom')`,
    ),
    check('invoice_item_quantity_positive_chk', sql`${table.quantity} > 0`),
    check(
      'invoice_item_line_total_chk',
      sql`${table.lineTotalMinor} = ${table.quantity} * ${table.unitPriceMinor}`,
    ),
  ],
)

export const payment = pgTable(
  'payment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoice.id, { onDelete: 'restrict' }),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    provider: text('provider').notNull().default('stripe'),
    providerRef: text('provider_ref'),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').$type<CurrencyCode>().notNull(),
    status: text('status').$type<PaymentStatus>().notNull().default('pending'),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payment_org_idx').on(table.organizationId),
    index('payment_invoice_idx').on(table.invoiceId),
    uniqueIndex('payment_provider_ref_uidx')
      .on(table.provider, table.providerRef)
      .where(sql`${table.provider} = 'stripe' AND ${table.providerRef} IS NOT NULL`),
    check(
      'payment_status_chk',
      sql`${table.status} IN ('pending', 'succeeded', 'failed', 'refunded')`,
    ),
    check(
      'payment_currency_chk',
      sql`${table.currency} IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`,
    ),
    check('payment_amount_positive_chk', sql`${table.amountMinor} > 0`),
  ],
)

/**
 * Append-only financial journal for invoices issued, payments received, refunds, and adjustments.
 */
export const ledgerEntry = pgTable(
  'ledger_entry',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    journalGroupId: uuid('journal_group_id').notNull(),
    accountCode: text('account_code').$type<LedgerAccountCode>().notNull(), // e.g. accounts_receivable, cash, revenue, tax_payable
    entryType: text('entry_type').$type<LedgerEntryType>().notNull(), // debit | credit
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').$type<CurrencyCode>().notNull(),
    referenceType: text('reference_type').notNull(), // invoice | payment | change_order
    referenceId: text('reference_id').notNull(),
    description: text('description').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ledger_org_recorded_idx').on(table.organizationId, table.recordedAt),
    index('ledger_ref_idx').on(table.referenceType, table.referenceId),
    index('ledger_journal_group_idx').on(table.journalGroupId),
    check('ledger_entry_type_chk', sql`${table.entryType} IN ('debit', 'credit')`),
    check(
      'ledger_account_code_chk',
      sql`${table.accountCode} IN ('accounts_receivable', 'cash', 'revenue', 'tax_payable')`,
    ),
    check(
      'ledger_currency_chk',
      sql`${table.currency} IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`,
    ),
    check('ledger_amount_positive_chk', sql`${table.amountMinor} > 0`),
  ],
)

/**
 * Append-only audit trail for approvals, sign-offs, and lifecycle state transitions.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    actorId: text('actor_id'),
    actorType: text('actor_type').notNull().default('user'), // user | client | system
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_org_created_idx').on(table.organizationId, table.createdAt),
    index('audit_org_action_created_idx').on(table.organizationId, table.action, table.createdAt),
    index('audit_entity_idx').on(table.entityType, table.entityId),
  ],
)
