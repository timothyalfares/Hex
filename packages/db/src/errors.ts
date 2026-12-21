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

export class ClientNotFoundError extends Error {
  constructor() {
    super('Client not found in this workspace.')
    this.name = 'ClientNotFoundError'
  }
}

export class ProjectArchivedError extends Error {
  constructor() {
    super('Archived projects cannot be modified.')
    this.name = 'ProjectArchivedError'
  }
}

export class ProjectCompletedError extends Error {
  constructor() {
    super('Completed projects are read-only and cannot be modified.')
    this.name = 'ProjectCompletedError'
  }
}

export class MilestoneLockedError extends Error {
  constructor(message = 'Milestone terms are locked while in review or signed off.') {
    super(message)
    this.name = 'MilestoneLockedError'
  }
}

export class MilestoneNotFoundError extends Error {
  constructor() {
    super('Milestone not found for this project.')
    this.name = 'MilestoneNotFoundError'
  }
}

export class PortalNotFoundError extends Error {
  constructor() {
    super('Client portal link not found.')
    this.name = 'PortalNotFoundError'
  }
}

export class ProjectNotActiveError extends Error {
  constructor() {
    super('Project is not active for client sign-off.')
    this.name = 'ProjectNotActiveError'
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
