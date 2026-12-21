import type { ApiErrorCode } from '@hex/core/schemas'

/**
 * Single typed repository error carrying HTTP status and canonical `ApiErrorCode`.
 * Hono's global `onError` handler converts this directly to the standard JSON error envelope.
 */
export class RepoError extends Error {
  constructor(
    public readonly status: 404 | 409,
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

/**
 * Unwraps the PostgreSQL constraint name from Drizzle's `DrizzleQueryError`
 * (`error.cause.constraint`) or directly from a `postgres.js` error (`error.constraint`).
 */
export function getPostgresErrorConstraint(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null

  const candidate = error as { constraint?: unknown; cause?: unknown }
  if (candidate.cause && typeof candidate.cause === 'object') {
    const causeConstraint = (candidate.cause as { constraint?: unknown }).constraint
    if (typeof causeConstraint === 'string' && causeConstraint.length > 0) {
      return causeConstraint
    }
  }
  if (typeof candidate.constraint === 'string' && candidate.constraint.length > 0) {
    return candidate.constraint
  }
  return null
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
