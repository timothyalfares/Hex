import { randomBytes } from 'node:crypto'
import { canCreateProject, canWriteWorkspace } from '@hex/core/billing'
import { computeChangeOrderSummary } from '@hex/core/change-orders'
import type { CurrencyCode } from '@hex/core/money'
import {
  type CreateProjectInput,
  type ProjectQuery,
  type UpdateProjectInput,
  computeMilestoneSummary,
} from '@hex/core/projects'
import { WORKSPACE_SETTINGS_DEFAULTS, escapeLikePattern } from '@hex/core/schemas'
import { type ProjectStatus, transitionProject } from '@hex/core/states'
import { and, asc, count, desc, eq, notInArray, sql } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError, getPostgresErrorCode, getPostgresErrorConstraint } from '../errors'
import { changeOrder, client, milestone, project, workspaceSettings } from '../schema'
import { assertProjectWritable, buildPatch, writeAuditLog } from './helpers'
import type {
  ProjectDetailRecord,
  ProjectListItem,
  ProjectRecord,
  ProjectRepository,
} from './project-types'
import { queryLatestReminderMap } from './reminder-repository'

/** Generates a 256-bit URL-safe portal token (43 base64url characters). */
export function generatePortalToken(): string {
  return randomBytes(32).toString('base64url')
}

export class DrizzleProjectRepository implements ProjectRepository {
  constructor(private readonly db: Database) {}

  async list(
    organizationId: string,
    query: ProjectQuery,
  ): Promise<{ projects: ProjectListItem[]; total: number }> {
    const conditions = [eq(project.organizationId, organizationId)]
    if (query.status) conditions.push(eq(project.status, query.status))
    if (query.clientId) conditions.push(eq(project.clientId, query.clientId))
    if (query.q) {
      const pattern = `%${escapeLikePattern(query.q)}%`
      conditions.push(sql`${project.title} ILIKE ${pattern} ESCAPE '\\'`)
    }
    const whereClause = and(...conditions)
    const clientJoin = and(
      eq(project.clientId, client.id),
      eq(client.organizationId, organizationId),
    )

    const [rows, totalRows] = await Promise.all([
      this.db
        .select({
          id: project.id,
          organizationId: project.organizationId,
          clientId: project.clientId,
          title: project.title,
          description: project.description,
          status: project.status,
          currency: project.currency,
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
          clientName: client.name,
          clientCompany: client.company,
        })
        .from(project)
        .innerJoin(client, clientJoin)
        .where(whereClause)
        .orderBy(desc(project.createdAt), asc(project.id))
        .limit(query.limit)
        .offset(query.offset),
      this.db
        .select({ total: count() })
        .from(project)
        .innerJoin(client, clientJoin)
        .where(whereClause),
    ])

    return { projects: rows, total: Number(totalRows[0]?.total ?? 0) }
  }

