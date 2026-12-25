import { INT4_MAX } from '@hex/core/validation'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../client'
import type { RepoError } from '../errors'
import { DrizzleMilestoneRepository } from '../repositories/milestone-repository'
import { auditLog, milestone } from '../schema'

interface MockOptions {
  projectRow?: { id: string; status: string; currency: 'USD' | 'AUD' | 'EUR' } | null
  nextOrder?: string
  failAuditInsert?: boolean
}

function createMockDb(options: MockOptions) {
  let selectIdx = 0
  let insertedMilestones: Array<Record<string, unknown>> = []
  let insertedAudits: Array<Record<string, unknown>> = []
  const rollbackSpy = vi.fn()

  const tx = {
    select: () => {
      const current = selectIdx++
      if (current === 0) {
        return {
          from: () => ({
            where: () => ({
              for: () => ({
                limit: async () => (options.projectRow ? [options.projectRow] : []),
              }),
            }),
          }),
        }
      }
      return {
        from: () => ({
          where: async () => [{ nextOrder: options.nextOrder ?? '0' }],
        }),
      }
    },
    insert: (table: unknown) => ({
      values: (rows: Array<Record<string, unknown>>) => {
        if (table === milestone) {
          insertedMilestones = rows
          return {
            returning: async () =>
              rows.map((row, idx) => ({
                id: `ms-${idx + 1}`,
                ...row,
                signedOffAt: null,
                signedOffBy: null,
                revisionNote: null,
                revisionRequestedAt: null,
                billedInvoiceId: null,
                createdAt: new Date('2026-12-26T00:00:00Z'),
                updatedAt: new Date('2026-12-26T00:00:00Z'),
              })),
          }
        }
        if (table === auditLog) {
          if (options.failAuditInsert) {
            return Promise.reject(new Error('audit write failed'))
          }
          insertedAudits = rows
          return Promise.resolve()
        }
        return Promise.resolve()
      },
    }),
  }

  const db = {
    transaction: async <T>(fn: (trx: typeof tx) => Promise<T>): Promise<T> => {
      try {
        return await fn(tx)
      } catch (err) {
        rollbackSpy(err)
        throw err
      }
    },
  } as unknown as Database

  return {
    db,
    getInsertedMilestones: () => insertedMilestones,
    getInsertedAudits: () => insertedAudits,
    rollbackSpy,
  }
}

describe('DrizzleMilestoneRepository.createMany', () => {
  it('returns null when project is missing or belongs to another tenant', async () => {
    const mock = createMockDb({ projectRow: null })
    const repo = new DrizzleMilestoneRepository(mock.db)

    const result = await repo.createMany('org-a', 'user-1', 'proj-other', [
      { title: 'Discovery', amountMinor: 400000 },
    ])
    expect(result).toBeNull()
    expect(mock.getInsertedMilestones()).toHaveLength(0)
    expect(mock.getInsertedAudits()).toHaveLength(0)
  })

  it('rejects completed and archived projects with 409 RepoError', async () => {
    for (const status of ['completed', 'archived'] as const) {
      const mock = createMockDb({
        projectRow: { id: 'proj-1', status, currency: 'USD' },
      })
      const repo = new DrizzleMilestoneRepository(mock.db)

      await expect(
        repo.createMany('org-a', 'user-1', 'proj-1', [{ title: 'Discovery', amountMinor: 100 }]),
      ).rejects.toMatchObject({
        status: 409,
        code: status === 'completed' ? 'PROJECT_COMPLETED' : 'PROJECT_ARCHIVED',
      } satisfies Partial<RepoError>)
      expect(mock.getInsertedMilestones()).toHaveLength(0)
    }
  })

  it('appends milestones contiguously with project currency and non-PII audit logs', async () => {
    const due = new Date('2027-01-15T00:00:00Z')
    const mock = createMockDb({
      projectRow: { id: 'proj-1', status: 'active', currency: 'AUD' },
      nextOrder: '3',
    })
    const repo = new DrizzleMilestoneRepository(mock.db)

    const result = await repo.createMany('org-a', 'user-1', 'proj-1', [
      {
        title: 'Phase 4 — Build',
        description: 'Sensitive scope notes',
        dueDate: due,
        amountMinor: 1200000,
      },
      { title: 'Phase 5 — Launch', amountMinor: 250050 },
    ])

    expect(result).not.toBeNull()
    expect(result?.count).toBe(2)
    expect(result?.totalMinor).toBe(1450050)
    expect(result?.currency).toBe('AUD')

    const rows = mock.getInsertedMilestones()
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      organizationId: 'org-a',
      projectId: 'proj-1',
      title: 'Phase 4 — Build',
      description: 'Sensitive scope notes',
      dueDate: due,
      amountMinor: 1200000,
      currency: 'AUD',
      sortOrder: 3,
      status: 'pending',
    })
    expect(rows[1]).toMatchObject({
      sortOrder: 4,
      currency: 'AUD',
      status: 'pending',
    })

    const audits = mock.getInsertedAudits()
    expect(audits).toHaveLength(3)
    expect(audits[0]).toMatchObject({
      organizationId: 'org-a',
      action: 'milestone.created',
      entityType: 'milestone',
      metadata: { amountMinor: 1200000, currency: 'AUD', sortOrder: 3, source: 'sow_import' },
    })
    expect(audits[2]).toMatchObject({
      organizationId: 'org-a',
      action: 'milestone.bulk_imported',
      entityType: 'project',
      entityId: 'proj-1',
      metadata: { count: 2, totalMinor: 1450050, currency: 'AUD' },
    })
    const serializedAudit = JSON.stringify(audits)
    expect(serializedAudit).not.toContain('Sensitive scope notes')
    expect(serializedAudit).not.toContain('Phase 4')
  })

  it('rejects empty batch, >50 batch, and sortOrder overflow past INT4_MAX', async () => {
    const mock = createMockDb({
      projectRow: { id: 'proj-1', status: 'active', currency: 'USD' },
    })
    const repo = new DrizzleMilestoneRepository(mock.db)

    await expect(repo.createMany('org-a', 'user-1', 'proj-1', [])).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    })
    await expect(
      repo.createMany(
        'org-a',
        'user-1',
        'proj-1',
        Array.from({ length: 51 }, (_, i) => ({ title: `P${i}`, amountMinor: 100 })),
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    })

    const overflowMock = createMockDb({
      projectRow: { id: 'proj-1', status: 'active', currency: 'USD' },
      nextOrder: String(INT4_MAX),
    })
    await expect(
      new DrizzleMilestoneRepository(overflowMock.db).createMany('org-a', 'user-1', 'proj-1', [
        { title: 'A', amountMinor: 100 },
        { title: 'B', amountMinor: 100 },
      ]),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    })
    expect(overflowMock.getInsertedMilestones()).toHaveLength(0)
  })

  it('rolls back transaction if audit write fails', async () => {
    const mock = createMockDb({
      projectRow: { id: 'proj-1', status: 'active', currency: 'USD' },
      failAuditInsert: true,
    })
    const repo = new DrizzleMilestoneRepository(mock.db)

    await expect(
      repo.createMany('org-a', 'user-1', 'proj-1', [{ title: 'Discovery', amountMinor: 100 }]),
    ).rejects.toThrow('audit write failed')
    expect(mock.rollbackSpy).toHaveBeenCalledTimes(1)
  })
})
