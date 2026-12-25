import { and, eq, sql } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError } from '../errors'
import { auditLog, changeOrder, milestone, project } from '../schema'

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

/**
 * Enforces deliverable link coupling before DB insert/update:
 * - Clearing `deliverableUrl` (`null`) automatically clears `deliverableLabel`.
 * - Setting a non-null `deliverableLabel` without a resulting `deliverableUrl` throws `400 VALIDATION_ERROR`.
 */
export function normalizeDeliverableInput(
  existingUrl: string | null | undefined,
  existingLabel: string | null | undefined,
  input: { deliverableUrl?: string | null; deliverableLabel?: string | null },
): { deliverableUrl?: string | null; deliverableLabel?: string | null } {
  const nextUrl = input.deliverableUrl !== undefined ? input.deliverableUrl : (existingUrl ?? null)
  let nextLabel =
    input.deliverableLabel !== undefined ? input.deliverableLabel : (existingLabel ?? null)

  if (nextUrl === null) {
    if (input.deliverableUrl === undefined && input.deliverableLabel) {
      throw new RepoError(
        400,
        'VALIDATION_ERROR',
        'Provide a deliverable https:// link before adding a link label.',
      )
    }
    if (input.deliverableUrl === null && input.deliverableLabel) {
      throw new RepoError(
        400,
        'VALIDATION_ERROR',
        'Provide a deliverable https:// link before adding a link label.',
      )
    }
    nextLabel = null
  }

  return {
    ...(input.deliverableUrl !== undefined ? { deliverableUrl: nextUrl } : {}),
    ...(input.deliverableLabel !== undefined || (input.deliverableUrl === null && existingLabel)
      ? { deliverableLabel: nextLabel }
      : {}),
  }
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
 * Enforces the `$0` net-scope floor inside a transaction:
 * `milestoneTotalMinor + approvedChangeOrderDeltaMinor + extraDeltaMinor >= 0`.
 * Callers must already hold an appropriate lock on the parent `project` row.
 */
export async function assertAdjustedScopeNonNegative(
  tx: DbTransaction,
  organizationId: string,
  projectId: string,
  extraDeltaMinor: number,
): Promise<void> {
  const [[milestoneRow], [approvedCoRow]] = await Promise.all([
    tx
      .select({
        total: sql<string>`COALESCE(SUM(${milestone.amountMinor})::bigint, 0)`,
      })
      .from(milestone)
      .where(and(eq(milestone.projectId, projectId), eq(milestone.organizationId, organizationId))),
    tx
      .select({
        total: sql<string>`COALESCE(SUM(${changeOrder.amountDeltaMinor})::bigint, 0)`,
      })
      .from(changeOrder)
      .where(
        and(
          eq(changeOrder.projectId, projectId),
          eq(changeOrder.organizationId, organizationId),
          eq(changeOrder.status, 'approved'),
        ),
      ),
  ])

  const milestoneTotal = BigInt(milestoneRow?.total ?? '0')
  const approvedCoDelta = BigInt(approvedCoRow?.total ?? '0')
  if (milestoneTotal + approvedCoDelta + BigInt(extraDeltaMinor) < 0n) {
    throw new RepoError(
      409,
      'CREDIT_EXCEEDS_SCOPE',
      'Scope credit cannot reduce total approved project scope below zero.',
    )
  }
}

/**
 * Locks a portal project `FOR SHARE` (or `FOR UPDATE` on credit approval) inside a transaction
 * to defeat archive/rotation and concurrent credit-floor races.
 * Returns `404` for invalid, rotated, or `archived` tokens without leaking existence.
 */
export async function lockActivePortalProject(
  tx: DbTransaction,
  portalToken: string,
  lockMode: 'share' | 'update' = 'share',
) {
  const [proj] = await tx
    .select({
      id: project.id,
      organizationId: project.organizationId,
      clientId: project.clientId,
      status: project.status,
    })
    .from(project)
    .where(eq(project.portalToken, portalToken))
    .for(lockMode)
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
