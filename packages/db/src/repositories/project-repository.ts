import { randomBytes } from 'node:crypto'
import type { CurrencyCode } from '@hex/core/money'
import {
  type CreateProjectInput,
  type ProjectQuery,
  type UpdateProjectInput,
  computeMilestoneSummary,
} from '@hex/core/projects'
import { WORKSPACE_SETTINGS_DEFAULTS, escapeLikePattern } from '@hex/core/schemas'
import { type MilestoneStatus, type ProjectStatus, transitionProject } from '@hex/core/states'
import { and, asc, count, desc, eq, sql } from 'drizzle-orm'
import type { Database } from '../client'
import {
  ClientNotFoundError,
  ProjectArchivedError,
  ProjectCompletedError,
  getPostgresErrorCode,
  getPostgresErrorConstraint,
} from '../errors'
import { auditLog, client, milestone, project, workspaceSettings } from '../schema'
import type {
  MilestoneRecord,
  ProjectDetailRecord,
  ProjectListItem,
  ProjectRecord,
  ProjectRepository,
} from './project-types'

/** Generates a 256-bit URL-safe portal token (43 base64url characters). */
export function generatePortalToken(): string {
  return randomBytes(32).toString('base64url')
}

function mapProjectRow(row: typeof project.$inferSelect): ProjectRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    clientId: row.clientId,
    title: row.title,
    description: row.description,
    status: row.status as ProjectStatus,
    currency: row.currency as CurrencyCode,
    portalToken: row.portalToken,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export function mapMilestoneRow(row: typeof milestone.$inferSelect): MilestoneRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    title: row.title,
    description: row.description,
    dueDate: row.dueDate,
    amountMinor: row.amountMinor,
    currency: row.currency as CurrencyCode,
    sortOrder: row.sortOrder,
    status: row.status as MilestoneStatus,
    signedOffAt: row.signedOffAt,
    signedOffBy: row.signedOffBy,
    revisionNote: row.revisionNote,
    revisionRequestedAt: row.revisionRequestedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export class DrizzleProjectRepository implements ProjectRepository {
  constructor(private readonly db: Database) {}

  async list(
    organizationId: string,
    query: ProjectQuery,
  ): Promise<{ projects: ProjectListItem[]; total: number }> {
    const conditions = [eq(project.organizationId, organizationId)]
    if (query.status) {
      conditions.push(eq(project.status, query.status))
    }
    if (query.clientId) {
      conditions.push(eq(project.clientId, query.clientId))
    }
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

    return {
      projects: rows.map((row) => ({
        id: row.id,
        organizationId: row.organizationId,
        clientId: row.clientId,
        title: row.title,
        description: row.description,
        status: row.status as ProjectStatus,
        currency: row.currency as CurrencyCode,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        clientName: row.clientName,
        clientCompany: row.clientCompany,
      })),
      total: Number(totalRows[0]?.total ?? 0),
    }
  }

  async findDetailById(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectDetailRecord | null> {
    const rows = await this.db
      .select({
        project,
        clientId: client.id,
        clientName: client.name,
        clientEmail: client.email,
        clientCompany: client.company,
      })
      .from(project)
      .innerJoin(
        client,
        and(eq(project.clientId, client.id), eq(client.organizationId, organizationId)),
      )
      .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
      .limit(1)

    const found = rows[0]
    if (!found) return null

    const milestoneRows = await this.db
      .select()
      .from(milestone)
      .where(and(eq(milestone.projectId, projectId), eq(milestone.organizationId, organizationId)))
      .orderBy(asc(milestone.sortOrder), asc(milestone.createdAt), asc(milestone.id))

    const mappedProject = mapProjectRow(found.project)
    const mappedMilestones = milestoneRows.map(mapMilestoneRow)

    return {
      project: mappedProject,
      client: {
        id: found.clientId,
        name: found.clientName,
        email: found.clientEmail,
        company: found.clientCompany,
      },
      milestones: mappedMilestones,
      summary: computeMilestoneSummary(mappedMilestones, mappedProject.currency),
    }
  }

  async create(
    organizationId: string,
    actorId: string,
    input: CreateProjectInput,
  ): Promise<ProjectRecord> {
    try {
      return await this.db.transaction(async (tx) => {
        // Lock client row FOR SHARE inside the transaction to prevent TOCTOU races with DELETE /clients/:id.
        const [ownedClient] = await tx
          .select({ id: client.id })
          .from(client)
          .where(and(eq(client.id, input.clientId), eq(client.organizationId, organizationId)))
          .for('share')
          .limit(1)

        if (!ownedClient) {
          throw new ClientNotFoundError()
        }

        let currency: CurrencyCode = input.currency ?? WORKSPACE_SETTINGS_DEFAULTS.defaultCurrency
        if (!input.currency) {
          const [settings] = await tx
            .select({ defaultCurrency: workspaceSettings.defaultCurrency })
            .from(workspaceSettings)
            .where(eq(workspaceSettings.organizationId, organizationId))
            .limit(1)
          if (settings) {
            currency = settings.defaultCurrency as CurrencyCode
          }
        }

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

        if (!created) {
          throw new Error('Failed to create project record.')
        }

        // Never log portalToken in audit_log.
        await tx.insert(auditLog).values({
          organizationId,
          actorId,
          actorType: 'user',
          action: 'project.created',
          entityType: 'project',
          entityId: created.id,
          metadata: { currency, status: 'active' },
        })

        return mapProjectRow(created)
      })
    } catch (error) {
      if (
        getPostgresErrorCode(error) === '23503' &&
        getPostgresErrorConstraint(error) === 'project_client_id_client_id_fk'
      ) {
        throw new ClientNotFoundError()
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
      if (existing.status === 'archived') throw new ProjectArchivedError()
      if (existing.status === 'completed') throw new ProjectCompletedError()

      const patch: Partial<typeof project.$inferInsert> = {}
      const changedFields: string[] = []
      if (input.title !== undefined && input.title !== existing.title) {
        patch.title = input.title
        changedFields.push('title')
      }
      if (input.description !== undefined && input.description !== existing.description) {
        patch.description = input.description
        changedFields.push('description')
      }

      if (changedFields.length === 0) {
        return mapProjectRow(existing)
      }

      const [updated] = await tx
        .update(project)
        .set(patch)
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .returning()

      if (!updated) return null

      await tx.insert(auditLog).values({
        organizationId,
        actorId,
        actorType: 'user',
        action: 'project.updated',
        entityType: 'project',
        entityId: updated.id,
        metadata: { changedFields },
      })

      return mapProjectRow(updated)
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

      const fromStatus = existing.status as ProjectStatus
      const validated = transitionProject(fromStatus, nextStatus)

      const [updated] = await tx
        .update(project)
        .set({ status: validated })
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .returning()

      if (!updated) return null

      await tx.insert(auditLog).values({
        organizationId,
        actorId,
        actorType: 'user',
        action: 'project.status_changed',
        entityType: 'project',
        entityId: updated.id,
        metadata: { fromStatus, toStatus: validated },
      })

      return mapProjectRow(updated)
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
      if (existing.status === 'archived') throw new ProjectArchivedError()

      const nextToken = generatePortalToken()
      const [updated] = await tx
        .update(project)
        .set({ portalToken: nextToken })
        .where(and(eq(project.id, projectId), eq(project.organizationId, organizationId)))
        .returning({ portalToken: project.portalToken })

      if (!updated) return null

      // Never store old or new portal tokens inside audit_log.
      await tx.insert(auditLog).values({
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
