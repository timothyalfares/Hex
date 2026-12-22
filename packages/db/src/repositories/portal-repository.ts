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
  transitionMilestone,
} from '@hex/core/states'
import { and, asc, eq } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError } from '../errors'
import { client, milestone, organization, project, workspaceSettings } from '../schema'
import { lockActivePortalProject, writeAuditLog } from './helpers'
import type {
  MilestoneRecord,
  PortalRepository,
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

    const milestones = await this.db
      .select()
      .from(milestone)
      .where(
        and(
          eq(milestone.projectId, found.projectId),
          eq(milestone.organizationId, found.organizationId),
        ),
      )
      .orderBy(asc(milestone.sortOrder), asc(milestone.createdAt), asc(milestone.id))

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
}
