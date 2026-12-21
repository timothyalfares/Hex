import { and, eq } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError } from '../errors'
import { auditLog, project } from '../schema'

export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0]

interface AuditLogInput {
  organizationId: string
  actorId: string | null
  actorType: 'user' | 'client' | 'system'
  action: string
  entityType: string
  entityId: string
  metadata: Record<string, unknown>
}

export async function writeAuditLog(tx: DbTransaction, entry: AuditLogInput): Promise<void> {
  await tx.insert(auditLog).values(entry)
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  return a === b
}

/**
 * Builds a minimal UPDATE patch comparing defined input keys against the existing row.
 * Prevents Drizzle's `No values to set` error and skips spurious no-op audit entries.
 */
export function buildPatch<T extends Record<string, unknown>, K extends keyof T & string>(
  existing: T,
  input: Partial<Pick<T, K>>,
  keys: readonly K[],
): { patch: Partial<Pick<T, K>>; changedFields: K[] } {
  const patch: Partial<Pick<T, K>> = {}
  const changedFields: K[] = []

  for (const key of keys) {
    const next = input[key]
    if (next !== undefined && !valuesEqual(next, existing[key])) {
      patch[key] = next
      changedFields.push(key)
    }
  }

  return { patch, changedFields }
}

export function assertProjectWritable(status: string): void {
  if (status === 'archived') {
    throw new RepoError(409, 'PROJECT_ARCHIVED', 'Archived projects cannot be modified.')
  }
  if (status === 'completed') {
    throw new RepoError(
      409,
      'PROJECT_COMPLETED',
      'Completed projects are read-only and cannot be modified.',
    )
  }
}

/**
 * Locks a portal project `FOR SHARE` inside a transaction to defeat archive/rotation races.
 * Returns `404` for invalid, rotated, or `archived` tokens without leaking existence.
 */
export async function lockActivePortalProject(tx: DbTransaction, portalToken: string) {
  const [proj] = await tx
    .select({
      id: project.id,
      organizationId: project.organizationId,
      clientId: project.clientId,
      status: project.status,
    })
    .from(project)
    .where(and(eq(project.portalToken, portalToken)))
    .for('share')
    .limit(1)

  if (!proj || proj.status === 'archived') {
    throw new RepoError(404, 'NOT_FOUND', 'Client portal link not found.')
  }
  if (proj.status === 'completed') {
    throw new RepoError(
      409,
      'PROJECT_COMPLETED',
      'Completed projects are read-only and cannot be modified.',
    )
  }
  if (proj.status !== 'active') {
    throw new RepoError(
      409,
      'INVALID_STATE_TRANSITION',
      'Project is not active for client sign-off.',
    )
  }
  return proj
}
