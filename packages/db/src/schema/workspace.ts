import type { ConnectStatus, PlanTier, SubscriptionStatus } from '@hex/core/billing'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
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
    plan: text('plan').$type<PlanTier>().notNull().default('trial'),
    subscriptionStatus: text('subscription_status')
      .$type<SubscriptionStatus>()
      .notNull()
      .default('trialing'),
    trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }).default(
      sql`now() + interval '14 days'`,
    ),
    stripeCustomerId: text('stripe_customer_id'),
    stripeSubscriptionId: text('stripe_subscription_id'),
    subscriptionCurrentPeriodEnd: timestamp('subscription_current_period_end', {
      withTimezone: true,
    }),
    subscriptionUpdatedAt: timestamp('subscription_updated_at', { withTimezone: true }),
    stripeConnectAccountId: text('stripe_connect_account_id'),
    stripeConnectStatus: text('stripe_connect_status')
      .$type<ConnectStatus>()
      .notNull()
      .default('not_connected'),
    stripeConnectChargesEnabled: boolean('stripe_connect_charges_enabled').notNull().default(false),
    stripeConnectPayoutsEnabled: boolean('stripe_connect_payouts_enabled').notNull().default(false),
    stripeConnectUpdatedAt: timestamp('stripe_connect_updated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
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
    check('workspace_settings_payment_terms_chk', sql`${table.paymentTermsDays} BETWEEN 0 AND 365`),
    check('workspace_settings_next_invoice_seq_chk', sql`${table.nextInvoiceSeq} >= 1`),
    check(
      'workspace_settings_tax_rate_bps_chk',
      sql`${table.defaultTaxRateBps} >= 0 AND ${table.defaultTaxRateBps} <= 10000`,
    ),
    check('workspace_settings_plan_chk', sql`${table.plan} IN ('trial', 'studio')`),
    check(
      'workspace_settings_subscription_status_chk',
      sql`${table.subscriptionStatus} IN ('none', 'trialing', 'active', 'past_due', 'canceled')`,
    ),
    uniqueIndex('workspace_settings_stripe_customer_id_uidx')
      .on(table.stripeCustomerId)
      .where(sql`${table.stripeCustomerId} IS NOT NULL`),
    check(
      'workspace_settings_connect_status_chk',
      sql`${table.stripeConnectStatus} IN ('not_connected', 'pending', 'active', 'restricted')`,
    ),
    uniqueIndex('workspace_settings_stripe_subscription_id_uidx')
      .on(table.stripeSubscriptionId)
      .where(sql`${table.stripeSubscriptionId} IS NOT NULL`),
    uniqueIndex('workspace_settings_stripe_connect_account_id_uidx')
      .on(table.stripeConnectAccountId)
      .where(sql`${table.stripeConnectAccountId} IS NOT NULL`),
  ],
)

/**
 * Append-only Stripe billing webhook deduplication log (scoped per tenant).
 * Prevents replayed events and resolves same-second ties atomically via UNIQUE(event_id).
 */
export const billingWebhookEvent = pgTable(
  'billing_webhook_event',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    eventId: text('event_id').notNull().unique(),
    eventType: text('event_type').notNull(),
    eventCreatedAt: timestamp('event_created_at', { withTimezone: true }).notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('billing_webhook_event_org_processed_idx').on(table.organizationId, table.processedAt),
  ],
)
