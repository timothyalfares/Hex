import type {
  AgencyMilestoneStatus,
  CreateMilestoneInput,
  UpdateMilestoneInput,
} from '@hex/core/projects'
import { transitionMilestone } from '@hex/core/states'
import { INT4_MAX } from '@hex/core/validation'
import { and, eq, sql } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError, getPostgresErrorCode } from '../errors'
import { milestone, project } from '../schema'
import {
  assertAdjustedScopeNonNegative,
  assertProjectWritable,
  buildPatch,
  normalizeDeliverableInput,
  writeAuditLog,
} from './helpers'
import type { MilestoneRecord, MilestoneRepository } from './project-types'

export class DrizzleMilestoneRepository implements MilestoneRepository {
  constructor(private readonly db: Database) {}

  async create(
    organizationId: string,
    actorId: string,
    projectId: string,
    input: CreateMilestoneInput,
  ): Promise<MilestoneRecord | null> {
    return this.db.transaction(async (tx) => {
      const [parentProject] = await tx
        .select({ id: project.id, status: project.status, currency: project.currency })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!parentProject) return null
      assertProjectWritable(parentProject.status)

      let sortOrder = input.sortOrder
      if (sortOrder === undefined) {
        const [maxRow] = await tx
          .select({
            nextOrder: sql<string>`COALESCE(MAX(${milestone.sortOrder})::bigint + 1, 0)`,
          })
          .from(milestone)
          .where(
            and(eq(milestone.projectId, projectId), eq(milestone.organizationId, organizationId)),
          )
        sortOrder = Math.min(Number(maxRow?.nextOrder ?? 0), INT4_MAX)
      }

      const deliverable = normalizeDeliverableInput(null, null, {
        deliverableUrl: input.deliverableUrl ?? null,
        deliverableLabel: input.deliverableLabel ?? null,
      })

      const [created] = await tx
        .insert(milestone)
        .values({
          organizationId,
          projectId,
          title: input.title,
          description: input.description ?? null,
          deliverableUrl: deliverable.deliverableUrl ?? null,
          deliverableLabel: deliverable.deliverableLabel ?? null,
          dueDate: input.dueDate ?? null,
          amountMinor: input.amountMinor,
          currency: parentProject.currency,
          sortOrder,
          status: 'pending',
        })
        .returning()

      if (!created) throw new Error('Failed to create milestone record.')

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'milestone.created',
        entityType: 'milestone',
        entityId: created.id,
        metadata: {
          amountMinor: created.amountMinor,
          currency: created.currency,
          sortOrder: created.sortOrder,
        },
      })

