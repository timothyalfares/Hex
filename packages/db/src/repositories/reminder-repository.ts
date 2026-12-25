import { REMINDER_AUDIT_ACTION, type ReminderEntityType } from '@hex/core/reminders'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { Database } from '../client'
import { auditLog } from '../schema'

export interface RecordReminderSentInput {
  organizationId: string
  actorId: string
  entityType: ReminderEntityType
  entityId: string
  hasNote: boolean
  sentAt?: Date
}

export interface ReminderRepository {
  getLatestReminderAt(
    organizationId: string,
    entityType: ReminderEntityType,
    entityId: string,
  ): Promise<Date | null>
  getLatestReminderMap(
    organizationId: string,
    entityType: ReminderEntityType,
    entityIds: readonly string[],
  ): Promise<Map<string, Date>>
  recordReminderSent(input: RecordReminderSentInput): Promise<Date>
}

function toValidDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  return null
}

/**
 * Fetches the latest reminder timestamp for a single entity, strictly scoped by `organizationId`.
 */
export async function queryLatestReminderAt(
  db: Database,
  organizationId: string,
  entityType: ReminderEntityType,
  entityId: string,
): Promise<Date | null> {
  const action = REMINDER_AUDIT_ACTION[entityType]
  const [row] = await db
    .select({ createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.organizationId, organizationId),
        eq(auditLog.action, action),
        eq(auditLog.entityType, entityType),
        eq(auditLog.entityId, entityId),
      ),
    )
    .orderBy(desc(auditLog.createdAt))
    .limit(1)

  return toValidDate(row?.createdAt)
}

/**
 * Batch-fetches the latest reminder timestamp per entity ID via `GROUP BY`,
 * strictly scoped by `organizationId`. Short-circuits when `entityIds` is empty.
 */
export async function queryLatestReminderMap(
  db: Database,
  organizationId: string,
  entityType: ReminderEntityType,
  entityIds: readonly string[],
): Promise<Map<string, Date>> {
  const result = new Map<string, Date>()
  if (entityIds.length === 0) return result

  const uniqueIds = Array.from(new Set(entityIds))
  const action = REMINDER_AUDIT_ACTION[entityType]

  const rows = await db
    .select({
      entityId: auditLog.entityId,
      lastSentAt: sql<Date | string>`MAX(${auditLog.createdAt})`,
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.organizationId, organizationId),
        eq(auditLog.action, action),
        eq(auditLog.entityType, entityType),
        inArray(auditLog.entityId, uniqueIds),
      ),
    )
    .groupBy(auditLog.entityId)

  for (const row of rows) {
    const parsed = toValidDate(row.lastSentAt)
    if (parsed) {
      result.set(row.entityId, parsed)
    }
  }
  return result
}

/**
 * Append-only `audit_log` repository for client reminder nudges (zero DB migration).
 * Never stores PII (recipient email address or raw note text) in metadata.
 */
export class DrizzleReminderRepository implements ReminderRepository {
  constructor(private readonly db: Database) {}

  async getLatestReminderAt(
    organizationId: string,
    entityType: ReminderEntityType,
    entityId: string,
  ): Promise<Date | null> {
    return queryLatestReminderAt(this.db, organizationId, entityType, entityId)
  }

  async getLatestReminderMap(
    organizationId: string,
    entityType: ReminderEntityType,
    entityIds: readonly string[],
  ): Promise<Map<string, Date>> {
    return queryLatestReminderMap(this.db, organizationId, entityType, entityIds)
  }

  async recordReminderSent(input: RecordReminderSentInput): Promise<Date> {
    const sentAt = input.sentAt ?? new Date()
    await this.db.insert(auditLog).values({
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'user',
      action: REMINDER_AUDIT_ACTION[input.entityType],
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: { hasNote: input.hasNote },
      createdAt: sentAt,
    })
    return sentAt
  }
}
