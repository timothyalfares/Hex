import { PORTAL_TOKEN_REGEX } from '@hex/core/projects'
import { describe, expect, it } from 'vitest'
import { formatSafeDbError, getPostgresErrorCode, getPostgresErrorConstraint } from '../errors'
import { generatePortalToken } from '../repositories/project-repository'

describe('database error helpers', () => {
  it('unwraps Postgres error codes from DrizzleQueryError-shaped cause objects', () => {
    const wrappedUnique = {
      name: 'DrizzleQueryError',
      message: 'Failed query: insert into client ...',
      params: ['alice@example.com'],
      cause: { code: '23505', detail: 'Key exists' },
    }
    expect(getPostgresErrorCode(wrappedUnique)).toBe('23505')

    const wrappedFk = {
      name: 'DrizzleQueryError',
      cause: { code: '23503' },
    }
    expect(getPostgresErrorCode(wrappedFk)).toBe('23503')
  })

  it('supports direct driver errors and returns null for unknown values', () => {
    expect(getPostgresErrorCode({ code: '23505' })).toBe('23505')
    expect(getPostgresErrorCode(new Error('plain error'))).toBeNull()
    expect(getPostgresErrorCode(null)).toBeNull()
  })

  it('unwraps Postgres constraint names from DrizzleQueryError-shaped cause objects', () => {
    expect(
      getPostgresErrorConstraint({
        name: 'DrizzleQueryError',
        cause: { code: '23503', constraint: 'project_client_id_client_id_fk' },
      }),
    ).toBe('project_client_id_client_id_fk')
    expect(getPostgresErrorConstraint({ constraint: 'client_org_email_uidx' })).toBe(
      'client_org_email_uidx',
    )
    expect(getPostgresErrorConstraint(new Error('plain error'))).toBeNull()
  })

  it('strips query params PII in formatSafeDbError', () => {
    const err = Object.assign(new Error('insert failed'), {
      params: ['secret@example.com'],
      cause: { code: '23505' },
    })
    const safe = formatSafeDbError(err)
    expect(safe).toEqual({ name: 'Error', code: '23505' })
    expect(JSON.stringify(safe)).not.toContain('secret@example.com')
  })

  it('generates unique 43-character base64url portal tokens', () => {
    const first = generatePortalToken()
    const second = generatePortalToken()
    expect(first).toMatch(PORTAL_TOKEN_REGEX)
    expect(second).toMatch(PORTAL_TOKEN_REGEX)
    expect(first).not.toBe(second)
  })
})