      return created
    })
  }

  async update(
    organizationId: string,
    actorId: string,
    projectId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
  ): Promise<MilestoneRecord | null> {
    return this.db.transaction(async (tx) => {
      const lockMode = input.amountMinor !== undefined ? 'update' : 'share'
      const [parentProject] = await tx
        .select({ status: project.status })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for(lockMode)
        .limit(1)

      if (!parentProject) return null
      assertProjectWritable(parentProject.status)

      const scope = and(
        eq(milestone.id, milestoneId),
        eq(milestone.projectId, projectId),
        eq(milestone.organizationId, organizationId),
      )
      const [existing] = await tx.select().from(milestone).where(scope).for('update').limit(1)

      if (!existing) return null
      if (existing.status === 'ready_for_review' || existing.status === 'signed_off') {
        throw new RepoError(
          409,
          'MILESTONE_LOCKED',
          'Milestone terms are locked while in review or signed off.',
        )
      }

      const normalizedDeliverable = normalizeDeliverableInput(
        existing.deliverableUrl,
        existing.deliverableLabel,
        input,
      )
      const { patch, changedFields } = buildPatch(
        existing,
        { ...input, ...normalizedDeliverable },
        [
          'title',
          'description',
          'deliverableUrl',
          'deliverableLabel',
          'dueDate',
          'amountMinor',
          'sortOrder',
        ],
      )
      if (changedFields.length === 0) return existing

      if (patch.amountMinor !== undefined && patch.amountMinor < existing.amountMinor) {
        await assertAdjustedScopeNonNegative(
          tx,
          organizationId,
          projectId,
          patch.amountMinor - existing.amountMinor,
        )
      }

      const [updated] = await tx.update(milestone).set(patch).where(scope).returning()
      if (!updated) return null

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'milestone.updated',
        entityType: 'milestone',
        entityId: updated.id,
        metadata: {
          changedFields,
          ...(patch.amountMinor !== undefined
            ? {
                fromAmountMinor: existing.amountMinor,
                toAmountMinor: patch.amountMinor,
                currency: existing.currency,
              }
            : {}),
        },
      })

      return updated
    })
  }

  async transitionStatus(
    organizationId: string,
    actorId: string,
    projectId: string,
    milestoneId: string,
    nextStatus: AgencyMilestoneStatus,
  ): Promise<MilestoneRecord | null> {
    return this.db.transaction(async (tx) => {
      const [parentProject] = await tx
        .select({ status: project.status })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('share')
        .limit(1)

      if (!parentProject) return null
      assertProjectWritable(parentProject.status)

      const scope = and(
        eq(milestone.id, milestoneId),
        eq(milestone.projectId, projectId),
        eq(milestone.organizationId, organizationId),
      )
      const [existing] = await tx.select().from(milestone).where(scope).for('update').limit(1)

      if (!existing) return null
      const validated = transitionMilestone(existing.status, nextStatus)

      const [updated] = await tx
        .update(milestone)
        .set({ status: validated })
        .where(scope)
        .returning()
      if (!updated) return null

      const action =
        existing.status === 'ready_for_review' && validated === 'in_progress'
          ? 'milestone.recalled'
          : 'milestone.status_changed'

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action,
        entityType: 'milestone',
        entityId: updated.id,
        metadata: { fromStatus: existing.status, toStatus: validated },
      })

      return updated
    })
  }

  async delete(
    organizationId: string,
    actorId: string,
    projectId: string,
    milestoneId: string,
  ): Promise<boolean> {
    try {
      return await this.db.transaction(async (tx) => {
        const [parentProject] = await tx
          .select({ status: project.status })
          .from(project)
          .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
          .for('update')
          .limit(1)

        if (!parentProject) return false
        assertProjectWritable(parentProject.status)

        const scope = and(
          eq(milestone.id, milestoneId),
          eq(milestone.projectId, projectId),
          eq(milestone.organizationId, organizationId),
        )
        const [existing] = await tx
          .select({
            status: milestone.status,
            amountMinor: milestone.amountMinor,
            currency: milestone.currency,
          })
          .from(milestone)
          .where(scope)
          .for('update')
          .limit(1)

        if (!existing) return false
        if (existing.status !== 'pending') {
          throw new RepoError(409, 'MILESTONE_LOCKED', 'Only pending milestones can be deleted.')
        }

        await assertAdjustedScopeNonNegative(tx, organizationId, projectId, -existing.amountMinor)

        const [deleted] = await tx
          .delete(milestone)
          .where(and(scope, eq(milestone.status, 'pending')))
          .returning({ id: milestone.id })

        if (!deleted) return false

        await writeAuditLog(tx, {
          organizationId,
          actorId,
          actorType: 'user',
          action: 'milestone.deleted',
          entityType: 'milestone',
          entityId: deleted.id,
          metadata: { amountMinor: existing.amountMinor, currency: existing.currency },
        })

        return true
      })
    } catch (error) {
      if (getPostgresErrorCode(error) === '23503') {
        throw new RepoError(
          409,
          'MILESTONE_LOCKED',
          'Cannot delete a milestone referenced by other records.',
        )
      }
      throw error
    }
  }
}
