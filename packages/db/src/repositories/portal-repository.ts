import {
  type PublicApproveChangeOrderInput,
  type PublicDeclineChangeOrderInput,
  computeChangeOrderSummary,
} from '@hex/core/change-orders'
import {
  PORTAL_TOKEN_REGEX,
  type PublicRequestChangesInput,
  type PublicSignOffInput,
  computeMilestoneSummary,
} from '@hex/core/projects'
import { WORKSPACE_SETTINGS_DEFAULTS } from '@hex/core/schemas'
import {
  InvalidStateTransitionError,
  type ProjectStatus,
  transitionChangeOrder,
  transitionMilestone,
} from '@hex/core/states'
import { and, asc, desc, eq, ne } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError } from '../errors'
import { changeOrder, client, milestone, organization, project, workspaceSettings } from '../schema'
import { assertAdjustedScopeNonNegative, lockActivePortalProject, writeAuditLog } from './helpers'
import type {
  ChangeOrderRecord,
  MilestoneRecord,
  PortalRepository,
  PublicPortalChangeOrderDTO,
  PublicPortalMilestoneDTO,
  PublicPortalView,
} from './project-types'

/**
 * Explicit allowlist projection for zero-login public client portal responses.
 * Intentionally strips `organizationId`, `projectId`, `createdAt`, and `updatedAt`.
 */
export function toPublicMilestoneDto(row: MilestoneRecord): PublicPortalMilestoneDTO {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    dueDate: row.dueDate,
    amountMinor: row.amountMinor,
    currency: row.currency,
    sortOrder: row.sortOrder,
    status: row.status,
    signedOffAt: row.signedOffAt,
    signedOffBy: row.signedOffBy,
    revisionNote: row.revisionNote,
    revisionRequestedAt: row.revisionRequestedAt,
  }
}

/**
 * Explicit allowlist projection for public portal change orders.
 * Intentionally strips `organizationId`, `projectId`, `createdAt`, `updatedAt`, and rejects `draft`.
 */
export function toPublicChangeOrderDto(row: ChangeOrderRecord): PublicPortalChangeOrderDTO {
  if (row.status === 'draft') {
    throw new Error('Draft change orders cannot be projected to the public portal.')
  }
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    amountDeltaMinor: row.amountDeltaMinor,
    currency: row.currency,
    daysDelta: row.daysDelta,
    status: row.status,
    sentAt: row.sentAt,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy,
    declinedAt: row.declinedAt,
    declinedBy: row.declinedBy,
    declineNote: row.declineNote,
  }
}

export class DrizzlePortalRepository implements PortalRepository {
  constructor(private readonly db: Database) {}

  async getByToken(portalToken: string): Promise<PublicPortalView | null> {
    if (!PORTAL_TOKEN_REGEX.test(portalToken)) return null

    const [found] = await this.db
      .select({
        projectId: project.id,
        organizationId: project.organizationId,
        projectTitle: project.title,
        projectDescription: project.description,
        projectStatus: project.status,
        projectCurrency: project.currency,
        orgName: organization.name,
        brandColor: workspaceSettings.brandColor,
        clientName: client.name,
        clientCompany: client.company,
      })
      .from(project)
      .innerJoin(organization, eq(project.organizationId, organization.id))
      .innerJoin(
        client,
        and(eq(project.clientId, client.id), eq(client.organizationId, project.organizationId)),
      )
      .leftJoin(workspaceSettings, eq(workspaceSettings.organizationId, project.organizationId))
      .where(eq(project.portalToken, portalToken))
      .limit(1)

    if (!found || found.projectStatus === 'archived') return null

    const [milestones, visibleChangeOrders] = await Promise.all([
      this.db
        .select()
        .from(milestone)
        .where(
          and(
            eq(milestone.projectId, found.projectId),
            eq(milestone.organizationId, found.organizationId),
          ),
        )
        .orderBy(asc(milestone.sortOrder), asc(milestone.createdAt), asc(milestone.id)),
      this.db
        .select()
        .from(changeOrder)
        .where(
          and(
            eq(changeOrder.projectId, found.projectId),
            eq(changeOrder.organizationId, found.organizationId),
            ne(changeOrder.status, 'draft'),
          ),
        )
        .orderBy(desc(changeOrder.createdAt), asc(changeOrder.id)),
    ])

    return {
      workspace: {
        name: found.orgName,
        brandColor: found.brandColor ?? WORKSPACE_SETTINGS_DEFAULTS.brandColor,
      },
      project: {
        title: found.projectTitle,
        description: found.projectDescription,
        status: found.projectStatus as Exclude<ProjectStatus, 'archived'>,
        currency: found.projectCurrency,
      },
      client: { name: found.clientName, company: found.clientCompany },
      milestones: milestones.map(toPublicMilestoneDto),
      summary: computeMilestoneSummary(milestones, found.projectCurrency),
      changeOrders: visibleChangeOrders.map(toPublicChangeOrderDto),
      changeOrderSummary: computeChangeOrderSummary(visibleChangeOrders, found.projectCurrency),
    }
  }

