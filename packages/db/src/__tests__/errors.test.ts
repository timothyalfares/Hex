import { PORTAL_TOKEN_REGEX } from '@hex/core/projects'
import { describe, expect, it } from 'vitest'
import {
  ClientHasLinkedRecordsError,
  DuplicateClientEmailError,
  RepoError,
  formatSafeDbError,
  getPostgresErrorCode,
  getPostgresErrorConstraint,
} from '../errors'
import { assertProjectWritable, buildPatch } from '../repositories/helpers'
import {
  toPublicChangeOrderDto,
  toPublicInvoiceDto,
  toPublicMilestoneDto,
} from '../repositories/portal-repository'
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

  it('unwraps Postgres constraint names from postgres.js constraint_name and fallback constraint', () => {
    // postgres.js uses constraint_name on the wire error wrapped in DrizzleQueryError.cause
    expect(
      getPostgresErrorConstraint({
        name: 'DrizzleQueryError',
        cause: { code: '23503', constraint_name: 'project_client_id_client_id_fk' },
      }),
    ).toBe('project_client_id_client_id_fk')
    expect(getPostgresErrorConstraint({ constraint_name: 'client_org_email_uidx' })).toBe(
      'client_org_email_uidx',
    )
    // Fallback for node-postgres / pg error shape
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

  it('constructs RepoError and subclasses with expected status and error code', () => {
    const generic = new RepoError(404, 'NOT_FOUND', 'Missing record.')
    expect(generic).toMatchObject({ status: 404, code: 'NOT_FOUND', name: 'RepoError' })

    const dup = new DuplicateClientEmailError()
    expect(dup).toBeInstanceOf(RepoError)
    expect(dup).toMatchObject({ status: 409, code: 'DUPLICATE_EMAIL' })

    const linked = new ClientHasLinkedRecordsError()
    expect(linked).toBeInstanceOf(RepoError)
    expect(linked).toMatchObject({ status: 409, code: 'CLIENT_HAS_LINKED_RECORDS' })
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

  it('strips internal tenant/project/timestamp fields in toPublicMilestoneDto', () => {
    const now = new Date('2026-01-01T00:00:00Z')
    const dto = toPublicMilestoneDto({
      id: 'm-1',
      organizationId: 'org-secret',
      projectId: 'proj-secret',
      title: 'Discovery',
      description: 'Scope doc',
      dueDate: now,
      amountMinor: 150_000,
      currency: 'AUD',
      sortOrder: 0,
      status: 'ready_for_review',
      signedOffAt: null,
      signedOffBy: null,
      revisionNote: null,
      revisionRequestedAt: null,
      createdAt: now,
      updatedAt: now,
    })

    expect(Object.keys(dto)).not.toContain('organizationId')
    expect(Object.keys(dto)).not.toContain('projectId')
    expect(Object.keys(dto)).not.toContain('createdAt')
    expect(Object.keys(dto)).not.toContain('updatedAt')
    expect(dto.title).toBe('Discovery')
    expect(dto.amountMinor).toBe(150_000)
  })

  it('strips internal fields in toPublicChangeOrderDto and rejects draft rows', () => {
    const now = new Date('2026-01-01T00:00:00Z')
    const base = {
      id: 'co-1',
      organizationId: 'org-secret',
      projectId: 'proj-secret',
      title: 'Add HubSpot sync',
      description: 'Webhook integration',
      amountDeltaMinor: 250_000,
      currency: 'AUD' as const,
      daysDelta: 5,
      sentAt: now,
      approvedAt: null,
      approvedBy: null,
      declinedAt: null,
      declinedBy: null,
      declineNote: null,
      createdAt: now,
      updatedAt: now,
    }

    expect(() => toPublicChangeOrderDto({ ...base, status: 'draft', sentAt: null })).toThrow(
      'Draft change orders cannot be projected to the public portal.',
    )

    const dto = toPublicChangeOrderDto({ ...base, status: 'sent' })
    expect(Object.keys(dto)).not.toContain('organizationId')
    expect(Object.keys(dto)).not.toContain('projectId')
    expect(Object.keys(dto)).not.toContain('createdAt')
    expect(Object.keys(dto)).not.toContain('updatedAt')
    expect(dto.title).toBe('Add HubSpot sync')
    expect(dto.amountDeltaMinor).toBe(250_000)
    expect(dto.daysDelta).toBe(5)
  })

  it('strips internal fields in toPublicInvoiceDto and rejects draft rows', () => {
    const now = new Date('2026-01-01T00:00:00Z')
    const base = {
      id: 'inv-1',
      organizationId: 'org-secret',
      projectId: 'proj-secret',
      clientId: 'client-secret',
      invoiceNumber: 'INV-0001',
      currency: 'AUD' as const,
      subtotalMinor: 100_000,
      taxRateBps: 1000,
      taxMinor: 10_000,
      totalMinor: 110_000,
      notes: 'Internal memo',
      dueDate: now,
      issuedAt: now,
      paidAt: null,
      voidedAt: null,
      pdfStorageKey: 'private/inv-1.pdf',
      issuerSnapshot: null,
      createdAt: now,
      updatedAt: now,
    }

    expect(() => toPublicInvoiceDto({ ...base, status: 'draft', issuedAt: null })).toThrow(
      'Draft invoices cannot be projected to the public portal.',
    )

    const dto = toPublicInvoiceDto({ ...base, status: 'sent' })
    expect(Object.keys(dto)).not.toContain('organizationId')
    expect(Object.keys(dto)).not.toContain('projectId')
    expect(Object.keys(dto)).not.toContain('clientId')
    expect(Object.keys(dto)).not.toContain('pdfStorageKey')
    expect(Object.keys(dto)).not.toContain('notes')
    expect(Object.keys(dto)).not.toContain('createdAt')
    expect(Object.keys(dto)).not.toContain('updatedAt')
    expect(dto.invoiceNumber).toBe('INV-0001')
    expect(dto.totalMinor).toBe(110_000)
  })
})

describe('repository helpers', () => {
  it('buildPatch detects changes, compares Dates by timestamp, allows null clears, and skips no-ops', () => {
    const sameDate = new Date('2026-06-01T00:00:00Z')
    const existing = {
      title: 'Discovery',
      description: 'Initial' as string | null,
      dueDate: sameDate as Date | null,
      amountMinor: 100_000,
    }

    const noop = buildPatch(
      existing,
      { title: 'Discovery', dueDate: new Date('2026-06-01T00:00:00Z') },
      ['title', 'description', 'dueDate', 'amountMinor'],
    )
    expect(noop).toEqual({ patch: {}, changedFields: [] })

    const changed = buildPatch(
      existing,
      { title: 'Delivery', description: null, dueDate: new Date('2026-07-01T00:00:00Z') },
      ['title', 'description', 'dueDate', 'amountMinor'],
    )
    expect(changed.changedFields).toEqual(['title', 'description', 'dueDate'])
    expect(changed.patch).toEqual({
      title: 'Delivery',
      description: null,
      dueDate: new Date('2026-07-01T00:00:00Z'),
    })
  })

  it('assertProjectWritable rejects archived and completed projects and allows active ones', () => {
    expect(() => assertProjectWritable('active')).not.toThrow()
    expect(() => assertProjectWritable('inquiry')).not.toThrow()
    expect(() => assertProjectWritable('proposal')).not.toThrow()

    try {
      assertProjectWritable('archived')
      expect.unreachable('Expected PROJECT_ARCHIVED')
    } catch (err) {
      expect(err).toBeInstanceOf(RepoError)
      expect(err).toMatchObject({ status: 409, code: 'PROJECT_ARCHIVED' })
    }

    try {
      assertProjectWritable('completed')
      expect.unreachable('Expected PROJECT_COMPLETED')
    } catch (err) {
      expect(err).toBeInstanceOf(RepoError)
      expect(err).toMatchObject({ status: 409, code: 'PROJECT_COMPLETED' })
    }
  })
})
