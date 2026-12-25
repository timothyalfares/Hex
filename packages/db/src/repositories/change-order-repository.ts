import {
  type AgencyChangeOrderStatus,
  type CreateChangeOrderInput,
  type UpdateChangeOrderInput,
  hasChangeOrderDelta,
} from '@hex/core/change-orders'
import { transitionChangeOrder } from '@hex/core/states'
import { and, eq } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError, getPostgresErrorCode } from '../errors'
import { changeOrder, project } from '../schema'
import {
  assertAdjustedScopeNonNegative,
  assertProjectWritable,
  buildPatch,
  normalizeDeliverableInput,
  writeAuditLog,
} from './helpers'
import type { ChangeOrderRecord, ChangeOrderRepository } from './project-types'

export class DrizzleChangeOrderRepository implements ChangeOrderRepository {
  constructor(private readonly db: Database) {}

  async create(
    organizationId: string,
    actorId: string,
    isAdmin: boolean,
    projectId: string,
    input: CreateChangeOrderInput,
  ): Promise<ChangeOrderRecord | null> {
    return this.db.transaction(async (tx) => {
      const [parentProject] = await tx
        .select({ id: project.id, status: project.status, currency: project.currency })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!parentProject) return null
      assertProjectWritable(parentProject.status)

      if (input.amountDeltaMinor < 0 && !isAdmin) {
        throw new RepoError(
          403,
          'FORBIDDEN_ROLE',
          'Only workspace owners or admins can create negative scope credits.',
        )
      }
      if (input.amountDeltaMinor < 0) {
        await assertAdjustedScopeNonNegative(tx, organizationId, projectId, input.amountDeltaMinor)
      }

      const deliverable = normalizeDeliverableInput(null, null, {
        deliverableUrl: input.deliverableUrl ?? null,
        deliverableLabel: input.deliverableLabel ?? null,
      })

      const [created] = await tx
        .insert(changeOrder)
        .values({
          organizationId,
          projectId,
          title: input.title,
          description: input.description ?? null,
          deliverableUrl: deliverable.deliverableUrl ?? null,
          deliverableLabel: deliverable.deliverableLabel ?? null,
          amountDeltaMinor: input.amountDeltaMinor,
          currency: parentProject.currency,
          daysDelta: input.daysDelta,
          status: 'draft',
          sentAt: null,
        })
        .returning()

      if (!created) throw new Error('Failed to create change order record.')

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'change_order.created',
        entityType: 'change_order',
        entityId: created.id,
        metadata: {
          amountDeltaMinor: created.amountDeltaMinor,
          currency: created.currency,
          daysDelta: created.daysDelta,
        },
      })

