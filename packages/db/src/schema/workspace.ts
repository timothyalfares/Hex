import { sql } from 'drizzle-orm'
import { check, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { organization } from './auth'

/**
 * Dedicated per-workspace configuration table (currency, branding, invoice & tax defaults).
 * Uses `onDelete: 'restrict'` to align with immutable `audit_log` / `ledger_entry` invariants.
 */
export const workspaceSettings = pgTable(
  'workspace_settings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .unique()
      .references(() => organization.id, { onDelete: 'restrict' }),
    defaultCurrency: text('default_currency').notNull().default('USD'),
    brandColor: text('brand_color').notNull().default('#0f172a'),
    invoicePrefix: text('invoice_prefix').notNull().default('INV'),
    nextInvoiceSeq: integer('next_invoice_seq').notNull().default(1),
    defaultTaxRateBps: integer('default_tax_rate_bps').notNull().default(0),
    legalName: text('legal_name'),
    taxIdLabel: text('tax_id_label').notNull().default('ABN'),
    taxId: text('tax_id'),
    addressLine1: text('address_line1'),
    addressLine2: text('address_line2'),
    city: text('city'),
    region: text('region'),
    postalCode: text('postal_code'),
    country: text('country'),
    bankDetails: text('bank_details'),
    invoiceFooter: text('invoice_footer'),
    paymentTermsDays: integer('payment_terms_days').notNull().default(14),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      'workspace_settings_currency_chk',
      sql`${table.defaultCurrency} IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`,
    ),
    check('workspace_settings_brand_color_chk', sql`${table.brandColor} ~ '^#[0-9a-fA-F]{6}$'`),
    check(
      'workspace_settings_invoice_prefix_chk',
      sql`${table.invoicePrefix} ~ '^[A-Z0-9-]{1,12}$'`,
    ),
    check(
      'workspace_settings_payment_terms_chk',
      sql`${table.paymentTermsDays} BETWEEN 0 AND 365`,
    ),
    check('workspace_settings_next_invoice_seq_chk', sql`${table.nextInvoiceSeq} >= 1`),
    check(
      'workspace_settings_tax_rate_bps_chk',
      sql`${table.defaultTaxRateBps} >= 0 AND ${table.defaultTaxRateBps} <= 10000`,
    ),
  ],
)
