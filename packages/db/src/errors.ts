import type { ApiErrorCode } from '@hex/core/schemas'

/**
 * Single typed repository error carrying HTTP status and canonical `ApiErrorCode`.
 * Hono's global `onError` handler converts this directly to the standard JSON error envelope.
 */
export class RepoError extends Error {
  constructor(
    public readonly status: 400 | 402 | 403 | 404 | 409,
    public readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'RepoError'
  }
}

export class DuplicateClientEmailError extends RepoError {
  constructor() {
    super(409, 'DUPLICATE_EMAIL', 'A client with this email already exists in the workspace.')
    this.name = 'DuplicateClientEmailError'
  }
}

export class ClientHasLinkedRecordsError extends RepoError {
  constructor() {
    super(
      409,
      'CLIENT_HAS_LINKED_RECORDS',
      'Cannot delete a client with linked projects or invoices.',
    )
    this.name = 'ClientHasLinkedRecordsError'
  }
}

/**
 * Unwraps PostgreSQL error codes from Drizzle's `DrizzleQueryError` (`error.cause.code`)
 * or directly from a `postgres.js` error (`error.code`).
 */
export function getPostgresErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null

  const candidate = error as { code?: unknown; cause?: unknown }
  if (candidate.cause && typeof candidate.cause === 'object') {
    const causeCode = (candidate.cause as { code?: unknown }).code
    if (typeof causeCode === 'string' && causeCode.length > 0) {
      return causeCode
    }
  }
  if (typeof candidate.code === 'string' && candidate.code.length > 0) {
    return candidate.code
  }
  return null
}

function readConstraintField(obj: unknown): string | null {
  if (!obj || typeof obj !== 'object') return null
  const rec = obj as { constraint_name?: unknown; constraint?: unknown }
  if (typeof rec.constraint_name === 'string' && rec.constraint_name.length > 0) {
    return rec.constraint_name
  }
  if (typeof rec.constraint === 'string' && rec.constraint.length > 0) {
    return rec.constraint
  }
  return null
}

/**
 * Unwraps the PostgreSQL constraint name from Drizzle's `DrizzleQueryError` (`error.cause`)
 * or directly from a driver error. Checks `constraint_name` (`postgres.js`) first and falls
 * back to `constraint` (`node-postgres`).
 */
export function getPostgresErrorConstraint(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null

  const candidate = error as { cause?: unknown }
  return readConstraintField(candidate.cause) ?? readConstraintField(candidate)
}

/**
 * Returns minimal safe database error metadata for structured logging,
 * stripping query parameters (`error.params`) that may contain PII.
 */
export function formatSafeDbError(error: unknown): { name: string; code: string | null } {
  const name = error instanceof Error ? error.name : 'UnknownError'
  const code = getPostgresErrorCode(error)
  return { name, code }
}
