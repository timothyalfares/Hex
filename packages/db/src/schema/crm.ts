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
      .references(() => organization.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => client.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description'),
    status: text('status').notNull().default('inquiry'),
    currency: text('currency').notNull().default('USD'),
    portalToken: text('portal_token').notNull().unique(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('project_org_idx').on(table.organizationId),
    index('project_client_idx').on(table.clientId),
  ],
)

/**
 * Phase 2 ready: Project deliverable milestones with formal client sign-off.
 */
export const milestone = pgTable(
  'milestone',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    dueDate: timestamp('due_date'),
    amountMinor: integer('amount_minor').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    status: text('status').notNull().default('pending'),
    signedOffAt: timestamp('signed_off_at'),
    signedOffBy: text('signed_off_by'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('milestone_org_idx').on(table.organizationId),
    index('milestone_project_idx').on(table.projectId),
  ],
)

/**
 * Phase 2 ready: Scope-creep change orders with price & timeline deltas.
 */
export const changeOrder = pgTable(
  'change_order',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    amountDeltaMinor: integer('amount_delta_minor').notNull(),
    currency: text('currency').notNull().default('USD'),
    daysDelta: integer('days_delta').notNull().default(0),
    status: text('status').notNull().default('draft'),
    approvedAt: timestamp('approved_at'),
    approvedBy: text('approved_by'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('change_order_org_idx').on(table.organizationId),
    index('change_order_project_idx').on(table.projectId),
  ],
)
