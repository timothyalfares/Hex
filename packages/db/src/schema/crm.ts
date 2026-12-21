import type { CurrencyCode } from '@hex/core/money'
import type { MilestoneStatus, ProjectStatus } from '@hex/core/states'
import { sql } from 'drizzle-orm'
import {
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

export const client = pgTable(
  'client',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email').notNull(),
    company: text('company'),
    phone: text('phone'),
    notes: text('notes'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('client_org_idx').on(table.organizationId),
    uniqueIndex('client_org_email_uidx').on(table.organizationId, table.email),
    check(
      'client_email_normalized_chk',
      sql`${table.email} = lower(btrim(${table.email})) AND length(${table.email}) > 0`,
    ),
  ],
)

export const project = pgTable(
  'project',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => client.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description'),
    status: text('status').$type<ProjectStatus>().notNull().default('inquiry'),
    currency: text('currency').$type<CurrencyCode>().notNull().default('USD'),
    portalToken: text('portal_token').notNull().unique(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('project_org_idx').on(table.organizationId),
    index('project_org_status_idx').on(table.organizationId, table.status),
    index('project_client_idx').on(table.clientId),
    check('project_title_non_empty_chk', sql`length(btrim(${table.title})) > 0`),
    check('project_portal_token_chk', sql`${table.portalToken} ~ '^[A-Za-z0-9_-]{43,}$'`),
    check(
      'project_status_chk',
      sql`${table.status} IN ('inquiry', 'proposal', 'active', 'completed', 'archived')`,
    ),
    check(
      'project_currency_chk',
      sql`${table.currency} IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`,
    ),
  ],
)

/**
 * Phase 1 (Slice 2): Project deliverable milestones with formal client sign-off.
 */
export const milestone = pgTable(
  'milestone',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description'),
    dueDate: timestamp('due_date'),
    amountMinor: integer('amount_minor').notNull().default(0),
    currency: text('currency').$type<CurrencyCode>().notNull().default('USD'),
    sortOrder: integer('sort_order').notNull().default(0),
    status: text('status').$type<MilestoneStatus>().notNull().default('pending'),
    signedOffAt: timestamp('signed_off_at'),
    signedOffBy: text('signed_off_by'),
    revisionNote: text('revision_note'),
    revisionRequestedAt: timestamp('revision_requested_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('milestone_org_idx').on(table.organizationId),
    index('milestone_project_idx').on(table.projectId),
    index('milestone_project_sort_idx').on(table.projectId, table.sortOrder),
    check('milestone_title_non_empty_chk', sql`length(btrim(${table.title})) > 0`),
    check('milestone_amount_non_negative_chk', sql`${table.amountMinor} >= 0`),
    check('milestone_sort_order_non_negative_chk', sql`${table.sortOrder} >= 0`),
    check(
      'milestone_status_chk',
      sql`${table.status} IN ('pending', 'in_progress', 'ready_for_review', 'signed_off')`,
    ),
    check(
      'milestone_currency_chk',
      sql`${table.currency} IN ('USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD')`,
    ),
    check(
      'milestone_signoff_pair_chk',
      sql`((${table.status} = 'signed_off') = (${table.signedOffAt} IS NOT NULL AND ${table.signedOffBy} IS NOT NULL)) AND (${table.signedOffBy} IS NULL OR length(btrim(${table.signedOffBy})) >= 2)`,
    ),
    check(
      'milestone_revision_pair_chk',
      sql`((${table.revisionNote} IS NULL) = (${table.revisionRequestedAt} IS NULL)) AND (${table.revisionNote} IS NULL OR length(btrim(${table.revisionNote})) > 0)`,
    ),
  ],
)

/**
 * Phase 1 (Slice 3): Scope-creep change orders with price & timeline deltas.
 */
export const changeOrder = pgTable(
  'change_order',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description'),
    amountDeltaMinor: integer('amount_delta_minor').notNull(),
    currency: text('currency').notNull().default('USD'),
    daysDelta: integer('days_delta').notNull().default(0),
    status: text('status').notNull().default('draft'),
    approvedAt: timestamp('approved_at'),
    approvedBy: text('approved_by'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('change_order_org_idx').on(table.organizationId),
    index('change_order_project_idx').on(table.projectId),
  ],
)
