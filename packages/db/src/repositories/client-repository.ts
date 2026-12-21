import {
  type ClientQuery,
  type CreateClientInput,
  type UpdateClientInput,
  escapeLikePattern,
} from '@hex/core/schemas'
import { and, asc, count, desc, eq, or, sql } from 'drizzle-orm'
import type { Database } from '../client'
import {
  ClientHasLinkedRecordsError,
  DuplicateClientEmailError,
  getPostgresErrorCode,
} from '../errors'
import { auditLog, client } from '../schema'
import type { ClientRecord, ClientRepository } from './types'

function buildSearchCondition(organizationId: string, q: string | undefined) {
  const orgFilter = eq(client.organizationId, organizationId)
  if (!q) return orgFilter

  const pattern = `%${escapeLikePattern(q)}%`
  const likeMatch = or(
    sql`${client.name} ILIKE ${pattern} ESCAPE '\\'`,
    sql`${client.email} ILIKE ${pattern} ESCAPE '\\'`,
    sql`${client.company} ILIKE ${pattern} ESCAPE '\\'`,
  )
  return and(orgFilter, likeMatch)
}

export class DrizzleClientRepository implements ClientRepository {
  constructor(private readonly db: Database) {}

  async list(
    organizationId: string,
    query: ClientQuery,
  ): Promise<{ clients: ClientRecord[]; total: number }> {
    const whereClause = buildSearchCondition(organizationId, query.q)

    const [rows, totalRows] = await Promise.all([
      this.db
        .select()
        .from(client)
        .where(whereClause)
        .orderBy(desc(client.createdAt), asc(client.id))
        .limit(query.limit)
        .offset(query.offset),
      this.db.select({ total: count() }).from(client).where(whereClause),
    ])

    return {
      clients: rows,
      total: Number(totalRows[0]?.total ?? 0),
    }
  }

  async findById(organizationId: string, id: string): Promise<ClientRecord | null> {
    const rows = await this.db
      .select()
      .from(client)
      .where(and(eq(client.id, id), eq(client.organizationId, organizationId)))
      .limit(1)
    return rows[0] ?? null
  }

  async create(
    organizationId: string,
    actorId: string,
    input: CreateClientInput,
  ): Promise<ClientRecord> {
    try {
      return await this.db.transaction(async (tx) => {
        const [created] = await tx
          .insert(client)
          .values({
            organizationId,
            name: input.name,
            email: input.email,
            company: input.company ?? null,
            phone: input.phone ?? null,
            notes: input.notes ?? null,
          })
          .returning()

        if (!created) {
          throw new Error('Failed to create client record.')
        }

        const changedFields = Object.entries(input)
          .filter(([, value]) => value !== undefined)
          .map(([key]) => key)

        // Append-only non-PII audit metadata: record field names only, never raw email/phone/notes.
        await tx.insert(auditLog).values({
          organizationId,
          actorId,
          actorType: 'user',
          action: 'client.created',
          entityType: 'client',
          entityId: created.id,
          metadata: { changedFields },
        })

        return created
      })
    } catch (error) {
      if (getPostgresErrorCode(error) === '23505') {
        throw new DuplicateClientEmailError()
      }
      throw error
    }
  }

  async update(
    organizationId: string,
    actorId: string,
    id: string,
    input: UpdateClientInput,
  ): Promise<ClientRecord | null> {
    const patch: Partial<typeof client.$inferInsert> = {}
    const changedFields: string[] = []

    if (input.name !== undefined) {
      patch.name = input.name
      changedFields.push('name')
    }
    if (input.email !== undefined) {
      patch.email = input.email
      changedFields.push('email')
    }
    if (input.company !== undefined) {
      patch.company = input.company
      changedFields.push('company')
    }
    if (input.phone !== undefined) {
      patch.phone = input.phone
      changedFields.push('phone')
    }
    if (input.notes !== undefined) {
      patch.notes = input.notes
      changedFields.push('notes')
    }

    try {
      return await this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(client)
          .set(patch)
          .where(and(eq(client.id, id), eq(client.organizationId, organizationId)))
          .returning()

        if (!updated) {
          return null
        }

        await tx.insert(auditLog).values({
          organizationId,
          actorId,
          actorType: 'user',
          action: 'client.updated',
          entityType: 'client',
          entityId: updated.id,
          metadata: { changedFields },
        })

        return updated
      })
    } catch (error) {
      if (getPostgresErrorCode(error) === '23505') {
        throw new DuplicateClientEmailError()
      }
      throw error
    }
  }

  async delete(organizationId: string, actorId: string, id: string): Promise<boolean> {
    try {
      return await this.db.transaction(async (tx) => {
        // Delete with RETURNING inside the transaction so failed/concurrent deletes emit zero phantom audit rows.
        const [deleted] = await tx
          .delete(client)
          .where(and(eq(client.id, id), eq(client.organizationId, organizationId)))
          .returning({ id: client.id })

        if (!deleted) {
          return false
        }

        await tx.insert(auditLog).values({
          organizationId,
          actorId,
          actorType: 'user',
          action: 'client.deleted',
          entityType: 'client',
          entityId: deleted.id,
          metadata: { changedFields: [] },
        })

        return true
      })
    } catch (error) {
      if (getPostgresErrorCode(error) === '23503') {
        throw new ClientHasLinkedRecordsError()
      }
      throw error
    }
  }
}