  async signOffMilestone(
    portalToken: string,
    milestoneId: string,
    input: PublicSignOffInput,
  ): Promise<PublicPortalMilestoneDTO> {
    return this.db.transaction(async (tx) => {
      const proj = await lockActivePortalProject(tx, portalToken)
      const scope = and(
        eq(milestone.id, milestoneId),
        eq(milestone.projectId, proj.id),
        eq(milestone.organizationId, proj.organizationId),
      )

      const [existing] = await tx
        .select({ status: milestone.status })
        .from(milestone)
        .where(scope)
        .for('update')
        .limit(1)
      if (!existing) throw new RepoError(404, 'NOT_FOUND', 'Milestone not found for this project.')

      const nextStatus = transitionMilestone(existing.status, 'signed_off')

      const [updated] = await tx
        .update(milestone)
        .set({
          status: nextStatus,
          signedOffAt: new Date(),
          signedOffBy: input.signerName,
          revisionNote: null,
          revisionRequestedAt: null,
        })
        .where(and(scope, eq(milestone.status, 'ready_for_review')))
        .returning()

      if (!updated) {
        throw new InvalidStateTransitionError('milestone', existing.status, 'signed_off')
      }

      await writeAuditLog(tx, {
        organizationId: proj.organizationId,
        actorId: proj.clientId,
        actorType: 'client',
        action: 'milestone.signed_off',
        entityType: 'milestone',
        entityId: updated.id,
        metadata: {
          fromStatus: 'ready_for_review',
          toStatus: 'signed_off',
          amountMinor: updated.amountMinor,
          currency: updated.currency,
          sortOrder: updated.sortOrder,
        },
      })

      return toPublicMilestoneDto(updated)
    })
  }

  async requestMilestoneChanges(
    portalToken: string,
    milestoneId: string,
    input: PublicRequestChangesInput,
  ): Promise<PublicPortalMilestoneDTO> {
    return this.db.transaction(async (tx) => {
      const proj = await lockActivePortalProject(tx, portalToken)
      const scope = and(
        eq(milestone.id, milestoneId),
        eq(milestone.projectId, proj.id),
        eq(milestone.organizationId, proj.organizationId),
      )

      const [existing] = await tx
        .select({ status: milestone.status })
        .from(milestone)
        .where(scope)
        .for('update')
        .limit(1)
      if (!existing) throw new RepoError(404, 'NOT_FOUND', 'Milestone not found for this project.')

      if (existing.status !== 'ready_for_review') {
        throw new InvalidStateTransitionError('milestone', existing.status, 'in_progress')
      }
      const nextStatus = transitionMilestone(existing.status, 'in_progress')

      const [updated] = await tx
        .update(milestone)
        .set({
          status: nextStatus,
          revisionNote: input.note,
          revisionRequestedAt: new Date(),
        })
        .where(and(scope, eq(milestone.status, 'ready_for_review')))
        .returning()

      if (!updated) {
        throw new InvalidStateTransitionError('milestone', existing.status, 'in_progress')
      }

      await writeAuditLog(tx, {
        organizationId: proj.organizationId,
        actorId: proj.clientId,
        actorType: 'client',
        action: 'milestone.changes_requested',
        entityType: 'milestone',
        entityId: updated.id,
        metadata: { fromStatus: 'ready_for_review', toStatus: 'in_progress', hasNote: true },
      })

      return toPublicMilestoneDto(updated)
    })
  }

