import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { organization, user } from './auth'
import { invoice } from './billing'

export const eventType = pgTable(
  'event_type',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    durationMinutes: integer('duration_minutes').notNull(),
    priceMinor: integer('price_minor').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('event_type_org_slug_uidx').on(table.organizationId, table.slug),
    index('event_type_org_idx').on(table.organizationId),
  ],
)

export const availabilityRule = pgTable(
  'availability_rule',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull(), // 0 (Sunday) - 6 (Saturday)
    startMinutes: integer('start_minutes').notNull(), // minutes from midnight
    endMinutes: integer('end_minutes').notNull(), // minutes from midnight
    timezone: text('timezone').notNull().default('UTC'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('availability_org_user_idx').on(table.organizationId, table.userId)],
)

export const booking = pgTable(
  'booking',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventTypeId: uuid('event_type_id')
      .notNull()
      .references(() => eventType.id, { onDelete: 'restrict' }),
    clientName: text('client_name').notNull(),
    clientEmail: text('client_email').notNull(),
    notes: text('notes'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    timezone: text('timezone').notNull().default('UTC'),
    status: text('status').notNull().default('pending'),
    depositInvoiceId: uuid('deposit_invoice_id').references(() => invoice.id, {
      onDelete: 'restrict',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('booking_org_idx').on(table.organizationId),
    uniqueIndex('booking_active_slot_uidx')
      .on(table.eventTypeId, table.startsAt)
      .where(sql`${table.status} <> 'cancelled'`),
  ],
)
