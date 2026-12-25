import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../client'
import { DrizzleReminderRepository } from '../repositories/reminder-repository'
import { auditLog } from '../schema'

function createMockDb(options?: {
  latestRows?: Array<{ createdAt: Date | string }>
  groupedRows?: Array<{ entityId: string; lastSentAt: Date | string }>
}) {
  const selectCalls = vi.fn()
  const inserts: Array<{ table: unknown; values: Record<string, unknown> }> = []

  const db = {
    select: (fields: unknown) => {
      selectCalls(fields)
      const isGrouped =
        typeof fields === 'object' && fields !== null && 'lastSentAt' in (fields as object)
      const chain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: async () => options?.latestRows ?? [],
        groupBy: async () => options?.groupedRows ?? [],
      }
      if (!isGrouped) {
        return chain
      }
      return chain
    },
    insert: (table: unknown) => ({
      values: async (values: Record<string, unknown>) => {
        inserts.push({ table, values })
      },
    }),
  } as unknown as Database

  return { db, selectCalls, inserts }
}

describe('DrizzleReminderRepository', () => {
  it('short-circuits getLatestReminderMap without querying when entityIds is empty', async () => {
    const { db, selectCalls } = createMockDb()
    const repo = new DrizzleReminderRepository(db)

    const map = await repo.getLatestReminderMap('org-a', 'milestone', [])
    expect(map.size).toBe(0)
    expect(selectCalls).not.toHaveBeenCalled()
  })

  it('returns parsed Date or null from getLatestReminderAt', async () => {
    const sentAt = new Date('2026-12-25T09:00:00Z')
    const hit = createMockDb({ latestRows: [{ createdAt: sentAt }] })
    expect(
      await new DrizzleReminderRepository(hit.db).getLatestReminderAt('org-a', 'invoice', 'inv-1'),
    ).toEqual(sentAt)

    const isoHit = createMockDb({ latestRows: [{ createdAt: '2026-12-25T09:30:00.000Z' }] })
    expect(
      await new DrizzleReminderRepository(isoHit.db).getLatestReminderAt(
        'org-a',
        'invoice',
        'inv-1',
      ),
    ).toEqual(new Date('2026-12-25T09:30:00.000Z'))

    const miss = createMockDb({ latestRows: [] })
    expect(
      await new DrizzleReminderRepository(miss.db).getLatestReminderAt('org-a', 'invoice', 'inv-2'),
    ).toBeNull()
  })

  it('hydrates Map entries from grouped query rows and skips invalid dates', async () => {
    const t1 = new Date('2026-12-24T12:00:00Z')
    const t2Iso = '2026-12-25T08:00:00.000Z'
    const { db, selectCalls } = createMockDb({
      groupedRows: [
        { entityId: 'ms-1', lastSentAt: t1 },
        { entityId: 'ms-2', lastSentAt: t2Iso },
        { entityId: 'ms-3', lastSentAt: 'not-a-date' },
      ],
    })
    const repo = new DrizzleReminderRepository(db)

    const map = await repo.getLatestReminderMap('org-a', 'milestone', ['ms-1', 'ms-2', 'ms-1'])
    expect(selectCalls).toHaveBeenCalledTimes(1)
    expect(map.get('ms-1')).toEqual(t1)
    expect(map.get('ms-2')).toEqual(new Date(t2Iso))
    expect(map.has('ms-3')).toBe(false)
  })

  it('records strictly non-PII audit_log entries for all 3 entity types', async () => {
    const { db, inserts } = createMockDb()
    const repo = new DrizzleReminderRepository(db)
    const sentAt = new Date('2026-12-25T10:15:00Z')

    const returnedMilestone = await repo.recordReminderSent({
      organizationId: 'org-a',
      actorId: 'user-1',
      entityType: 'milestone',
      entityId: 'ms-1',
      hasNote: true,
      sentAt,
    })
    expect(returnedMilestone).toEqual(sentAt)

    await repo.recordReminderSent({
      organizationId: 'org-a',
      actorId: 'user-1',
      entityType: 'change_order',
      entityId: 'co-1',
      hasNote: false,
      sentAt,
    })

    await repo.recordReminderSent({
      organizationId: 'org-a',
      actorId: 'user-1',
      entityType: 'invoice',
      entityId: 'inv-1',
      hasNote: true,
      sentAt,
    })

    expect(inserts).toEqual([
      {
        table: auditLog,
        values: {
          organizationId: 'org-a',
          actorId: 'user-1',
          actorType: 'user',
          action: 'milestone.reminder_sent',
          entityType: 'milestone',
          entityId: 'ms-1',
          metadata: { hasNote: true },
          createdAt: sentAt,
        },
      },
      {
        table: auditLog,
        values: {
          organizationId: 'org-a',
          actorId: 'user-1',
          actorType: 'user',
          action: 'change_order.reminder_sent',
          entityType: 'change_order',
          entityId: 'co-1',
          metadata: { hasNote: false },
          createdAt: sentAt,
        },
      },
      {
        table: auditLog,
        values: {
          organizationId: 'org-a',
          actorId: 'user-1',
          actorType: 'user',
          action: 'invoice.reminder_sent',
          entityType: 'invoice',
          entityId: 'inv-1',
          metadata: { hasNote: true },
          createdAt: sentAt,
        },
      },
    ])
  })
})