  async approveChangeOrder(
    portalToken: string,
    changeOrderId: string,
    input: PublicApproveChangeOrderInput,
  ): Promise<PublicPortalChangeOrderDTO> {
    return this.db.transaction(async (tx) => {
      const proj = await lockActivePortalProject(tx, portalToken, 'update')
      const scope = and(
        eq(changeOrder.id, changeOrderId),
        eq(changeOrder.projectId, proj.id),
        eq(changeOrder.organizationId, proj.organizationId),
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

      if (!existing || existing.status === 'draft') {
        throw new RepoError(404, 'NOT_FOUND', 'Change order not found for this project.')
      }

      const nextStatus = transitionChangeOrder(existing.status, 'approved')
      if (existing.amountDeltaMinor < 0) {
        await assertAdjustedScopeNonNegative(
          tx,
          proj.organizationId,
          proj.id,
          existing.amountDeltaMinor,
        )
      }

      const [updated] = await tx
        .update(changeOrder)
        .set({
          status: nextStatus,
          approvedAt: new Date(),
          approvedBy: input.signerName,
        })
        .where(and(scope, eq(changeOrder.status, 'sent')))
        .returning()

      if (!updated) {
        throw new InvalidStateTransitionError('change_order', existing.status, 'approved')
      }

      await writeAuditLog(tx, {
        organizationId: proj.organizationId,
        actorId: proj.clientId,
        actorType: 'client',
        action: 'change_order.approved',
        entityType: 'change_order',
        entityId: updated.id,
        metadata: {
          fromStatus: 'sent',
          toStatus: 'approved',
          amountDeltaMinor: updated.amountDeltaMinor,
          currency: updated.currency,
          daysDelta: updated.daysDelta,
        },
      })

      return toPublicChangeOrderDto(updated)
    })
  }

  async declineChangeOrder(
    portalToken: string,
    changeOrderId: string,
    input: PublicDeclineChangeOrderInput,
  ): Promise<PublicPortalChangeOrderDTO> {
    return this.db.transaction(async (tx) => {
      const proj = await lockActivePortalProject(tx, portalToken, 'share')
      const scope = and(
        eq(changeOrder.id, changeOrderId),
        eq(changeOrder.projectId, proj.id),
        eq(changeOrder.organizationId, proj.organizationId),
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

      if (!existing || existing.status === 'draft') {
        throw new RepoError(404, 'NOT_FOUND', 'Change order not found for this project.')
      }

      const nextStatus = transitionChangeOrder(existing.status, 'declined')

      const [updated] = await tx
        .update(changeOrder)
        .set({
          status: nextStatus,
          declinedAt: new Date(),
          declinedBy: input.signerName,
          declineNote: input.note ?? null,
        })
        .where(and(scope, eq(changeOrder.status, 'sent')))
        .returning()

      if (!updated) {
        throw new InvalidStateTransitionError('change_order', existing.status, 'declined')
      }

      await writeAuditLog(tx, {
        organizationId: proj.organizationId,
        actorId: proj.clientId,
        actorType: 'client',
        action: 'change_order.declined',
        entityType: 'change_order',
        entityId: updated.id,
        metadata: {
          fromStatus: 'sent',
          toStatus: 'declined',
          amountDeltaMinor: updated.amountDeltaMinor,
          currency: updated.currency,
          daysDelta: updated.daysDelta,
          hasNote: Boolean(input.note),
        },
      })

      return toPublicChangeOrderDto(updated)
    })
  }
}