  async findDetailById(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectDetailRecord | null> {
    const [found] = await this.db
      .select({
        project,
        client: {
          id: client.id,
          name: client.name,
          email: client.email,
          company: client.company,
        },
      })
      .from(project)
      .innerJoin(
        client,
        and(eq(project.clientId, client.id), eq(client.organizationId, organizationId)),
      )
      .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
      .limit(1)

    if (!found) return null

    const [milestones, changeOrders] = await Promise.all([
      this.db
        .select()
        .from(milestone)
        .where(
          and(eq(milestone.projectId, projectId), eq(milestone.organizationId, organizationId)),
        )
        .orderBy(asc(milestone.sortOrder), asc(milestone.createdAt), asc(milestone.id)),
      this.db
        .select()
        .from(changeOrder)
        .where(
          and(eq(changeOrder.projectId, projectId), eq(changeOrder.organizationId, organizationId)),
        )
        .orderBy(desc(changeOrder.createdAt), asc(changeOrder.id)),
    ])

    const [milestoneReminderMap, changeOrderReminderMap] = await Promise.all([
      queryLatestReminderMap(
        this.db,
        organizationId,
        'milestone',
        milestones.map((m) => m.id),
      ),
      queryLatestReminderMap(
        this.db,
        organizationId,
        'change_order',
        changeOrders.map((co) => co.id),
      ),
    ])

    const hydratedMilestones = milestones.map((m) => ({
      ...m,
      lastRemindedAt: milestoneReminderMap.get(m.id) ?? null,
    }))
    const hydratedChangeOrders = changeOrders.map((co) => ({
      ...co,
      lastRemindedAt: changeOrderReminderMap.get(co.id) ?? null,
    }))

    return {
      project: found.project,
      client: found.client,
      milestones: hydratedMilestones,
      summary: computeMilestoneSummary(hydratedMilestones, found.project.currency),
      changeOrders: hydratedChangeOrders,
      changeOrderSummary: computeChangeOrderSummary(hydratedChangeOrders, found.project.currency),
    }
  }

  async create(
    organizationId: string,
    actorId: string,
    input: CreateProjectInput,
  ): Promise<ProjectRecord> {
    try {
      return await this.db.transaction(async (tx) => {
        const [ownedClient] = await tx
          .select({ id: client.id })
          .from(client)
          .where(and(eq(client.id, input.clientId), eq(client.organizationId, organizationId)))
          .for('share')
          .limit(1)

        if (!ownedClient) {
          throw new RepoError(404, 'NOT_FOUND', 'Client not found in this workspace.')
        }

        // Lock workspace_settings row to serialize active-project quota checks inside the tx.
        const [settings] = await tx
          .select({
            defaultCurrency: workspaceSettings.defaultCurrency,
            plan: workspaceSettings.plan,
            subscriptionStatus: workspaceSettings.subscriptionStatus,
            trialEndsAt: workspaceSettings.trialEndsAt,
          })
          .from(workspaceSettings)
          .where(eq(workspaceSettings.organizationId, organizationId))
          .for('update')
          .limit(1)

        const billingState = settings
          ? {
              plan: settings.plan,
              subscriptionStatus: settings.subscriptionStatus,
              trialEndsAt: settings.trialEndsAt,
            }
          : { plan: 'trial' as const, subscriptionStatus: 'trialing' as const, trialEndsAt: null }
        const now = new Date()
        if (!canWriteWorkspace(billingState, now)) {
          throw new RepoError(
            402,
            'TRIAL_EXPIRED',
            'Your trial has expired or your subscription is inactive. Upgrade to Studio to create projects.',
          )
        }
        const [activeCountRow] = await tx
          .select({ total: count() })
          .from(project)
          .where(
            and(
              eq(project.organizationId, organizationId),
              notInArray(project.status, ['completed', 'archived']),
            ),
          )
        if (!canCreateProject(billingState, Number(activeCountRow?.total ?? 0), now)) {
          throw new RepoError(
            402,
            'TRIAL_LIMIT_REACHED',
            'Trial workspaces can have up to 5 active projects. Upgrade to Studio for unlimited projects.',
          )
        }

        const currency: CurrencyCode =
          input.currency ??
          (settings?.defaultCurrency as CurrencyCode | undefined) ??
          WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency

        const [created] = await tx
          .insert(project)
          .values({
            organizationId,
            clientId: input.clientId,
            title: input.title,
            description: input.description ?? null,
            status: 'active',
            currency,
            portalToken: generatePortalToken(),
          })
          .returning()

        if (!created) throw new Error('Failed to create project record.')

        await writeAuditLog(tx, {
          organizationId,
          actorId,
          actorType: 'user',
          action: 'project.created',
          entityType: 'project',
          entityId: created.id,
          metadata: { currency, status: 'active' },
        })

        return created
      })
    } catch (error) {
      if (
        getPostgresErrorCode(error) === '23503' &&
        getPostgresErrorConstraint(error) === 'project_client_id_client_id_fk'
      ) {
        throw new RepoError(404, 'NOT_FOUND', 'Client not found in this workspace.')
      }
      throw error
    }
  }

  async update(
    organizationId: string,
    actorId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectRecord | null> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!existing) return null
      assertProjectWritable(existing.status)

      const { patch, changedFields } = buildPatch(existing, input, ['title', 'description'])
      if (changedFields.length === 0) return existing

      const [updated] = await tx
        .update(project)
        .set(patch)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .returning()

      if (!updated) return null

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'project.updated',
        entityType: 'project',
        entityId: updated.id,
        metadata: { changedFields },
      })

      return updated
    })
  }

  async transitionStatus(
    organizationId: string,
    actorId: string,
    projectId: string,
    nextStatus: ProjectStatus,
  ): Promise<ProjectRecord | null> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!existing) return null
      const validated = transitionProject(existing.status, nextStatus)

      const [updated] = await tx
        .update(project)
        .set({ status: validated })
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .returning()

      if (!updated) return null

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'project.status_changed',
        entityType: 'project',
        entityId: updated.id,
        metadata: { fromStatus: existing.status, toStatus: validated },
      })

      return updated
    })
  }

  async rotatePortalToken(
    organizationId: string,
    actorId: string,
    projectId: string,
  ): Promise<{ portalToken: string } | null> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: project.id, status: project.status })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .for('update')
        .limit(1)

      if (!existing) return null
      if (existing.status === 'archived') {
        throw new RepoError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be modified.')
      }

      const [updated] = await tx
        .update(project)
        .set({ portalToken: generatePortalToken() })
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .returning({ portalToken: project.portalToken })

      if (!updated) return null

      await writeAuditLog(tx, {
        organizationId,
        actorId,
        actorType: 'user',
        action: 'project.portal_token_rotated',
        entityType: 'project',
        entityId: projectId,
        metadata: {},
      })

      return { portalToken: updated.portalToken }
    })
  }
}