      return created
    })
  }

  async update(
    organizationId: string,
    actorId: string,
    isAdmin: boolean,
    projectId: string,
    changeOrderId: string,
    input: UpdateChangeOrderInput,
  ): Promise<ChangeOrderRecord | null> {
    return this.db.transaction(async (tx) => {
      const [parentProject] = await tx
        .select({ status: project.status })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!parentProject) return null
      assertProjectWritable(parentProject.status)

      const scope = and(
        eq(changeOrder.id, changeOrderId),
        eq(changeOrder.projectId, projectId),
        eq(changeOrder.organizationId, organizationId),
      )
      const [existing] = await tx.select().from(changeOrder).where(scope).for('update').limit(1)

      if (!existing) return null
      if (existing.status !== 'draft') {
        throw new RepoError(409, 'CHANGE_ORDER_LOCKED', 'Only draft change orders can be edited.')
      }

      const nextAmount = input.amountDeltaMinor ?? existing.amountDeltaMinor
      const nextDays = input.daysDelta ?? existing.daysDelta
      if ((existing.amountDeltaMinor < 0 || nextAmount < 0) && !isAdmin) {
        throw new RepoError(
          403,
          'FORBIDDEN_ROLE',
          'Only workspace owners or admins can edit negative scope credits.',
        )
      }
      if (!hasChangeOrderDelta(nextAmount, nextDays)) {
        throw new RepoError(
          400,
          'VALIDATION_ERROR',
          'Change order must include a price or timeline change.',
        )
      }
      if (nextAmount < 0) {
        await assertAdjustedScopeNonNegative(tx, organizationId, projectId, nextAmount)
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
          'amountDeltaMinor',
          'daysDelta',
        ],
      )
      if (changedFields.length === 0) return existing

      const [updated] = await tx.update(changeOrder).set(patch).where(scope).returning()
      if (!updated) return null

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'change_order.updated',
        entityType: 'change_order',
        entityId: updated.id,
        metadata: {
          changedFields,
          ...(patch.amountDeltaMinor !== undefined
            ? {
                fromAmountDeltaMinor: existing.amountDeltaMinor,
                toAmountDeltaMinor: patch.amountDeltaMinor,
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
    isAdmin: boolean,
    projectId: string,
    changeOrderId: string,
    nextStatus: AgencyChangeOrderStatus,
  ): Promise<ChangeOrderRecord | null> {
    return this.db.transaction(async (tx) => {
      const [parentProject] = await tx
        .select({ status: project.status })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!parentProject) return null
      assertProjectWritable(parentProject.status)

      const scope = and(
        eq(changeOrder.id, changeOrderId),
        eq(changeOrder.projectId, projectId),
        eq(changeOrder.organizationId, organizationId),
      )
      const [existing] = await tx.select().from(changeOrder).where(scope).for('update').limit(1)

      if (!existing) return null
      if (existing.amountDeltaMinor < 0 && !isAdmin) {
        throw new RepoError(
          403,
          'FORBIDDEN_ROLE',
          'Only workspace owners or admins can send or recall negative scope credits.',
        )
      }

      const validated = transitionChangeOrder(existing.status, nextStatus)
      if (validated === 'sent' && existing.amountDeltaMinor < 0) {
        await assertAdjustedScopeNonNegative(
          tx,
          organizationId,
          projectId,
          existing.amountDeltaMinor,
        )
      }

      const [updated] = await tx
        .update(changeOrder)
        .set({
          status: validated,
          sentAt: validated === 'sent' ? new Date() : null,
        })
        .where(scope)
        .returning()

      if (!updated) return null

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: validated === 'sent' ? 'change_order.sent' : 'change_order.recalled',
        entityType: 'change_order',
        entityId: updated.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: validated,
          amountDeltaMinor: existing.amountDeltaMinor,
          currency: existing.currency,
          daysDelta: existing.daysDelta,
        },
      })

      return updated
    })
  }

  async delete(
    organizationId: string,
    actorId: string,
    projectId: string,
    changeOrderId: string,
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
          eq(changeOrder.id, changeOrderId),
          eq(changeOrder.projectId, projectId),
          eq(changeOrder.organizationId, organizationId),
        )
        const [existing] = await tx
          .select({
            status: changeOrder.status,
            amountDeltaMinor: changeOrder.amountDeltaMinor,
            currency: changeOrder.currency,
            daysDelta: changeOrder.daysDelta,
          })
          .from(changeOrder)
          .where(scope)
          .for('update')
          .limit(1)

        if (!existing) return false
        if (existing.status !== 'draft') {
          throw new RepoError(
            409,
            'CHANGE_ORDER_LOCKED',
            'Only draft change orders can be deleted.',
          )
        }

        const [deleted] = await tx
          .delete(changeOrder)
          .where(and(scope, eq(changeOrder.status, 'draft')))
          .returning({ id: changeOrder.id })

        if (!deleted) return false

        await writeAuditLog(tx, {
          organizationId,
          actorId,
          actorType: 'user',
          action: 'change_order.deleted',
          entityType: 'change_order',
          entityId: deleted.id,
          metadata: {
            amountDeltaMinor: existing.amountDeltaMinor,
            currency: existing.currency,
            daysDelta: existing.daysDelta,
          },
        })

        return true
      })
    } catch (error) {
      if (getPostgresErrorCode(error) === '23503') {
        throw new RepoError(
          409,
          'CHANGE_ORDER_LOCKED',
          'Cannot delete a change order referenced by other records.',
        )
      }
      throw error
    }
  }
}
