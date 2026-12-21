import { describe, expect, it } from 'vitest'
import { formatSafeDbError, getPostgresErrorCode } from '../errors'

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

  it('strips query params PII in formatSafeDbError', () => {
    const err = Object.assign(new Error('insert failed'), {
      params: ['secret@example.com'],
      cause: { code: '23505' },
    })
    const safe = formatSafeDbError(err)
    expect(safe).toEqual({ name: 'Error', code: '23505' })
    expect(JSON.stringify(safe)).not.toContain('secret@example.com')
  })
})
