export class DuplicateClientEmailError extends Error {
  constructor() {
    super('A client with this email already exists in the workspace.')
    this.name = 'DuplicateClientEmailError'
  }
}

export class ClientHasLinkedRecordsError extends Error {
  constructor() {
    super('Cannot delete a client with linked projects or invoices.')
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
 * Returns minimal safe database error metadata for structured logging,
 * stripping query parameters (`error.params`) that may contain PII.
 */
export function formatSafeDbError(error: unknown): { name: string; code: string | null } {
  const name = error instanceof Error ? error.name : 'UnknownError'
  const code = getPostgresErrorCode(error)
  return { name, code }
}
